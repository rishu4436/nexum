import { NextRequest, NextResponse } from "next/server";
import { campaignId,designSchema } from "./lib/distribution";
import { HttpError, readInput } from "./lib/server/request-body";
import { hostSettings, mainnetMarketsHost } from "./lib/host";
import { verifiedLaunchBackend } from "./lib/server/launch-backend";
import { useHostedStudio,withStudio } from "./lib/server/studio-snapshot";
import { campaignBelongs,designFor,projectForLaunch } from "./lib/server/db";
import { launchId } from "./lib/domain";

// Only the read-only preview may be framed. Wallet and Studio routes remain first-party.
export async function proxy(request:NextRequest){
  const response=NextResponse.next();
  if(mainnetMarketsHost()){
    const path=request.nextUrl.pathname;
    if(path.startsWith("/exchange/"))return response;
    if(path==="/api/health") return NextResponse.rewrite(new URL("/exchange/health",request.url));
    if(["/api/","/artwork/"].some(prefix=>path.startsWith(prefix))) return NextResponse.json({error:"This endpoint is unavailable on the Mainnet site. Protected launch services use Preprod."},{status:403});
    return response;
  }
  if(request.nextUrl.pathname.startsWith("/api/transactions/review")){
    if(request.method!=="POST" || hostSettings().mode!=="live" || !process.env.NEXUM_LIVE_API_ORIGIN) return response;
    // The persistent sale API can be deployed independently of the hosted exchange.
    try{
      const body=await readInput(request.clone());
      if(body && typeof body==="object" && "action" in body && body.action==="swap"){
        return NextResponse.json({error:"Review swaps in Trade to see the current platform fee."},{status:409});
      }
      return response;
    }catch(error){
      return NextResponse.json({error:error instanceof HttpError?error.message:"Invalid review request."},
        {status:error instanceof HttpError?error.status:400});
    }
  }
  if(!request.nextUrl.pathname.startsWith("/embed/"))return response;
  const id=request.nextUrl.pathname.split("/")[2];
  if(!launchId.safeParse(id).success)return response;
  const backend=await verifiedLaunchBackend(request);
  if(!backend&&!useHostedStudio())return response;
  const channel=campaignId(request.nextUrl.searchParams.get("campaign")??"");
  try {
    let design:unknown;
    if(backend){
      const host=new URL(backend);
      if(host.protocol!=="https:"||host.username||host.password)return response;
      const r=await fetch(new URL("/api/branding/"+id+"?campaign="+channel,host),{cache:"no-store",redirect:"error",signal:AbortSignal.timeout(4500)});
      if(!r.ok)return response;
      design=(await r.json()).design;
    }else{
      design=await withStudio(async()=>{
        const project=projectForLaunch(id);
        return project?.network==="preprod"&&campaignBelongs(project.id,channel)?designFor(project.id,channel):null;
      });
    }
    const parsed=designSchema.safeParse(design);
    if(!parsed.success||!parsed.data.site)return response;
    const origins=new Set([parsed.data.site]);
    for(const entry of (process.env.NEXUM_EMBED_ORIGINS||"http://localhost:4174,http://127.0.0.1:4174").split(",")){
      try{const u=new URL(entry);if(u.protocol==="https:"||(["localhost","127.0.0.1"].includes(u.hostname)&&u.protocol==="http:"))origins.add(u.origin);}catch{}
    }
    response.headers.set("Content-Security-Policy","frame-ancestors 'self' "+[...origins].join(" ")+"; base-uri 'self'; object-src 'none'");
  }catch{ /* Keep the static allowlist when the project cannot be checked. */ }
  return response;
}
export const config={matcher:["/embed/:path*","/api/:path*","/artwork/:path*","/exchange/:path*"]};
