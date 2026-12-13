import "server-only";
import { checkCreatorCapacity, feePlan, type CreatorSplit } from "./creator-fees";
import {blobVersion} from "./blob-version";
import { createHash } from "node:crypto";
import { get, put } from "@vercel/blob";
import { Transaction, TxCBOR } from "@meshsdk/core-cst";
import { deserializeAddress, pubKeyAddress, serializeAddressObj } from "@meshsdk/core";
import { DAY_MS, REFERRAL_POINTS, SETTLEMENT_MIN, adaSide, feeFor, summarizePoints, type FeeAccount, type SwapFill } from "../alpha";
import type { SwapIntent } from "./transactions";
import { observePlacement } from "./swap-recovery";
import type { Chain } from "./chain";
import { localExchangeLedger,saveLocalExchangeLedger } from "./db";
import { HttpError } from "./http";

import { candleStart, hourlyRate } from "./reference-price";

type Placement = Pick<SwapIntent,"hash"|"owner"|"evidence"|"ledgerEnd"> & {creator?:string; checked:number; input?:Payment["inputs"][number]};
export type Payment = { split?:CreatorSplit; hash:string; amount:string; signed:string; end:number; inputs:{hash:string;index:number}[] };
export interface Ledger {
  pending: Record<string,Placement>;
  fills: Record<string,SwapFill>;
  closed: Record<string,true>;
  payments: Record<string,string>;
  splits?: Record<string,CreatorSplit>;
  payment?: Payment;
  inviter?: string;
  // Each key is one referred payment credential. A positive credit is permanent.
  referrals?: Record<string, {checked:number; order?:string}>;
  priceChecks?: Record<string,number>;
}
export const emptyLedger = ():Ledger => ({pending:{},fills:{},closed:{},payments:{}});
export function referralCode(owner:string) {
  const {pubKeyHash} = deserializeAddress(owner);
  if ((!owner.startsWith("addr_test1") && !owner.startsWith("addr1")) || !pubKeyHash) throw new HttpError(400,"Use a Cardano payment address.");
  return pubKeyHash;
}
function referralAddress(code:string,owner:string) {
  return serializeAddressObj(pubKeyAddress(code),owner.startsWith("addr1")?1:0);
}
function key(owner:string) {
  return "exchange/v1/"+(owner.startsWith("addr1")?"mainnet":"preprod")+"/"+createHash("sha256").update(referralCode(owner)).digest("hex")+".json";
}
async function load(owner:string) {
  if(!process.env.VERCEL && !process.env.BLOB_READ_WRITE_TOKEN) {
    const row=localExchangeLedger(key(owner));
    return {state:row?JSON.parse(row.data) as Ledger:emptyLedger(),etag:row?String(row.revision):undefined};
  }
  const result=await get(key(owner),{access:"private",useCache:false});
  if (!result) return {state:emptyLedger(),etag:undefined};
  if (result.statusCode!==200) throw new HttpError(503,"Retry reading your exchange account.");
  return {state:await new Response(result.stream).json() as Ledger,etag:blobVersion(result.blob.etag)};
}

// Conditional writes serialize concurrent tabs and prevent two payments of the same balance.
export async function updateLedger(owner:string, change:(state:Ledger)=>boolean) {
  for(let attempt=0; attempt<5; attempt++){
    const {state,etag}=await load(owner);
    if(!change(state)) return state;
    if(!process.env.VERCEL && !process.env.BLOB_READ_WRITE_TOKEN) {
      if(saveLocalExchangeLedger(key(owner),etag?Number(etag):undefined,JSON.stringify(state))) return state;
      continue;
    }
    try {
      await put(key(owner),JSON.stringify(state),{access:"private",addRandomSuffix:false,
        allowOverwrite:Boolean(etag), ...(etag?{ifMatch:etag}:{}),contentType:"application/json"});
      return state;
    } catch(error) {
      if (!/precondition|already exists|condition.*failed/i.test(String(error))) throw error;
    }
  }
  throw new HttpError(409,"Your exchange account changed. Refresh and try again.");
}
export function balanceOf(state:Ledger) {
  const charged=Object.values(state.fills).reduce((sum,fill)=>sum+feeFor(BigInt(fill.ada)),0n);
  const paid=Object.values(state.payments).reduce((sum,amount)=>sum+BigInt(amount),0n);
  return {owed:charged-paid,paid};
}
export function publicAccount(state:Ledger, now:number):FeeAccount {
  const {owed,paid}=balanceOf(state);
  const plan=feePlan(state);
  const rows=Object.values(state.referrals??{});
  const qualified=rows.filter(row=>row.order).length;
  return {payable:String(plan.amount),creatorShare:plan.split?.share,
    creatorCount:[...plan.groups.values()].filter(total=>total>0n).length,
    referrals:{qualified,pending:rows.length-qualified,points:qualified*REFERRAL_POINTS},points:summarizePoints(Object.values(state.fills),now),owed:String(owed),paid:String(paid),
    pendingOrders:Object.keys(state.pending).length,paymentHash:state.payment?.hash};
}
export function bindInviter(state:Ledger,buyer:string,inviter?:string) {
  if(inviter && /^[0-9a-f]{56}$/.test(inviter) && inviter!==buyer && !state.inviter &&
    !Object.keys(state.fills).length && !Object.keys(state.pending).length && !Object.keys(state.closed).length) state.inviter=inviter;
}
export async function registerOrder(order:SwapIntent & {creator?:string}, inviter?:string) {
  if(order.evidence.swap?.feeVersion!==1) return;
  const {hash,owner,evidence,ledgerEnd}=order;
  const buyer=referralCode(owner);
  const ledger=await updateLedger(owner,state=>{
    if(state.pending[hash]||state.fills[hash]||state.closed[hash]) return false;
    checkCreatorCapacity(state,order.creator);
    if(feePlan(state).amount>=SETTLEMENT_MIN) throw new HttpError(409,"Settle accrued fees in Rewards and request a new quote.");
    bindInviter(state,buyer,inviter);
    state.pending[hash]={hash,owner,creator:order.creator,evidence,ledgerEnd,checked:0,input:firstInput(order.cbor)};
    return true;
  });
  if (ledger.inviter) {
    await updateLedger(referralAddress(ledger.inviter,owner),state=>{
      const referrals=state.referrals??={};
      if(referrals[buyer]) return false;
      referrals[buyer]={checked:0};
      return true;
    });
  }
}
function firstInput(cbor:string){
  const input=Transaction.fromCbor(TxCBOR(cbor)).body().inputs().toCore()[0];
  return input ? {hash:input.txId,index:Number(input.index)} : undefined;
}
// Only positive chain evidence can close an expired unsigned or undelivered body.
async function cannotLand(chain:Chain,end:number|null,input:Payment["inputs"][number]|undefined,hash:string){
  if(!end || !input || chain.slot<end+240) return false;
  const history=await chain.provider.get("txs/"+input.hash+"/utxos");
  if(history.hash!==input.hash) return false;
  const row=history.outputs?.find((v:{output_index:number})=>v.output_index===input.index);
  if(row?.consumed_by_tx && row.consumed_by_tx!==hash) return Boolean(await confirmedTime(chain,row.consumed_by_tx));
  if(row?.consumed_by_tx===null && row.address) {
    const current=await chain.provider.fetchAddressUTxOs(row.address);
    return current.some(o=>o.input.txHash===input.hash && o.input.outputIndex===input.index);
  }
  return false;
}
export function applyFill(state:Ledger, fill:SwapFill) {
  if(!state.pending[fill.order] || state.closed[fill.order] || state.fills[fill.order]) return false;
  const creator=state.pending[fill.order].creator;
  state.fills[fill.order]={...fill,creator};
  delete state.pending[fill.order];
  return true;
}
export async function confirmedTime(chain:Chain,hash:string,valid=true) {
  const detail=await chain.provider.get("txs/"+hash);
  if(detail.hash!==hash || detail.valid_contract!==valid || !Number.isSafeInteger(detail.block_time) || !detail.block) return null;
  const block=await chain.provider.get("blocks/"+detail.block);
  if(block.hash!==detail.block || block.confirmations<3 || !Number.isSafeInteger(block.confirmations)) return null;
  return detail.block_time*1000;
}
async function checkOrder(chain:Chain,placement:Placement):Promise<"closed"|SwapFill|undefined> {
  const result=await observePlacement(chain,placement);
  if(result.status==="rejected" && await confirmedTime(chain,placement.hash,false)) return "closed";
  if(result.observation==="missing" && await cannotLand(chain,placement.ledgerEnd,placement.input,placement.hash)) return "closed";
  const outcome=result.execution;
  if(!outcome?.tx || !["filled","returned"].includes(outcome.state)) return;
  const time=await confirmedTime(chain,outcome.tx);
  if(!time) return;
  if(outcome.state==="returned") return "closed";
  const swap=placement.evidence.swap;
  if(!swap || !outcome.received) return;
  const fill:SwapFill={order:placement.hash,batch:outcome.tx,time,asset:swap.asset,from:swap.from,
    ada:String(adaSide(swap.from,swap.amount,outcome.received))};
  return fill;
}
async function checkPayment(chain:Chain,payment:Payment) {
  try {
    const detail=await chain.provider.get("txs/"+payment.hash);
    if(detail.hash!==payment.hash || typeof detail.valid_contract!=="boolean") return;
    const time=await confirmedTime(chain,payment.hash,detail.valid_contract);
    return time ? (detail.valid_contract ? "paid" : "expired") : undefined;
  } catch(error) { if((error as {status?:number}).status!==404) return; }
  if(await cannotLand(chain,payment.end,payment.inputs[0],payment.hash)) return "expired";

}
export async function reconcile(chain:Chain,owner:string,priority?:string) {
  const {state}=await load(owner);
  const pending=Object.values(state.pending).filter(v=>Date.now()-v.checked>12000)
    .sort((a,b)=>Number(b.hash===priority)-Number(a.hash===priority)||a.checked-b.checked).slice(0,3);
  const results=await Promise.all(pending.map(async p=>({hash:p.hash,result:await checkOrder(chain,p).catch(()=>undefined)})));
  const payment=state.payment;
  const outcome=payment && await checkPayment(chain,payment).catch(()=>undefined);
  if(!pending.length && !outcome) return state;
  return updateLedger(owner,current=>{
    let changed=false;
    for(const {hash,result} of results){
      if(!current.pending[hash]) continue;
      if(result==="closed"){current.closed[hash]=true; delete current.pending[hash];}
      else if(result) applyFill(current,result);
      else current.pending[hash].checked=Date.now();
      changed=true;
    }
    if(payment && outcome && current.payment?.hash===payment.hash){
      if(outcome==="paid"){
        current.payments[payment.hash]=payment.amount;
        if(payment.split)(current.splits??={})[payment.hash]=payment.split;
      }
      delete current.payment;
      changed=true;
    }
    return changed;
  });
}

// Independent of fee accrual. A market feed outage leaves the fill intact for a retry.
export async function pricePurchases(owner:string, ledger:Ledger, now:number, since=now-15*DAY_MS) {
  const hours=new Set(Object.values(ledger.fills)
    .filter(f=>f.from==="tADA" && !f.usdMicrosPerAda && f.time>=since)
    .map(f=>candleStart(f.time)));
  const work=[...hours].filter(h=>now-(ledger.priceChecks?.[h]??0)>30_000)
    .sort((a,b)=>(ledger.priceChecks?.[a]??0)-(ledger.priceChecks?.[b]??0)).slice(0,4);
  if (!work.length) return ledger;
  const prices=new Map(await Promise.all(work.map(async h=>[h,await hourlyRate(h).catch(()=>undefined)] as const)));
  return updateLedger(owner,state=>{
    const checks=state.priceChecks??={};
    for (const [h,rate] of prices) {
      if(rate) delete checks[h];
      else checks[h]=now;
    }
    for (const fill of Object.values(state.fills)) {
      const rate=prices.get(candleStart(fill.time));
      if(fill.from==="tADA" && rate && !fill.usdMicrosPerAda) fill.usdMicrosPerAda=rate;
    }
    return true;
  });
}

export async function updateInviter(buyer:string, ledger:Ledger) {
  if(!ledger.inviter || ledger.inviter===referralCode(buyer)) return;
  const purchase=Object.values(ledger.fills).find(f=>f.from==="tADA");
  if(!purchase) return;
  await updateLedger(referralAddress(ledger.inviter,buyer),state=>{
    const rows=state.referrals??={};
    const code=referralCode(buyer);
    if(rows[code]?.order) return false;
    rows[code]={checked:Date.now(),order:purchase.order};
    return true;
  });
}

export async function rewardsAccount(chain:Chain, owner:string):Promise<FeeAccount> {
  let ledger=await reconcile(chain,owner);
  ledger=await pricePurchases(owner,ledger,chain.now);
  await updateInviter(owner,ledger);
  // An inviter can recover credit even if a referred wallet never returns.
  const pending=Object.entries(ledger.referrals??{}).filter(([,v])=>!v.order && Date.now()-v.checked>30000)
    .sort((a,b)=>a[1].checked-b[1].checked).slice(0,2);
  if(pending.length){
    await updateLedger(owner,state=>{
      for(const [buyer] of pending) if(state.referrals?.[buyer]) state.referrals[buyer].checked=Date.now();
      return true;
    });
    await Promise.all(pending.map(async ([buyer])=>{
      const addr=referralAddress(buyer,owner);
      await updateInviter(addr,await reconcile(chain,addr));
    }));
    ledger=(await load(owner)).state;
  }
  return {...publicAccount(ledger,chain.now),referralCode:referralCode(owner)};
}
