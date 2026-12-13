import { mainnetMarketsHost } from "@/lib/host";
import { mainnetCandles, mainnetPools, poolAddress } from "@/lib/server/mainnet-markets";

export async function GET(request:Request){
  if(!mainnetMarketsHost()) return Response.json({error:"Mainnet market feed is disabled on this host."},{status:403});
  const params=new URL(request.url).searchParams, pool=params.get("pool"), interval=params.get("interval")??"hour",token=params.get("token")??"base";
  if((pool!==null&&!poolAddress.safeParse(pool).success)||!["hour","day"].includes(interval)||(token!=="base"&&token!=="quote")) return Response.json({error:"Invalid pool or interval."},{status:400});
  try{
    const result=pool?await mainnetCandles(pool,interval==="day",token):await mainnetPools();
    return Response.json(result,{headers:{"Cache-Control":"public, s-maxage=120, stale-while-revalidate=120"}});
  }catch{return Response.json({error:"The Cardano Mainnet market feed is temporarily unavailable. Try again shortly."},{status:503});}
}
