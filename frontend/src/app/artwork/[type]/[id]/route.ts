import type { NextRequest } from "next/server";
import { hostSettings } from "@/lib/host";
import { configuredNetwork } from "@/lib/server/chain";
import { loadLogo, tokenArtwork } from "@/lib/server/logos";
import { rateLimit, failure } from "@/lib/server/http";

export const runtime="nodejs";
export async function GET(req:NextRequest,context:{params:Promise<{type:string;id:string}>}){
  const {type,id}=await context.params;
  if(hostSettings().mode==="demo" || (type==="token" && configuredNetwork()!=="preprod")) return new Response(null,{status:403});
  try{
    rateLimit(req,"artwork",150);
    const item=type==="launch"?{image:await loadLogo(id).catch(()=>null),source:"studio"}:
      type==="token"?await tokenArtwork(id).catch(()=>null):null;
    if(!item?.image)return new Response(null,{status:404,headers:{"Cache-Control":"public, max-age=60, s-maxage=300"}});
    return new Response(new Uint8Array(item.image),{headers:{
      "Content-Type":"image/webp","X-Content-Type-Options":"nosniff","X-Logo-Source":item.source,
      "Cache-Control":type==="launch"?"public, max-age=31536000, immutable":"public, max-age=3600, s-maxage=21600, stale-while-revalidate=86400",
    }});
  }catch(error){return failure(error);}
}
