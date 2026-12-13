import { afterEach, expect, it, vi } from "vitest";
import { mainnetCandles, mainnetPools } from "./mainnet-markets";
import { dexFor, lpUnit } from "./minswap-network";
import { proxy } from "@/proxy";
import { NextRequest } from "next/server";
import { hostSettings } from "../host";
vi.mock("server-only",()=>({}));
afterEach(()=>{vi.unstubAllEnvs();vi.unstubAllGlobals();});
it("scopes paid data to the selected Cardano pool and orders OHLCV chronologically",async()=>{
  vi.stubEnv("COINGECKO_PRO_API_KEY","test-only");
  const get=vi.fn().mockResolvedValue(Response.json({data:{attributes:{ohlcv_list:[[90,3,4,2,3,9],[1,2,4,2,3,12]]}}}));
  vi.stubGlobal("fetch",get);
  const id="ab".repeat(56);
  const bars=await mainnetCandles(id,false);
  expect(bars.map(b=>[b.time,b.volume])).toEqual([[1000,12],[90000,9]]);
  expect(get.mock.calls[0][0]).toContain("https://pro-api.coingecko.com/api/v3/onchain/networks/cardano/pools/"+id+"/ohlcv/hour");
  expect(get.mock.calls[0][1].headers).toEqual({"x-cg-pro-api-key":"test-only"});
  await expect(mainnetCandles("../x",false)).rejects.toThrow();
  expect(get).toHaveBeenCalledTimes(1);
});
it("quotes and charts the paired token when ADA is listed first",async()=>{
  const asset="8ebb4f0eb39543cdab83eb35f5f194798817eaaa3061872b4101efdb0014df104d4554455241";
  const id=lpUnit(asset,dexFor("mainnet").policy);
  const get=vi.fn().mockResolvedValueOnce(Response.json({data:[{
    attributes:{address:id,name:"ADA / METERA",base_token_price_usd:"0.13",quote_token_price_usd:"0.000015",volume_usd:{h24:"1"},reserve_in_usd:"5"},
    relationships:{dex:{data:{id:"minswap"}},base_token:{data:{id:"cardano_0x"}},quote_token:{data:{id:"cardano_"+asset}}}
  }],included:[{id:"cardano_"+asset,attributes:{image_url:"https://example.com/metera.png"}}]}))
    .mockResolvedValueOnce(Response.json({data:{attributes:{ohlcv_list:[]}}}));
  vi.stubGlobal("fetch",get);
  const [market]=await mainnetPools();
  expect(market).toMatchObject({price:"0.000015",priceSide:"quote",swapAsset:asset,image:"https://example.com/metera.png"});
  await mainnetCandles(id,false,market.priceSide);
  expect(get.mock.calls[1][0]).toContain("&token=quote");
});
it("serves Mainnet health while refusing Preprod reads, signing and uploads on the Mainnet host",async()=>{
  vi.stubEnv("NEXUM_PUBLIC_NETWORK","mainnet");
  for(const route of ["/api/transactions/review","/artwork/upload","/api/launches"]){
    expect((await proxy(new NextRequest("https://main.test"+route))).status).toBe(403);
  }
  expect((await proxy(new NextRequest("https://main.test/api/health"))).headers.get("x-middleware-rewrite")).toBe("https://main.test/exchange/health");
});
it("opens the real wallet workspace on the Preprod Demo",()=>{
  vi.stubEnv("NEXUM_READ_ONLY","false");vi.stubEnv("NEXUM_PUBLIC_NETWORK","preprod");vi.stubEnv("NEXUM_HOST_MODE","demo");
  expect(hostSettings()).toMatchObject({mode:"live",preprodDemo:true,readOnly:false});
});
