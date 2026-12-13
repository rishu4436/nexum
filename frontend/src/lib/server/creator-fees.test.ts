import {it,expect,vi} from "vitest";
import {pubKeyAddress,serializeAddressObj} from "@meshsdk/core";
import {mkdtempSync} from "node:fs";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {FEE_TREASURY,type SwapFill} from "../alpha";
import {MIN} from "../swap";
import type {Chain} from "./chain";
import {applyFill,emptyLedger,publicAccount,reconcile,updateLedger} from "./alpha-ledger";
import {creatorFor,feePlan,checkCreatorCapacity} from "./creator-fees";
import {reservePayment} from "./fee-payment";
vi.mock("server-only",()=>({}));
vi.stubEnv("NEXUM_DATA_DIR",mkdtempSync(join(tmpdir(),"nexum-creator-test-")));
const addr=(byte:string,network:0|1=0,stake?:string)=>serializeAddressObj(pubKeyAddress(byte.repeat(28),stake?.repeat(28)),network);
const owner=addr("01"),a=addr("02"),b=addr("03");
const fill=(order:string,fee:number,creator?:string):SwapFill=>({order,creator,batch:"batch",time:1,asset:MIN,from:"token",ada:String(fee*1000)});
const payment={hash:"a".repeat(64),amount:"2000001",end:500,inputs:[],signed:"test",split:{address:a,gross:"2000001",share:"1000000"}};

it("accepts public payment keys only on the same network and excludes self and treasury",()=>{
  expect(creatorFor(a,owner,FEE_TREASURY)).toBe(a);
  expect(creatorFor(addr("01",0,"dd"),owner,FEE_TREASURY)).toBeUndefined();
  expect(creatorFor(FEE_TREASURY,owner,FEE_TREASURY)).toBeUndefined();
  expect(creatorFor(a,FEE_TREASURY,FEE_TREASURY)).toBeUndefined();
  expect(creatorFor(addr("02",1),addr("01",1),addr("03",1))).toBe(addr("02",1));
  for(const invalid of ["addr_test1fake",addr("01",1),a.toUpperCase()])expect(()=>creatorFor(invalid,owner,FEE_TREASURY)).toThrow();
});
it("only credits the registered recipient on a confirmed fill and ignores replay",()=>{
  const state=emptyLedger();
  state.pending.one={hash:"one",creator:a,checked:0,owner,evidence:{},ledgerEnd:1000};
  expect(applyFill(state,fill("unknown",3000000,b))).toBe(false);
  expect(applyFill(state,fill("one",2000001,b))).toBe(true);
  expect(applyFill(state,fill("one",2000001,b))).toBe(false);
  expect(feePlan(state).split).toEqual(payment.split);
});
it("keeps small balances apart, selects the largest eligible group and includes ordinary fees",()=>{
  const state=emptyLedger();
  state.fills={one:fill("one",1900000,a),two:fill("two",1800000,b),plain:fill("plain",200000)};
  expect(feePlan(state).amount).toBe(200000n);
  state.fills.three=fill("three",300000,a);
  state.fills.four=fill("four",300000,b);
  expect(feePlan(state)).toMatchObject({amount:2400000n,split:{address:a,gross:"2200000",share:"1100000"}});
  expect(JSON.stringify(publicAccount(state,1))).not.toContain(a);
  expect(publicAccount(state,1)).toMatchObject({owed:"4500000",payable:"2400000"});
  state.payments.tx="2400000";state.splits={tx:feePlan({...state,payments:{}}).split!};
  expect(feePlan(state)).toMatchObject({amount:2100000n,split:{address:b}});
});
it("bounds outstanding recipients without blocking ordinary swaps",()=>{
  const state=emptyLedger();
  for(const key of [a,b,addr("04"),addr("05")])state.fills[key]=fill(key,1,key);
  expect(()=>checkCreatorCapacity(state,addr("07"))).toThrow();
  checkCreatorCapacity(state,a);checkCreatorCapacity(state);
});
it("rejects stale payments and substituted recipients even when totals match",()=>{
  const state=emptyLedger();state.fills.one=fill("one",2000001,a);
  for(const split of [undefined,{...payment.split,address:b},{...payment.split,share:"1000001"}]){
    expect(()=>reservePayment(state,{...payment,split})).toThrow();
  }
  expect(reservePayment(state,payment)).toBe(true);
  expect(reservePayment(state,payment)).toBe(false);
});
it("settles both legs once after confirmation and preserves fills arriving while pending",async()=>{
  await updateLedger(owner,state=>{
    state.fills.one=fill("one",2000001,a);
    reservePayment(state,payment);
    state.fills.two=fill("two",600000,a);
    return true;
  });
  let confirmations=1;
  const chain={name:"preprod",slot:100,now:1,provider:{get:async(path:string)=>path.startsWith("blocks/")?
    {hash:"block",confirmations}:{hash:payment.hash,valid_contract:true,block:"block",block_time:12345}}} as unknown as Chain;
  expect((await reconcile(chain,owner)).payment?.hash).toBe(payment.hash);
  confirmations=3;
  for(let i=0;i<2;i++){
    const state=await reconcile(chain,owner);
    expect(state.splits?.[payment.hash]).toEqual(payment.split);
    expect(publicAccount(state,1)).toMatchObject({paid:"2000001",owed:"600000",creatorCount:1});
  }
});
