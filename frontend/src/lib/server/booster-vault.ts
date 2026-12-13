import "server-only";
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { deserializeAddress, guard, metadata, output, resolveNativeScriptAddress, resolveTxHash,
  spend, TxBuilder, validity, type NativeScript, type TxWallet } from "@meshsdk/core";
import { addVKeyWitnessesToTransaction, Ed25519PrivateKey, HexBlob, Transaction, TxCBOR, VkeyWitness } from "@meshsdk/core-cst";
import { BOOST_FEE, RESERVE, budget, entitlement, phaseError, schedule, totals, type Operation, type Review, type Rules } from "../booster";
import { DAY_MS } from "../alpha";
import { unitPattern } from "../swap";
import type { Chain } from "./chain";
import { feeTreasury } from "./fee-payment";
import { referralCode, confirmedTime } from "./alpha-ledger";
import { encryptReview,decryptReview } from "./swap-recovery";
import { validateWitnesses } from "./transactions";
import { HttpError } from "./http";
import { changeCampaign,publish,required,type Pending,type Campaign } from "./booster-store";

export const proposal=z.object({
  title:z.string().trim().min(3).max(62).regex(/^[\p{L}\p{N} .&'()_-]+$/u,"Use a simple campaign title."),
  asset:z.string().regex(unitPattern),decimals:z.number().int().min(0).max(19).nullable(),
  x:z.string().regex(/^[A-Za-z0-9_]{1,15}$/).optional(),
  start:z.number().int().positive(),days:z.number().int().min(1).max(14),
  buys:z.number().int().min(1).max(3), dollars:z.number().int().min(1).max(10000),
  days2:z.number().int().min(1).max(14).optional(), buys2:z.number().int().min(1).max(3).optional(),
  dollars2:z.number().int().min(1).max(10000).optional(),
  separateDays:z.boolean().optional(), separateDays2:z.boolean().optional(),
  alpha:z.number().int().min(0).max(100),
  budgets:z.tuple([z.string().regex(/^[1-9]\d{0,16}$/),z.string().regex(/^[1-9]\d{0,16}$/)])
}).strict().superRefine((draft,ctx)=>{
  const message=phaseError(draft);
  if(message)ctx.addIssue({code:"custom",message});
});
export function enabled(network:string){
  return (network==="preprod" || (network==="mainnet" && process.env.NEXUM_BOOSTER_MAINNET==="enabled"))
    && !!signingSeed();
}
function signingSeed(){
  const secret=process.env.NEXUM_BOOSTER_SEED?.trim();
  return secret && /^[0-9a-f]{64}$/.test(secret) && secret!==process.env.NEXUM_SWAP_SEAL?.trim()?Buffer.from(secret,"hex"):undefined;
}
function secret(){
  const seed=signingSeed();
  if(!seed)throw new HttpError(503,"Campaign signer unavailable.");
  return seed;
}
function key(network:string,nonce:string) {
  return Ed25519PrivateKey.fromNormalBytes(createHmac("sha256",secret())
    .update("nexum:booster:v1:"+network+":"+nonce).digest());
}
export function lock(r:Pick<Rules,"refundSlot"|"owner"|"signer">):NativeScript {
  const slot=String(r.refundSlot);
  return {type:"any",scripts:[
    {type:"all",scripts:[{type:"sig",keyHash:r.signer},{type:"before",slot}]},
    {type:"all",scripts:[{type:"sig",keyHash:referralCode(r.owner)},{type:"after",slot}]}
  ]};
}
export function createRules(chain:Chain,owner:string,draft:z.infer<typeof proposal>):Rules {
  if(chain.name==="yaci" || !enabled(chain.name))throw new HttpError(503,"New campaign funding is disabled on this network.");
  if(draft.start<Date.now()+600000||draft.start>Date.now()+30*DAY_MS || draft.start%60000)
    throw new HttpError(400,"Choose a whole minute between 10 minutes and 30 days from now.");
  const nonce=randomBytes(24).toString("hex");
  const signer=key(chain.name,nonce).toPublic().hash().hex();
  const {expiry}=schedule(draft);
  const refundSlot=chain.slot+Math.ceil((expiry-chain.now)/1000);
  const vault=resolveNativeScriptAddress(lock({owner,signer,refundSlot}),chain.name==="mainnet"?1:0);
  const terms={...draft,network:chain.name,owner,treasury:feeTreasury(chain.name),signer,refundSlot,fee:BOOST_FEE,nonce,vault};
  return {...terms,id:digest(terms)};
}
function digest(terms:Omit<Rules,"id">) {
  return createHash("sha256").update("NEXUM Booster v1\n"+JSON.stringify(terms)).digest("hex");
}
function validRules({id,...terms}:Rules){
  return digest(terms)===id && resolveNativeScriptAddress(lock(terms),terms.network==="mainnet"?1:0)===terms.vault;
}

type Invoice={
  type:"booster-v1"; kind:Operation; rules:Rules; address:string; cbor:string; hash:string;
  amount:string; end:number; first:Pending["first"]; evidence:{requiredKeys:string[]};
  previous?:string; next?:Pending["next"]; inputs:string[];
};
// The exchange seal protects transport. Only the independent Booster secret can
// authorize a reviewed transaction, including its complete CBOR and resolved input refs.
function approval(invoice:Invoice){
  return createHmac("sha256",secret()).update("nexum:booster:approval:v1\n"+JSON.stringify(invoice)).digest();
}
function openInvoice(receipt:string){
  const {approval:tag,...invoice}=decryptReview(receipt) as Invoice & {approval?:string};
  if(invoice.type!=="booster-v1" || !["fund","claim","recover"].includes(invoice.kind) ||
    (invoice.kind!=="recover" && (!tag || !/^[a-f0-9]{64}$/.test(tag) || !timingSafeEqual(Buffer.from(tag,"hex"),approval(invoice)))))
    throw new HttpError(409,"Campaign review authorization failed.");
  if(!validRules(invoice.rules) || !invoice.evidence.requiredKeys.includes(referralCode(invoice.address)))
    throw new HttpError(409,"Campaign rules or signer changed.");
  return invoice;
}
function targets(r:Rules,kind:Operation,address:string,amount:bigint,remaining:bigint){
  const outputs:{address:string;value:Record<string,bigint>}[]=[];
  const deposit=BigInt(RESERVE), left=kind==="fund"?amount:remaining-amount;
  if(kind==="fund")outputs.push({address:r.treasury,value:{lovelace:BigInt(r.fee)}});
  if(left>0n)outputs.push({address:r.vault,value:{lovelace:deposit,[r.asset]:left}});
  else if(kind==="claim")outputs.push({address:r.owner,value:{lovelace:deposit}});
  if(kind!=="fund")outputs.push({address,value:{lovelace:kind==="recover"?deposit:2000000n,[r.asset]:amount}});
  return outputs;
}
// Recompute the entire payout from durable terms, independent of any UI or receipt labels.
function verifyBody(invoice:Invoice,r:Rules,remaining:bigint){
  const {cbor,hash,kind,address,end,inputs,first,next,amount}=invoice;
  const body=Transaction.fromCbor(TxCBOR(cbor)).body();
  const refs=new Set(body.inputs().toCore().map(i=>i.txId+"#"+i.index));
  if(resolveTxHash(cbor)!==hash || body.ttl()!==end || !refs.has(first.hash+"#"+first.index) ||
    inputs.length!==refs.size || inputs.some(ref=>!refs.delete(ref)) ||
    (kind==="claim" && end>r.refundSlot) || (kind==="recover" && body.validityStartInterval()!==r.refundSlot))
    throw new HttpError(409,"Campaign inputs or validity interval changed.");
  const outputs=body.outputs().map(o=>o.toCore());
  const unmatched=new Set(outputs.keys());
  let vaultIndex:number|undefined;
  for(const target of targets(r,kind,address,BigInt(amount),remaining)){
    const i=outputs.findIndex((o,n)=>unmatched.has(n) && o.address===target.address &&
      o.value.coins===target.value.lovelace && (o.value.assets?.size??0)===Object.keys(target.value).length-1 &&
      [...(o.value.assets??[])].every(([unit,q])=>target.value[unit]===q));
    if(i<0)throw new HttpError(409,"Campaign payout changed.");
    unmatched.delete(i);
    if(target.address===r.vault)vaultIndex=i;
  }
  if([...unmatched].some(i=>outputs[i].address!==address) || next?.index!==vaultIndex || (next && next.hash!==hash))
    throw new HttpError(409,"Campaign vault or change output changed.");
}
function precondition(c:Campaign,kind:Operation,address:string,now:number) {
  const r=c.rules, {unlock,expiry}=schedule(r);
  if(!c.ref || !c.funding || c.recovered || c.pending)throw new HttpError(409,"Rewards are unavailable or already being settled.");
  if(kind==="recover"){
    if(address!==r.owner || now<expiry)throw new HttpError(403,"Only the sponsor may recover rewards after expiry.");
    return BigInt(c.remaining);
  }
  const p=c.members[referralCode(address)];
  if(kind!=="claim" || !p || p.address!==address || p.paid || now<unlock || now>=expiry || !c.finalized)
    throw new HttpError(409,"No unlocked reward for this address.");
  const due=entitlement(r,totals(r,c.members),p);
  if(due<=0n||due>BigInt(c.remaining))throw new HttpError(409,"No funded entitlement.");
  return due;
}
export async function buildBooster(chain:Chain,wallet:TxWallet,address:string,kind:Operation,r:Rules,c?:Campaign):Promise<Review> {
  const fund=kind==="fund", claim=kind==="claim", recover=kind==="recover";
  if(chain.name!==r.network || (fund && (r.owner!==address || r.fee!==BOOST_FEE || !enabled(r.network))) ||
    (recover && chain.slot<r.refundSlot))throw new HttpError(409,"Check the selected wallet, network and campaign time.");
  const amount=fund?budget(r):precondition(required(c),kind,address,chain.now);
  if(!validRules(r) || (!fund && (c!.rules.id!==r.id || !validRules(c!.rules))))
    throw new HttpError(409,"Campaign rules changed.");
  if(!recover && key(r.network,r.nonce).toPublic().hash().hex()!==r.signer)
    throw new HttpError(503,"Campaign signer changed.");
  const remaining=fund?0n:BigInt(c!.remaining);
  const deposit=BigInt(RESERVE);
  const builder=new TxBuilder({network:chain.network,provider:chain.provider});
  const expiry=Math.min(chain.slot+360,fund?chain.slot+Math.floor((r.start-chain.now)/1000):claim?r.refundSlot:Infinity);
  if(expiry<=chain.slot+15)throw new HttpError(409,"Too little time remains to sign.");
  const parts=[guard.pubKey({address}),validity({invalidHereafter:expiry,...(recover?{invalidBefore:r.refundSlot}:{})}),
    metadata({metadataLabel:674,value:{msg:["NEXUM Booster v1 "+kind,r.id]}})];
  const outputs=targets(r,kind,address,amount,remaining);
  const vaultInput=fund?[]:[spend.native({script:lock(r),utxo:{txHash:c!.ref!.hash,outputIndex:c!.ref!.index,
    address:r.vault,value:{lovelace:deposit,[r.asset]:BigInt(c!.remaining)}}})];
  const tx=await builder.build([...parts,...vaultInput,...outputs.map(o=>output(o))],{payer:wallet});
  const decoded=await builder.fromCbor(tx.tx,{knownUtxos:tx.inputs});
  const body=Transaction.fromCbor(TxCBOR(tx.tx)).body();
  const unmatched=new Set(decoded.outputs.keys());
  let next:Pending["next"];
  for(const target of outputs){
    const i=decoded.outputs.findIndex((o,n)=>unmatched.has(n) && o.address===target.address &&
      Object.keys(o.value).length===Object.keys(target.value).length &&
      Object.entries(target.value).every(([unit,q])=>o.value[unit]===q));
    if(i<0)throw new HttpError(409,"The reviewed output does not match the campaign.");
    unmatched.delete(i);
    if(target.address===r.vault)next={hash:tx.txHash,index:i};
  }
  const inputs=tx.inputs.filter(i=>i.address!==r.vault);
  if(!inputs.length || tx.inputs.length-inputs.length!==(fund?0:1) ||
    inputs.some(i=>!deserializeAddress(i.address).pubKeyHash) || resolveTxHash(tx.tx)!==tx.txHash || body.ttl()!==expiry ||
    [...unmatched].some(i=>decoded.outputs[i].address!==address) ||
    (!fund && !tx.inputs.some(i=>i.address===r.vault && i.txHash===c!.ref!.hash && i.outputIndex===c!.ref!.index)))
    throw new HttpError(409,"Campaign review verification failed.");
  const first=fund?inputs[0]:tx.inputs.find(i=>i.address===r.vault)!;
  const invoice:Invoice={type:"booster-v1",kind,address,rules:r,amount:String(amount),hash:tx.txHash,cbor:tx.tx,end:expiry,
    first:{hash:first.txHash,index:first.outputIndex,address:first.address},next,previous:c?.ref?.hash,
    inputs:tx.inputs.map(i=>i.txHash+"#"+i.outputIndex),
    evidence:{requiredKeys:[...new Set([referralCode(address),...inputs.map(i=>deserializeAddress(i.address).pubKeyHash)])]}};
  verifyBody(invoice,r,remaining);
  const receipt=encryptReview({...invoice,approval:recover?undefined:approval(invoice).toString("hex")});
  return {action:kind,rules:r,receipt,hash:tx.txHash,cbor:tx.tx,amount:String(amount),
    ...(fund?{nativeScript:lock(r)}:{}),
    networkFee:String(decoded.fee),recipient:fund?r.vault:address,expires:chain.now+(expiry-chain.slot)*1000};
}

function reserve(c:Campaign|undefined,invoice:Invoice,pending:Pending,now:number):Campaign {
  const {rules:r,address,kind,previous,first,amount}=invoice;
  if(kind==="fund"){
    if(c || r.network==="demo" || address!==r.owner || now>=r.start || !enabled(r.network) || r.fee!==BOOST_FEE ||
      r.treasury!==feeTreasury(r.network) || String(budget(r))!==amount)
      throw new HttpError(409,"Review a fresh campaign.");
    verifyBody(invoice,r,0n);
    return {rules:r,members:{},remaining:"0",pending};
  }
  const current=required(c);
  if(!validRules(current.rules) || current.rules.id!==r.id || !current.ref || current.ref.hash!==previous ||
    current.ref.hash!==first.hash || current.ref.index!==first.index || current.rules.vault!==first.address ||
    String(precondition(current,kind,address,now))!==amount)
    throw new HttpError(409,"The vault changed. Refresh the campaign.");
  verifyBody(invoice,current.rules,BigInt(current.remaining));
  current.pending=pending;
  return current;
}
export async function submitBooster(chain:Chain,receipt:string,witnesses:string){
  const invoice=openInvoice(receipt);
  const {rules:r,address,kind,hash,end,first,next,amount}=invoice;
  if(r.network!==chain.name || end<=chain.slot || (kind==="recover" && chain.slot<r.refundSlot))
    throw new HttpError(409,"Review a new campaign transaction.");
  let signed=await validateWitnesses(invoice,witnesses).catch(()=>{throw new HttpError(400,"Wallet signature did not match this review.");});
  // Only the compare-and-swap winner can obtain a campaign signature. A process
  // interruption here leaves an empty reservation subject to the usual expiry proof.
  const pending={kind,hash,end,first,next,amount,key:referralCode(address),signed:kind==="claim"?"":signed};
  const stored=await changeCampaign(r,current=>reserve(current,invoice,pending,chain.now));
  if(kind==="claim"){
    const signer=key(stored.rules.network,stored.rules.nonce);
    if(signer.toPublic().hash().hex()!==stored.rules.signer)throw new HttpError(503,"Campaign signer changed.");
    signed=addVKeyWitnessesToTransaction(signed,[new VkeyWitness(signer.toPublic().hex(),signer.sign(HexBlob(hash)).hex())]);
    await changeCampaign(stored.rules,old=>{
      const current=required(old);
      if(current.pending?.hash!==hash || current.pending.signed || current.rules.id!==r.id || !validRules(current.rules))
        throw new HttpError(409,"The claim reservation changed.");
      current.pending.signed=signed;
      return current;
    });
  }
  try{await chain.provider.submitTx(signed);}catch{ /* Keep the exact signed bytes for recovery. */ }
  return {id:r.id,hash};
}
export function settle(c:Campaign,hash:string,confirmed:boolean) {
  const p=c.pending;
  if(!p || p.hash!==hash)return c;
  if(confirmed){
    if(p.kind==="fund"){c.funding=p.hash;c.remaining=p.amount;}
    else {
      if(p.kind==="claim")c.members[p.key].paid=hash;
      else c.recovered=hash;
      c.remaining=String(BigInt(c.remaining)-BigInt(p.amount));
    }
    c.ref=p.next;
  }
  delete c.pending;
  return c;
}
export async function observe(chain:Chain,c:Campaign,retry=false){
  const p=c.pending;
  if(p){
    const time=await confirmedTime(chain,p.hash).catch(()=>null);
    let expired=false;
    if(!time && chain.slot>p.end+240){
      const current=await chain.provider.fetchAddressUTxOs(p.first.address);
      expired=current.some(o=>o.input.txHash===p.first.hash&&o.input.outputIndex===p.first.index);
    }
    if(time || expired)c=await changeCampaign(c.rules,old=>settle(required(old),p.hash,!!time));
    else if(retry && p.signed && chain.slot<p.end) {
      try{await chain.provider.submitTx(p.signed);}catch{ /* Keep watching this hash. */ }
    }
  }
  if(c.funding)await publish(c);
  return c;
}
