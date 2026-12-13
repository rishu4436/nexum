import type { NextRequest } from "next/server";
import { hostSettings } from "@/lib/host";
import { routeInput } from "@/lib/routing";
import { configuredNetwork } from "@/lib/server/chain";
import { ensureSameOrigin, failure, HttpError, json, rateLimit, readInput } from "@/lib/server/http";
import { externalRoutes } from "@/lib/server/routes";

export const runtime = "nodejs";

// Read-only mainnet estimates. No wallet, transaction body or signature is accepted.
export async function POST(request: NextRequest) {
  try {
    const host = hostSettings();
    if (!host.mainnet || host.mode === "demo" || host.readOnly || configuredNetwork() !== "mainnet") {
      throw new HttpError(403, "External estimates require Cardano Mainnet.");
    }
    ensureSameOrigin(request);
    rateLimit(request, "mainnet-routes", 30);
    const input = routeInput.parse(await readInput(request));
    return json(await externalRoutes(input));
  } catch (error) { return failure(error); }
}
