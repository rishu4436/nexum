import "server-only";
import {blobVersion} from "./blob-version";
import { AsyncLocalStorage } from "node:async_hooks";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync,readFileSync,writeFileSync,rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { gzipSync,gunzipSync } from "node:zlib";
import { get,put } from "@vercel/blob";
import { HttpError } from "./request-body";

export const SNAPSHOT="studio/preprod/launch-v1.db.gz";
type Scope={database:DatabaseSync; flush:()=>Promise<void>};
const active=new AsyncLocalStorage<Scope>();
export const studioConnection=()=>active.getStore()?.database;
// Flush signed submission leases before contacting a provider. Never replay a write on conflict.
export async function checkpointStudio(){await active.getStore()?.flush();}
export function useHostedStudio(){
  return process.env.NEXUM_STUDIO_STORAGE==="private-blob" && process.env.CARDANO_NETWORK==="preprod" &&
    process.env.NEXUM_PUBLIC_NETWORK==="preprod" && ["live","demo"].includes(process.env.NEXUM_HOST_MODE??"");
}
const unavailable=()=>new HttpError(503,"Studio storage is unavailable. Please retry shortly.");
const changes=(db:DatabaseSync)=>db.prepare("SELECT total_changes() AS n").get()!.n;
// Request-local handles avoid sharing a WAL between concurrent invocations. No implicit empty store.
export async function withStudio<T>(handler:()=>Promise<T>,offline?:()=>Promise<T>):Promise<T>{
  if(!useHostedStudio()||active.getStore())return handler();
  const blob=await get(SNAPSHOT,{access:"private",useCache:false}).catch(()=>null);
  if(!blob||blob.statusCode!==200||!blob.blob.etag){
    if(offline)return offline();
    throw unavailable();
  }
  let etag=blobVersion(blob.blob.etag);
  const folder=mkdtempSync(join(tmpdir(),"nexum-studio-"));
  const path=join(folder,"studio.sqlite");
  let database:DatabaseSync|undefined;
  try{
    try{
      const bytes=await new Response(blob.stream).arrayBuffer();
      writeFileSync(path,gunzipSync(Buffer.from(bytes),{maxOutputLength:64*1024*1024}),{mode:0o600});
      database=new DatabaseSync(path);
      database.exec("PRAGMA journal_mode=DELETE; PRAGMA foreign_keys=ON;");
      if(!database.prepare("SELECT id FROM projects WHERE network='preprod' AND published=1 LIMIT 1").get())throw unavailable();
    }catch{
      if(offline)return offline();
      throw unavailable();
    }
    const db=database;
    let saved=changes(db);
    async function flush(){
      const n=changes(db);
      if(n===saved)return;
      if(db.isTransaction)throw unavailable();
      const data=readFileSync(path);
      if(data.byteLength>64*1024*1024)throw unavailable();
      try{
        const next=await put(SNAPSHOT,gzipSync(data),{access:"private",contentType:"application/octet-stream",
          addRandomSuffix:false,allowOverwrite:true,ifMatch:etag});
        etag=next.etag;saved=n;
      }catch(e){
        if(/precondition|condition.*failed|412/i.test(String(e)))throw new HttpError(409,"Studio changed in another request. Refresh before continuing.");
        throw unavailable();
      }
    }
    return await active.run({database:db,flush},async()=>{
      const result=await handler();
      await flush();
      return result;
    });
  }finally{
    database?.close();
    rmSync(folder,{recursive:true,force:true});
  }
}
