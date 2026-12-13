import {expect,it,vi} from "vitest";
import {mkdtempSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {pubKeyAddress,serializeAddressObj} from "@meshsdk/core";
import {Address,Ed25519PrivateKey,signData} from "@meshsdk/core-cst";
import {DAY_MS,type SwapFill} from "../alpha";
import {MIN} from "../swap";
import {BOOST_FEE,entitlement,proofs,schedule,totals,type Rules,type Participants} from "../booster";
import {challenge,describe,joinCampaign,syncCampaign} from "./booster-tasks";
import {changeCampaign,getCampaign} from "./booster-store";
import {updateLedger} from "./alpha-ledger";
import type {Chain} from "./chain";

import {Crypto} from "@meshsdk/core-cst";
vi.mock("server-only",()=>({}));
await Crypto.ready();
vi.stubEnv("NEXUM_DATA_DIR",mkdtempSync(join(tmpdir(),"nexum-booster-tasks-")));
vi.stubEnv("NEXUM_SWAP_SEAL","13".repeat(32));
const now=Date.now();
const buyer=Ed25519PrivateKey.fromNormalBytes(new Uint8Array(32).fill(8));
const key=buyer.toPublic().hash().hex(),address=serializeAddressObj(pubKeyAddress(key),0);
const r:Rules={network:"preprod",id:"11".repeat(32),nonce:"1",refundSlot:0,signer:"signer",owner:"sponsor",vault:"vault",title:"Example",
  asset:MIN,decimals:6,fee:BOOST_FEE,treasury:"treasury",alpha:1,dollars:2,buys:1,days:7,budgets:["4000","6000"],start:now-60000};
const {split,end,unlock}=schedule(r);
function fill(order:string,time:number,override:Partial<SwapFill>={}):SwapFill{
  return {order,batch:"batch-"+order,time,from:"tADA",ada:"2000000",asset:MIN,usdMicrosPerAda:"1000000",...override};
}
it("rejects false positives and respects edge times, single-fill value, count and dependency",()=>{
  const fills=[fill("old",now-1),fill("boundary",now),fill("wrong",now+1,{asset:"other"}),fill("sell",now+1,{from:"token"}),
    fill("unpriced",now+1,{usdMicrosPerAda:undefined}),fill("below",now+1,{ada:"1999999"}),fill("second",split),fill("late",end)];
  expect(proofs(r,now,unlock,fills)).toEqual([[],[]]);
  fills.push(fill("first",split-1),fill("first",split-1));
  const both=proofs(r,now,unlock,fills);
  expect(both.map(v=>v.map(i=>i.order))).toEqual([["first"],["second"]]);
  expect(proofs({...r,buys:2},now,unlock,fills).map(a=>a.length)).toEqual([1,0]);
  expect(proofs(r,now,split-1,fills)[1]).toHaveLength(0);
  expect(proofs(r,now,unlock,[fill("price",now+10,{usdMicrosPerAda:"999999"})])[0]).toHaveLength(0);
});
it("divides each budget once, keeps remainder, and handles phases with zero qualifiers",()=>{
  const members:Participants={};
  expect(totals(r,members)).toEqual([0,0]);
  for(let n=0;n<3;n++)members[n]={address,joined:now,alpha:2,proofs:proofs(r,now,unlock,[fill("x",now+5)])};
  const counts=totals(r,members);
  expect(counts).toEqual([3,0]);
  expect(entitlement(r,counts,members[1])).toBe(1333n);
  expect(entitlement(r,counts)).toBe(0n);
});
it("binds a signed entry to rules, network, origin, and payment key, then rechecks winning purchases at close",async()=>{
  const origin="http://localhost:3000";
  const times:Record<string,number>={};
  const chain={name:"preprod",now,provider:{get:vi.fn(async(path:string)=>{
    if(path==="blocks/verified")return {hash:"verified",confirmations:6};
    const hash=path.substring(4);
    if(!times[hash])throw Object.assign(new Error("returned"),{status:404});
    return {hash,valid_contract:true,block:"verified",block_time:times[hash]/1000};
  })}} as unknown as Chain;
  const original=await changeCampaign(r,()=>({rules:r,members:{},funding:"fund",remaining:"10000"}));
  const message=challenge(original,chain,address,origin);
  const proof={receipt:message.receipt,...signData(message.message,{key:buyer,address:Address.fromBech32(address)})};
  await expect(joinCampaign(original,chain,"https://other.example",proof)).rejects.toThrow(/fresh/);
  await expect(joinCampaign(original,chain,origin,proof)).rejects.toThrow(/Earn 1/);
  await updateLedger(address,ledger=>{ledger.fills["alpha"]=fill("alpha",now-30000);return true;});
  const enrolled=await joinCampaign(original,chain,origin,proof);
  expect(enrolled.members[key].alpha).toBe(1);
  await expect(joinCampaign(original,chain,origin,proof)).rejects.toThrow(/already joined/);
  const t=Math.ceil(split/1000)*1000;
  const fills=[fill("rolled-back",t-10000),fill("first",t-9000),fill("second",t)];
  times["batch-first"]=t-9000;times["batch-second"]=t;
  await updateLedger(address,state=>{
    for(const f of fills)state.fills[f.order]=f;
    return true;
  });
  chain.now=split+DAY_MS;
  const current=await syncCampaign(enrolled,chain,address);
  expect(current.members[key].proofs[0][0].order).toBe("rolled-back");
  expect(current.finalized).toBeUndefined();
  chain.now=unlock;
  const final=await syncCampaign(current,chain);
  const persisted=await getCampaign("preprod",r.id);
  expect(final.finalized).toBe(unlock);
  expect(final.members[key].proofs[0][0].order).toBe("first");
  expect(describe(persisted,chain,address).award).toBe("10000");
  expect(describe(persisted,chain).mine).toBeUndefined();
  expect(describe(persisted,chain).joined).toBe(1);
});
