import { type Swap } from "./swap";

// Public Preprod treasury approved for this release. Testnet network id 0.
export const FEE_TREASURY = "addr_test1qpcerglw7f03jh2788pkz2f6xpn9mdd7zjz3ky5zrx4yehvpt5lwm895l4y74ar9fjeqnnthaflhm9a79yv6zlwxfkwqndzqrt";
export const SETTLEMENT_MIN = 2_000_000n;
export const DAY_MS = 86_400_000;
const FIRST_TIER = 2_000_000n;
export const MICRO = 1_000_000n;
export const REFERRAL_POINTS = 1;

export interface SwapFill {
  creator?:string;
  order: string;
  batch: string;
  time: number;
  asset: string;
  from: Swap["from"];
  ada: string;
  usdMicrosPerAda?: string;
}

export function feeFor(volume: bigint) { return volume / 1000n; }
export function adaSide(from: Swap["from"], input: string, actualOutput: string) {
  return BigInt(from === "tADA" ? input : actualOutput);
}
export function pointsFor(volume: bigint) {
  let points = 0;
  for (let tier = FIRST_TIER; volume >= tier; tier *= 2n) points++;
  return points;
}
export function summarizePoints(fills: SwapFill[], now: number, demo = false) {
  const today = Math.floor(now / DAY_MS);
  const daily = Array.from({length:15}, (_, index) => ({
    day: today - index, product: 0n, buys: 0, unpriced: 0
  }));
  const seen = new Set<string>();
  for (const fill of fills) {
    const age = today - Math.floor(fill.time / DAY_MS);
    if (age < 0 || age >= daily.length || fill.time > now || seen.has(fill.order) || fill.from !== "tADA") continue;
    seen.add(fill.order);
    const bucket = daily[age];
    bucket.buys++;
    // Demo wallets use a fixed synthetic $1 per virtual ADA. Live never takes this fallback.
    const rate = demo ? MICRO : BigInt(fill.usdMicrosPerAda ?? 0);
    if (rate > 0n) bucket.product += BigInt(fill.ada) * rate;
    else bucket.unpriced++;
  }
  const days = daily.map(({day,product,buys,unpriced}) => {
    const volume = product / MICRO;
    return {day:day*DAY_MS, volume:String(volume), buys, unpriced, points:pointsFor(volume)};
  });
  return {
    total: days.reduce((sum, item) => sum + item.points, 0),
    today: days[0], days,
    next: String(FIRST_TIER * 2n ** BigInt(days[0].points)),
    expiring: days[14].points,
    unpriced: days.reduce((sum, d) => sum + d.unpriced, 0)
  };
}
export interface FeeAccount {
  points: ReturnType<typeof summarizePoints>;
  referrals: { qualified:number; pending:number; points:number };
  referralCode?: string;
  owed: string;
  payable?:string;
  creatorShare?:string;
  creatorCount?:number;
  paid: string;
  pendingOrders: number;
  paymentHash?: string;
}
