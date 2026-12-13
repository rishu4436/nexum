import { describe,it,vi,expect } from "vitest";
import { mkdtempSync } from "node:fs";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {pubKeyAddress,serializeAddressObj,type TxWallet} from "@meshsdk/core";
import {Ed25519PrivateKey,HexBlob,Transaction,TxCBOR,VkeyWitness,vkeyWitnessSetFor} from "@meshsdk/core-cst";
import {MIN} from "../swap";
import {schedule,type Review} from "../booster";
import {decryptReview,encryptReview} from "./swap-recovery";
import {buildBooster,createRules,enabled,lock,observe,proposal,submitBooster} from "./booster-vault";
import {getCampaign,changeCampaign,required} from "./booster-store";
import type {Chain} from "./chain";
vi.mock("server-only",()=>({}));
vi.stubEnv("NEXUM_DATA_DIR",mkdtempSync(join(tmpdir(),"nexum-booster-")));
vi.stubEnv("NEXUM_BOOSTER_SEED","37".repeat(32));
vi.stubEnv("NEXUM_SWAP_SEAL","13".repeat(32));
const address=(key:Ed25519PrivateKey)=>serializeAddressObj(pubKeyAddress(key.toPublic().hash().hex()),0);
const sponsor=Ed25519PrivateKey.fromNormalBytes(new Uint8Array(32).fill(7));
const buyer=Ed25519PrivateKey.fromNormalBytes(new Uint8Array(32).fill(9));
const id=buyer.toPublic().hash().hex();
const owner=address(sponsor),participant=address(buyer);
const start=(Math.ceil(Date.now()/60000)+20)*60000;
const input=proposal.parse({title:"Test rewards",start,asset:MIN,decimals:6,days:7,alpha:0,buys:1,dollars:2,budgets:["40000000","60000000"]});
const wallet=(addr:string):TxWallet=>({getNetworkId:async()=>0,getChangeAddress:async()=>addr,getUtxos:async()=>[{
  input:{txHash:(addr===owner?"ab":"cd").repeat(32),outputIndex:0},
  output:{address:addr,amount:[{unit:"lovelace",quantity:"100000000"},...(addr===owner?[{unit:MIN,quantity:"200000000"}]:[])]}
}]});
function witness(r:Review,key:Ed25519PrivateKey){
  return vkeyWitnessSetFor(r.cbor,[new VkeyWitness(key.toPublic().hex(),key.sign(HexBlob(r.hash)).hex())]);
}
describe("Booster escrow",()=>{
  it("keeps Mainnet publication disabled by default",()=>{
    expect(()=>createRules({name:"mainnet"} as Chain,owner,input)).toThrow(/disabled/);
  });
  it("rejects unsupported precision and prevents exchange seals from authorizing campaigns",async()=>{
    expect(proposal.safeParse({...input,decimals:20}).success).toBe(false);
    expect(proposal.safeParse({...input,decimals:19}).success).toBe(true);
    const fake=encryptReview({type:"booster-v1",kind:"claim",approval:"00".repeat(32)});
    await expect(submitBooster({name:"preprod"} as Chain,fake,"")).rejects.toThrow(/authorization/);
    vi.stubEnv("NEXUM_BOOSTER_SEED","13".repeat(32));
    try{expect(enabled("preprod")).toBe(false);}
    finally{vi.stubEnv("NEXUM_BOOSTER_SEED","37".repeat(32));}
  });
  it.skipIf(process.env.NEXUM_CHECK_POOL!=="1")("builds and verifies funding, claim and independent timeout recovery with synthetic inputs",async()=>{
    process.loadEnvFile(".env.local");
    const real=await (await import("./chain")).getChain();
    expect(real.name).toBe("preprod");
    let confirmed=false;
    const submit=vi.fn(async(_signed:string)=>{throw new Error("timeout");});
    const chain:Chain={...real,provider:new Proxy(real.provider,{get(obj,k){
      if(k==="submitTx")return submit;
      if(k==="get")return async(path:string)=>{
        if(path.startsWith("txs/"))return confirmed?{hash:path.substring(4),block:"block",block_time:Math.floor(chain.now/1000),valid_contract:true}:null;
        if(path==="blocks/block")return {hash:"block",confirmations:4};
        return obj.get(path);
      };
      const v=Reflect.get(obj,k);return typeof v==="function"?v.bind(obj):v;
    }})};
    const r=createRules(chain,owner,input);
    const other=createRules(chain,owner,input);
    const fund=await buildBooster(chain,wallet(owner),owner,"fund",r);
    expect(fund.nativeScript).toEqual(lock(r));
    await expect(submitBooster(chain,fund.receipt,witness(fund,buyer))).rejects.toThrow(/signature/);
    await submitBooster(chain,fund.receipt,witness(fund,sponsor));
    const read=()=>getCampaign("preprod",r.id);
    const pending=await observe(chain,await read(),true);
    expect(pending.funding).toBeUndefined();
    expect(submit.mock.calls[0][0]).toBe(submit.mock.calls[1][0]);
    confirmed=true;
    const active=await observe(chain,pending);
    expect(active.remaining).toBe("100000000");
    const jump=(time:number)=>{chain.slot+=(time-chain.now)/1000;chain.now=time;};
    const {unlock,expiry}=schedule(r);
    jump(unlock+1000);
    const c=await changeCampaign(r,old=>{
      const current=required(old);
      current.members[id]={address:participant,joined:start,alpha:1,proofs:[[{order:"first",batch:"abc",time:start+1000}],[]]};
      current.finalized=chain.now;
      return current;
    });
    const claim=await buildBooster(chain,wallet(participant),participant,"claim",r,c);
    expect(claim.amount).toBe("40000000");
    const invoice=decryptReview(claim.receipt) as Record<string,unknown>;
    const proof=witness(claim,buyer), attempts=submit.mock.calls.length;
    for(const patch of [{rules:other},{amount:"1"},{inputs:[]},{cbor:fund.cbor},{approval:undefined}]){
      await expect(submitBooster(chain,encryptReview({...invoice,...patch}),proof)).rejects.toThrow(/authorization/);
    }
    await expect(buildBooster(chain,wallet(participant),participant,"claim",other,c)).rejects.toThrow(/rules changed/);
    // An authentic review is stale when a different output of the same transaction is recorded.
    await changeCampaign(r,old=>{const state=required(old);state.ref!.index++;return state;});
    await expect(submitBooster(chain,claim.receipt,proof)).rejects.toThrow(/vault changed/);
    await changeCampaign(r,old=>{const state=required(old);state.ref!.index--;return state;});
    expect((await read()).pending).toBeUndefined();
    expect(submit).toHaveBeenCalledTimes(attempts);
    const race=await Promise.allSettled([submitBooster(chain,claim.receipt,proof),submitBooster(chain,claim.receipt,proof)]);
    expect(race.filter(v=>v.status==="fulfilled")).toHaveLength(1);
    expect(submit).toHaveBeenCalledTimes(attempts+1);
    const claimed=await observe(chain,await read());
    const signed=Transaction.fromCbor(TxCBOR(submit.mock.calls.at(-1)![0]));
    expect(signed.witnessSet().vkeys()?.toCore().length).toBe(2);
    expect(signed.witnessSet().nativeScripts()?.toCore().length).toBe(1);
    expect(claimed.remaining).toBe("60000000");
    await expect(submitBooster(chain,claim.receipt,witness(claim,buyer))).rejects.toThrow();
    await expect(buildBooster(chain,wallet(owner),owner,"recover",r,claimed)).rejects.toThrow();
    jump(expiry+1000);
    vi.stubEnv("NEXUM_BOOSTER_SEED",undefined);
    try{
      const recovery=await buildBooster(chain,wallet(owner),owner,"recover",r,claimed);
      await submitBooster(chain,recovery.receipt,witness(recovery,sponsor));
      expect((await observe(chain,await read())).remaining).toBe("0");
    }finally{vi.stubEnv("NEXUM_BOOSTER_SEED","37".repeat(32));}
  },90000);
});
