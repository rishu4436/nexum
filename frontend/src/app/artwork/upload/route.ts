import type { NextRequest } from "next/server";
import { creatorUnavailable } from "@/lib/server/discovery";
import { hostSettings,publicDiscoveryOnly } from "@/lib/host";
import { configuredNetwork } from "@/lib/server/chain";
import { readSession } from "@/lib/server/db";
import { ensureSameOrigin, failure, HttpError, json, rateLimit, readInput } from "@/lib/server/http";
import { normaliseLogo, storeLogo } from "@/lib/server/logos";
import { z } from "zod";

export const runtime="nodejs";

async function founder(request:NextRequest){
  const cookie=request.cookies.get("nexum-session")?.value;
  if(!cookie || !/^[a-f0-9]{64}$/.test(cookie))return false;
  const api=process.env.NEXUM_LIVE_API_ORIGIN?.trim();
  if(!api || hostSettings().mode!=="live")return readSession(cookie)?.network===configuredNetwork();
  // Authenticate with the same backend as the Studio project write.
  const origin=new URL(api);
  if(origin.protocol!=="https:" || origin.username || origin.password)return false;
  const result=await fetch(new URL("/api/auth/session",origin),{headers:{cookie:"nexum-session="+cookie},
    cache:"no-store",redirect:"error",signal:AbortSignal.timeout(10000)});
  return result.ok && (await result.json()).session?.network===configuredNetwork();
}
export async function POST(request:NextRequest){
  try{
    if(publicDiscoveryOnly()) throw creatorUnavailable();
    if(hostSettings().readOnly || hostSettings().mode==="demo")throw new HttpError(403,"Demo logos stay in your browser.");
    ensureSameOrigin(request);
    rateLimit(request,"studio-logos",12);
    if(!await founder(request))throw new HttpError(401,"Verify your founder wallet in Studio before uploading.");
    const {image,wallpaper}=z.object({wallpaper:z.boolean().optional(),image:z.string().max(490000).regex(/^data:image\/(?:png|webp);base64,[A-Za-z0-9+/]+=*$/)}).parse(await readInput(request));
    const bytes=await normaliseLogo(Buffer.from(image.slice(image.indexOf(",")+1),"base64"),wallpaper).catch(()=>{throw new HttpError(400,"Invalid token logo.");});
    return json({id:await storeLogo(bytes)},201);
  }catch(error){return failure(error);}
}
