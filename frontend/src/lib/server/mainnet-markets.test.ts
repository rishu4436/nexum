import { afterEach, expect, it, vi } from "vitest";
import { mainnetCandles } from "./mainnet-markets";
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
it("serves Mainnet health while refusing Preprod reads, signing and uploads on the Mainnet host",async()=>{
  vi.stubEnv("NEXUM_PUBLIC_NETWORK","mainnet");
  for(const route of ["/exchange/submit","/api/transactions/review","/artwork/upload","/api/launches"]){
    expect((await proxy(new NextRequest("https://main.test"+route))).status).toBe(403);
  }
  expect(await (await proxy(new NextRequest("https://main.test/api/health"))).json()).toMatchObject({network:"mainnet",readOnly:true});
});
it("opens the real wallet workspace on the Preprod Demo",()=>{
  vi.stubEnv("NEXUM_READ_ONLY","false");vi.stubEnv("NEXUM_PUBLIC_NETWORK","preprod");vi.stubEnv("NEXUM_HOST_MODE","demo");
  expect(hostSettings()).toMatchObject({mode:"live",preprodDemo:true,readOnly:false});
});
