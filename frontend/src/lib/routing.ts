import { z } from "zod";
import { feeFor } from "./alpha";
import { BATCH_FEE, calculate, unitPattern, type Pool } from "./swap";

export const routeInput = z.strictObject({
  asset: z.string().regex(unitPattern),
  side: z.enum(["buy", "sell"]),
  amount: z.string().regex(/^[1-9]\d{0,16}$/),
  slippage: z.union([z.literal(50), z.literal(100), z.literal(200)]),
  decimals: z.number().int().min(0).max(19).nullable(),
});
export type RouteInput = z.infer<typeof routeInput>;
export type Provider = "Minswap" | "Realtap" | "DexHunter";
export type RouteQuote = {
  provider: Provider;
  expected: string;
  minimum: string;
  fees: string;
  deposit: string | null;
  impact: number | null;
  paths: { input: string; venues: string[] }[];
};
export type RouteResponse = {
  request: RouteInput;
  routes: RouteQuote[];
  unavailable: Provider[];
  expiresAt: number;
};

export function pair(request: RouteInput) {
  const buy = request.side === "buy";
  return { input: buy ? "lovelace" : request.asset, output: buy ? request.asset : "lovelace" };
}

export function decimalAmount(value: string, decimals: number) {
  if (!decimals) return value;
  const digits = value.padStart(decimals + 1, "0");
  const tail = digits.slice(-decimals).replace(/0+$/, "");
  return digits.slice(0, -decimals) + (tail ? "." + tail : "");
}

export function providerUrl(provider: Provider, request: RouteInput) {
  const { input, output } = pair(request);
  if (provider === "Realtap") {
    const amount = decimalAmount(request.amount, request.side === "buy" ? 6 : request.decimals!);
    return "https://realtap.app/swap?" + new URLSearchParams({ in: input, out: output, amount });
  }
  if (provider === "DexHunter") {
    return "https://app.dexhunter.io/swap?" + new URLSearchParams({ tokenIn: input, tokenOut: output });
  }
  const a = input === "lovelace" ? "" : input;
  const b = output === "lovelace" ? "" : output;
  return "https://minswap.org/swap?" + new URLSearchParams({
    currencySymbolA: a.slice(0, 56), tokenNameA: a.slice(56),
    currencySymbolB: b.slice(0, 56), tokenNameB: b.slice(56),
  });
}

export const horizon = 30_000;

// Keep the authenticated direct pool and the wallet transaction path separate
// from remote estimates. Null means use the direct path, including exact ties.
export function betterRoute(request: RouteInput, pool: Pool, routes: RouteQuote[]): RouteQuote | null {
  if (pool.asset !== request.asset) return null;
  const buy = request.side === "buy", amount = BigInt(request.amount);
  const direct = calculate(pool, buy ? "tADA" : "token", amount, request.slippage);
  if (!direct) return null;
  function score(expected: string, minimum: string, fees?: string) {
    const cost = (value: bigint) => fees === undefined ? BATCH_FEE + feeFor(buy ? amount : value) : BigInt(fees);
    const net = (value: bigint) => buy ? value : value - cost(value);
    return {
      output: net(BigInt(expected)), floor: net(BigInt(minimum)),
      paid: buy ? amount + cost(amount) : amount,
    };
  }
  let best = score(direct.expected, direct.minimum);
  let selected: RouteQuote | null = null;
  for (const route of routes) {
    const next = score(route.expected, route.minimum, route.fees);
    if (next.floor <= 0n) continue;
    const diff = next.output * best.paid - best.output * next.paid;
    if (diff > 0n || (diff === 0n && next.floor * best.paid > best.floor * next.paid)) {
      best = next;
      selected = route;
    }
  }
  return selected;
}
