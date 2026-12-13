import {it,expect,vi} from "vitest";
import {DatabaseSync} from "node:sqlite";
import {mkdtempSync} from "node:fs";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {NextRequest} from "next/server";
import {GET} from "@/app/api/[...path]/route";
import {publishedProjects} from "./db";

vi.mock("server-only",()=>({}));
// Opt-in. Read only the published project rows. No sessions, wallet history, or writes to the source.
it.skipIf(process.env.NEXUM_CHECK_CATALOG!=="1")("recovers the published directory from Preprod with the original launch IDs",async()=>{
  process.loadEnvFile(".env.local");
  const dir=process.env.NEXUM_DATA_DIR;
  if(!dir)throw new Error("Provide the existing launch data directory.");
  const source=new DatabaseSync(join(dir,"nexum.sqlite"),{readOnly:true});
  const columns="id,owner,network,metadata,terms,vesting,launch_id,mint_tx,vesting_tx,vesting_index,published,updated";
  const rows=source.prepare("SELECT "+columns+" FROM projects WHERE network='preprod' AND published=1").all();
  source.close();
  expect(rows.length).toBeGreaterThan(0);
  const temporary=mkdtempSync(join(tmpdir(),"nexum-recovery-"));
  vi.stubEnv("NEXUM_DATA_DIR",temporary);
  vi.stubEnv("CARDANO_NETWORK","preprod");
  vi.stubEnv("NEXUM_PUBLIC_NETWORK","preprod");
  vi.stubEnv("NEXUM_HOST_MODE","live");
  for(const name of ["VERCEL","NEXUM_DISCOVERY_CATALOG","NEXUM_LIVE_API_ORIGIN","NEXUM_READ_ONLY"])
    vi.stubEnv(name,"");
  expect(publishedProjects("preprod")).toHaveLength(0);
  const db=new DatabaseSync(join(temporary,"nexum.sqlite"));
  const insert=db.prepare("INSERT INTO projects ("+columns+") VALUES (?,?,?,?,?,?,?,?,?,?,?,?)");
  for(const row of rows)insert.run(...columns.split(",").map(name=>row[name]));
  db.close();
  async function read(...path:string[]){
    return GET(new NextRequest("https://launch.example/api/"+path.join("/")),{params:Promise.resolve({path})});
  }
  expect(await (await read("health")).json()).toMatchObject({network:"preprod",transactionsEnabled:true});
  expect((await read("ready")).status).toBe(200);
  const list=await (await read("launches")).json();
  expect(list.availability).toBe("available");
  const ids=list.launches.map((sale:{id:string})=>sale.id);
  expect(ids).toEqual(expect.arrayContaining(rows.map(row=>row.launch_id)));
  const passport=await read("launches",ids[0],"passport");
  expect(passport.status).toBe(200);
  expect((await read("studio")).status).toBe(401);
},60000);
