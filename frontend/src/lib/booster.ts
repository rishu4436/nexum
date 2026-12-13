import { DAY_MS, MICRO, type SwapFill } from "./alpha";

export const BOOST_FEE="5000000";
export const RESERVE="3000000";
export const MAX_WALLETS=500;
export type BoostNetwork="preprod"|"mainnet"|"demo";
export type Rules={
  id:string; network:BoostNetwork; title:string; asset:string; decimals:number|null;
  owner:string; start:number; days:number; budgets:[string,string]; alpha:number;
  buys:number; dollars:number; fee:string; treasury:string; refundSlot:number;
  vault:string; signer:string; nonce:string; x?:string;
};
export type Evidence=Pick<SwapFill,"order"|"batch"|"time">;
export type Participant={
  address:string; joined:number; alpha:number; proofs:[Evidence[],Evidence[]];
  checked?:number; paid?:string;
};
export type Participants=Record<string,Participant>;
export type Operation="fund"|"claim"|"recover";
export type Summary={ rules:Rules; funding:string };
export type Detail=Summary & {
  joined:number; counts:[number,number]; mine?:Participant; award:string;
  paid:number; remaining:string; finalized?:number; checked:number; recovered?:string;
  pending?:{kind:Operation; hash:string}; now:number;
};
export type Review={
  nativeScript?:unknown;
  action:Operation; rules:Rules; receipt:string; hash:string; cbor:string;
  amount:string; networkFee:string; recipient:string; expires:number;
};

export function schedule(r:Rules) {
  const split=r.start+r.days*DAY_MS, end=split+r.days*DAY_MS;
  return {split,end,unlock:end+DAY_MS,expiry:end+31*DAY_MS};
}
export function phase(r:Rules,now:number) {
  const {split,end,unlock,expiry}=schedule(r);
  return now<r.start?"Upcoming":now<split?"Phase 1":now<end?"Phase 2":
    now<unlock?"Reconciling":now<expiry?"Claims":"Ended";
}
export function budget(r:Rules) {return BigInt(r.budgets[0])+BigInt(r.budgets[1]);}
export function proofs(r:Rules,joined:number,now:number,fills:SwapFill[]):Participant["proofs"] {
  const {split,end}=schedule(r);
  const result:Participant["proofs"]=[[],[]], seen=new Set<string>();
  const minimum=BigInt(r.dollars)*MICRO*MICRO;
  for(const f of [...fills].sort((a,b)=>a.time-b.time||a.order.localeCompare(b.order))){
    if(f.from!=="tADA" || f.asset!==r.asset || f.time<=joined || f.time<r.start || f.time>=end ||
       f.time>now || !f.usdMicrosPerAda || seen.has(f.order) || BigInt(f.ada)*BigInt(f.usdMicrosPerAda)<minimum)continue;
    seen.add(f.order);
    const index=f.time<split?0:1;
    if(result[index].length<r.buys && (index===0||result[0].length===r.buys))
      result[index].push({order:f.order,batch:f.batch,time:f.time});
  }
  return result;
}
export function totals(r:Rules,members:Participants):[number,number] {
  let first=0,second=0;
  for(const p of Object.values(members))if(p.proofs[0].length===r.buys) {
    first++;
    if(p.proofs[1].length===r.buys)second++;
  }
  return [first,second];
}
export function entitlement(r:Rules,counts:[number,number],p?:Participant){
  if(!p || p.proofs[0].length!==r.buys || !counts[0])return 0n;
  const first=BigInt(r.budgets[0])/BigInt(counts[0]);
  return first+(counts[1] && p.proofs[1].length===r.buys?BigInt(r.budgets[1])/BigInt(counts[1]):0n);
}
export function view(r:Rules,members:Participants,key:string,now:number,funding:string,remaining:string,finalized?:number):Detail {
  const rows=Object.values(members),counts=totals(r,members),mine=members[key];
  return {rules:r,joined:rows.length,counts,mine,award:String(entitlement(r,counts,mine)),paid:rows.filter(p=>p.paid).length,
    checked:rows.filter(p=>p.checked).length,remaining,finalized,now,funding};
}
