import "server-only";

// Use the last complete UTC hour at execution so delayed indexing gets the same price.
export function candleStart(time:number) {
  return Math.floor(time / 3_600_000) * 3600 - 3600;
}

export async function hourlyRate(start:number):Promise<string | undefined> {
  const params = new URLSearchParams({
    start:new Date(start*1000).toISOString(), end:new Date((start+3600)*1000).toISOString(), granularity:"3600"
  });
  const res = await fetch("https://api.exchange.coinbase.com/products/ADA-USD/candles?"+params, {
    next:{revalidate:86400}, signal:AbortSignal.timeout(4000)
  });
  if (!res.ok) return;
  const rows:unknown = await res.json();
  if (!Array.isArray(rows)) return;
  const close = rows.find(row=>Array.isArray(row) && row[0]===start)?.[4];
  const micros = Math.round(close*1_000_000);
  if (typeof close==="number" && Number.isSafeInteger(micros) && micros>0) return String(micros);
}
