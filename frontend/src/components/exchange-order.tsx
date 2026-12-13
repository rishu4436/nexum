"use client";
import { TokenLogo } from "./token-logo";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ArrowRight, CheckCircle2, Clock3 } from "lucide-react";
import { DEMO_NETWORK_FEE, simulateOrder } from "@/lib/demo-exchange";
import { liveInviter, creditDemoPurchase } from "@/lib/referral";
import { adaSide, feeFor } from "@/lib/alpha";
import { displayUnits, type Swap, type SwapReview } from "@/lib/swap";
import { formatToken } from "@/lib/token-units";
import { useTokenDecimals } from "./token-decimals";
import { shortId, type PreparedTransaction, type TransactionObservation } from "@/lib/domain";
import { walletMessage, type WalletSession } from "@/lib/wallet";
import { api, useApp } from "./state";
import { CopyValue } from "./token-board";
import { ErrorNotice, Explorer } from "./ui";
import { CreatorTerms } from "./creator-terms";

type Record = { hash:string; receipt:string; swap:SwapReview; fee:string; started:number; symbol:string; ended?:number };
function readOrders(network:string):Record[] {
  const prefix="nexum.exchange."+network+".",listKey=prefix+"orders";
  try {
    const ids=JSON.parse(localStorage.getItem(listKey)??"[]") as string[];
    return ids.map(id=>JSON.parse(localStorage.getItem(prefix+id)??"null") as Record)
      .filter(o=>o?.swap && /^[0-9a-f]{64}$/.test(o.hash) && !!o.receipt);
  } catch { return []; }
}
function saveOrder(order:Record,network:string) {
  const prefix="nexum.exchange."+network+".",listKey=prefix+"orders";
  const ids=readOrders(network).map(x=>x.hash).filter(id=>id!==order.hash);
  localStorage.setItem(prefix+order.hash,JSON.stringify(order));
  localStorage.setItem(listKey,JSON.stringify([order.hash,...ids]));
}
export function RecentOrders(){
  const app=useApp();
  const [orders,setOrders]=useState<Record[]>([]);
  useEffect(()=>{if(!app.demo) setOrders(readOrders(app.network));},[app.demo,app.revision,app.network]);
  if(app.demo || !orders.length || app.network==="yaci")return null;
  return <section className="panel stack recent-orders"><h3>Swap orders on this device</h3>
    {orders.slice(0,10).map(o=><Link className="row between wrap" href={"/trade?asset="+o.swap.asset+"&order="+o.hash} key={o.hash}>
      <strong className="row"><TokenLogo asset={o.swap.asset} size={26}/>{o.symbol} · {shortId(o.hash,6)}</strong><small>{new Date(o.started).toLocaleString()} · Check receipt →</small>
    </Link>)}</section>;
}
export const walletInput=async (wallet:WalletSession)=>({address:wallet.address,network:wallet.network,utxos:await wallet.getUtxos()});
type OrderReview=PreparedTransaction & {creator?:string};
export function useOrder(symbol:string,orderId:string|undefined,onConnect:()=>void,creator?:string,removeCreator?:()=>void) {
  const app=useApp();
  const [review,setReview]=useState<OrderReview|null>(null);
  const [account,setAccount]=useState<WalletSession|null>(null);
  const [record,setRecord]=useState<Record|null>(null);
  const [status,setStatus]=useState<TransactionObservation|null>(null);
  const [busy,setBusy]=useState("");
  const [error,setError]=useState("");
  const [started,start]=useState(0);
  const locked=useRef(false);
  const done=status?.execution?.state==="filled" || status?.execution?.state==="returned" || status?.status==="rejected";
  useEffect(()=>{
    if (app.demo || !orderId) return;
    const saved=readOrders(app.network).find(o=>o.hash===orderId);
    if (saved) {setRecord(saved);start(saved.started);}
    else setError("Open this receipt on the browser that placed the order.");
  },[orderId,!!app.demo,app.network]);
  useEffect(()=>{
    if(!record || done || app.demo || !record.receipt) return;
    let active=true, timer:ReturnType<typeof setTimeout>;
    async function poll(){
      try {
        const result=await api<TransactionObservation>("exchange/status",{receipt:record!.receipt});
        if(!active || result.hash!==record!.hash) return;
        setStatus(result);setError("");
        if(result.execution?.state==="filled" || result.execution?.state==="returned"){
          const final={...record!,ended:record!.ended??Date.now()};
          setRecord(final);app.refresh();
          try {saveOrder(final,app.network);} catch { /* The original recovery entry is already saved. */ }
          return;
        }
      } catch { if(active)setError("Index unavailable. Keep this receipt open or resume it from Portfolio."); }
      if(active)timer=setTimeout(poll,12000);
    }
    timer=setTimeout(poll,1500);
    return ()=>{active=false;clearTimeout(timer);};
  },[record,done,!!app.demo,app.refresh]);
  async function run(message:string,work:()=>Promise<void>){
    if(locked.current)return;
    locked.current=true;setBusy(message);setError("");
    try{await work();}catch(e){setError(walletMessage(e));}finally{locked.current=false;setBusy("");}
  }
  function prepare(swap:Swap,expected:string){
    if(!app.demo && !app.wallet)return onConnect();
    void run("Checking quote…",async()=>{
      if(app.demo){
        simulateOrder(app.demo,swap,Date.now());
        setReview({id:"demo",hash:"",title:"Simulated swap",fee:String(DEMO_NETWORK_FEE),cbor:"",outputs:[],expiresAt:Date.now()+180000,swap:{...swap,expected,expiry:0,feeVersion:1}});
      } else {
        const active=app.wallet!;
        const next=await api<OrderReview>("exchange/review",{action:"swap",feeVersion:1,inviter:liveInviter(),wallet:await walletInput(active),swap,creator});
        await active.validate();
        if(next.creator!==creator)throw new Error("Creator credit unavailable. Choose Remove creator to continue without attribution.");
        if(next.swap?.feeVersion!==1 || next.swap.asset!==swap.asset || next.swap.minimum!==swap.minimum || next.swap.amount!==swap.amount || next.swap.from!==swap.from)throw new Error("The quote changed. Refresh and review again.");
        setAccount(active);setReview(next);
      }
      start(Date.now());
    });
  }
  async function send(o:Record){
    setBusy("Submitting order…");
    try{
      const result=await api<TransactionObservation>("exchange/submit",{receipt:o.receipt});
      if(result.hash===o.hash)setStatus(result);
    }catch{setError("Delivery uncertain. Tracking the original order. Do not sign another one.");}
  }
  function confirm(){
    if(!review?.swap)return;
    const swap=review.swap;
    void run(app.demo?"Simulating swap…":"Waiting for wallet…",async()=>{
      if(Date.now()>=review.expiresAt)throw new Error("Quote expired. Return to the swap and review again.");
      const base={fee:review.fee,swap,started,symbol,hash:review.hash};
      if(app.demo){
        if(review.id!=="demo")throw new Error("Mode changed. Refresh the quote.");
        const next=simulateOrder(app.demo,swap,Date.now());
        app.setDemo(next);
        if(swap.from==="tADA") creditDemoPurchase();
        setRecord({...base,receipt:"",ended:Date.now()});setReview(null);
        setStatus({hash:"",status:"confirmed",execution:{state:"filled",received:swap.expected}});
        return;
      }
      if(!account || app.wallet!==account || account.network!==app.network)throw new Error("Account changed. Request a new review.");
      if(review.creator!==creator)throw new Error("The creator changed. Return to the quote and review again.");
      const witnesses=await account.signTx(review.cbor);
      setBusy("Checking signature…");
      const signed=await api<{hash:string;receipt:string}>("exchange/authorize",{receipt:review.id,witnesses});
      if(signed.hash!==review.hash)throw new Error("Unexpected order hash.");
      const saved={...base,receipt:signed.receipt};
      try{saveOrder(saved,app.network);}catch{throw new Error("Browser storage unavailable. Nothing was submitted.");}
      setRecord(saved);setReview(null);
      const url=new URL(window.location.href);
      if(review.creator)url.searchParams.delete("creator");
      if(url.pathname!=="/swap-review")url.pathname="/trade";url.searchParams.set("asset",swap.asset);url.searchParams.set("order",saved.hash);
      history.replaceState(null,"",url);
      await send(saved);
    });
  }
  function reset(){
    if(locked.current)return;
    setReview(null);setAccount(null);setRecord(null);setStatus(null);setError("");
    if(record && !app.demo && location.pathname!=="/swap-review") history.replaceState(null,"","/trade?asset="+record.swap.asset);
  }
  const step=review?1:record?done?3:2:0;
  const details=record??review;
  const swap=details?.swap;
  const pay=swap?.from==="tADA", token=record?.symbol??symbol, ada=app.demo?"Demo ADA":app.network==="mainnet"?"ADA":"tADA";
  const {decimals,loading:decimalsLoading}=useTokenDecimals(swap?.asset,app.demo?"demo":app.network);
  const tokenAmount=(value:string)=>decimalsLoading?"…":formatToken(value,decimals)+" "+token+(decimals===null?" (raw units)":"");
  const paid=swap?(pay?displayUnits(swap.amount)+" "+ada:tokenAmount(swap.amount)):"";
  const out=(value:string)=>pay?tokenAmount(value):displayUnits(value)+" "+ada;
  const received=status?.execution?.received;
  const panel=swap&&details?<div className="order-stage stack">
    <div className="row between wrap"><h2>{review?"Review swap":received?app.demo?"Simulation complete":"Swap complete":status?.execution?.state==="returned"?"Input returned":status?.status==="rejected"?"Order rejected":status?.status==="confirmed"?"Awaiting Minswap payout":"Transaction in progress"}</h2>
      {done?<CheckCircle2 className="accent"/>:<Clock3 className="accent"/>}</div>
    <div className="order-flow"><strong className="row"><TokenLogo asset={pay?"lovelace":swap.asset} size={26}/>{paid}</strong><ArrowRight size={20}/><strong className="row"><TokenLogo asset={pay?swap.asset:"lovelace"} size={26}/>{received?out(received):done?"No swap":out(swap.expected)+" est."}</strong></div>
    <div className="soft-panel stack">
      <div className="row between wrap"><span>{received?"Tokens received":"Minimum received"}</span><strong className="accent">{out(received??swap.minimum)}</strong></div>
      <div className="row between"><span>Network fee</span><strong>{displayUnits(details.fee)} {ada}</strong></div>
      {swap.feeVersion===1&&<div className="row between wrap"><span>NEXUM fee · 0.1% on fill</span><strong>{status?.execution?.state==="returned"||status?.status==="rejected"?"0":displayUnits(feeFor(adaSide(swap.from,swap.amount,received??swap.expected)))} {ada}{!pay&&!received?" est.":""}</strong></div>}
      <div className="row between"><span>Batcher fee limit</span><strong>2 {ada}</strong></div>
      <div className="row between"><span>Returnable deposit</span><strong>2 {ada}</strong></div>
      {record?.ended && !app.demo && <small>Review to first observed payout · {Math.round((record.ended-record.started)/1000)}s</small>}
      <small>{app.demo?"Simulation only · No signing or network activity":(app.network==="mainnet"?"Mainnet":"Preprod")+" · Minswap V2 · "+swap.slippage/100+"% slippage"}</small>
      <code className="break">{swap.asset}</code>
    </div>
    {review?.creator&&!app.demo&&<CreatorTerms address={review.creator} unit={ada} disabled={!!busy} remove={()=>{reset();removeCreator?.();}}/>}
    {review && !app.demo && <><small>Review by {new Date(review.expiresAt).toLocaleTimeString()} · Order expires {new Date(swap.expiry).toLocaleTimeString()}. Cancellation can take longer and cost up to 0.5 {ada} in tips.</small>
      <details><summary>Signing account and exact outputs</summary><code className="break">{account?.address}</code>{review.outputs.map((o,i)=><div key={i} className="stack"><code className="break">{o.address}</code>{o.value.map(v=><small key={v.unit}>{v.quantity} {v.unit==="lovelace"?"lovelace":"raw units · "+v.unit}</small>)}</div>)}</details></>}
    {record && !app.demo && <><div className="row wrap">Order <Explorer tx={record.hash} network={app.network}/><CopyValue value={record.hash} label="Copy order hash"/></div>
      {status?.execution?.tx && <div className="row wrap">Settlement <Explorer tx={status.execution.tx} network={app.network}/><CopyValue value={status.execution.tx} label="Copy settlement hash"/></div>}
      {!done && <p role="status">{status?.status==="confirmed"?"Order placed. Waiting for verified payment.":"Checking the original order. Avoid submitting another swap."} Resume from Portfolio on this device.</p>}</>}
    {swap.feeVersion===1&&<small>{app.demo?"Virtual fee deducted on simulated fill.":"Accrued on verified fills. Settle from 2 "+ada+" in Rewards."} <Link href="/rewards" className="text-link">View statement ↗</Link></small>}
    <ErrorNotice message={error}/>
    {review && <button className="button primary full" disabled={!!busy || decimalsLoading || (!app.demo && app.wallet!==account)} onClick={confirm}>{busy || (app.demo?"Confirm simulation":"Sign with "+account?.label)}</button>}
    {record && !done && status?.canRetry && <button className="button secondary" disabled={!!busy} onClick={()=>run("Resending…",()=>send(record))}>Resend identical signed order</button>}
    <div className="row wrap">
      {(review||done) && <button className="button secondary" disabled={!!busy} onClick={reset}>{review?"Back to quote":"New swap"}</button>}
      {record && <Link className="button primary" href={done?"/#tokens":"/portfolio"}>{done?"Explore more tokens":"View Portfolio"}</Link>}
    </div>
  </div>:null;
  return {step,panel,prepare,busy,error,hash:record?.hash,observation:status};
}
