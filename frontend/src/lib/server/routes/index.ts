import "server-only";
import { horizon, type Provider, type RouteInput, type RouteResponse } from "../../routing";
import { minswap } from "./minswap";
import { realtap } from "./realtap";
import { dexhunter } from "./dexhunter";

const providers = { Minswap: minswap, Realtap: realtap, DexHunter: dexhunter };

export async function externalRoutes(request: RouteInput): Promise<RouteResponse> {
  const enabled: Provider[] = ["Minswap"];
  if (request.decimals !== null) {
    enabled.push("Realtap");
    if (process.env.DEXHUNTER_PARTNER_ID?.trim()) enabled.push("DexHunter");
  }
  const expiresAt = Date.now() + horizon;
  const results = await Promise.allSettled(enabled.map(name => providers[name](request)));
  const unavailable: Provider[] = [];
  const routes = results.flatMap((result, index) => {
    if (result.status === "fulfilled" && Date.now() < expiresAt) {
      const route = result.value;
      const output = BigInt(route.expected), minimum = BigInt(route.minimum);
      const floor = (output * BigInt(10_000 - request.slippage) + 9999n) / 10_000n;
      if (route.provider === enabled[index] && minimum >= floor && minimum > 0n && minimum <= output &&
          (request.side === "buy" || minimum > BigInt(route.fees))) return [route];
    }
    unavailable.push(enabled[index]);
    return [];
  });
  return { request, routes, unavailable, expiresAt };
}
