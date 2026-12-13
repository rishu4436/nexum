import "server-only";
import {randomBytes} from "node:crypto";
import {checkSignature, Ed25519PublicKey, getPublicKeyFromCoseKey} from "@meshsdk/core-cst";
import {z} from "zod";
import {summarizePoints} from "../alpha";
import {MAX_WALLETS,proofs,schedule,view,type Detail,type Participant} from "../booster";
import {normalizePaymentAddress} from "../wallet";
import {confirmedTime,pricePurchases,reconcile,referralCode} from "./alpha-ledger";
import {changeCampaign,required,type Campaign} from "./booster-store";
import {encryptReview,decryptReview} from "./swap-recovery";
import type {Chain} from "./chain";
import {HttpError} from "./http";

export function identity(address:string,chain:Chain){
  try{
    const normalized=normalizePaymentAddress(address,chain.name);
    if(normalized.address===address)return referralCode(address);
  }catch{/* Fall through to the public request error. */}
  throw new HttpError(400,"Use a payment address for the selected network.");
}
export function describe(c:Campaign,chain:Chain,address?:string):Detail{
  const key=address?identity(address,chain):"";
  const d=view(c.rules,c.members,key,chain.now,c.funding??"",c.remaining,c.finalized);
  if(c.pending)d.pending={kind:c.pending.kind,hash:c.pending.hash};
  return {...d,recovered:c.recovered};
}
export function joinable(c:Campaign,now:number,key:string){
  if(!c.funding || now<c.rules.start || now>=schedule(c.rules).split || c.finalized)
    throw new HttpError(409,"Join during the first phase of a funded campaign.");
  if(c.members[key])throw new HttpError(409,"This payment key has already joined.");
  if(Object.keys(c.members).length>=MAX_WALLETS)throw new HttpError(409,"Enrollment is full.");
}
export function challenge(c:Campaign,chain:Chain,address:string,origin:string){
  joinable(c,Date.now(),identity(address,chain));
  const expires=Date.now()+300000;
  const message=["Join NEXUM Booster v1",origin,c.rules.title,"Campaign rules "+c.rules.id,
    chain.name,address,"No payment. No points spent.","Expires "+new Date(expires).toISOString(),randomBytes(20).toString("hex")].join("\n");
  return {message,receipt:encryptReview({type:"join",id:c.rules.id,address,origin,message,expires})};
}
const auth=z.object({type:z.literal("join"),id:z.string(),address:z.string(),origin:z.string(),message:z.string(),expires:z.number()});
export async function joinCampaign(c:Campaign,chain:Chain,origin:string,proof:{receipt:string;key:string;signature:string}){
  const ticket=auth.parse(decryptReview(proof.receipt));
  if(ticket.origin!==origin || ticket.id!==c.rules.id || ticket.expires<=Date.now())throw new HttpError(401,"Request a fresh enrollment message.");
  const address=ticket.address, key=identity(address,chain);
  joinable(c,Date.now(),key);
  let ok=false;
  try{
    ok=Ed25519PublicKey.fromBytes(getPublicKeyFromCoseKey(proof.key)).hash().hex()===key &&
      await checkSignature(ticket.message,{key:proof.key,signature:proof.signature},address);
  }catch{/* Reject mismatched COSE keys. */}
  if(!ok)throw new HttpError(401,"Wallet ownership could not be verified.");
  const ledger=await pricePurchases(address,await reconcile(chain,address),chain.now);
  return changeCampaign(c.rules,old=>{
    const current=required(old),joined=Math.max(Date.now(),chain.now);
    joinable(current,joined,key);
    if(ticket.expires<=joined)throw new HttpError(401,"Enrollment expired. Please sign again.");
    const score=summarizePoints(Object.values(ledger.fills),joined);
    if(score.total<c.rules.alpha)throw new HttpError(409,"Earn "+c.rules.alpha+" Alpha Points to join. Refresh Rewards for pending purchases.");
    current.members[key]={address,joined,alpha:score.total,proofs:[[],[]]};
    return current;
  });
}
async function check(chain:Chain,c:Campaign,p:Participant,final:boolean){
  const address=p.address;
  const ledger=await pricePurchases(address,await reconcile(chain,address),chain.now,p.joined);
  const fills=Object.values(ledger.fills);
  const matches=proofs(c.rules,p.joined,chain.now,fills);
  if(final){
    // The final check is after a full day of grace. Unfilled orders cannot lock other wallets out.
    // If a winning batch was rolled back, look for another qualifying purchase in the same window.
    let candidates=fills;
    const verified=new Set<string>();
    for(;;){
      const winners=proofs(c.rules,p.joined,chain.now,candidates);
      const changed=new Set<string>();
      for(const proof of winners.flat()){
        if(verified.has(proof.order))continue;
        const time=await confirmedTime(chain,proof.batch).catch(error=>{
          if(error?.status===404)return null;
          throw new HttpError(503,"Chain verification unavailable. Try again shortly.");
        });
        if(time===proof.time)verified.add(proof.order);
        else changed.add(proof.order);
      }
      if(!changed.size)return winners;
      candidates=candidates.filter(f=>!changed.has(f.order));
    }
  }
  return matches;
}
// Anyone can advance reconciliation. Stored participants supply every address. No browser-supplied fills.
export async function syncCampaign(c:Campaign,chain:Chain,address?:string){
  const {unlock,expiry}=schedule(c.rules);
  if(!c.funding || c.finalized || chain.now>=expiry)return c;
  const final=chain.now>=unlock;
  const keys=final?Object.keys(c.members).filter(key=>!c.members[key].checked).slice(0,4):
    address?[identity(address,chain)]:[];
  if(!final && (!keys.length || !c.members[keys[0]]))return c;
  const updates=await Promise.all(keys.map(async key=>[key,await check(chain,c,c.members[key],final)] as const));
  return changeCampaign(c.rules,old=>{
    const current=required(old);
    if(!current.finalized){
      for(const [key,proofs] of updates){
        const p=current.members[key];
        if(p.checked)continue;
        p.proofs=proofs;
        if(final)p.checked=chain.now;
      }
      if(final && Object.values(current.members).every(p=>p.checked))current.finalized=chain.now;
    }
    return current;
  });
}
