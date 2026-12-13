import {expect,it,vi,afterEach} from "vitest";
import {mkdtempSync,readFileSync,rmSync} from "node:fs";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {DatabaseSync} from "node:sqlite";
import {gzipSync} from "node:zlib";
import {withStudio,checkpointStudio,studioConnection} from "./studio-snapshot";
import {get,put} from "@vercel/blob";

vi.mock("server-only",()=>({}));
vi.mock("@vercel/blob",()=>({get:vi.fn(),put:vi.fn()}));
afterEach(()=>{vi.unstubAllEnvs();vi.resetAllMocks();});
function setup(){
  vi.stubEnv("NEXUM_STUDIO_STORAGE","private-blob");
  vi.stubEnv("CARDANO_NETWORK","preprod");
  vi.stubEnv("NEXUM_PUBLIC_NETWORK","preprod");
  vi.stubEnv("NEXUM_HOST_MODE","demo");
}
it("uses isolated handles and conditional writes, persisting submission intent before delivery",async()=>{
  setup();
  const dir=mkdtempSync(join(tmpdir(),"studio-fixture-"));
  const file=join(dir,"test.db");
  const db=new DatabaseSync(file);
  db.exec("CREATE TABLE projects(id TEXT,network TEXT,published INTEGER); INSERT INTO projects VALUES('a','preprod',1);");
  db.close();
  let bytes=gzipSync(readFileSync(file)),version=1;
  rmSync(dir,{recursive:true,force:true});
  vi.mocked(get).mockImplementation(async()=>({statusCode:200,stream:new Response(new Uint8Array(bytes)).body,blob:{etag:'W/"'+version+'"'}} as Awaited<ReturnType<typeof get>>));
  vi.mocked(put).mockImplementation(async(_name,data,opts)=>{
    if(opts?.ifMatch!=='"'+version+'"')throw new Error("Precondition failed");
    expect(opts.access).toBe("private");
    bytes=Buffer.from(data as Buffer);
    return {etag:'"'+(++version)+'"'} as Awaited<ReturnType<typeof put>>;
  });
  const write=()=>studioConnection()!.exec("INSERT INTO projects VALUES('new','preprod',1)");
  const read=()=>Number(studioConnection()!.prepare("SELECT COUNT(*) AS n FROM projects").get()!.n);
  await withStudio(async()=>{
    write();
    await checkpointStudio();
    expect(version).toBe(2);
    write();
  });
  expect(version).toBe(3);
  expect(await withStudio(async()=>read())).toBe(3);
  expect(put).toHaveBeenCalledTimes(2);
  const gate=Promise.withResolvers<void>();
  const opened=Promise.withResolvers<void>();
  const stale=withStudio(async()=>{opened.resolve();await gate.promise;write();});
  await opened.promise;
  await withStudio(async()=>write());
  gate.resolve();
  await expect(stale).rejects.toThrow(/another request/);
  expect(await withStudio(async()=>read())).toBe(4);
  expect(studioConnection()).toBeUndefined();
});
it("never initializes an empty database on storage failure",async()=>{
  setup();
  vi.mocked(get).mockImplementation(async()=>({statusCode:200,stream:new Response("invalid archive").body,blob:{etag:"1"}} as Awaited<ReturnType<typeof get>>));
  await expect(withStudio(async()=>true)).rejects.toThrow(/unavailable/);
  expect(await withStudio(async()=>true,async()=>false)).toBe(false);
  vi.mocked(get).mockResolvedValue(null);
  await expect(withStudio(async()=>true)).rejects.toThrow(/unavailable/);
  expect(await withStudio(async()=>true,async()=>false)).toBe(false);
  expect(put).not.toHaveBeenCalled();
});
