import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { POST } from "@/app/exchange/routes/route";
import { betterRoute, decimalAmount, providerUrl, type RouteInput, type RouteQuote } from "../../routing";
import { calculate, type Pool } from "../../swap";
import { externalRoutes } from "./index";

vi.mock("server-only", () => ({}));
vi.mock("../db", () => ({}));
vi.mock("../chain", () => ({ configuredNetwork: () => process.env.CARDANO_NETWORK }));

const asset = "29d222ce763455e3d7a09a665ce554f00ac89d2e99a1a83d267170c64d494e";
const request: RouteInput = { asset, amount: "100000000", side: "buy", slippage: 50, decimals: 6 };
const pool: Pool = { asset, ada: "10000000000", min: "10000000000", feeA: 30, feeB: 30, ref: "ref", observedAt: Date.now() };
const direct = calculate(pool, "tADA", 100000000n, 50)!;
const rival: RouteQuote = {
  provider: "Minswap", expected: direct.expected, minimum: direct.minimum,
  fees: "2100000", deposit: "2000000", impact: 0.2, paths: [{ input: request.amount, venues: ["MinswapV2"] }],
};
const hop = { token_in: "lovelace", token_out: asset, amount_in: request.amount, amount_out: "100000000", min_amount_out: "99500000", protocol: "Minswap" };
const minswap = { ...hop, total_dex_fee: "2000000", deposits: "2000000", amount_in_decimal: false, paths: [[hop]] };
const leg = { amountInRaw: request.amount, expectedOutRaw: hop.amount_out, minReceiveRaw: hop.min_amount_out,
  batcherFee: "2000000", deposit: "2000000", hops: [{ dex: "MinswapV2" }] };
const realtap = {
  tokenIn: { unit: "lovelace", decimals: 6 }, tokenOut: { unit: asset, decimals: 6 },
  amountInRaw: request.amount, indexLagSeconds: 15, slippage: 0.49,
  plan: { ...leg, legs: [leg], fees: "3200000", batcherFees: "2000000", deposits: "2000000",
    interfaceFee: "1000000", networkFee: "200000", priceImpact: 0.01 },
};
const hunter = {
  total_input: 100, total_output: 99.51, total_output_without_slippage: 100,
  batcher_fee: 2, partner_fee: 0, dexhunter_fee: 0.000001, deposits: 2,
  splits: [{ amount_in: 100, dex: "MINSWAPV2", price_impact: 0.3 }],
};
function serve(min: unknown, tap: unknown, dex?: unknown) {
  vi.stubEnv("DEXHUNTER_PARTNER_ID", dex ? "test-only" : "");
  const fetch = vi.fn(async (url: string, _init: RequestInit) => {
    const body = url.includes("minswap.org") ? min : url.includes("realtap.app") ? tap : dex;
    return body ? Response.json(body) : new Response("internal error", { status: 500 });
  });
  vi.stubGlobal("fetch", fetch);
  return fetch;
}
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe("automatic exchange selection", () => {
  it("compares buy output per ADA including batch and fill fees, keeps direct on exact ties", () => {
    expect(betterRoute(request, pool, [])).toBeNull();
    expect(betterRoute(request, pool, [rival])).toBeNull();
    const cheaper = { ...rival, fees: "2099999", deposit: "4000000" };
    const costly = { ...rival, expected: String(BigInt(rival.expected) + 1n), fees: "3000000" };
    expect(betterRoute(request, pool, [cheaper, costly])).toBe(cheaper);
  });

  it("compares sell amounts after fees and excludes the returned deposit", () => {
    const sell: RouteInput = { ...request, side: "sell" };
    const fees = 2000000n + BigInt(rival.expected) / 1000n;
    const cheaper = { ...rival, fees: String(fees - 1n), deposit: "9000000" };
    expect(betterRoute(sell, pool, [{...rival, fees: String(fees + 1n)}])).toBeNull();
    expect(betterRoute(sell, pool, [cheaper])).toBe(cheaper);
    expect(betterRoute(sell, pool, [{...cheaper, minimum: "1"}])).toBeNull();
    expect(betterRoute(sell, {...pool, asset: "b".repeat(56)}, [cheaper])).toBeNull();
  });

  it("validates real provider shapes and excludes network fees from all rankings", async () => {
    const fetch = serve(minswap, realtap, hunter);
    const result = await externalRoutes(request);
    expect(result.routes.map(r => r.fees)).toEqual(["2000000", "3000000", "2000001"]);
    expect(result.unavailable).toEqual([]);
    expect(JSON.parse(String(fetch.mock.calls[0][1].body))).toMatchObject({amount: request.amount, amount_in_decimal: false});
    expect(JSON.parse(String(fetch.mock.calls[2][1].body))).toMatchObject({amount_in: 100, token_in: "", token_out: asset});
    expect(JSON.stringify(result)).not.toContain("test-only");
    expect(result.expiresAt).toBeLessThanOrEqual(Date.now() + 30000);
  });

  it("uses the atomic API alone when token precision is unknown", async () => {
    const fetch = serve(minswap, realtap, hunter);
    const result = await externalRoutes({...request, decimals: null});
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(result.routes.map(r => r.provider)).toEqual(["Minswap"]);
  });

  it("sells at token precision and enforces exact input even for decimal providers", async () => {
    const sell: RouteInput = { ...request, side: "sell", amount: "100101", decimals: 3 };
    const inverseHop = { ...hop, token_in: asset, token_out: "lovelace", amount_in: sell.amount };
    const inverseLeg = { ...leg, amountInRaw: sell.amount };
    const tap = {
      ...realtap, tokenIn: { unit: asset, decimals: 3 }, tokenOut: { unit: "lovelace", decimals: 6 },
      amountInRaw: sell.amount, plan: { ...realtap.plan, amountInRaw: sell.amount, legs: [inverseLeg] },
    };
    const dex = { ...hunter, total_input: 100.101, token_in: asset, token_out: "",
      splits: [{ ...hunter.splits[0], amount_in: 100.101 }] };
    const fetch = serve({ ...minswap, ...inverseHop, paths: [[inverseHop]] }, tap, dex);
    const quotes = await externalRoutes(sell);
    expect(quotes.routes.map(row => row.expected)).toEqual(["100000000", "100000000", "100000000"]);
    expect(new URL(fetch.mock.calls[1][0]).searchParams.get("amount")).toBe("100.101");
    expect(JSON.parse(String(fetch.mock.calls[2][1].body))).toMatchObject({amount_in: 100.101, token_in: asset, token_out: ""});
    serve(null, null, { ...dex, total_input: 100.1019 });
    expect((await externalRoutes(sell)).routes).toEqual([]);
  });

  it("retries compounded multi-hop slippage once and checks each path's continuity", async () => {
    const middle = "ca".repeat(28);
    const first = { ...hop, token_out: middle };
    const last = { ...hop, token_in: middle };
    const low = { ...last, min_amount_out: "99002500" };
    const fetch = serve({ ...minswap, paths: [[first, last]] }, null);
    fetch.mockResolvedValueOnce(Response.json({ ...minswap, min_amount_out: low.min_amount_out, paths: [[first, low]] }));
    const result = await externalRoutes({ ...request, decimals: null });
    expect(result.routes[0].paths[0].venues).toEqual(["Minswap", "Minswap"]);
    expect(JSON.parse(String(fetch.mock.calls[1][1].body)).slippage).toBe(0.25);
    serve({ ...minswap, paths: [[first, hop]] }, null);
    expect((await externalRoutes(request)).routes).toEqual([]);
  });

  it("drops faulty peers without losing the valid quote", async () => {
    serve({...minswap, paths: [[{...hop, amount_in: "1"}]]}, realtap, {...hunter, partner_fee: undefined});
    const result = await externalRoutes(request);
    expect(result.unavailable).toEqual(["Minswap", "DexHunter"]);
    expect(result.routes.map(r => r.provider)).toEqual(["Realtap"]);
  });

  it("requires the requested minimum across the entire route, matching units and current indexed data", async () => {
    const low = {...hop, min_amount_out: "99499999"};
    serve({...minswap, ...low, paths: [[low]]}, {...realtap, indexLagSeconds: 181}, {...hunter, token_out: "b".repeat(56)});
    expect((await externalRoutes(request)).routes).toEqual([]);
    serve(null, {...realtap, tokenOut: { unit: asset, decimals: 0 }});
    expect((await externalRoutes(request)).routes).toEqual([]);
  });

  it("fixes provider origins, units and amounts without passing a wallet", () => {
    const url = new URL(providerUrl("Minswap", request));
    expect(url.origin + url.pathname).toEqual("https://minswap.org/swap");
    expect(url.searchParams.get("currencySymbolB")).toBe(asset.slice(0, 56));
    expect(url.searchParams.get("tokenNameB")).toBe(asset.slice(56));
    expect(new URL(providerUrl("DexHunter", request)).searchParams.get("tokenOut")).toBe(asset);
    expect(new URL(providerUrl("Realtap", {...request, side: "sell"})).searchParams.get("amount")).toBe("100");
    expect(decimalAmount("90999999999999999", 12)).toBe("90999.999999999999");
  });
});

describe("Mainnet comparison boundary", () => {
  function lookup(payload: unknown, origin = "https://example.test") {
    return POST(new NextRequest("https://example.test/exchange/routes", {
      method: "POST", headers: {origin, "content-type": "application/json"}, body: JSON.stringify(payload),
    }));
  }
  it("rejects test networks, mismatched origin, demo, wallet data and client fees", async () => {
    const fetch = serve(minswap, realtap);
    vi.stubEnv("NEXUM_APP_ORIGIN", "https://example.test");
    vi.stubEnv("NEXUM_HOST_MODE", "live");
    vi.stubEnv("NEXUM_READ_ONLY", "false");
    vi.stubEnv("NEXUM_PUBLIC_NETWORK", "mainnet");
    vi.stubEnv("CARDANO_NETWORK", "preprod");
    expect((await lookup(request)).status).toBe(403);
    vi.stubEnv("CARDANO_NETWORK", "mainnet");
    vi.stubEnv("NEXUM_HOST_MODE", "demo");
    expect((await lookup(request)).status).toBe(403);
    vi.stubEnv("NEXUM_HOST_MODE", "live");
    expect((await lookup(request, "https://wrong.example")).status).toBe(403);
    for (const invalid of [{wallet:{}}, {fees:"0"}, {amount:"0"}, {amount:"1.5"}, {slippage:99}, {asset:"MIN"}]) {
      expect((await lookup({...request, ...invalid})).status).toBe(400);
    }
    expect(fetch).not.toHaveBeenCalled();
    expect((await lookup(request)).status).toBe(200);
  });
});
