import {afterEach,expect,it,vi} from "vitest";
import {NextRequest} from "next/server";
import {GET,POST} from "../../app/api/[...path]/route";
import {publishedProjects} from "./db";
import {readLaunch} from "./chain";

vi.mock("server-only",()=>({}));
vi.mock("./db",async original=>({...await original<typeof import("./db")>(),publishedProjects:vi.fn(()=>{throw Error("unexpected local database access")})}));
vi.mock("./chain",async original=>({...await original<typeof import("./chain")>(),getChain:vi.fn(async()=>({name:"preprod"})),providerConfigured:()=>true,readLaunch:vi.fn(async()=>({id:"sale",claims:[]}))}));
afterEach(()=>{vi.unstubAllEnvs();vi.unstubAllGlobals();vi.clearAllMocks();vi.useRealTimers();});

const id="preprod-v2-"+"ab".repeat(32)+"-0";
const profile={launchId:id,owner:"addr_test1"+"a".repeat(50),metadata:{name:"Launch",description:"Published profile",symbol:"ABC"},mintTx:null,vesting:null,vestingIndex:null,vestingTx:null};
const context=(...path:string[])=>({params:Promise.resolve({path})});
function hosted(origin:string) {
  vi.stubEnv("NEXUM_HOST_MODE","demo");
  vi.stubEnv("NEXUM_PUBLIC_NETWORK","preprod");
  vi.stubEnv("CARDANO_NETWORK","preprod");
  vi.stubEnv("NEXUM_READ_ONLY","false");
  vi.stubEnv("NEXUM_APP_ORIGIN","https://example.org");
  vi.stubEnv("NEXUM_LIVE_API_ORIGIN",origin);
  vi.stubEnv("NEXUM_DISCOVERY_CATALOG",JSON.stringify([profile]));
}
const healthy={ok:true,network:"preprod",transactionsEnabled:true,providerConfigured:true};
const directory={network:"preprod",launches:[{id,network:"preprod"}]};
const cookie="nexum-session="+"ab".repeat(32);
const req = new NextRequest("https://example.org/api/launches",{headers:{origin:"https://example.org",cookie:cookie+"; secret=other"}});

it("serves the published Preprod directory and Passport while protecting creator writes",async()=>{
  hosted("https://offline.example");
  const upstream=vi.fn().mockRejectedValue(new Error("offline"));
  vi.stubGlobal("fetch",upstream);
  expect(await (await GET(req,context("launches"))).json()).toMatchObject({availability:"available",launches:[{id:"sale"}]});
  expect(await (await GET(req,context("launches",id,"passport"))).json()).toHaveProperty("claims");
  expect(readLaunch).toHaveBeenCalledWith({name:"preprod"},id,profile);
  expect(publishedProjects).not.toHaveBeenCalled();
  expect((await GET(req,context("studio","projects"))).status).toBe(503);
  expect((await POST(req,context("transactions","submit"))).status).toBe(503);
  expect(await (await GET(req,context("health"))).json()).toMatchObject({transactionsEnabled:false});
  expect(upstream).toHaveBeenCalledTimes(1);
});

it.each(["", "http://api.example", "https://example.org", "https://127.0.0.1", "https://api.internal", "https://user@api.example", "https://api.example/path"])("rejects an unavailable or unsuitable launch origin %s without sending any request",async origin=>{
  hosted(origin);
  const upstream=vi.fn();
  vi.stubGlobal("fetch",upstream);
  expect((await GET(req,context("auth","session"))).status).toBe(503);
  expect((await POST(req,context("studio","projects"))).status).toBe(503);
  expect(upstream).not.toHaveBeenCalled();
});

it.each([
  ["network", {...healthy,network:"mainnet"}, healthy, directory],
  ["readonly", {...healthy,transactionsEnabled:false}, healthy, directory],
  ["provider", {...healthy,providerConfigured:false}, healthy, directory],
  ["unready", healthy, {ok:false}, directory],
  ["empty", healthy, healthy, {...directory,launches:[]}],
  ["unrelated", healthy, healthy, {...directory,launches:[{network:"preprod",id:"other"}]}],
] as const)("keeps sessions private when the backend check fails (%s)",async (reason,health,ready,launches)=>{
  hosted("https://"+reason+".example");
  const upstream=vi.fn(async (url:string,init:RequestInit)=>{
    expect(init.redirect).toBe("error");
    expect(new Headers(init.headers).has("cookie")).toBe(false);
    return Response.json(url.endsWith("/health")?health:url.endsWith("/ready")?ready:launches);
  });
  vi.stubGlobal("fetch",upstream);
  expect((await GET(req,context("auth","session"))).status).toBe(503);
  expect((await POST(req,context("transactions","submit"))).status).toBe(503);
  expect(upstream.mock.calls.every(([url])=>/\/(health|ready|launches)$/.test(url))).toBe(true);
});

it("recovers only the original Preprod launch service and forwards one session without unrelated cookies",async()=>{
  vi.useFakeTimers({toFake:["Date"]});
  hosted("https://recovered.example");
  const upstream=vi.fn(async(url:string,init:RequestInit)=>{
    expect(init.redirect).toBe("error");
    if(url.endsWith("/auth/session")){
      expect(new Headers(init.headers).get("cookie")).toBe(cookie);
      return Response.json({session:{address:profile.owner}});
    }
    if(url.endsWith("/auth/verify")){
      expect(init.method).toBe("POST");
      expect(new Headers(init.headers).get("origin")).toBe("https://example.org");
      return Response.json({address:profile.owner},{headers:{"set-cookie":cookie+"; Path=/; HttpOnly; Secure"}});
    }
    expect(new Headers(init.headers).has("cookie")).toBe(false);
    return Response.json(url.endsWith("/launches")?directory:healthy);
  }).mockRejectedValueOnce(new TypeError("offline"));
  vi.stubGlobal("fetch",upstream);
  expect((await GET(req,context("studio"))).status).toBe(503);
  vi.setSystemTime(Date.now()+16_000);
  expect(await (await GET(req,context("health"))).json()).toMatchObject({transactionsEnabled:true});
  expect(await (await GET(req,context("launches"))).json()).toEqual(directory);
  expect(await (await GET(req,context("auth","session"))).json()).toHaveProperty("session.address",profile.owner);
  const post=(origin:string)=>new NextRequest("https://example.org/api/auth/verify",{method:"POST",headers:{origin},body:"{}"});
  expect((await POST(post("https://other.example"),context("auth","verify"))).status).toBe(403);
  const auth=await POST(post("https://example.org"),context("auth","verify"));
  expect(auth.headers.get("set-cookie")).toContain(cookie);
  expect(publishedProjects).not.toHaveBeenCalled();
  upstream.mockRejectedValueOnce(new Error("timeout"));
  expect((await POST(post("https://example.org"),context("transactions","submit"))).status).toBe(503);
  expect(upstream.mock.calls.filter(([url])=>url.endsWith("/submit"))).toHaveLength(1);
});

it("retains the catalog if a previously healthy directory loses its launches",async()=>{
  hosted("https://drift.example");
  const upstream=vi.fn().mockResolvedValueOnce(Response.json(healthy)).mockResolvedValueOnce(Response.json(healthy))
    .mockResolvedValueOnce(Response.json(directory)).mockResolvedValueOnce(Response.json({...directory,launches:[]}));
  vi.stubGlobal("fetch",upstream);
  expect(await (await GET(req,context("health"))).json()).toMatchObject({transactionsEnabled:true});
  expect(await (await GET(req,context("launches"))).json()).toMatchObject({launches:[{id:"sale"}]});
  expect(readLaunch).toHaveBeenCalledWith({name:"preprod"},id,profile);
  expect(publishedProjects).not.toHaveBeenCalled();
});

it("never switches a hosted frontend to local launch storage or forwards across networks",async()=>{
  hosted("");
  vi.stubEnv("NEXUM_DISCOVERY_CATALOG","");
  const upstream=vi.fn();
  vi.stubGlobal("fetch",upstream);
  expect((await GET(req,context("studio"))).status).toBe(503);
  expect((await POST(req,context("auth","verify"))).status).toBe(503);
  hosted("https://api.example");
  vi.stubEnv("NEXUM_READ_ONLY","true");
  expect((await POST(req,context("transactions","submit"))).status).toBe(503);
  vi.stubEnv("NEXUM_READ_ONLY","false");
  vi.stubEnv("CARDANO_NETWORK","mainnet");
  expect((await GET(req,context("studio"))).status).toBe(403);
  expect((await POST(req,context("transactions","submit"))).status).toBe(403);
  expect(upstream).not.toHaveBeenCalled();
  expect(publishedProjects).not.toHaveBeenCalled();
});
