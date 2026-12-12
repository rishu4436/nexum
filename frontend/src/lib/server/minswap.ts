import "server-only";
import { Transaction, TxCBOR } from "@meshsdk/core-cst";
import { createHash } from "node:crypto";
import { builtinByteString as bytes, conStr, conStr0 as c, deserializeAddress, deserializeDatum, integer,
  guard, list, metadata, output, pubKeyAddress, scriptAddress, serializeAddressObj, TxBuilder, validity, type TxWallet } from "@meshsdk/core";
import { BATCH_FEE, calculate, DEPOSIT, MIN, unitPattern, type Execution, type Pool, type Swap, type SwapReview } from "../swap";
import type { Chain } from "./chain";
import { HttpError } from "./http";

// Minswap SDK 0.5.0 DexV2Constant.CONFIG[NetworkId.TESTNET] and the ADA/MIN pool LP unit.
export const POOL = "addr_test1zrtt4xm4p84vse3g3l6swtf2rqs943t0w39ustwdszxt3l5rajt8r8wqtygrfduwgukk73m5gcnplmztc5tl5ngy0upqhns793";
const POLICY = "d6aae2059baee188f74917493cf7637e679cd219bdfbbf4dcbeb1d0b";
export const AUTH = POLICY + "4d5350";
const sha3 = (hex: string) => createHash("sha3-256").update(hex, "hex").digest("hex");
export const lpUnit = (asset: string) => POLICY + sha3(sha3("") + sha3(asset));
export const ORDER = "da9525463841173ad1230b1d5a1b5d0a3116bbdeb4412327148a1b7a";
export type Output = { address: string; tx_hash?: string; output_index: number; reference?: boolean; collateral?: boolean;
  amount: { unit: string; quantity: string }[]; inline_datum?: string; consumed_by_tx?: string | null };
type Tx = { hash: string; inputs: Output[]; outputs: Output[] };
const balance = (o: Output, unit: string) => BigInt(o.amount.find(a => a.unit === unit)?.quantity ?? "0");
const authentic = (unit: string) => (o: Output) => o.address === POOL && balance(o, unit) > 0n && balance(o, AUTH) === 1n && balance(o, lpUnit(unit)) > 0n;
type Data = { constructor: bigint; fields: Data[]; int: bigint; bytes: string };

export function decodePool(o: Output, observedAt: number, unit = MIN): Pool {
  if (!authentic(unit)(o) || !o.inline_datum) throw new Error("Invalid pool");
  const datum = deserializeDatum<Data>(o.inline_datum);
  const f = datum.fields;
  const asset = (a: Data) => a.fields[0].bytes + a.fields[1].bytes;
  if (datum.constructor !== 0n || f.length !== 10 || asset(f[1]) !== "" || asset(f[2]) !== unit ||
    f[9].constructor !== 0n || !(f[3].int > 0n && f[4].int > 0n && f[5].int > 0n) ||
    f[4].int + 4500000n > balance(o, "lovelace") || f[5].int > balance(o, unit) ||
    ![f[6], f[7]].every(x => x.int >= 0n && x.int < 10000n)) throw new Error("Unsupported pool datum");
  return { asset: unit, ref: o.tx_hash + "#" + o.output_index, ada: String(f[4].int), min: String(f[5].int),
    feeA: Number(f[6].int), feeB: Number(f[7].int), observedAt };
}

export async function readPool(chain: Chain, unit = MIN): Promise<Pool> {
  if (chain.name !== "preprod") throw new HttpError(409, "Swaps require Cardano Preprod.");
  if (!unitPattern.test(unit) || unit.startsWith(POLICY)) throw new HttpError(400, "Use a native token policy ID and hex asset name.");
  try {
    const rows: Output[] = await chain.provider.get("addresses/" + POOL + "/utxos/" + lpUnit(unit) + "?count=100");
    if(!rows.length) throw new HttpError(404,"Waiting for a verified Preprod pool and its first trade.");
    const pools = rows.filter(authentic(unit));
    if (rows.length >= 100 || pools.length !== 1 || !pools[0].tx_hash) throw new Error("Ambiguous liquidity");
    return decodePool(pools[0], chain.now, unit);
  } catch (error) { if(error instanceof HttpError) throw error; throw new HttpError(503, "No verified direct pool available. Check the asset ID or refresh after indexing."); }
}

export function orderParts(owner: string, swap: SwapReview) {
  const { pubKeyHash, stakeCredentialHash, stakeScriptCredentialHash } = deserializeAddress(owner);
  const stake = stakeScriptCredentialHash || stakeCredentialHash;
  const receiver = pubKeyAddress(pubKeyHash, stake, Boolean(stakeScriptCredentialHash));
  if (!pubKeyHash || serializeAddressObj(receiver, 0) !== owner) throw new HttpError(400, "Use a Preprod payment key address.");
  const address = serializeAddressObj(scriptAddress(ORDER, stake, Boolean(stakeScriptCredentialHash)), 0);
  const ada = swap.from === "tADA", amount = BigInt(swap.amount);
  const lovelace = DEPOSIT + BATCH_FEE + (ada ? amount : 0n);
  const value: Record<string, bigint> = ada ? { lovelace } : { lovelace, [swap.asset]: amount };
  // OrderV2.Datum, signature authorization, exact input, kill on failed minimum.
  const datum = c([c([bytes(pubKeyHash)]), receiver, c([]), receiver, c([]), c([bytes(POLICY), bytes(lpUnit(swap.asset).slice(56))]),
    c([conStr(ada ? 1 : 0, []), c([integer(amount)]), integer(BigInt(swap.minimum)), conStr(1, [])]),
    integer(BATCH_FEE), c([list([integer(BigInt(swap.expiry)), integer(500000n)])])]);
  const selection = { address, datum: true, lovelace: String(lovelace), unit: ada ? undefined : swap.asset };
  const parts = [guard.pubKey({address:owner}), output({ address, value, datum: { type: "inline", data: { type: "JSON", content: datum } } }),
    metadata({ metadataLabel: 674, value: { msg: ["SDK Minswap: Swap Exact In Order","NEXUM v1: 0.1% of ADA on fill; settle separately"] } })];
  return { parts, selection };
}

export async function buildSwap(chain: Chain, wallet: TxWallet, owner: string, swap?: Swap) {
  const pool = await readPool(chain, swap?.asset);
  const quote = swap && calculate(pool, swap.from, BigInt(swap.amount), swap.slippage);
  if (!swap || !quote || swap.pool !== pool.ref || swap.minimum !== quote.minimum)
    throw new HttpError(409, "The pool or price changed. Refresh the quote and review the new minimum.");
  const review: SwapReview = { ...swap, feeVersion: 1, expected: quote.expected, expiry: Date.now() + 1200000 };
  const { parts, selection } = orderParts(owner, review);
  const builder = new TxBuilder({ network: chain.network, provider: chain.provider });
  const built = await builder.build([...parts, validity({ until: Date.now() + 240000 })], { payer: wallet })
    .catch(() => { throw new HttpError(409, "Cannot fund the swap. Check the input asset, 4 tADA for fee and deposit, and enough tADA for network fees and change."); });
  return { built, selection, review };
}

export function classifySpend(batch: Tx, hash: string, index: number, owner: string, swap: SwapReview): Execution {
  const unknown: Execution = { state: "unverified", tx: batch.hash };
  const inputs = batch.inputs.filter(i => !i.reference && !i.collateral);
  const order = inputs.find(i => i.tx_hash === hash && i.output_index === index);
  if (!order || deserializeAddress(order.address).scriptHash !== ORDER) return unknown;
  const payouts = batch.outputs.filter(o => o.address === owner && !o.collateral);
  if (payouts.length !== 1 || inputs.some(i => i.address === owner)) return unknown;
  // Avoid assigning a shared receiver's payout to the wrong order in a batch.
  const key = deserializeAddress(owner).pubKeyHash;
  if (inputs.some(i => i !== order && deserializeAddress(i.address).scriptHash === ORDER &&
    (!i.inline_datum || i.inline_datum.includes(key)))) return unknown;
  const ada = swap.from === "tADA", paid = payouts[0];
  const change = balance(paid, "lovelace") - DEPOSIT;
  const received = ada ? balance(paid, swap.asset) : change;
  if ((ada || balance(paid, swap.asset) === 0n) && change >= 0n && received >= BigInt(swap.minimum) &&
    inputs.filter(authentic(swap.asset)).length === 1 && batch.outputs.filter(authentic(swap.asset)).length === 1) {
    return { state: "filled", tx: batch.hash, received: String(received) };
  }
  if (ada ? change >= BigInt(swap.amount) : balance(paid, swap.asset) >= BigInt(swap.amount))
    return { state: "returned", tx: batch.hash };
  return unknown;
}

export function usedApplyOrder(cbor:string, batchHash:string, orderHash:string, outputIndex:number) {
  const transaction=Transaction.fromCbor(TxCBOR(cbor));
  if(!transaction.isValid() || transaction.getId()!==batchHash) return false;
  const inputs=transaction.body().inputs().toCore().sort((a,b)=>a.txId.localeCompare(b.txId)||a.index-b.index);
  const index=inputs.findIndex(input=>input.txId===orderHash && input.index===outputIndex);
  const spend=transaction.witnessSet().redeemers()?.values().find(item=>item.tag()===0 && Number(item.index())===index);
  return index>=0 && spend?.data().asConstrPlutusData()?.getAlternative()===0n;
}

export async function execution(chain: Chain, hash: string, index: number, owner: string, swap: SwapReview): Promise<Execution> {
  try {
    const placed: Tx = await chain.provider.get("txs/" + hash + "/utxos");
    const tx = placed.outputs.find(o => o.output_index === index)?.consumed_by_tx;
    if (tx === null) return { state: "waiting" };
    if (!tx || !/^[a-f0-9]{64}$/.test(tx)) return { state: "unverified" };
    const detail = await chain.provider.get("txs/" + tx);
    if (detail.hash !== tx || detail.valid_contract !== true) return { state: "unverified" };
    const batch: Tx = await chain.provider.get("txs/" + tx + "/utxos");
    if (batch.hash === tx) {
      const outcome=classifySpend(batch,hash,index,owner,swap);
      if(outcome.state==="filled" && swap.feeVersion===1) {
        const raw=await chain.provider.get("txs/"+tx+"/cbor");
        if(!usedApplyOrder(typeof raw==="string"?raw:raw.cbor,tx,hash,index)) return {state:"unverified",tx};
      }
      return outcome;
    }
  } catch { /* A delayed index cannot prove failure or execution. */ }
  return { state: "unverified" };
}
