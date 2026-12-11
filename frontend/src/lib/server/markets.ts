import "server-only";
import { deserializeDatum } from "@meshsdk/core";
import { priceOf, type Point } from "../markets";
import { MIN, unitPattern, type Pool } from "../swap";
import { AUTH, POOL, decodePool, lpUnit, type Output } from "./minswap";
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
export async function marketHistory(chain: Chain, unit = MIN):Promise<Point[]> {
  if (!unitPattern.test(unit)) throw new HttpError(400,"Invalid asset ID.");
  return cached("history:"+unit,120000,async () => {
    const rows:Row[] = await chain.provider.get("assets/"+lpUnit(unit)+"/transactions?order=desc&count=24");
    const points: Point[] = [];
    let next=0, failures=0;
    // Bound concurrent indexer calls and keep sparse observations sparse.
    async function worker() {
      while(next<rows.length && failures<3) {
        const row=rows[next++];
        if (!/^[a-f0-9]{64}$/.test(row.tx_hash) || !Number.isSafeInteger(row.block_time)) continue;
        try {
          const tx:{outputs:Output[]} = await chain.provider.get("txs/"+row.tx_hash+"/utxos");
          for (const out of tx.outputs) {
            if (out.address !== POOL) continue;
            try {
              const pool = decodePool({...out,tx_hash:row.tx_hash},row.block_time*1000,unit);
              points.push({time:pool.observedAt,price:priceOf(pool)});
              break;
            } catch { /* LP transfers alone are not price samples. */ }
          }
        } catch { failures++; }
      }
    }
    await Promise.all([worker(),worker(),worker()]);
    if (failures && points.length<2) throw new HttpError(503,"Pool history is temporarily unavailable.");
    return points.sort((a,b)=>a.time-b.time);
  });
}
