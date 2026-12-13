import "server-only";
import {blobVersion} from "./blob-version";
import { get, put } from "@vercel/blob";
import { localExchangeLedger,saveLocalExchangeLedger } from "./db";
import { HttpError } from "./http";
import type { Operation,Participants,Rules,Summary } from "../booster";

export type VaultRef={hash:string;index:number};
export type Pending={
  kind:Operation; hash:string; signed:string; end:number;
  first:VaultRef & {address:string}; next?:VaultRef; key:string; amount:string;
};
export type Campaign={
  rules:Rules; members:Participants; funding?:string; remaining:string; ref?:VaultRef;
  finalized?:number; pending?:Pending; recovered?:string;
};
const local=()=>!process.env.VERCEL && !process.env.BLOB_READ_WRITE_TOKEN;
const path=(network:string,id:string)=>"boosters/v1/"+network+"/"+id+".json";
async function load<T>(key:string):Promise<{data?:T;etag?:string}> {
  if(local()){
    const row=localExchangeLedger(key);
    return row?{data:JSON.parse(row.data),etag:String(row.revision)}:{};
  }
  const res=await get(key,{access:"private",useCache:false});
  if(!res)return {};
  if(res.statusCode!==200)throw new HttpError(503,"Booster storage is unavailable.");
  return {data:await new Response(res.stream).json(),etag:blobVersion(res.blob.etag)};
}
// Mutations run again on a lost compare-and-swap. No signing, provider reads or submission in callbacks.
async function write<T>(key:string,change:(previous?:T)=>T):Promise<T> {
  for(let i=0;i<5;i++){
    const {data,etag}=await load<T>(key);
    const next=change(data), raw=JSON.stringify(next);
    if(local()){
      if(saveLocalExchangeLedger(key,etag?Number(etag):undefined,raw))return next;
    }else try {
      await put(key,raw,{access:"private",addRandomSuffix:false,allowOverwrite:!!etag,
        ...(etag?{ifMatch:etag}:{}),contentType:"application/json"});
      return next;
    }catch(e){if(!/precondition|already exists|condition.*failed/i.test(String(e)))throw e;}
  }
  throw new HttpError(409,"Campaign changed. Refresh and try again.");
}
export function required(c?:Campaign){
  if(!c)throw new HttpError(404,"Campaign unavailable on this network.");
  return c;
}
export async function getCampaign(network:string,id:string){
  return required((await load<Campaign>(path(network,id))).data);
}
export function changeCampaign(r:Rules,change:(previous?:Campaign)=>Campaign){
  return write<Campaign>(path(r.network,r.id),change);
}
export async function directory(network:string){
  return (await load<Summary[]>(path(network,"directory"))).data??[];
}
export async function publish(c:Campaign){
  if(!c.funding)return;
  const row={rules:c.rules,funding:c.funding};
  const key=path(c.rules.network,"directory");
  if((await directory(c.rules.network)).some(a=>a.rules.id===c.rules.id))return;
  await write<Summary[]>(key,(entries=[])=>entries.some(a=>a.rules.id===c.rules.id)?entries:[row,...entries]);
}
