import "server-only";
import { deserializeAddress, guard, output, TxBuilder, validity, resolveTxHash } from "@meshsdk/core";
import { Transaction, TxCBOR } from "@meshsdk/core-cst";
import { z } from "zod";
import { FEE_TREASURY, SETTLEMENT_MIN } from "../alpha";
import { balanceOf, reconcile, updateLedger, type Payment } from "./alpha-ledger";
import { verifiedWallet, type Chain } from "./chain";
import { HttpError } from "./http";
import { decryptReview, encryptReview } from "./swap-recovery";
import { transactionInput, validateWitnesses } from "./transactions";

type Invoice = {kind:"platform-fee-v1"; owner:string; cbor:string; hash:string; amount:string;
  end:number; inputs:Payment["inputs"]; evidence:{requiredKeys:string[]}};
const treasuryKey=deserializeAddress(FEE_TREASURY).pubKeyHash;
export async function reviewPayment(chain:Chain, input:unknown) {
  const wallet=transactionInput.shape.wallet.parse(input);
  if(chain.name!=="preprod"||wallet.network!=="preprod") throw new HttpError(400,"Choose Cardano Preprod.");
  if(deserializeAddress(wallet.address).pubKeyHash===treasuryKey) throw new HttpError(409,"Use a separate trading wallet.");
  const state=await reconcile(chain,wallet.address);
  if(state.payment) throw new HttpError(409,"A payment is already awaiting confirmation.");
  const amount=balanceOf(state).owed;
  if(amount<SETTLEMENT_MIN) throw new HttpError(409,"Fees can be settled from 2 tADA.");
  const payer=await verifiedWallet(chain,wallet.address,wallet.utxos);
  return buildPayment(chain,payer,wallet.address,amount);
}
export async function buildPayment(chain:Chain,payer:Pick<Awaited<ReturnType<typeof verifiedWallet>>,"wallet"|"key">,owner:string,amount:bigint){
  if(chain.name!=="preprod" || amount<SETTLEMENT_MIN || deserializeAddress(owner).pubKeyHash===treasuryKey) throw new HttpError(409,"Invalid Preprod fee payment.");
  const builder=new TxBuilder({network:chain.network,provider:chain.provider});
  const tx=await builder.build([guard.pubKey({address:owner}),output({address:FEE_TREASURY,value:{lovelace:amount}}),
    validity({until:chain.now+240000})],{payer:payer.wallet});
  const decoded=await builder.fromCbor(tx.tx,{knownUtxos:tx.inputs});
  if(resolveTxHash(tx.tx)!==tx.txHash || decoded.outputs.filter(o=>o.address===FEE_TREASURY).length!==1 ||
    decoded.outputs.some(o=>o.address===FEE_TREASURY?o.value.lovelace!==amount:o.address!==owner)) {
    throw new HttpError(409,"The payment outputs did not match the invoice.");
  }
  const body=Transaction.fromCbor(TxCBOR(tx.tx)).body();
  const end=body.ttl();
  if(!end) throw new HttpError(409,"Missing payment validity bound.");
  const invoice:Invoice={kind:"platform-fee-v1",owner:owner,cbor:tx.tx,hash:tx.txHash,end,
    amount:String(amount),inputs:body.inputs().toCore().map(i=>({hash:i.txId,index:Number(i.index)})),
    evidence:{requiredKeys:[...new Set([payer.key,...tx.inputs.map(i=>deserializeAddress(i.address).pubKeyHash)])]}};
  return {receipt:encryptReview(invoice),hash:invoice.hash,cbor:invoice.cbor,amount:invoice.amount,treasury:FEE_TREASURY,networkFee:String(decoded.fee)};
}
export function reservePayment(state:import("./alpha-ledger").Ledger, payment:Payment) {
  if(state.payments[payment.hash]||state.payment?.hash===payment.hash) return false;
  if(state.payment||balanceOf(state).owed!==BigInt(payment.amount)) throw new HttpError(409,"The balance changed. Refresh your fee statement.");
  state.payment=payment;
  return true;
}
export async function payInvoice(chain:Chain,input:unknown) {
  const body=z.object({receipt:z.string().max(150000),witnesses:z.string().regex(/^(?:[0-9a-f]{2})+$/).max(24000)}).parse(input);
  const invoice=decryptReview(body.receipt) as Invoice;
  if(invoice?.kind!=="platform-fee-v1" || invoice.end<=chain.slot) throw new HttpError(409,"Review a new fee payment.");
  const signed=await validateWitnesses(invoice,body.witnesses);
  const {hash,amount,end,inputs,owner}=invoice;
  const state=await updateLedger(owner,current=>reservePayment(current,{hash,amount,end,inputs,signed}));
  if(!state.payments[hash]) {
    try{await chain.provider.submitTx(signed);}catch{ /* The original payment remains recoverable. */ }
  }
  return {hash};
}
export async function retryPayment(chain:Chain,owner:string) {
  const state=await reconcile(chain,owner);
  if(state.payment && chain.slot<state.payment.end) {
    try{await chain.provider.submitTx(state.payment.signed);}catch{ /* Read the original hash on the next refresh. */ }
  }
  return {hash:state.payment?.hash??null};
}
