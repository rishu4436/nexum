import {afterEach,expect,it,vi} from "vitest";
import {NextRequest} from "next/server";
import {GET,POST} from "../../app/api/[...path]/route";
import {publishedProjects} from "./db";
import {readLaunch} from "./chain";
import config from "../../../next.config";

vi.mock("server-only",()=>({}));
vi.mock("./db",async original=>({...await original<typeof import("./db")>(),publishedProjects:vi.fn(()=>{throw Error("unexpected local database access")})}));
vi.mock("./chain",async original=>({...await original<typeof import("./chain")>(),getChain:vi.fn(async()=>({name:"preprod"})),providerConfigured:()=>true,readLaunch:vi.fn(async()=>({id:"sale",claims:[]}))}));
afterEach(()=>{vi.unstubAllEnvs();vi.clearAllMocks();});

it("serves the published Preprod directory and Passport while protecting creator writes",async()=>{
  const id="preprod-v2-"+"ab".repeat(32)+"-0";
  const profile={launchId:id,owner:"addr_test1"+"a".repeat(50),metadata:{name:"Launch",description:"Published profile",symbol:"ABC"},mintTx:null,vesting:null,vestingIndex:null,vestingTx:null};
  vi.stubEnv("NEXUM_HOST_MODE","live");
  vi.stubEnv("CARDANO_NETWORK","preprod");
  vi.stubEnv("NEXUM_LIVE_API_ORIGIN","https://offline.example");
  vi.stubEnv("NEXUM_DISCOVERY_CATALOG",JSON.stringify([profile]));
  expect(await config.rewrites!()).toEqual([]);
  const req=new NextRequest("https://example.org/api/launches");
  const context=(...path:string[])=>({params:Promise.resolve({path})});
  expect(await (await GET(req,context("launches"))).json()).toMatchObject({availability:"available",launches:[{id:"sale"}]});
  expect(await (await GET(req,context("launches",id,"passport"))).json()).toHaveProperty("claims");
  expect(readLaunch).toHaveBeenCalledWith({name:"preprod"},id,profile);
  expect(publishedProjects).not.toHaveBeenCalled();
  expect((await GET(req,context("studio","projects"))).status).toBe(503);
  expect((await POST(req,context("transactions","submit"))).status).toBe(503);
  vi.stubEnv("NEXUM_DISCOVERY_CATALOG","");
  expect(await config.rewrites!()).toHaveProperty("beforeFiles");
});
