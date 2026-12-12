import "server-only";
import { deserializeAddress, deserializeDatum } from "@meshsdk/core";
import { scale, type Point } from "../markets";
import { MIN, unitPattern, type Pool } from "../swap";
import { AUTH, ORDER, POOL, decodePool, usedApplyOrder, lpUnit, type Output } from "./minswap";
import type { Chain } from "./chain";
import { HttpError } from "./http";

type Row = { tx_hash: string; block_time: number };
const cache = new Map<string, { until:number; result:Promise<unknown> }>();
function cached<T>(key:string, duration:number, read:()=>Promise<T>):Promise<T> {
  const old = cache.get(key);
  if (old && old.until > Date.now()) return old.result as Promise<T>;
  if (cache.size >= 64) cache.delete(cache.keys().next().value!);
  const result = read().catch(error => { cache.delete(key); throw error; });
  cache.set(key,{result,until:Date.now()+duration});
  return result;
}
export function marketPools(chain: Chain) {
  return cached("active",30000,async () => {
    const outputs:Output[] = await chain.provider.get("addresses/" + POOL + "/utxos/" + AUTH + "?count=100&order=desc");
    const found = new Map<string,Pool>();
    for (const row of outputs) {
      if (!row.inline_datum) continue;
      try {
        const f = deserializeDatum<{fields:{fields:{bytes:string}[]}[]}>(row.inline_datum).fields[2].fields;
        const asset = f[0].bytes + f[1].bytes;
        if (!unitPattern.test(asset) || asset.startsWith(AUTH.slice(0,56))) continue;
        const pool = decodePool(row,chain.now,asset);
        if (!found.has(asset)) found.set(asset,pool);
      } catch { /* Skip unsupported pairs, unbacked reserves and dynamic fees. */ }
    }
    return [...found.values()].sort((a,b)=>Number(b.ada)-Number(a.ada)).slice(0,30);
  });
}
type Batch = {hash:string; inputs:Output[]; outputs:Output[]};
type Node = {constructor:bigint;fields:Node[];bytes:string;int:bigint};

export function tradeCandidate(batch:Batch, unit:string, time:number) {
  const spent=batch.inputs.filter(i=>!i.reference&&!i.collateral);
  const orders=spent.filter(i=>deserializeAddress(i.address).scriptHash===ORDER);
  if(orders.length!==1 || !orders[0].inline_datum || !orders[0].tx_hash) return;
  const before=spent.filter(o=>o.address===POOL);
  const after=batch.outputs.filter(o=>!o.collateral && o.address===POOL);
  if(before.length!==1 || after.length!==1) return;
  try {
    decodePool(before[0],time,unit);
    decodePool(after[0],time,unit);
    const datum=deserializeDatum<Node>(orders[0].inline_datum).fields;
    const [policy,name]=datum[5].fields;
    const step=datum[6];
    if(policy.bytes+name.bytes!==lpUnit(unit) || step.constructor!==0n || step.fields[1].constructor!==0n) return;
    const bought=step.fields[0].constructor===1n;
    if(!bought && step.fields[0].constructor!==0n) return;
    const delta=(asset:string)=>BigInt(after[0].amount.find(a=>a.unit===asset)!.quantity)-BigInt(before[0].amount.find(a=>a.unit===asset)!.quantity);
    const ada=delta("lovelace")*(bought?1n:-1n), tokens=delta(unit)*(bought?-1n:1n);
    if(ada<=0n || tokens<=0n || (bought?ada:tokens)!==step.fields[1].fields[0].int ||
       (bought?tokens:ada)<step.fields[2].int) return;
    const volume=Number(ada)/1e6;
    return {hash:orders[0].tx_hash,index:orders[0].output_index,point:{time,volume,price:volume*scale(unit)/Number(tokens)}};
  } catch { return; } // Unsupported pool/order variants have no attributable execution price.
}

export async function marketHistory(chain: Chain, unit = MIN):Promise<Point[]> {
  if (!unitPattern.test(unit)) throw new HttpError(400,"Invalid asset ID.");
  return cached("history:"+unit,120000,async () => {
    const rows:Row[] = await chain.provider.get("assets/"+lpUnit(unit)+"/transactions?order=desc&count=24");
    // Retain the indexer's transaction order even when requests finish out of order.
    const points:(Point|undefined)[]=new Array(rows.length);
    let next=0;
    async function worker() {
      while(next<rows.length){
        const index=next++, row=rows[index];
        const batch:Batch=await chain.provider.get("txs/"+row.tx_hash+"/utxos");
        if(batch.hash!==row.tx_hash) throw new Error("Incomplete transaction history");
        const fill=tradeCandidate(batch,unit,row.block_time*1000);
        if(!fill) continue;
        const [detail,raw]=await Promise.all([chain.provider.get("txs/"+row.tx_hash),chain.provider.get("txs/"+row.tx_hash+"/cbor")]);
        if(detail.hash===row.tx_hash && detail.valid_contract===true && usedApplyOrder(typeof raw==="string"?raw:raw.cbor,row.tx_hash,fill.hash,fill.index))
          points[index]=fill.point;
      }
    }
    try { await Promise.all([worker(),worker(),worker()]); }
    catch { throw new HttpError(503,"Trade history is temporarily unavailable. Retry after indexing."); }
    return points.reverse().filter((p):p is Point=>p!==undefined);
  });
}
