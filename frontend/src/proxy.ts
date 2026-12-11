import { NextRequest, NextResponse } from "next/server";
import { campaignId,designSchema } from "@/lib/distribution";
import { launchId } from "@/lib/domain";

// Only the read-only preview may be framed. Wallet and Studio routes remain first-party.
export async function proxy(request:NextRequest){
  const response=NextResponse.next();
  const id=request.nextUrl.pathname.split("/")[2], backend=process.env.NEXUM_LIVE_API_ORIGIN;
  if(!launchId.safeParse(id).success||!backend||process.env.NEXUM_HOST_MODE!=="live")return response;
  const channel=campaignId(request.nextUrl.searchParams.get("campaign")??"");
  const host=new URL(backend);
  if(host.protocol!=="https:"||host.username||host.password)return response;
  try {
    const r=await fetch(new URL("/api/branding/"+id+"?campaign="+channel,host),{cache:"no-store",redirect:"error",signal:AbortSignal.timeout(4500)});
    if(!r.ok)return response;
    const parsed=designSchema.safeParse((await r.json()).design);
    if(!parsed.success||!parsed.data.site)return response;
    const origins=new Set([parsed.data.site]);
    for(const entry of (process.env.NEXUM_EMBED_ORIGINS||"http://localhost:4174,http://127.0.0.1:4174").split(",")){
      try{const u=new URL(entry);if(u.protocol==="https:"||(["localhost","127.0.0.1"].includes(u.hostname)&&u.protocol==="http:"))origins.add(u.origin);}catch{}
    }
    response.headers.set("Content-Security-Policy","frame-ancestors 'self' "+[...origins].join(" ")+"; base-uri 'self'; object-src 'none'");
  }catch{ /* Keep the static allowlist when the project cannot be checked. */ }
  return response;
}
export const config={matcher:"/embed/:path*"};
