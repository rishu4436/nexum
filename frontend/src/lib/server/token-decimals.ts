import "server-only";
import { unitPattern } from "../swap";
import { knownDecimals, validDecimals } from "../token-units";

type Token = { token_id?: unknown; decimals?: unknown; is_verified?: unknown };

export async function tokenDecimalsBatch(assets: string[], network: string): Promise<Record<string, number | null>> {
  const result = Object.fromEntries(assets.map(asset => [asset, knownDecimals(asset, network)]));
  const ids = Object.keys(result).filter(id => unitPattern.test(id));
  if (network !== "mainnet" || !ids.length || ids.length > 20) return result;
  try {
    // The aggregator registry is Mainnet only. Never match a ticker or borrow another network's scale.
    const response = await fetch("https://agg-api.minswap.org/aggregator/tokens", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query: "", assets: ids, only_verified: true }),
      signal: AbortSignal.timeout(4000), redirect: "error", next: { revalidate: 3600 },
    });
    if (!response.ok) return result;
    const data = await response.json();
    if (!Array.isArray(data?.tokens)) return result;
    for (const id of ids) {
      const matches = data.tokens.filter((t: Token | null) => t?.token_id === id);
      const token = matches[0];
      if (matches.length === 1 && token.is_verified === true && validDecimals(token.decimals)) result[id] = token.decimals;
    }
  } catch {
    // Preserve explicitly labelled raw balances if the provider is unavailable.
  }
  return result;
}

export async function getTokenDecimals(asset: string, network: string): Promise<number | null> {
  return (await tokenDecimalsBatch([asset], network))[asset];
}
