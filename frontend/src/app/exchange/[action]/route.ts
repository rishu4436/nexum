import { type NextRequest } from "next/server";
import { z } from "zod";
import { rewardsAccount, balanceOf, reconcile, registerOrder } from "@/lib/server/alpha-ledger";
import { payInvoice, retryPayment, reviewPayment } from "@/lib/server/fee-payment";
import { SETTLEMENT_MIN } from "@/lib/alpha";
import { paymentAddress } from "@/lib/domain";
import { hostSettings } from "@/lib/host";
import { configuredNetwork, getChain, verifiedWallet } from "@/lib/server/chain";
import { ensureSameOrigin, failure, HttpError, json, rateLimit, readInput } from "@/lib/server/http";
import { marketHistory, marketPools } from "@/lib/server/markets";
import { readPool } from "@/lib/server/minswap";
import { observeOrder, seal, unseal } from "@/lib/server/swap-recovery";
import { prepareTransaction, transactionInput, validateWitnesses } from "@/lib/server/transactions";

export const runtime = "nodejs";
export const maxDuration = 60;
type Context = {params:Promise<{action:string}>};
function guard(request:NextRequest,action:string) {
  const host=hostSettings();
  if(host.mode==="demo" || host.readOnly || configuredNetwork()!=="preprod")
    throw new HttpError(403,"The exchange requires Live Preprod.");
  rateLimit(request,"exchange:"+action,action==="history"?8:action==="status"?30:16);
}
export async function GET(request:NextRequest,context:Context) {
  try {
    const {action}=await context.params;
    guard(request,action);
    if(action==="health") return json({ok:true,network:"preprod",providerConfigured:!!process.env.DEMETER_API_KEY,
      nufiEnabled:process.env.NEXUM_NUFI_PREPROD==="true" && !!process.env.DEMETER_API_KEY});
    const unit=request.nextUrl.searchParams.get("asset") ?? undefined;
    const chain=await getChain();
    if(action==="account"){
      const address=paymentAddress.parse(request.nextUrl.searchParams.get("address"));
      return json(await rewardsAccount(chain,address));
    }
    if(action==="markets") return json(await marketPools(chain));
    if(action==="pool") return json(await readPool(chain,unit));
    if(action==="history") return json(await marketHistory(chain,unit));
    throw new HttpError(404,"Unknown market request.");
  } catch(error) { return failure(error); }
}
export async function POST(request:NextRequest,context:Context) {
  try {
    const {action}=await context.params;
    guard(request,action);
    ensureSameOrigin(request);
    const body=await readInput(request);
    if(action==="fee-review") return json(await reviewPayment(await getChain(),body));
    if(action==="fee-pay") return json(await payInvoice(await getChain(),body));
    if(action==="fee-retry") return json(await retryPayment(await getChain(),z.object({address:paymentAddress}).parse(body).address));
    if(action==="balance"){
      const {address,utxos,network}=transactionInput.shape.wallet.parse(body);
      if(network!=="preprod") throw new HttpError(400,"Connect a Preprod wallet.");
      const payer=await verifiedWallet(await getChain(),address,utxos);
      const totals:Record<string,bigint>={};
      for(const o of payer.utxos) for(const a of o.output.amount) totals[a.unit]=(totals[a.unit]??0n)+BigInt(a.quantity);
      return json(Object.fromEntries(Object.entries(totals).map(([unit,n])=>[unit,String(n)])));
    }
    if(action==="review"){
      const input=transactionInput.parse(body);
      if(input.action!=="swap" || input.wallet.network!=="preprod" || !input.swap) throw new HttpError(400,"Choose a Preprod swap.");
      if(z.object({feeVersion:z.literal(1)}).safeParse(body).success===false)
        throw new HttpError(409,"Refresh Trade to review the 0.1% platform fee on fills.");
      const account=await reconcile(await getChain(),input.wallet.address);
      if(balanceOf(account).owed>=SETTLEMENT_MIN)
        throw new HttpError(409,"Settle your accrued swap fees in Rewards before reviewing another order.");
      const {inviter}=z.object({inviter:z.string().regex(/^[0-9a-f]{56}$/).optional()}).parse(body);
      return json(await prepareTransaction(input,undefined,order=>seal({...order,inviter})));
    }
    const {receipt,witnesses}=z.object({receipt:z.string().min(40).max(150000),witnesses:z.string().regex(/^(?:[a-f0-9]{2})+$/).max(24000).optional()}).parse(body);
    const order=unseal(receipt);
    if(action==="authorize" && !order.signed && witnesses) {
      if(order.expires<=Date.now()) throw new HttpError(409,"Quote expired. Please review a fresh quote.");
      const signed=await validateWitnesses(order,witnesses).catch(()=>{throw new HttpError(400,"The wallet signature did not match this review.");});
      await registerOrder(order,order.inviter);
      return json({receipt:seal({...order,signed,signedAt:Date.now()}),hash:order.hash});
    }
    if(!order.signed) throw new HttpError(400,"A signed order is required.");
    const chain=await getChain();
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
