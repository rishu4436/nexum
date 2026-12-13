import "server-only";

import { z } from "zod";
import { decimalAmount, pair, type RouteInput, type RouteQuote } from "../../routing";

// https://realtap.app/developers/reference.md#swap
const units = z.string().regex(/^(0|[1-9]\d{0,29})$/);
const amount = units.refine((value) => value !== "0");
const token = z.object({ unit: z.string(), decimals: z.number().int() });
const leg = z.object({
  amountInRaw: amount, expectedOutRaw: amount, minReceiveRaw: amount,
  batcherFee: units, deposit: units,
  hops: z.array(z.object({ dex: z.string().regex(/^[A-Za-z0-9 _-]{1,40}$/) })).min(1).max(8),
});
const route = z.object({
  tokenIn: token, tokenOut: token, amountInRaw: amount,
  slippage: z.number(), indexLagSeconds: z.number().min(0).max(180),
  plan: z.object({
    amountInRaw: amount, expectedOutRaw: amount, minReceiveRaw: amount,
    batcherFees: units, deposits: units, interfaceFee: units, networkFee: units, fees: units,
    priceImpact: z.number().finite().nullable(), legs: z.array(leg).min(1).max(4),
  }),
});

export async function realtap(request: RouteInput): Promise<RouteQuote> {
  const { input, output } = pair(request);
  const { decimals, amount, slippage, side } = request;
  if (decimals === null) throw new Error("Realtap requires known token precision");
  const fromDecimals = side === "buy" ? 6 : decimals;
  const toDecimals = side === "sell" ? 6 : decimals;
  // Their per-leg minima can round down. Request a slightly tighter target,
  // then require the aggregate minimum to meet our rounded-up floor.
  const tolerance = (slippage - 1) / 100;
  const params = new URLSearchParams({
    in: input, out: output, amount: decimalAmount(amount, fromDecimals), slippage: String(tolerance),
    fields: "tokenIn.unit,tokenOut.unit,tokenIn.decimals,tokenOut.decimals,amountInRaw,slippage,indexLagSeconds,plan",
  });
  const response = await fetch("https://realtap.app/api/v1/swap/route?" + params, {
    cache: "no-store", redirect: "error", signal: AbortSignal.timeout(6500),
  });
  if (!response.ok) throw new Error("Realtap route unavailable");
  const quote = route.parse(await response.json());
  const { plan } = quote;
  const sum = (key: Exclude<keyof z.infer<typeof leg>, "hops">) =>
    plan.legs.reduce((total, step) => total + BigInt(step[key]), 0n).toString();
  const fees = BigInt(plan.batcherFees) + BigInt(plan.interfaceFee);
  if (quote.tokenIn.unit !== input || quote.tokenOut.unit !== output
    || quote.tokenIn.decimals !== fromDecimals || quote.tokenOut.decimals !== toDecimals
    || quote.amountInRaw !== amount || quote.slippage !== tolerance
    || BigInt(plan.fees) !== fees + BigInt(plan.networkFee)
    || plan.amountInRaw !== quote.amountInRaw || sum("amountInRaw") !== plan.amountInRaw
    || sum("expectedOutRaw") !== plan.expectedOutRaw || sum("minReceiveRaw") !== plan.minReceiveRaw
    || sum("batcherFee") !== plan.batcherFees || sum("deposit") !== plan.deposits
    || plan.legs.some((step) => BigInt(step.minReceiveRaw) > BigInt(step.expectedOutRaw))) {
    throw new Error("Inconsistent Realtap route");
  }
  return {
    provider: "Realtap", expected: plan.expectedOutRaw, minimum: plan.minReceiveRaw,
    fees: String(fees), deposit: plan.deposits, impact: plan.priceImpact === null ? null : plan.priceImpact * 100,
    paths: plan.legs.map(part => ({ input: part.amountInRaw, venues: part.hops.map(step => step.dex) })),
  };
}
