import "server-only";
import { z } from "zod";
import { dexFor,lpUnit } from "./minswap-network";
import { unitPattern } from "../swap";
import type { Candle } from "../markets";

export const poolAddress=z.string().regex(/^[0-9a-f]{56,160}$/);
const item=z.object({attributes:z.object({address:poolAddress,name:z.string(),base_token_price_usd:z.string().nullable(),quote_token_price_usd:z.string().nullable().optional(),
  volume_usd:z.object({h24:z.string().nullable()}),reserve_in_usd:z.string().nullable()}),
  relationships:z.object({dex:z.object({data:z.object({id:z.string()})}),base_token:z.object({data:z.object({id:z.string()})}),quote_token:z.object({data:z.object({id:z.string()})})})});
export type MainnetPool={id:string;name:string;dex:string;price:string|null;priceSide?:"base"|"quote";volume:string|null;liquidity:string|null;swapAsset?:string;image?:string};
async function request(path:string){
  const key=process.env.COINGECKO_PRO_API_KEY?.trim();
  const root=key?"https://pro-api.coingecko.com/api/v3/onchain":"https://api.geckoterminal.com/api/v2";
  const response=await fetch(root+"/networks/cardano/pools"+path,{headers:key?{"x-cg-pro-api-key":key}:{},
    redirect:"error",signal:AbortSignal.timeout(8000),next:{revalidate:120}});
  if(!response.ok) throw new Error("Mainnet market data is temporarily unavailable.");
  return response.json();
}
export async function mainnetPools():Promise<MainnetPool[]>{
  const raw=await request("?include=base_token,quote_token");
  const {data,included}=z.object({data:z.array(z.unknown()),included:z.array(z.object({id:z.string(),attributes:z.object({image_url:z.string().nullable().optional()})})).optional()}).parse(raw);
  return data.flatMap(value=>{
    const parsed=item.safeParse(value);
    if(!parsed.success) return [];
    const {attributes:a,relationships:r}=parsed.data;
    const base=r.base_token.data.id.replace(/^cardano_/,""),quote=r.quote_token.data.id.replace(/^cardano_/,"");
    const token=base==="0x"?quote:quote==="0x"?base:"";
    const swapAsset=unitPattern.test(token) && lpUnit(token,dexFor("mainnet").policy)===a.address ? token:undefined;
    // Feed prices already describe whole tokens. Chart the same side even for ADA-first pairs.
    const priceSide:"base"|"quote"=base==="0x"?"quote":"base";
    const price=priceSide==="quote"?a.quote_token_price_usd??null:a.base_token_price_usd;
    const url=included?.find(t=>t.id===(priceSide==="quote"?r.quote_token:r.base_token).data.id)?.attributes.image_url;
    return [{swapAsset,id:a.address,name:a.name,dex:r.dex.data.id,price,priceSide,volume:a.volume_usd.h24,liquidity:a.reserve_in_usd,
      image:url?.startsWith("https://")?url:undefined}];
  });
}
export async function mainnetCandles(pool:string, daily:boolean, token:"base"|"quote"="base"):Promise<Candle[]>{
  const raw=await request("/"+poolAddress.parse(pool)+"/ohlcv/"+(daily?"day":"hour")+"?aggregate=1&limit="+(daily?"30":"48")+"&currency=usd&token="+token);
  const rows=z.array(z.tuple([z.number().int().positive(),z.number().positive(),z.number().positive(),z.number().positive(),z.number().positive(),z.number().nonnegative()])).parse(raw?.data?.attributes?.ohlcv_list);
  const unique=new Map<number,Candle>();
  for(const [ts,open,high,low,close,volume] of rows){
    if(low>Math.min(open,close)||high<Math.max(open,close)) throw new Error("Invalid market candle");
    unique.set(ts,{time:ts*1000,open,high,low,close,volume});
  }
  return [...unique.values()].sort((a,b)=>a.time-b.time);
}
