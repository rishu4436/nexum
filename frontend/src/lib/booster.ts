import { DAY_MS, MICRO, type SwapFill } from "./alpha";

// One-time sponsor fee in lovelace for new funding. Existing rule digests retain their original fee.
export const BOOST_FEE="100000000";
export const RESERVE="3000000";
export const MAX_WALLETS=500;
export type BoostNetwork="preprod"|"mainnet"|"demo";
export type Rules={
  id:string; network:BoostNetwork; title:string; asset:string; decimals:number|null;
  owner:string; start:number; days:number; budgets:[string,string]; alpha:number;
  buys:number; dollars:number; fee:string; treasury:string; refundSlot:number;
  days2?:number; buys2?:number; dollars2?:number; separateDays?:boolean; separateDays2?:boolean;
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

type TaskRules=Pick<Rules,"days"|"days2"|"buys"|"buys2"|"dollars"|"dollars2"|"separateDays"|"separateDays2">;
// Older campaigns have only the first phase fields. Preserve the original signed terms.
export function phaseTerms(r:TaskRules,index:0|1) {
  return {
    days:index===1?r.days2??r.days:r.days,
    buys:index===1?r.buys2??r.buys:r.buys,
    dollars:index===1?r.dollars2??r.dollars:r.dollars,
    separateDays:(index===1?r.separateDays2:r.separateDays)??false
  };
}
export function phaseError(r:TaskRules) {
  for(const i of [0,1] as const){
    const {days,buys,dollars,separateDays}=phaseTerms(r,i);
    if(!Number.isInteger(days)||days<1||days>14||!Number.isInteger(buys)||buys<1||buys>3||
      !Number.isInteger(dollars)||dollars<1||dollars>10000)
      return "Phase "+(i+1)+" needs 1–14 days, 1–3 purchases and a whole-dollar minimum from $1 to $10,000.";
    if(separateDays&&buys>days)return "Phase "+(i+1)+" needs at least "+buys+" days for purchases on separate UTC dates.";
  }
}
export const nextUtcDay=(time:number)=>(Math.floor(time/DAY_MS)+1)*DAY_MS;
export function schedule(r:Pick<Rules,"start"|"days"|"days2">) {
  const split=r.start+r.days*DAY_MS, end=split+(r.days2??r.days)*DAY_MS;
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
  const terms=[phaseTerms(r,0),phaseTerms(r,1)];
  for(const f of [...fills].sort((a,b)=>a.time-b.time||a.order.localeCompare(b.order))){
    const index=f.time<split?0:1;
    const {buys,dollars,separateDays}=terms[index];
    if(f.from!=="tADA" || f.asset!==r.asset || f.time<=joined || f.time<r.start || f.time>=end ||
       f.time>now || !f.usdMicrosPerAda || seen.has(f.order) || BigInt(f.ada)*BigInt(f.usdMicrosPerAda)<BigInt(dollars)*MICRO*MICRO)continue;
    seen.add(f.order);
    if(result[index].length>=buys || (index===1&&result[0].length!==terms[0].buys))continue;
    if(separateDays && result[index].some(p=>nextUtcDay(p.time)===nextUtcDay(f.time)))continue;
    result[index].push({order:f.order,batch:f.batch,time:f.time});
  }
  return result;
}
export function totals(r:Rules,members:Participants):[number,number] {
  let first=0,second=0;
  const count1=phaseTerms(r,0).buys,count2=phaseTerms(r,1).buys;
  for(const p of Object.values(members))if(p.proofs[0].length===count1) {
    first++;
    if(p.proofs[1].length===count2)second++;
  }
  return [first,second];
}
export function entitlement(r:Rules,counts:[number,number],p?:Participant){
  if(!p || p.proofs[0].length!==phaseTerms(r,0).buys || !counts[0])return 0n;
  const first=BigInt(r.budgets[0])/BigInt(counts[0]);
  return first+(counts[1] && p.proofs[1].length===phaseTerms(r,1).buys?BigInt(r.budgets[1])/BigInt(counts[1]):0n);
}
export function view(r:Rules,members:Participants,key:string,now:number,funding:string,remaining:string,finalized?:number):Detail {
  const rows=Object.values(members),counts=totals(r,members),mine=members[key];
  return {rules:r,joined:rows.length,counts,mine,award:String(entitlement(r,counts,mine)),paid:rows.filter(p=>p.paid).length,
    checked:rows.filter(p=>p.checked).length,remaining,finalized,now,funding};
}
