import {type SwapFill} from "./alpha";
import {budget, nextUtcDay, phaseTerms, proofs,schedule,view,type Participants,type Rules} from "./booster";

export type DemoBoost={now:number;rules:Rules;members:Participants;fills:SwapFill[];remaining:string;credited:string};
export function sample(now:number,custom:Partial<Rules>={}):DemoBoost{
  const rules:Rules={network:"demo",id:"preview",title:"Arcline · Return for week two",asset:"demo-arc",decimals:0,
    start:now-60000,days:7,budgets:["4000","6000"],owner:"Sample sponsor",alpha:0,buys:1,dollars:2,
    vault:"Practice vault",refundSlot:0,nonce:"",signer:"",treasury:"Simulation",fee:"0",...custom};
  return {now,rules,members:{},fills:[],remaining:String(budget(rules)),credited:"0"};
}
export function demoView(s:DemoBoost){
  return view(s.rules,s.members,"practice",s.now,"simulated",s.remaining,s.now>=schedule(s.rules).unlock?s.now:undefined);
}
export function advance(previous:DemoBoost,action:"join"|"buy"|"nextDay"|"advance"|"claim"){
  const s=structuredClone(previous),r=s.rules,{split,end,unlock,expiry}=schedule(r);
  const p=s.members.practice;
  if(action==="join"&&!p&&s.now>=r.start&&s.now<split)
    s.members.practice={address:"Practice wallet",joined:s.now,alpha:r.alpha,proofs:[[],[]]};
  else if(action==="nextDay"&&p&&s.now<end){
    const next=nextUtcDay(s.now);
    if(next<(s.now<split?split:end))s.now=next;
  }else if(action==="buy"&&p&&s.now<end){
    const i=s.now<split?0:1;
    const {dollars,buys,separateDays}=phaseTerms(r,i);
    if(p.proofs[i].length>=buys || (i===1&&p.proofs[0].length!==phaseTerms(r,0).buys) ||
       (separateDays&&p.proofs[i].some(v=>nextUtcDay(v.time)===nextUtcDay(s.now))))return s;
    s.now+=1;
    s.fills.push({asset:r.asset,from:"tADA",ada:String(dollars*1000000),time:s.now,order:"test-"+s.now,batch:"simulation",usdMicrosPerAda:"1000000"});
    p.proofs=proofs(r,p.joined,s.now,s.fills);
  }else if(action==="advance"&&s.now<unlock)
    s.now=s.now<split?split+1000:unlock+1000;
  else if(action==="claim" && p&&!p.paid&&s.now>=unlock&&s.now<expiry){
    const due=BigInt(demoView(s).award);
    if(due>0n){
      s.remaining=String(BigInt(s.remaining)-due);s.credited=String(due);p.paid="simulated";
    }
  }
  return s;
}
