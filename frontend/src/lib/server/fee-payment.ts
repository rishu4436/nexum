import "server-only";
import { deserializeAddress, guard, output, TxBuilder, validity, resolveTxHash } from "@meshsdk/core";
import { Transaction, TxCBOR } from "@meshsdk/core-cst";
import { z } from "zod";
import { FEE_TREASURY, SETTLEMENT_MIN } from "../alpha";
import { creatorFor, feePlan, type CreatorSplit } from "./creator-fees";
import { reconcile, updateLedger, type Payment } from "./alpha-ledger";
import { verifiedWallet, type Chain } from "./chain";
import { HttpError } from "./http";
import { decryptReview, encryptReview } from "./swap-recovery";
import { transactionInput, validateWitnesses } from "./transactions";

export function feeTreasury(network:Chain["name"]){
  if(network==="preprod") return FEE_TREASURY;
  const address=process.env.NEXUM_MAINNET_FEE_ADDRESS?.trim();
  if(network==="mainnet" && address?.startsWith("addr1")){
    try{if(deserializeAddress(address).pubKeyHash)return address;}catch{}
  }
  throw new HttpError(503,"Mainnet swaps are awaiting the platform fee address.");
}

type Invoice = {split?:CreatorSplit;kind:"platform-fee-v1"; owner:string; cbor:string; hash:string; amount:string;
  end:number; inputs:Payment["inputs"]; evidence:{requiredKeys:string[]}};
export async function reviewPayment(chain:Chain, input:unknown) {
  const wallet=transactionInput.shape.wallet.parse(input);
  if(chain.name==="yaci"||wallet.network!==chain.name) throw new HttpError(400,"Connect to the selected public network.");
  const state=await reconcile(chain,wallet.address);
  if(state.payment) throw new HttpError(409,"A payment is already awaiting confirmation.");
  const {amount,split}=feePlan(state);
  if(amount<SETTLEMENT_MIN) throw new HttpError(409,"Fees can be settled from 2 ADA.");
  const payer=await verifiedWallet(chain,wallet.address,wallet.utxos);
  return buildPayment(chain,payer,wallet.address,amount,split);
}
export async function buildPayment(chain:Chain,payer:Pick<Awaited<ReturnType<typeof verifiedWallet>>,"wallet"|"key">,owner:string,amount:bigint,split?:CreatorSplit){
  const treasury=feeTreasury(chain.name);
  if(amount<SETTLEMENT_MIN) throw new HttpError(409,"Invalid fee payment.");
  const builder=new TxBuilder({network:chain.network,provider:chain.provider});
  const creatorAmount=BigInt(split?.share??0);
  if(split && (creatorFor(split.address,owner,treasury)!==split.address ||
    BigInt(split.gross)<SETTLEMENT_MIN || BigInt(split.gross)>amount ||
    creatorAmount!==BigInt(split.gross)/2n))throw new HttpError(409,"Invalid creator payment.");
  const recipients=[{address:treasury,coins:amount-creatorAmount}];
  if(split)recipients.push({address:split.address,coins:creatorAmount});
  const tx=await builder.build([guard.pubKey({address:owner}),
    ...recipients.map(({address,coins})=>output({address,value:{lovelace:coins}})),
    validity({until:chain.now+240000})],{payer:payer.wallet});
  const decoded=await builder.fromCbor(tx.tx,{knownUtxos:tx.inputs});
  const remaining=[...decoded.outputs];
  for(const {address,coins} of recipients){
    const index=remaining.findIndex(o=>o.address===address && o.value.lovelace===coins && Object.keys(o.value).length===1);
    if(index<0)throw new HttpError(409,"The payment outputs did not match the invoice.");
    remaining.splice(index,1);
  }
  if(resolveTxHash(tx.tx)!==tx.txHash || remaining.some(o=>o.address!==owner)) {
    throw new HttpError(409,"Unexpected payment output.");
  }
  const body=Transaction.fromCbor(TxCBOR(tx.tx)).body();
  const end=body.ttl();
  if(!end) throw new HttpError(409,"Missing payment validity bound.");
  const invoice:Invoice={split,kind:"platform-fee-v1",owner:owner,cbor:tx.tx,hash:tx.txHash,end,
    amount:String(amount),inputs:body.inputs().toCore().map(i=>({hash:i.txId,index:Number(i.index)})),
    evidence:{requiredKeys:[...new Set([payer.key,...tx.inputs.map(i=>deserializeAddress(i.address).pubKeyHash)])]}};
  return {split,receipt:encryptReview(invoice),hash:invoice.hash,cbor:invoice.cbor,amount:invoice.amount,treasury,networkFee:String(decoded.fee)};
}
export function reservePayment(state:import("./alpha-ledger").Ledger, payment:Payment) {
  if(state.payments[payment.hash]||state.payment?.hash===payment.hash) return false;
  const expected=feePlan(state);
  if(state.payment||expected.amount<SETTLEMENT_MIN||expected.amount!==BigInt(payment.amount)||
    expected.split?.address!==payment.split?.address||expected.split?.gross!==payment.split?.gross||
    expected.split?.share!==payment.split?.share) throw new HttpError(409,"The balance changed. Refresh your fee statement.");
  state.payment=payment;
  return true;
}
export async function payInvoice(chain:Chain,input:unknown) {
  const body=z.object({receipt:z.string().max(150000),witnesses:z.string().regex(/^(?:[0-9a-f]{2})+$/).max(24000)}).parse(input);
  const invoice=decryptReview(body.receipt) as Invoice;
  if(invoice?.kind!=="platform-fee-v1" || invoice.owner?.startsWith("addr1")!==(chain.name==="mainnet") || invoice.end<=chain.slot) throw new HttpError(409,"Review a new fee payment.");
  const signed=await validateWitnesses(invoice,body.witnesses);
  const {hash,amount,end,inputs,owner}=invoice;
  const state=await updateLedger(owner,current=>reservePayment(current,{hash,amount,end,inputs,signed,split:invoice.split}));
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
