import { MIN, type Swap } from "./swap";

// Public Preprod treasury approved for this release. Testnet network id 0.
export const FEE_TREASURY = "addr_test1qpcerglw7f03jh2788pkz2f6xpn9mdd7zjz3ky5zrx4yehvpt5lwm895l4y74ar9fjeqnnthaflhm9a79yv6zlwxfkwqndzqrt";
export const SETTLEMENT_MIN = 2_000_000n;
export const DAY_MS = 86_400_000;
const FIRST_TIER = 2_000_000n;
const DAILY_CAP = 10;

export interface SwapFill {
  order: string;
  batch: string;
  time: number;
  asset: string;
  from: Swap["from"];
  ada: string;
}

export function feeFor(volume: bigint) { return volume / 1000n; }
export function adaSide(from: Swap["from"], input: string, actualOutput: string) {
  return BigInt(from === "tADA" ? input : actualOutput);
}
export function pointsFor(volume: bigint) {
  let points = 0;
  for (let tier = FIRST_TIER; volume >= tier && points < DAILY_CAP; tier *= 2n) points++;
  return points;
}
export function summarizePoints(fills: SwapFill[], now: number, demo = false) {
  const today = Math.floor(now / DAY_MS);
  const daily = Array.from({length:15}, (_, index) => ({
    day: today - index, bought: 0n, sold: 0n, buys: 0
  }));
  const seen = new Set<string>();
  for (const fill of fills) {
    const age = today - Math.floor(fill.time / DAY_MS);
    if (age < 0 || age >= daily.length || fill.time > now || seen.has(fill.order)) continue;
    if (fill.asset !== (demo ? "demo-arc" : MIN)) continue;
    seen.add(fill.order);
    if(fill.from==="tADA"){
      daily[age].bought += BigInt(fill.ada);
      daily[age].buys++;
    }else daily[age].sold += BigInt(fill.ada);
  }
  const days = daily.map(({day,bought,sold,buys}) => {
    const net = bought > sold ? bought-sold : 0n;
    return {day:day*DAY_MS, volume:String(net), bought:String(bought), sold:String(sold), buys, points:pointsFor(net)};
  });
  const points = days[0].points;
  return {
    total: days.reduce((sum, item) => sum + item.points, 0),
    today: days[0], days,
    next: points < DAILY_CAP ? String(FIRST_TIER * 2n ** BigInt(points)) : null,
    expiring: days[14].points
  };
}
export interface FeeAccount {
  points: ReturnType<typeof summarizePoints>;
  owed: string;
  paid: string;
  pendingOrders: number;
  paymentHash?: string;
}
