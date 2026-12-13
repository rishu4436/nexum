import "server-only";

import { z } from "zod";
import { decimalAmount, type RouteInput, type RouteQuote } from "../../routing";

// https://dexhunter.gitbook.io/dexhunter-partners/trading/swap
const decimal = z.string().regex(/^\d{1,20}(?:\.\d{1,30})?(?:[eE][+-]?\d{1,2})?$/);
const estimate = z.object({
  total_output_without_slippage: decimal,
  total_output: decimal,
  total_input: decimal,
  token_in: z.string().optional(),
  token_out: z.string().optional(),
  batcher_fee: decimal,
  dexhunter_fee: decimal,
  partner_fee: decimal,
  deposits: decimal,
  splits: z.array(z.object({
    dex: z.string().regex(/^[A-Za-z0-9_ -]{1,32}$/),
    amount_in: decimal,
    price_impact: decimal.nullish(),
  })).min(1).max(64),
});

// Preserve the original decimal JSON tokens so the last atomic unit never
// depends on a floating-point multiplication. Round estimates down, costs up.
function units(value: string, decimals: number, roundUp = false) {
  const [number, exponent = "0"] = value.toLowerCase().split("e");
  const [whole, fraction = ""] = number.split(".");
  const digits = BigInt(whole + fraction);
  const power = decimals + Number(exponent) - fraction.length;
  if (power >= 0) return digits * 10n ** BigInt(power);
  const divisor = 10n ** BigInt(-power);
  return (digits + (roundUp ? divisor - 1n : 0n)) / divisor;
}

function inputUnits(value: string, decimals: number) {
  const result = units(value, decimals);
  if (result <= 0n || result !== units(value, decimals, true)) throw new Error("Inexact DexHunter input");
  return result;
}

export async function dexhunter(request: RouteInput): Promise<RouteQuote> {
  const partner = process.env.DEXHUNTER_PARTNER_ID?.trim();
  if (!partner || request.decimals === null) throw new Error("DexHunter unavailable");
  const buy = request.side === "buy";
  const tokenIn = buy ? "" : request.asset;
  const tokenOut = buy ? request.asset : "";
  const fromDecimals = buy ? 6 : request.decimals;
  const toDecimals = buy ? request.decimals : 6;
  const amount = decimalAmount(request.amount, fromDecimals);
  // This provider accepts JSON numbers. Decline input it cannot carry exactly.
  if (inputUnits(String(Number(amount)), fromDecimals) !== BigInt(request.amount)) throw new Error("Precision lost");
  const response = await fetch("https://api-us.dexhunterv3.app/swap/estimate", {
    method: "POST", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(5000),
    headers: { "Content-Type": "application/json", "X-Partner-Id": partner },
    body: JSON.stringify({ token_in: tokenIn, token_out: tokenOut, amount_in: Number(amount),
      slippage: (request.slippage - 1) / 100, blacklisted_dexes: [] }),
  });
  if (!response.ok) throw new Error("DexHunter estimate unavailable");
  const result = estimate.parse(JSON.parse(await response.text(), (_key, value, context?: { source: string }) =>
    typeof value === "number" ? context?.source ?? String(value) : value));
  const paths = result.splits.map(split => ({
    input: String(inputUnits(split.amount_in, fromDecimals)), venues: [split.dex],
  }));
  if ((result.token_in !== undefined && result.token_in !== tokenIn) ||
      (result.token_out !== undefined && result.token_out !== tokenOut) ||
      inputUnits(result.total_input, fromDecimals) !== BigInt(request.amount) ||
      paths.reduce((sum, path) => sum + BigInt(path.input), 0n) !== BigInt(request.amount)) {
    throw new Error("DexHunter estimate does not match the swap");
  }

  // total_fee can include refundable deposits. Only use an itemized breakdown.
  const { batcher_fee, dexhunter_fee, partner_fee, deposits, splits } = result;
  const fees = units(batcher_fee, 6, true) + units(dexhunter_fee, 6, true) + units(partner_fee, 6, true);
  const impact = splits.every(split => split.price_impact != null)
    ? splits.reduce((sum, split) => sum + Number(split.price_impact) * Number(split.amount_in), 0) / Number(amount)
    : null;
  return {
    provider: "DexHunter", expected: String(units(result.total_output_without_slippage, toDecimals)),
    minimum: String(units(result.total_output, toDecimals)), fees: String(fees),
    deposit: String(units(deposits, 6, true)), impact, paths,
  };
}
