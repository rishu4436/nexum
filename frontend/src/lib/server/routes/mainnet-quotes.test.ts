import {expect,it,vi} from "vitest";
import {externalRoutes} from "./index";
import {getTokenDecimals} from "../token-decimals";

vi.mock("server-only",()=>({}));
it.skipIf(process.env.NEXUM_CHECK_QUOTES!=="1")("reads Mainnet metadata and compares real quotes without an address",async()=>{
  const asset="29d222ce763455e3d7a09a665ce554f00ac89d2e99a1a83d267170c64d494e";
  const decimals=await getTokenDecimals(asset,"mainnet");
  expect(decimals).toBe(6);
  const quotes=await externalRoutes({asset,amount:"100000000",decimals,slippage:50,side:"buy"});
  console.info("Validated providers",quotes.routes.map(r=>r.provider),"unavailable",quotes.unavailable);
  expect(quotes.routes.length).toBeGreaterThan(0);
  for(const quote of quotes.routes)expect(BigInt(quote.minimum)).toBeGreaterThan(0n);
},30000);
