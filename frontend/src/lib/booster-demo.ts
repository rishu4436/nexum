import {type SwapFill} from "./alpha";
import {budget, proofs,schedule,view,type Participants,type Rules} from "./booster";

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
export function advance(previous:DemoBoost,action:"join"|"buy"|"advance"|"claim"){
  const s=structuredClone(previous),r=s.rules,{split,end,unlock,expiry}=schedule(r);
  const p=s.members.practice;
  if(action==="join"&&!p&&s.now>=r.start&&s.now<split)
    s.members.practice={address:"Practice wallet",joined:s.now,alpha:r.alpha,proofs:[[],[]]};
  else if(action==="buy"&&p&&s.now<end){
    s.now+=1000;
    s.fills.push({asset:r.asset,from:"tADA",ada:String(r.dollars*1000000),time:s.now,order:"test-"+s.now,batch:"simulation",usdMicrosPerAda:"1000000"});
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
