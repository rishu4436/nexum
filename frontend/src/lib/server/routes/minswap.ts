import "server-only";

import { z } from "zod";
import { pair, type RouteInput, type RouteQuote } from "../../routing";

// https://docs.minswap.org/developer/aggregator-api
const units = z.string().regex(/^(?:0|[1-9]\d{0,29})$/);
const positive = units.refine((value) => value !== "0");
const unit = z.string().regex(/^(?:lovelace|[a-f0-9]{56}(?:[a-f0-9]{2}){0,32})$/);
const hop = z.object({
  protocol: z.string().regex(/^[a-zA-Z0-9]{1,40}$/),
  token_in: unit, token_out: unit,
  amount_in: positive, amount_out: positive, min_amount_out: positive,
  callback_paths: z.array(z.unknown()).max(0).optional(),
});
const estimate = z.object({
  token_in: unit, token_out: unit, amount_in_decimal: z.literal(false),
  amount_in: positive, amount_out: positive, min_amount_out: positive,
  total_dex_fee: units, aggregator_fee: units.optional(), deposits: units,
  avg_price_impact: z.number().finite().optional(),
  paths: z.array(z.array(hop).min(1).max(8)).min(1).max(32),
});

function checkPaths(quote: z.infer<typeof estimate>) {
  let input = 0n, output = 0n, minimum = 0n;
  for (const path of quote.paths) {
    let token = quote.token_in;
    let amount = path[0].amount_in;
    input += BigInt(amount);
    for (const step of path) {
      if (step.token_in !== token || step.amount_in !== amount || BigInt(step.min_amount_out) > BigInt(step.amount_out)) {
        throw new Error("Inconsistent Minswap hop");
      }
      token = step.token_out;
      amount = step.amount_out;
    }
    if (token !== quote.token_out) throw new Error("Wrong Minswap path asset");
    output += BigInt(amount);
    minimum += BigInt(path[path.length - 1].min_amount_out);
  }
  if (input !== BigInt(quote.amount_in) || output !== BigInt(quote.amount_out) || minimum !== BigInt(quote.min_amount_out)) {
    throw new Error("Inconsistent Minswap totals");
  }
}

export async function minswap(request: RouteInput): Promise<RouteQuote> {
  const { input: token_in, output: token_out } = pair(request);
  const { amount } = request;
  const signal = AbortSignal.timeout(6500);
  const slippage = request.slippage / 100;
  async function fetchEstimate(tolerance: number) {
    const response = await fetch("https://agg-api.minswap.org/aggregator/estimate", {
      method: "POST", headers: { "Content-Type": "application/json" }, signal, cache: "no-store", redirect: "error",
      body: JSON.stringify({ token_in, token_out, amount, slippage: tolerance, amount_in_decimal: false,
        allow_multi_hops: true, allow_non_atomic_multi_hops: false }),
    });
    if (!response.ok) throw new Error("Minswap quote unavailable");
    const quote = estimate.parse(await response.json());
    if (quote.token_in !== token_in || quote.token_out !== token_out || quote.amount_in !== amount) {
      throw new Error("Mismatched Minswap quote");
    }
    checkPaths(quote);
    return quote;
  }

  // Minswap can apply tolerance at each hop. Check the final minimum against
  // the user's whole-route limit and, if necessary, re-quote once within it.
  const withinLimit = (quote: z.infer<typeof estimate>) =>
    BigInt(quote.min_amount_out) >= (BigInt(quote.amount_out) * BigInt(10_000 - request.slippage) + 9999n) / 10_000n;
  let quote = await fetchEstimate(slippage);
  const hops = Math.max(...quote.paths.map((path) => path.length));
  if (!withinLimit(quote)) quote = await fetchEstimate(slippage / Math.max(2, hops));
  if (!withinLimit(quote)) throw new Error("Minswap minimum exceeds slippage tolerance");
  return {
    provider: "Minswap", expected: quote.amount_out, minimum: quote.min_amount_out,
    // LP fees are embedded in amount_out. The deposit remains separate.
    fees: (BigInt(quote.total_dex_fee) + BigInt(quote.aggregator_fee ?? "0")).toString(),
    deposit: quote.deposits, impact: quote.avg_price_impact ?? null,
    paths: quote.paths.map(path => ({ input: path[0].amount_in, venues: path.map(step => step.protocol) })),
  };
}
