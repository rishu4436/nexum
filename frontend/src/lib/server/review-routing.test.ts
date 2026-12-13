import { NextRequest } from "next/server";
import { afterEach,expect,it,vi } from "vitest";
import {proxy} from "../../proxy";
vi.mock("server-only",()=>({}));

afterEach(()=>vi.unstubAllEnvs());
it("blocks legacy swap creation at the hosted boundary and forwards intact sale reviews",async()=>{
  vi.stubEnv("NEXUM_HOST_MODE","live");
  vi.stubEnv("NEXUM_LIVE_API_ORIGIN","https://api.example");
  const request=(action:string)=>new NextRequest("https://app.example/api/transactions/review",{method:"POST",body:JSON.stringify({action})});
  expect((await proxy(request("swap"))).status).toBe(409);
  const sale=request("contribute");
  expect((await proxy(sale)).headers.get("x-middleware-next")).toBe("1");
  expect(await sale.json()).toEqual({action:"contribute"});
});
