import { describe,expect,it,vi } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pubKeyAddress,serializeAddressObj } from "@meshsdk/core";
import type { Chain } from "./chain";
import { bech32 } from "@scure/base";
import { adaSide, DAY_MS, feeFor, FEE_TREASURY, pointsFor, summarizePoints, type SwapFill } from "../alpha";
import { MIN } from "../swap";
import { bindInviter, referralCode, updateInviter, rewardsAccount, applyFill, balanceOf, emptyLedger, publicAccount, reconcile, updateLedger } from "./alpha-ledger";
import { reservePayment } from "./fee-payment";
vi.mock("server-only",()=>({}));
vi.stubEnv("NEXUM_DATA_DIR",mkdtempSync(join(tmpdir(),"nexum-alpha-")));
const day=20*DAY_MS;
function fill(order:string,ada:string,time=day,from:SwapFill["from"]="tADA"):SwapFill {
  return {order,batch:"batch",asset:MIN,ada,time,from,usdMicrosPerAda:"1000000"};
}
describe("platform fees and points",()=>{
  it("uses actual ADA proceeds for sells and integer lovelace in both directions",()=>{
    expect(feeFor(adaSide("tADA","100000000","945"))).toBe(100000n);
    expect(feeFor(adaSide("token","99999999","9876543"))).toBe(9876n);
    expect(feeFor(999n)).toBe(0n);
    expect(bech32.fromWords(bech32.decode(FEE_TREASURY,130).words)[0]&15).toBe(0);
  });
  it("aggregates gross USD buys, awards uncapped doublings and expires at UTC midnight",()=>{
    expect([0n,1999999n,2000000n,4000000n,8000000n,32_000000n,128_000000n,2048_000000n,1_000000n*2n**90n].map(pointsFor)).toEqual([0,0,1,2,3,5,7,11,90]);
    const one=fill("a","3500000");
    const series=[one,one,{...fill("b","9000000"),asset:"another-market",usdMicrosPerAda:"500000"},fill("sell","4000000",day,"token"),
      fill("edge","2000000",day-14*DAY_MS),fill("expired","10000000",day-15*DAY_MS),
      {...fill("unpriced","50000000"),usdMicrosPerAda:undefined},fill("future","100000000",day+1)];
    const totals=summarizePoints(series,day);
    expect(totals.today).toMatchObject({buys:3,volume:"8000000",points:3,unpriced:1});
    expect(totals.total).toBe(4);expect(totals.expiring).toBe(1);
    expect(totals.next).toBe("16000000");
    expect(summarizePoints([fill("sell","4000000",day,"token")],day).total).toBe(0);
  });
  it("awards one lifetime referral credit, independent of either wallet’s Alpha balance",async()=>{
    const address=(key:string)=>serializeAddressObj(pubKeyAddress(key.repeat(28)),0);
    const buyer=address("ab"), inviter=address("da"), code=referralCode(inviter);
    const state=emptyLedger();
    bindInviter(state,referralCode(buyer),referralCode(buyer)); expect(state.inviter).toBeUndefined();
    bindInviter(state,referralCode(buyer),code);
    bindInviter(state,referralCode(buyer),"aa".repeat(28)); expect(state.inviter).toBe(code);
    state.fills.sell=fill("sell","10000000",day,"token");
    await updateInviter(buyer,state);
    expect((await updateLedger(inviter,()=>false)).referrals).toBeUndefined();
    state.fills.buy=fill("buy","64000000");
    await Promise.all([updateInviter(buyer,state),updateInviter(buyer,state)]);
    const reward=publicAccount(await updateLedger(inviter,()=>false),day+30*DAY_MS);
    expect(reward.referrals).toEqual({qualified:1,pending:0,points:1});
    expect(reward.points.total).toBe(0);
    expect(publicAccount(state,day).points.total).toBe(6);
    delete state.inviter;
    bindInviter(state,referralCode(buyer),code); expect(state.inviter).toBeUndefined();
  });
  it("recovers a pending inviter credit and retries missing execution-hour prices on legacy fills",async()=>{
    const buyer=serializeAddressObj(pubKeyAddress("bc".repeat(28)),0);
    const inviter=serializeAddressObj(pubKeyAddress("ea".repeat(28)),0);
    const code=referralCode(inviter);
    const chain={now:day,name:"preprod"} as Chain;
    await updateLedger(buyer,state=>{
      state.inviter=code;state.fills.buy={...fill("buy","16000000"),usdMicrosPerAda:undefined};return true;
    });
    await updateLedger(inviter,state=>{state.referrals={[referralCode(buyer)]:{checked:0}};return true;});
    expect((await rewardsAccount(chain,inviter)).referrals.points).toBe(1);
    const fetcher=vi.spyOn(globalThis,"fetch");
    try{
      fetcher.mockResolvedValueOnce(new Response("unavailable",{status:503}));
      expect((await rewardsAccount(chain,buyer)).points.unpriced).toBe(1);
      const hour=day/1000-3600;
      fetcher.mockResolvedValueOnce(Response.json([[hour+3600,0,0,0,7],[hour,0,0,0,0.5]]));
      const recovered=await rewardsAccount({...chain,now:day+31000},buyer);
      expect(recovered.points.today).toMatchObject({volume:"8000000",points:3,unpriced:0});
      expect((await rewardsAccount(chain,buyer)).points.total).toBe(3);
      expect(fetcher).toHaveBeenCalledTimes(2);
    } finally {fetcher.mockRestore();}
  });
  it("accrues only registered orders once, reserves one exact invoice and preserves a concurrent fill",()=>{
    const ledger=emptyLedger();
    const trade=fill("first","2100000000");
    expect(applyFill(ledger,trade)).toBe(false);
    ledger.pending.first={checked:0,hash:"first",owner:FEE_TREASURY,evidence:{},ledgerEnd:1000};
    expect(applyFill(ledger,trade)).toBe(true);
    expect(applyFill(ledger,trade)).toBe(false);
    const payment={hash:"tx1",signed:"signed",end:250,inputs:[],amount:"2100000"};
    expect(reservePayment(ledger,payment)).toBe(true);
    expect(reservePayment(ledger,payment)).toBe(false);
    expect(()=>reservePayment(ledger,{...payment,hash:"another"})).toThrow();
    ledger.fills.later=fill("later","200000000");
    ledger.payments.tx1=payment.amount;delete ledger.payment;
    expect(balanceOf(ledger)).toEqual({paid:2100000n,owed:200000n});
    expect(reservePayment(ledger,payment)).toBe(false);
    expect(publicAccount(ledger,day).paid).toBe("2100000");
  });
  it("retains concurrent writes for the same payment credential",async()=>{
    await Promise.all(["a","b","c"].map(hash=>updateLedger(FEE_TREASURY,s=>{s.closed[hash]=true;return true;})));
    const ledger=await updateLedger(FEE_TREASURY,()=>false);
    expect(Object.keys(ledger.closed).sort()).toEqual(["a","b","c"]);
  });
});

it("keeps an ambiguous payment reserved until indexed chain evidence and credits exactly once",async()=>{
  const address=serializeAddressObj(pubKeyAddress("cd".repeat(28)),0);
  const payment={hash:"a".repeat(64),amount:"2000000",end:100,inputs:[{hash:"b".repeat(64),index:0}],signed:"sealed-test"};
  await updateLedger(address,state=>{state.fills.buy=fill("buy","2000000000");return reservePayment(state,payment);});
  const get=vi.fn(async(path:string):Promise<any>=>{
    if(path.endsWith("/utxos")) return {hash:payment.inputs[0].hash,outputs:[{output_index:0,consumed_by_tx:null,address}]};
    throw Object.assign(new Error("delayed index"),{status:404});
  });
  const fetchAddressUTxOs=vi.fn().mockResolvedValue([]);
  const chain={name:"preprod",slot:800,now:day,provider:{get,fetchAddressUTxOs}} as unknown as Chain;
  expect((await reconcile(chain,address)).payment?.hash).toBe(payment.hash);
  let confirmations=1;
  get.mockImplementation(async path=>path.startsWith("blocks/")?{hash:"block",confirmations}:{hash:payment.hash,valid_contract:true,block:"block",block_time:12345});
  expect((await reconcile(chain,address)).payment?.hash).toBe(payment.hash);
  confirmations=3;
  expect(balanceOf(await reconcile(chain,address))).toEqual({paid:2000000n,owed:0n});
  expect(balanceOf(await reconcile(chain,address))).toEqual({paid:2000000n,owed:0n});
});
