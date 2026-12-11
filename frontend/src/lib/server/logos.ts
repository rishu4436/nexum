import "server-only";
import sharp from "sharp";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { get, put } from "@vercel/blob";
import { DemeterProvider, validDemeterKey } from "nexum-off-chain/demeter";
import { logoKey } from "../logos";
import { unitPattern } from "../swap";
import { HttpError } from "./http";

const MAX = 2*1024*1024;
export async function normaliseLogo(input:Buffer,wallpaper=false) {
  if(!input.length || input.length>MAX) throw new Error("Invalid image size");
  const image=sharp(input,{limitInputPixels:16_777_216,failOn:"warning"});
  const meta=await image.metadata();
  if(!["png","jpeg","webp"].includes(meta.format) || (meta.pages??1)>1 || !meta.width || !meta.height)
    throw new Error("Unsupported image");
  if(wallpaper)return image.rotate().resize(960,320,{fit:"cover"}).webp({quality:88}).toBuffer();
  return image.rotate().resize(256,256,{fit:"contain",background:"#00000000"}).webp({quality:91}).toBuffer();
}
export const logoDigest=(bytes:Buffer)=>createHash("sha256").update(bytes).digest("base64url");
const directory=()=>resolve(/* turbopackIgnore: true */ process.env.NEXUM_DATA_DIR || ".nexum","logos");
export async function storeLogo(bytes:Buffer) {
  const id=logoDigest(bytes);
  if (process.env.BLOB_READ_WRITE_TOKEN) {
    await put("logos/"+id+".webp",bytes,{access:"private",contentType:"image/webp",addRandomSuffix:false,allowOverwrite:true});
  } else {
    if(process.env.VERCEL)throw new HttpError(503,"Logo storage is unavailable. Your draft has been preserved.");
    await mkdir(directory(),{recursive:true});
    await writeFile(resolve(directory(),id+".webp"),bytes);
  }
  return id;
}
export async function loadLogo(id:string) {
  if(!logoKey.test(id))return null;
  let bytes:Buffer;
  if(process.env.BLOB_READ_WRITE_TOKEN){
    const blob=await get("logos/"+id+".webp",{access:"private"});
    if(!blob?.stream || blob.statusCode!==200)return null;
    bytes=Buffer.from(await new Response(blob.stream).arrayBuffer());
  }else{
    if(process.env.VERCEL)return null;
    bytes=await readFile(resolve(directory(),id+".webp"));
  }
  return logoDigest(bytes)===id?bytes:null;
}

type Metadata={subject?:string;logo?:unknown;image?:unknown;metadata?:{logo?:unknown};onchain_metadata?:{image?:unknown;logo?:unknown}};
function valueOf(value:unknown){
  if(value && typeof value==="object" && "value" in value) value=value.value;
  if(Array.isArray(value) && value.every(s=>typeof s==="string"))value=value.join("");
  return typeof value==="string"?value.trim():"";
}
export function artworkUrl(link:string) {
  const path=link.replace(/^ipfs:\/\/(?:ipfs\/)?/,"").replace(/^https:\/\/[^/]+\/ipfs\//,"");
  if(/^(?:Qm[1-9A-HJ-NP-Za-km-z]{44}|b[a-z2-7]{30,100})(?:\/[a-zA-Z0-9_.\/-]+)?$/.test(path) && !path.includes(".."))
    return "https://ipfs.filebase.io/ipfs/"+path;
  if(/^ar:\/\/[\w-]{43}$/.test(link))return "https://arweave.net/"+link.slice(5);
  try{
    const url=new URL(link);
    if(url.protocol==="https:" && !url.username && !url.password && !url.port &&
      ["ipfs.io","cloudflare-ipfs.com","gateway.pinata.cloud","arweave.net","raw.githubusercontent.com","plunder.wtf"].includes(url.hostname))return url.href;
  }catch{ /* Not a supported metadata URL. */ }
}
async function bounded(url:string){
  const response=await fetch(url,{signal:AbortSignal.timeout(3800),redirect:"error",cache:"no-store"});
  if(!response.ok || !response.body || Number(response.headers.get("content-length"))>MAX) return null;
  const reader=response.body.getReader(), parts:Buffer[]=[];
  let length=0;
  for(;;){
    const {value,done}=await reader.read();
    if(done)break;
    if((length+=value.length)>MAX){await reader.cancel();return null;}
    parts.push(Buffer.from(value));
  }
  return Buffer.concat(parts);
}
export async function metadataImage(data:Metadata,subject:string){
  if(data.subject!==undefined && data.subject!==subject)return null;
  for(const entry of [data.logo,data.metadata?.logo,data.onchain_metadata?.logo,data.onchain_metadata?.image,data.image]){
    const src=valueOf(entry);
    if(!src || src.length>MAX)continue;
    try {
      const url=artworkUrl(src);
      const base=src.replace(/^data:image\/(?:png|jpeg|webp);base64,/i,"");
      if(url?.startsWith("https://ipfs.filebase.io/ipfs/")){
        for (const gateway of ["ipfs.filebase.io","gateway.pinata.cloud"]) {
          try{
            const file=await bounded(url.replace("ipfs.filebase.io",gateway));
            if(file)return await normaliseLogo(file);
          }catch{ /* Use the same CID on the alternate gateway. */ }
        }
        continue;
      }
      const buf=url ? await bounded(url) : /^(?:iVBOR|\/9j\/|UklGR)[A-Za-z0-9+/]*={0,2}$/.test(base) ? Buffer.from(base,"base64") : null;
      if(buf)return await normaliseLogo(buf);
    }catch{ /* A broken entry must not suppress another valid source. */ }
  }
  return null;
}
export async function tokenArtwork(unit:string){
  if(!unitPattern.test(unit))return null;
  // The Cardano Foundation's Preprod registry combines CIP-26 and CIP-68.
  const raw=await bounded("https://preprod.tokens.cardano.org/metadata/"+unit).catch(()=>null);
  if(raw){
    try{
      const data=JSON.parse(raw.toString("utf8")) as Metadata;
      const image=data.subject===unit && await metadataImage(data,unit);
      if(image)return {image,source:"registry"};
    }catch{ /* Fall through to the Preprod asset record. */ }
  }
  const key=process.env.DEMETER_API_KEY?.trim();
  if(!key || !validDemeterKey(key))return null;
  const provider=new DemeterProvider("preprod",key);
  const data=await provider.get<Metadata & {asset:string}>("assets/"+unit);
  if(data.asset!==unit)return null;
  const image=await metadataImage(data,unit);
  return image?{image,source:"cardano"}:null;
}
