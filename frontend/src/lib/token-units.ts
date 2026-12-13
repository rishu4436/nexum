import { MIN } from "./swap";

// Cardano CIP-26 allows 0–19 places. Null means unverified, distinct from a verified zero.
export function validDecimals(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 19;
}

export function knownDecimals(asset: string, network: string): number | null {
  if (asset === "lovelace") return 6;
  if (network === "demo") return 0;
  return network === "preprod" && asset === MIN ? 6 : null;
}

export function parseToken(input: string, decimals: number | null): bigint | null {
  if ((decimals !== null && !validDecimals(decimals)) || input.length > 24 || !/^\d+(\.\d+)?$/.test(input)) return null;
  const [whole, fraction = ""] = input.split(".");
  const places = decimals ?? 0;
  if (fraction.length > places) return null;
  const units = BigInt(whole + fraction.padEnd(places, "0"));
  // The exchange accepts positive amounts with at most 17 base-unit digits.
  return units > 0n && units <= 99_999_999_999_999_999n ? units : null;
}

export function formatToken(value: string | bigint, decimals: number | null): string {
  const units = BigInt(value);
  if (!validDecimals(decimals) || !decimals) return units.toLocaleString("en-US");
  const positive = units < 0n ? -units : units;
  const scale = 10n ** BigInt(decimals);
  const digits = String(positive % scale).padStart(decimals, "0").replace(/0+$/, "");
  return (units < 0n ? "-" : "") + (positive / scale).toLocaleString("en-US") + (digits ? "." + digits : "");
}
