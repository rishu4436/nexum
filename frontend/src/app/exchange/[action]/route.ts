import { type NextRequest } from "next/server";
import { z } from "zod";
import { rewardsAccount, reconcile, registerOrder } from "@/lib/server/alpha-ledger";
import { feeTreasury, payInvoice, retryPayment, reviewPayment } from "@/lib/server/fee-payment";
import { checkCreatorCapacity, creatorFor, feePlan } from "@/lib/server/creator-fees";
import { SETTLEMENT_MIN } from "@/lib/alpha";
import { paymentAddress } from "@/lib/domain";
import { mainnetMarketsHost, hostSettings } from "@/lib/host";
import { configuredNetwork, providerConfigured, getChain, verifiedWallet } from "@/lib/server/chain";
import { ensureSameOrigin, failure, HttpError, json, rateLimit, readInput } from "@/lib/server/http";
import { marketHistory, marketPools } from "@/lib/server/markets";
import { readPool } from "@/lib/server/minswap";
import { unitPattern } from "@/lib/swap";
import { tokenDecimalsBatch } from "@/lib/server/token-decimals";
import { observeOrder, seal, unseal } from "@/lib/server/swap-recovery";
import { prepareTransaction, transactionInput, validateWitnesses } from "@/lib/server/transactions";

export const runtime = "nodejs";
export const maxDuration = 60;
type Context = {params:Promise<{action:string}>};
function addressForHost(){return mainnetMarketsHost()?z.string().regex(/^addr1[0-9a-z]{30,110}$/):paymentAddress;}
function guard(request:NextRequest,action:string) {
  const host=hostSettings();
  if(host.mode==="demo" || host.readOnly || configuredNetwork()!==(mainnetMarketsHost()?"mainnet":"preprod"))
    throw new HttpError(403,"The exchange requires the configured public network.");
  rateLimit(request,"exchange:"+action,action==="history"?8:action==="status"?30:16);
}
export async function GET(request:NextRequest,context:Context) {
  try {
    const {action}=await context.params;
    guard(request,action);
    const network=configuredNetwork();
    if(action==="health"){
      let treasury:string|null=null;
      try{treasury=feeTreasury(network);}catch{}
      return json({ok:true,network,providerConfigured:providerConfigured(),treasury,readOnly:!providerConfigured()||!treasury,
        nufiEnabled:network==="preprod" ? process.env.NEXUM_NUFI_PREPROD==="true" && providerConfigured() : process.env.NEXUM_NUFI_MAINNET==="true"});
    }
    if(action==="decimals"){
      const assets=z.array(z.string().regex(unitPattern)).min(1).max(20).parse(request.nextUrl.searchParams.getAll("asset"));
      return json({network,decimals:await tokenDecimalsBatch(assets,network)});
    }
    const unit=request.nextUrl.searchParams.get("asset") ?? undefined;
    const chain=await getChain(true);
    if(action==="ready"){
      const params=await chain.provider.fetchProtocolParameters();
      if(!params || params.maxTxSize<=0 || params.minFeeA<=0)throw new HttpError(503,"Protocol parameters are unavailable.");
      return json({network:chain.name,genesisVerified:true,slot:chain.slot,blockTime:chain.now,maxTxSize:params.maxTxSize});
    }
    if(action==="account"){
      const address=addressForHost().parse(request.nextUrl.searchParams.get("address"));
      return json(await rewardsAccount(chain,address));
    }
    if(action==="markets" && network==="preprod") return json(await marketPools(chain));
    if(action==="pool") return json(await readPool(chain,unit));
    if(action==="history" && network==="preprod") return json(await marketHistory(chain,unit));
    throw new HttpError(404,"Unknown market request.");
  } catch(error) { return failure(error); }
}
export async function POST(request:NextRequest,context:Context) {
  try {
    const {action}=await context.params;
    guard(request,action);
    ensureSameOrigin(request);
    const body=await readInput(request);
    if(action==="fee-review") return json(await reviewPayment(await getChain(true),body));
    if(action==="fee-pay") return json(await payInvoice(await getChain(true),body));
    if(action==="fee-retry") return json(await retryPayment(await getChain(true),z.object({address:addressForHost()}).parse(body).address));
    if(action==="balance"){
      const {address,utxos,network}=transactionInput.shape.wallet.parse(body);
      if(network!==configuredNetwork()) throw new HttpError(400,"Connect a wallet on the selected network.");
      const payer=await verifiedWallet(await getChain(true),address,utxos);
      const totals:Record<string,bigint>={};
      for(const o of payer.utxos) for(const a of o.output.amount) totals[a.unit]=(totals[a.unit]??0n)+BigInt(a.quantity);
      return json(Object.fromEntries(Object.entries(totals).map(([unit,n])=>[unit,String(n)])));
    }
    if(action==="review"){
      feeTreasury(configuredNetwork());
      const input=transactionInput.parse(body);
      addressForHost().parse(input.wallet.address);
      if(input.action!=="swap" || input.wallet.network!==configuredNetwork() || !input.swap) throw new HttpError(400,"Choose a swap on the selected network.");
      if(z.object({feeVersion:z.literal(1)}).safeParse(body).success===false)
        throw new HttpError(409,"Refresh Trade to review the 0.1% platform fee on fills.");
      const account=await reconcile(await getChain(true),input.wallet.address);
      if(feePlan(account).amount>=SETTLEMENT_MIN)
        throw new HttpError(409,"Settle your accrued swap fees in Rewards before reviewing another order.");
      const {inviter}=z.object({inviter:z.string().regex(/^[0-9a-f]{56}$/).optional()}).parse(body);
      const link=z.object({creator:z.string().max(120).optional()}).parse(body);
      const creator=creatorFor(link.creator,input.wallet.address,feeTreasury(configuredNetwork()));
      checkCreatorCapacity(account,creator);
      const review=await prepareTransaction(input,undefined,order=>seal({...order,inviter,creator}));
      return json({...review,creator});
    }
    const {receipt,witnesses}=z.object({receipt:z.string().min(40).max(150000),witnesses:z.string().regex(/^(?:[a-f0-9]{2})+$/).max(24000).optional()}).parse(body);
    const order=unseal(receipt);
    if(order.network!==configuredNetwork()) throw new HttpError(409,"Receipt belongs to a different network.");
    if(action==="authorize" && !order.signed && witnesses) {
      if(order.expires<=Date.now()) throw new HttpError(409,"Quote expired. Please review a fresh quote.");
      const signed=await validateWitnesses(order,witnesses).catch(()=>{throw new HttpError(400,"The wallet signature did not match this review.");});
      await registerOrder(order,order.inviter);
      return json({receipt:seal({...order,signed,signedAt:Date.now()}),hash:order.hash});
    }
    if(!order.signed) throw new HttpError(400,"A signed order is required.");
    const chain=await getChain(true);
    if(action==="status") return json(await observeOrder(chain,order));
    if(action==="submit"){
      if(chain.slot >= order.ledgerEnd!) return json(await observeOrder(chain,order));
      try {
        const accepted=await chain.provider.submitTx(order.signed);
        if(accepted===order.hash) return json({hash:order.hash,status:"submitted"},202);
      } catch { /* Keep the same recovery record across ambiguous delivery. */ }
      return json(await observeOrder(chain,order),202);
    }
    throw new HttpError(404,"Unknown exchange operation.");
  } catch(error) { return failure(error); }
}
