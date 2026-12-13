"use client";
import { useEffect,useState } from "react";
import { assetSymbol } from "@/lib/markets";
import { useTokenDecimals } from "./token-decimals";
import type { TransactionObservation } from "@/lib/domain";
import { calculate, type Pool } from "@/lib/swap";
import { parseToken, formatToken } from "@/lib/token-units";
import { useApp,useData } from "./state";
import { useOrder } from "./exchange-order";
import { ExternalTerms, useRoutePicker } from "./route-picker";

export function DirectOrder({asset,orderId,onConnect,initialSide="buy",initialAmount="5",initialAtomic,handoff,onStatus,preferDirect=false}:{
  asset?:string;orderId?:string;onConnect:()=>void;initialSide?:"buy"|"sell";initialAmount?:string;initialAtomic?:string;
  preferDirect?:boolean;
  handoff?:(side:"buy"|"sell",amount:string,atomic:string,direct?:boolean)=>void;
  onStatus?:(hash:string,status?:TransactionObservation|null)=>void;
}){
  const app=useApp();
  const [buy,setBuy]=useState(initialSide==="buy"),[edited,setInput]=useState<string>(),[revision,refresh]=useState(0);
  const symbol=asset?assetSymbol(asset):"token";
  const ada=app.network==="mainnet"?"ADA":"tADA",name=app.network==="mainnet"?"Mainnet":"Preprod";
  const order=useOrder(symbol,orderId,onConnect);
  useEffect(()=>{if(onStatus && order.hash)onStatus(order.hash,order.observation);},[order.hash,order.observation,onStatus]);
  const publicNetwork=!!app.health && (app.network==="mainnet" || app.network==="preprod") && !app.demo;
  const source=useData<Pool>(asset && publicNetwork && app.health?.providerConfigured?"exchange/pool?asset="+asset:null,revision,"refresh");
  useEffect(()=>{
    if(!publicNetwork || app.network!=="mainnet" || !asset || order.step!==0)return;
    const timer=setInterval(()=>{if(!document.hidden)refresh(n=>n+1);},30000);
    return ()=>clearInterval(timer);
  },[publicNetwork,app.network,asset,order.step]);
  const {decimals,loading:decimalsLoading}=useTokenDecimals(asset,app.network);
  const payDecimals=buy?6:decimals,receiveDecimals=buy?decimals:6;
  const token=decimals===null&&!decimalsLoading?symbol+" (raw units)":symbol;
  // A popup may resolve different metadata. Preserve the exact quantity from the embed.
  const input=edited??(initialAtomic!==undefined
    ? (!decimalsLoading&&/^[1-9][0-9]{0,16}$/.test(initialAtomic)?formatToken(initialAtomic,payDecimals).replaceAll(",",""):"")
    : initialAmount);
  const amount=decimalsLoading?null:parseToken(input,payDecimals);
  const directQuote=source.data && amount && amount>0n && amount<=99999999999999999n?calculate(source.data,buy?"tADA":"token",amount,50):null;
  const routing=useRoutePicker({
    enabled:publicNetwork && app.network==="mainnet" && !app.health?.readOnly && !!directQuote && !order.panel && !order.busy,
    pool:source.data, amount, buy, decimals, token, slippage:50, revision, preferDirect,
  });
  const quote=routing.selected??directQuote;
  if(order.panel)return order.panel;
  if(app.health && !publicNetwork)return <p>Choose a public Mainnet or Preprod site for a pool quote.</p>;
  if(!asset)return <small>Direct swaps are available for supported Minswap V2 ADA pools.</small>;
  return <section className="stack" aria-label={name+" swap"}><h3>Swap {symbol} / {ada}</h3>
    <div className="segmented">{[true,false].map(side=><button key={String(side)} aria-pressed={buy===side} onClick={()=>{setBuy(side);setInput(side?"5":"");}}>{side?"Buy ":"Sell "}{symbol}</button>)}</div>
    <label>Pay {buy?ada:token}<input inputMode={payDecimals?"decimal":"numeric"} disabled={decimalsLoading} maxLength={24} value={input} onChange={e=>setInput(e.target.value)}/></label>
    {source.error && <p role="alert">{source.error}</p>}
    {routing.menu}
    {quote && app.network==="mainnet" && <strong>Estimated output · {formatToken(quote.expected,receiveDecimals)} {buy?token:ada}</strong>}
    {quote && <p>Minimum received at 0.5% slippage · {formatToken(quote.minimum,receiveDecimals)} {buy?token:ada}</p>}
    {routing.selected?<ExternalTerms quote={routing.selected}/>:<small>0.1% NEXUM fee on a verified fill. Batcher fee limit 2 ADA, returnable deposit 2 ADA, plus the network fee.</small>}
    {app.health?.readOnly && <p role="status">Order placement is pending provider and fee configuration.</p>}
    {app.health?.providerConfigured && <button className="button secondary" onClick={()=>refresh(n=>n+1)}>Refresh pool quote</button>}
    {!handoff && routing.selected ? routing.review :
      <button className="button primary" disabled={routing.comparing || !!order.busy || !directQuote || !app.health || app.health.readOnly} onClick={()=>{
        if(handoff&&amount){handoff(buy?"buy":"sell",input,String(amount),routing.direct);return;}
        if(asset && amount && source.data && directQuote)order.prepare({asset,from:buy?"tADA":"token",pool:source.data.ref,amount:String(amount),minimum:directQuote.minimum,slippage:50},directQuote.expected);
      }}>{order.busy||(routing.comparing?"Comparing routes…":handoff?"Review swap":app.wallet?"Review swap":"Connect to review")}</button>}
    {order.error && <p role="alert">{order.error}</p>}</section>;
}
