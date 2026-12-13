import { afterEach, expect, it, vi } from "vitest";
import { MIN } from "../swap";
import { getTokenDecimals, tokenDecimalsBatch } from "./token-decimals";

vi.mock("server-only", () => ({}));
afterEach(() => vi.unstubAllGlobals());
const mainnet = "29d222ce763455e3d7a09a665ce554f00ac89d2e99a1a83d267170c64d494e";
const sameTicker = "ab".repeat(28) + "4d494e";
const token = { token_id: mainnet, is_verified: true, ticker: "MIN", decimals: 6 };

it("does not infer a scale from a ticker, asset on another network, or a malformed ID", async () => {
  const request = vi.fn();
  vi.stubGlobal("fetch", request);
  expect(await getTokenDecimals("lovelace", "mainnet")).toBe(6);
  expect(await getTokenDecimals(MIN, "preprod")).toBe(6);
  expect(await getTokenDecimals(mainnet, "preprod")).toBeNull();
  expect(await getTokenDecimals(mainnet, "yaci")).toBeNull();
  expect(await getTokenDecimals("MIN", "mainnet")).toBeNull();
  expect(request).not.toHaveBeenCalled();
});

it("uses exact matching verified Mainnet metadata for each wallet asset including zero decimals", async () => {
  const zero = "ef".repeat(28);
  const request = vi.fn().mockResolvedValue(Response.json({tokens: [token, {...token, token_id: zero, decimals: 0}]}));
  vi.stubGlobal("fetch", request);
  expect(await tokenDecimalsBatch([zero, mainnet, sameTicker, MIN], "mainnet")).toEqual({
    [mainnet]: 6, [zero]: 0, [sameTicker]: null, [MIN]: null
  });
  expect(request).toHaveBeenCalledTimes(1);
  expect(JSON.parse(request.mock.calls[0][1].body)).toEqual({query:"", assets:[zero, mainnet, sameTicker, MIN], only_verified:true});
});

it("falls back to raw units on failure or ambiguous metadata", async () => {
  const request = vi.fn();
  vi.stubGlobal("fetch", request);
  for (const tokens of [[token, token], [{...token, is_verified:false}], ...[null, -1, 1.5, 20, "6"].map(decimals => [{...token, decimals}])]) {
    request.mockResolvedValueOnce(Response.json({ tokens }));
    expect(await getTokenDecimals(mainnet, "mainnet")).toBeNull();
  }
  request.mockRejectedValueOnce(new Error("offline"));
  expect(await getTokenDecimals(mainnet, "mainnet")).toBeNull();
});
