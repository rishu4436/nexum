import type { ChainName } from "./domain";
import { unitPattern } from "./swap";
import { normalizePaymentAddress } from "./wallet";

const paymentKey=(value:string,network:ChainName)=>normalizePaymentAddress(value,network).addressHex.slice(2,58);

export function creatorPath(asset:string,address:string,network:ChainName,treasury?:string|null) {
  if(network==="yaci" || !unitPattern.test(asset))return;
  try{
    if(treasury&&paymentKey(address,network)===paymentKey(treasury,network))return;
    if(normalizePaymentAddress(address,network).address===address)
      return "/trade?"+new URLSearchParams({asset,creator:address});
  }catch{/* A bad address must never affect ordinary sharing. */}
}

export function linkedCreator(query:Pick<URLSearchParams,"getAll">,asset:string,network:ChainName,payer?:string,treasury?:string|null) {
  const assets=query.getAll("asset"),creators=query.getAll("creator");
  if(assets.length!==1 || assets[0]!==asset || creators.length!==1 || query.getAll("order").length)return;
  const address=creators[0];
  if(!creatorPath(asset,address,network,treasury))return;
  if(payer){
    try{
      const owner=paymentKey(payer,network);
      if(owner===paymentKey(address,network)||(treasury&&owner===paymentKey(treasury,network)))return;
    }catch{return;}
  }
  return address;
}
