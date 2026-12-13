import { MIN, type Pool } from "./swap";
import { websiteUrl, xHandle, type Launch, type ProjectDescription } from "./domain";
import type { DemoState } from "./demo";

export type Point = { time: number; price: number; volume?: number };
export type Market = { asset: string; name: string; symbol: string; pool?: Pool; website?: string; x?: string; launch?: string; supply?: string };
export const scale = (asset: string) => asset === MIN ? 1e6 : 1;
export const priceOf = (pool: Pool, decimals?: number | null) =>
  Number(pool.ada) / 1e6 * (decimals === undefined ? scale(pool.asset) : 10 ** (decimals ?? 0)) / Number(pool.min);
export const number = (n: number) => n.toLocaleString("en-US", { maximumSignificantDigits: 6 });
export const minMarket: Market = { asset: MIN, name: "Minswap", symbol: "MIN", website: "https://minswap.org", x: "MinswapDEX" };
export function assetSymbol(unit: string) {
  if (unit === MIN) return "MIN";
  const raw = (unit.slice(56).replace(/^(?:000de140|0014df10|001bc280)/,"").match(/../g) ?? []).map(v => String.fromCharCode(parseInt(v,16))).join("");
  return /^[a-zA-Z0-9_. -]{1,18}$/.test(raw) ? raw : unit.slice(0,8) + "…";
}
// Keep founder links readable on hosts that only store the original description schema.
export function publicMetadata(meta: ProjectDescription) {
  const links = [meta.website && "Website " + meta.website, meta.x && "X @" + meta.x].filter(Boolean);
  const description = [meta.description, ...links].join("\n");
  if (description.length > 360) throw new Error("Shorten the description and links to 360 characters combined.");
  return { ...meta, description };
}
export function linksFor(meta: ProjectDescription) {
  const site = websiteUrl.safeParse(meta.website || meta.description.match(/^Website (\S+)$/m)?.[1]);
  const x = xHandle.safeParse(meta.x || meta.description.match(/^X @(\w+)$/m)?.[1]);
  return { website: site.success ? site.data : undefined, x: x.success ? x.data : undefined };
}
export const demoMarkets = [
  { symbol:"ARC", name:"Arcline Protocol", launch:"demo-arc", ada:82500, tokens:392000 },
  { symbol:"CNPY", name:"Canopy Markets", launch:"demo-canopy", ada:46300, tokens:259000 },
  { symbol:"TIDE", name:"Tide Finance", ada:31600, tokens:865000 },
  { symbol:"FLUX", name:"Flux Labs", ada:21900, tokens:144000 },
  { symbol:"MESA", name:"Mesa Network", ada:17400, tokens:350000 },
];
export function simulatedMarkets(demo: DemoState): Market[] {
  return demoMarkets.map(({symbol,name,launch,ada,tokens}) => {
    const asset = "demo-" + symbol.toLowerCase();
    const reserves = demo.pools?.[asset] ?? { ada:String(ada * 1e6), min:String(tokens) };
    return { asset, name, symbol, launch, pool: { ...reserves, asset, feeA:30, feeB:30,
      observedAt:demo.startedAt, ref:asset + "-" + reserves.ada + "-" + reserves.min } };
  });
}
export function combineMarkets(pools: Pool[], launches: Launch[]) {
  const result = new Map<string, Market>([[MIN,minMarket]]);
  for (const pool of pools) {
    const symbol = assetSymbol(pool.asset);
    result.set(pool.asset, { ...(pool.asset === MIN ? minMarket : {asset:pool.asset, name:"Preprod native token", symbol}), pool });
  }
  for (const launch of launches) {
    const asset = launch.policyId + launch.assetNameHex;
    if (!launch.policyId || asset === MIN || launch.network !== "preprod") continue;
    result.set(asset, { ...result.get(asset), asset, name:launch.name, symbol:launch.symbol, launch:launch.id,
      ...linksFor(launch), supply:launch.supply });
  }
  return [...result.values()];
}
export function demoHistory(pool: Pool): Point[] {
  const seed = pool.asset.charCodeAt(5);
  const price = priceOf(pool);
  return Array.from({length:145}, (_,i) => {
    const t = 144-i;
    return { time: pool.observedAt - t*600000, price: price * (1 + 0.027*Math.sin(t*.45) + .038*Math.sin(t*.11) + .009*Math.sin(t*seed) - t*.00065) };
  });
}
export type Candle = { time:number; open:number; high:number; low:number; close:number; volume?:number };
export function candles(points: Point[], minutes: number) {
  const grouped: Candle[] = [];
  for (const {time,price,volume} of points) {
    const bucket = Math.floor(time/(minutes*60000))*minutes*60000;
    const prev = grouped.at(-1);
    if (!prev || prev.time !== bucket) grouped.push({ time:bucket, open:price, high:price, low:price, close:price, ...(volume===undefined ? {} : {volume}) });
    else { prev.high=Math.max(prev.high,price); prev.low=Math.min(prev.low,price); prev.close=price; if(volume!==undefined) prev.volume=(prev.volume??0)+volume; }
  }
  return grouped;
}
