export const MIN = "e16c2dc8ae937e8d3790c7fd7168d7b994621ba14ca11415f39fed724d494e";
export const DEPOSIT = 2_000_000n;
export const BATCH_FEE = 2_000_000n;
export type Pool = { asset: string; ref: string; ada: string; min: string; feeA: number; feeB: number; observedAt: number };
export type Swap = { asset: string; from: "tADA" | "token"; amount: string; slippage: number; minimum: string; pool: string };
export type SwapReview = Swap & { expected: string; expiry: number; feeVersion?: 1 };
export type Execution = { state: "waiting" | "unverified" | "filled" | "returned"; tx?: string; received?: string };
export const unitPattern = /^[0-9a-f]{56}(?:[0-9a-f]{2}){0,32}$/;
export const ticker = (asset: string) => asset === MIN ? "MIN" : "units";
export function displayUnits(value: string | bigint, asset = MIN) {
  if (asset !== MIN) return BigInt(value).toLocaleString("en-US");
  const n = BigInt(value);
  return (n / 1_000_000n).toLocaleString("en-US") + ("." + (n % 1_000_000n).toString().padStart(6, "0")).replace(/\.?0+$/, "");
}
export function calculate(pool: Pool, from: Swap["from"], amount: bigint, slippage: number) {
  const ada = from === "tADA";
  const x = BigInt(ada ? pool.ada : pool.min), y = BigInt(ada ? pool.min : pool.ada);
  const fee = ada ? pool.feeA : pool.feeB;
  if (amount <= 0n || x <= 0n || y <= 0n || ![50, 100, 200].includes(slippage) ||
    !Number.isInteger(fee) || fee < 0 || fee >= 10000) return null;
  const effective = amount * BigInt(10000 - fee);
  const expected = effective * y / (10000n * x + effective);
  if (!expected) return null;
  const minimum = (expected * BigInt(10000 - slippage) + 9999n) / 10000n;
  const impact = Number(effective * 1000000n / (10000n * x + effective)) / 10000;
  return { expected: String(expected), minimum: String(minimum), impact, fee };
}
