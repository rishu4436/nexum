import { describe, expect, it, vi } from "vitest";
import { pubKeyAddress, serializeAddressObj } from "@meshsdk/core";
import { calculate, displayUnits, MIN, type SwapReview } from "../swap";
import type { Chain } from "./chain";
import { AUTH, buildSwap, classifySpend, decodePool, execution, lpUnit, orderParts, POOL, readPool } from "./minswap";

vi.mock("server-only", () => ({}));
const asset = (unit: string, quantity: string) => ({ unit, quantity });
const hash = "480677f408006bb6a42be4d3f5c8b351791f47b3ad1c38ffe6b65311366a8ef0";
const row = { address: POOL, tx_hash: hash, output_index: 1,
  inline_datum: "d8799fd8799fd87a9f581cfb39ea6bb975ea6de4a2c51572234dc584c89beccc09a49934389e51ffffd8799f4040ffd8799f581ce16c2dc8ae937e8d3790c7fd7168d7b994621ba14ca11415f39fed72434d494eff1b000001c9ea2d6baf1b0000005e00d5868d1b00001f33e69a857b1864181ed8799f190d05ffd87980ff",
  amount: [asset("lovelace","403746589734"), asset(AUTH,"1"), asset(lpUnit(MIN),"9223370070125876314"), asset(MIN,"34307774226835")] };
const owner = serializeAddressObj(pubKeyAddress("ab".repeat(28)), 0);
const swap: SwapReview = { from: "tADA", asset: MIN, pool: hash + "#1", amount: "5000000", slippage: 50,
  expected: "420619720", minimum: "418516622", expiry: 1800000000000 };
const chain = (get: ReturnType<typeof vi.fn>) => ({name:"preprod", now: 1, provider:{get}} as unknown as Chain);
describe("Minswap V2 Preprod", () => {
  it("matches the SDK LP unit and respects directional fees and slippage rounding", () => {
    expect(lpUnit(MIN).slice(56)).toBe("6c3ea488e6ff940bb6fb1b18fd605b5931d9fefde6440117015ba484cf321200");
    const pool = decodePool(row, 1);
    expect(calculate(pool, "tADA", 5000000n, 50)).toMatchObject({expected: swap.expected, minimum: swap.minimum, fee:100});
    expect(calculate(pool, "token", 50000000n, 50)).toMatchObject({expected:"586644", minimum:"583711", fee:30});
    expect(calculate(pool, "token", 0n, 50)).toBeNull();
    expect(calculate(pool, "token", 10000n, 9999)).toBeNull();
    expect(displayUnits(5000000n)).toBe("5");
    expect(displayUnits(5000000n, "ab".repeat(28))).toBe("5,000,000");
  });
  it("rejects missing authentication, unsupported assets, unbacked reserves and duplicate pools", async () => {
    expect(() => decodePool({...row, amount:row.amount.filter(x=>x.unit!==AUTH)},1)).toThrow();
    expect(() => decodePool({...row, amount:[asset("lovelace","1"),...row.amount.slice(1)]},1)).toThrow();
    expect(() => decodePool(row,1,"ee".repeat(28))).toThrow();
    await expect(readPool(chain(vi.fn().mockResolvedValue([row,row])))).rejects.toThrow(/verified/);
    await expect(readPool({...chain(vi.fn()),name:"yaci"})).rejects.toThrow(/Preprod/);
  });
  it("ignores a second pool holding LP tokens and refuses changed minimums before building", async () => {
    const mock = chain(vi.fn().mockResolvedValue([row,{...row,amount:row.amount.slice(0,3)}]));
    expect((await readPool(mock)).ref).toBe(swap.pool);
    await expect(buildSwap(mock, {} as never, owner, {...swap,minimum:"1"})).rejects.toThrow(/changed/);
    await expect(buildSwap(mock, {} as never, owner, {...swap,pool:hash+"#2"})).rejects.toThrow(/changed/);
  });
  it("requires the exact consumed order, pool transition and unambiguous minimum payout", () => {
    const { selection } = orderParts(owner, swap);
    expect(selection.address).toBe("addr_test1wrdf2f2x8pq3wwk3yv936ksmt59rz94mm66yzge8zj9pk7s0kjph3");
    const order = { address: selection.address, amount:[asset("lovelace","9000000")],tx_hash:hash,output_index:0 };
    const paid = { address:owner, output_index:0, amount:[asset("lovelace","2000000"),asset(MIN,swap.minimum)] };
    const batch = { hash:"ef".repeat(32), inputs:[order,row], outputs:[paid,row] };
    expect(classifySpend(batch,hash,0,owner,swap).state).toBe("filled");
    expect(classifySpend(batch,hash,2,owner,swap).state).toBe("unverified");
    expect(classifySpend({...batch,outputs:[paid]},hash,0,owner,swap).state).toBe("unverified");
    expect(classifySpend({...batch,outputs:[paid,row,paid]},hash,0,owner,swap).state).toBe("unverified");
    expect(classifySpend(batch,hash,0,owner,{...swap,minimum:"418516623"}).state).toBe("unverified");
    expect(classifySpend({...batch,outputs:[{...paid,amount:order.amount}]},hash,0,owner,swap).state).toBe("returned");
  });
  it("allows a delayed spend index without inventing a failure or fill", async () => {
    const get = vi.fn().mockRejectedValueOnce({status:404}).mockResolvedValueOnce({outputs:[{output_index:0,consumed_by_tx:null}]});
    expect((await execution(chain(get),hash,0,owner,swap)).state).toBe("unverified");
    expect((await execution(chain(get),hash,0,owner,swap)).state).toBe("waiting");
  });
});
