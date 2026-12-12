import { describe,expect,it,vi } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pubKeyAddress,serializeAddressObj } from "@meshsdk/core";
import type { Chain } from "./chain";
import { bech32 } from "@scure/base";
import { adaSide, DAY_MS, feeFor, FEE_TREASURY, pointsFor, summarizePoints, type SwapFill } from "../alpha";
import { MIN } from "../swap";
import { applyFill, balanceOf, emptyLedger, publicAccount, reconcile, updateLedger } from "./alpha-ledger";
import { reservePayment } from "./fee-payment";
vi.mock("server-only",()=>({}));
vi.stubEnv("NEXUM_DATA_DIR",mkdtempSync(join(tmpdir(),"nexum-alpha-")));
const day=20*DAY_MS;
function fill(order:string,ada:string,time=day,from:SwapFill["from"]="tADA"):SwapFill {
  return {order,batch:"batch",asset:MIN,ada,time,from};
}
describe("platform fees and points",()=>{
  it("uses actual ADA proceeds for sells and integer lovelace in both directions",()=>{
    expect(feeFor(adaSide("tADA","100000000","945"))).toBe(100000n);
    expect(feeFor(adaSide("token","99999999","9876543"))).toBe(9876n);
    expect(feeFor(999n)).toBe(0n);
    expect(bech32.fromWords(bech32.decode(FEE_TREASURY,130).words)[0]&15).toBe(0);
  });
  it("caps daily tiers, nets same-day sells, isolates assets and expires at UTC midnight",()=>{
    expect([0n,1999999n,2000000n,4000000n,2n**90n].map(pointsFor)).toEqual([0,0,1,2,10]);
    const one=fill("a","3500000");
    const series=[one,one,fill("b","4500000"),fill("sell","4000000",day,"token"),
      fill("edge","2000000",day-14*DAY_MS),fill("expired","10000000",day-15*DAY_MS),
      {...fill("other","50000000"),asset:"fake"},fill("future","100000000",day+1)];
    const totals=summarizePoints(series,day);
    expect(totals.today).toMatchObject({buys:2,volume:"4000000",points:2});
    expect(totals.total).toBe(3);expect(totals.expiring).toBe(1);
    expect(totals.next).toBe("8000000");
    expect(summarizePoints([fill("sell","4000000",day,"token")],day).total).toBe(0);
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
