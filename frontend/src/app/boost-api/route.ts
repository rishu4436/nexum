import type {NextRequest} from "next/server";
import {Crypto} from "@meshsdk/core-cst";
import {z} from "zod";
import {configuredNetwork,getChain,verifiedWallet} from "@/lib/server/chain";
import {hostSettings,mainnetMarketsHost} from "@/lib/host";
import {ensureSameOrigin,failure,json,rateLimit,readInput,HttpError,originFor} from "@/lib/server/http";
import {transactionInput} from "@/lib/server/transactions";
import {challenge,describe,identity,joinCampaign,syncCampaign} from "@/lib/server/booster-tasks";
import {buildBooster,createRules,enabled,lock,observe,proposal,submitBooster} from "@/lib/server/booster-vault";
import {directory,getCampaign} from "@/lib/server/booster-store";
import {getTokenDecimals} from "@/lib/server/token-decimals";
import {readPool} from "@/lib/server/minswap";
import {BOOST_FEE} from "@/lib/booster";
export const runtime="nodejs";
export const maxDuration=60;
const digest=z.string().regex(/^[a-f0-9]{64}$/);
const address=z.string().min(30).max(120);
const receipt=z.string().min(40).max(200000);
const hex=z.string().regex(/^(?:[0-9a-f]{2})+$/).max(30000);
const wallet=transactionInput.shape.wallet;
const actions=z.discriminatedUnion("action",[
  z.object({action:z.literal("fund"),wallet,draft:proposal}),
  z.object({action:z.literal("challenge"),id:digest,address}),
  z.object({action:z.literal("join"),id:digest,receipt,key:hex,signature:hex}),
  z.object({action:z.literal("sync"),id:digest,address:address.optional()}),
  z.object({action:z.literal("retry"),id:digest}),
  z.object({action:z.enum(["claim","recover"]),id:digest,wallet}),
  z.object({action:z.literal("submit"),receipt,witnesses:hex})
]);
function network(request:NextRequest){
  const network=configuredNetwork(),host=hostSettings();
  if(host.mode==="demo" || network!==(mainnetMarketsHost()?"mainnet":"preprod"))
    throw new HttpError(409,"Booster requires a configured public network.");
  rateLimit(request,"booster-"+request.method,request.method==="GET"?60:32);
  return network;
}
export async function GET(request:NextRequest){
  try{
    const name=network(request);
    const q=request.nextUrl.searchParams;
    if(!q.has("id")){
      const open=enabled(name)&&!hostSettings().readOnly;
      const campaigns=!open&&process.env.VERCEL&&!process.env.BLOB_READ_WRITE_TOKEN?[]:await directory(name);
      return json({network:name,campaigns,enabled:open,fee:BOOST_FEE});
    }
    const c=await getCampaign(name,digest.parse(q.get("id")));
    if(q.has("recovery")){
      // Keep the public script available even if the provider or campaign signer is offline.
      let latest=c;
      if(c.pending)try{latest=await observe(await getChain(true),c);}catch{/* Unresolved references stay hidden. */}
      return json({nativeScript:lock(latest.rules),vault:latest.rules.vault,network:name,
        availableFromSlot:latest.rules.refundSlot,pending:latest.pending?.hash,currentOutput:latest.pending?null:latest.ref,
        funding:latest.funding,asset:latest.rules.asset,amount:latest.pending?null:latest.remaining});
    }
    const chain=await getChain(true);
    return json(describe(await observe(chain,c),chain,q.get("address")??undefined));
  }catch(error){return failure(error);}
}
export async function POST(request:NextRequest){
  try{
    ensureSameOrigin(request);
    const name=network(request);
    if(hostSettings().readOnly)throw new HttpError(403,"This host is read only.");
    const body=actions.parse(await readInput(request));
    await Crypto.ready();
    if(body.action==="fund"&&!enabled(name))throw new HttpError(403,"New campaign funding is disabled on this network.");
    const chain=await getChain(true);
    if(body.action==="submit")return json(await submitBooster(chain,body.receipt,body.witnesses));
    if("wallet" in body){
      const w=body.wallet;
      if(w.network!==name)throw new HttpError(409,"Reconnect on the selected network.");
      identity(w.address,chain);
      const payer=await verifiedWallet(chain,w.address,w.utxos);
      if(body.action==="fund"){
        const draft=body.draft;
        if(draft.decimals!==await getTokenDecimals(draft.asset,name))throw new HttpError(409,"Refresh the token precision and enter the budgets again.");
        await readPool(chain,draft.asset);
        const rules=createRules(chain,w.address,draft);
        return json(await buildBooster(chain,payer.wallet,w.address,"fund",rules));
      }
      const c=await getCampaign(name,body.id);
      return json(await buildBooster(chain,payer.wallet,w.address,body.action,c.rules,c));
    }
    const c=await getCampaign(name,body.id);
    if(body.action==="challenge")return json(challenge(c,chain,body.address,originFor(request)));
    if(body.action==="join"){
      await joinCampaign(c,chain,originFor(request),body);
      return json({joined:true});
    }
    if(body.action==="retry")return json(describe(await observe(chain,c,true),chain));
    return json(describe(await syncCampaign(c,chain,body.address),chain,body.address));
  }catch(error){return failure(error);}
}
