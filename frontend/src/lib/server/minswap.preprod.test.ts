import { deserializeAddress } from "@meshsdk/core";
import { Transaction, TxCBOR } from "@meshsdk/core-cst";
import { expect, it, vi } from "vitest";
import { deserializeDatum, pubKeyAddress, serializeAddressObj, TxBuilder, type TxWallet } from "@meshsdk/core";
import { getChain } from "./chain";
import { buildSwap, execution, readPool } from "./minswap";
import { tradeCandidate } from "./markets";
import { buildPayment } from "./fee-payment";
import { FEE_TREASURY } from "../alpha";
import { calculate, MIN } from "../swap";

vi.mock("server-only", () => ({}));

// No signing or submission. Uses public history and synthetic inputs only to inspect unsigned bytes.
it.skipIf(process.env.NEXUM_CHECK_POOL !== "1")("checks Demeter liquidity, both unsigned directions and a historical payout", async () => {
  process.loadEnvFile(".env.local");
  const chain = await getChain();
  expect(chain.name).toBe("preprod");
  const pool = await readPool(chain);
  console.log("Verified pool", pool);
  const owner = serializeAddressObj(pubKeyAddress("aa".repeat(28), "bb".repeat(28)), 0);
  const wallet: TxWallet = { getChangeAddress: async () => owner, getNetworkId: async () => 0, getUtxos: async () => [{
    input: { txHash: "cc".repeat(32), outputIndex: 1 }, output: { address: owner,
      amount: [{unit: "lovelace", quantity: "100000000"}, {unit: MIN, quantity: "100000000"}] },
  }] };
  for (const from of ["tADA", "token"] as const) {
    const quote = calculate(pool, from, 10000000n, 50)!;
    const { built, selection } = await buildSwap(chain, wallet, owner, {
      from, amount: "10000000", slippage: 50, asset: MIN, minimum: quote.minimum, pool: pool.ref,
    });
    const decoded = await new TxBuilder({ network: chain.network, provider: chain.provider }).fromCbor(built.tx, { knownUtxos: built.inputs });
    const order = decoded.outputs.find(o => o.address === selection.address)!;
    expect(order.value.lovelace).toBe(from === "tADA" ? 14000000n : 4000000n);
    expect(order.value[MIN] ?? 0n).toBe(from === "tADA" ? 0n : 10000000n);
    if (order.datum?.type !== "inline") throw new Error("Missing order");
    const datum = deserializeDatum<{fields: {fields: {int?: bigint; constructor?: bigint}[]}[]}>(order.datum.data.content);
    expect(datum.fields[6].fields[0].constructor).toBe(from === "tADA" ? 1n : 0n);
    expect(datum.fields[6].fields[2].int).toBe(BigInt(quote.minimum));
    console.log("Unsigned review", from, String(decoded.fee), quote.minimum);
  }
  // The minimum linked balance must fund two exact, standalone ADA outputs.
  const recipient=serializeAddressObj(pubKeyAddress("cc".repeat(28),"dd".repeat(28)),0);
  const linked=await buildPayment(chain,{wallet,key:"aa".repeat(28)},owner,2_000_001n,
    {address:recipient,gross:"2000001",share:"1000000"});
  const legs=Transaction.fromCbor(TxCBOR(linked.cbor)).body().outputs().map(o=>o.toCore());
  expect(legs.find(o=>o.address===recipient)?.value.coins).toBe(1_000_000n);
  expect(legs.find(o=>o.address===FEE_TREASURY)?.value.coins).toBe(1_000_001n);
  expect(legs.every(o=>[recipient,FEE_TREASURY,owner].includes(o.address))).toBe(true);
  const feeReview=await buildPayment(chain,{wallet,key:"aa".repeat(28)},owner,2_000_123n);
  const outputs=Transaction.fromCbor(TxCBOR(feeReview.cbor)).body().outputs().map(output=>output.toCore());
  expect(outputs.find(output=>output.address===FEE_TREASURY)?.value.coins).toBe(2_000_123n);
  expect(feeReview.amount).toBe("2000123");
  const treasuryWallet:TxWallet={...wallet,getChangeAddress:async()=>FEE_TREASURY,getUtxos:async()=>[{
    input:{txHash:"dd".repeat(32),outputIndex:0},output:{address:FEE_TREASURY,amount:[{unit:"lovelace",quantity:"25000000"}]}
  }]};
  const selfPayment=await buildPayment(chain,{wallet:treasuryWallet,key:deserializeAddress(FEE_TREASURY).pubKeyHash},FEE_TREASURY,2000123n);
  const selfOutputs=Transaction.fromCbor(TxCBOR(selfPayment.cbor)).body().outputs().map(o=>o.toCore());
  expect(selfOutputs.filter(o=>o.address===FEE_TREASURY)).toHaveLength(2);
  expect(selfOutputs.some(o=>o.value.coins===2000123n)).toBe(true);
  const fill = await execution(chain, "a2f378982534e54b1249d4fc42034f77ed2a2cb29a0be30573700449c5cd73f2", 3,
    "addr_test1xz7n46v3kk40ejh7tjnswk9ax65m97rj74lk6wsllg8twam60fa857n60fa857n60fa857n60fa857n60fa857n60faqgmrem2",
    { feeVersion:1, asset: MIN, from: "token", amount: "50000000", minimum: "571978", expected: "586645", pool: "", expiry: 0, slippage: 0 });
  const fillTx=await chain.provider.get("txs/"+fill.tx);
  const block=await chain.provider.get("blocks/"+fillTx.block);
  const batch=await chain.provider.get("txs/"+fill.tx+"/utxos");
  const candidate=tradeCandidate(batch,MIN,fillTx.block_time*1000);
  expect(candidate?.point.volume).toBe(0.586645);
  expect(candidate?.point.price).toBeCloseTo(0.586645/50,10);
  expect(tradeCandidate({...batch,inputs:batch.inputs.filter((i:{tx_hash:string})=>i.tx_hash!==candidate!.hash)},MIN,1)).toBeUndefined();
  expect(block.hash).toBe(fillTx.block);
  expect(block.confirmations).toBeGreaterThanOrEqual(3);
  expect(fillTx.block_time).toBeGreaterThan(0);
  expect(fill).toEqual({ state: "filled", received: "586645", tx: "480677f408006bb6a42be4d3f5c8b351791f47b3ad1c38ffe6b65311366a8ef0" });
}, 90000);
