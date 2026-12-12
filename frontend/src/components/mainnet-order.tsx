"use client";
import { useEffect,useState } from "react";
import { assetSymbol } from "@/lib/markets";
import { MIN } from "@/lib/swap";
import type { TransactionObservation } from "@/lib/domain";
import { calculate, displayUnits, type Pool } from "@/lib/swap";
import { parseAda } from "@/lib/domain";
import { useApp,useData } from "./state";
import { useOrder } from "./exchange-order";

export function DirectOrder({asset,orderId,onConnect,initialSide="buy",initialAmount="5",handoff,onStatus}:{
  asset?:string;orderId?:string;onConnect:()=>void;initialSide?:"buy"|"sell";initialAmount?:string;
  handoff?:(side:"buy"|"sell",amount:string)=>void;
  onStatus?:(hash:string,status?:TransactionObservation|null)=>void;
}){
  const app=useApp();
  const [buy,setBuy]=useState(initialSide==="buy"),[input,setInput]=useState(initialAmount),[revision,refresh]=useState(0);
  const symbol=asset?assetSymbol(asset):"token";
  const ada=app.network==="mainnet"?"ADA":"tADA",name=app.network==="mainnet"?"Mainnet":"Preprod";
  const order=useOrder(symbol,orderId,onConnect);
  useEffect(()=>{if(onStatus && order.hash)onStatus(order.hash,order.observation);},[order.hash,order.observation,onStatus]);
  const publicNetwork=!!app.health && (app.network==="mainnet" || app.network==="preprod") && !app.demo;
  const source=useData<Pool>(asset && publicNetwork && app.health?.providerConfigured?"exchange/pool?asset="+asset:null,revision);
  const human=buy || asset===MIN;
  const amount=human?(/^\d{1,11}(\.\d{1,6})?$/.test(input)?parseAda(input):null):/^[1-9][0-9]{0,16}$/.test(input)?BigInt(input):null;
  const quote=source.data && amount && amount>0n && amount<=99999999999999999n?calculate(source.data,buy?"tADA":"token",amount,50):null;
  if(order.panel)return order.panel;
  if(app.health && !publicNetwork)return <p>Choose a public Mainnet or Preprod site for a pool quote.</p>;
  if(!asset)return <small>Direct swaps are available for supported Minswap V2 ADA pools.</small>;
  return <section className="stack" aria-label={name+" swap"}><h3>Swap {symbol} / {ada}</h3>
    <div className="segmented">{[true,false].map(side=><button key={String(side)} aria-pressed={buy===side} onClick={()=>{setBuy(side);setInput(side?"5":"");}}>{side?"Buy ":"Sell "}{symbol}</button>)}</div>
    <label>Pay {buy?ada:asset===MIN?symbol:symbol+" (raw units)"}<input inputMode={human?"decimal":"numeric"} value={input} onChange={e=>setInput(e.target.value)}/></label>
    {source.error && <p role="alert">{source.error}</p>}
    {quote && <p>Minimum received at 0.5% slippage · {displayUnits(quote.minimum,buy?asset:undefined)} {buy?(asset===MIN?symbol:symbol+" raw units"):ada}</p>}
    <small>0.1% NEXUM fee on a verified fill. Batcher fee limit 2 ADA, returnable deposit 2 ADA, plus the network fee.</small>
    {app.health?.readOnly && <p role="status">Order placement is pending provider and fee configuration.</p>}
    {app.health?.providerConfigured && <button className="button secondary" onClick={()=>refresh(n=>n+1)}>Refresh pool quote</button>}
    <button className="button primary" disabled={!!order.busy || !quote || !app.health || app.health.readOnly} onClick={()=>{
      if(handoff){handoff(buy?"buy":"sell",input);return;}
      if(asset && amount && source.data && quote)order.prepare({asset,from:buy?"tADA":"token",pool:source.data.ref,amount:String(amount),minimum:quote.minimum,slippage:50},quote.expected);
    }}>{order.busy||(handoff?"Review swap":app.wallet?"Review swap":"Connect to review")}</button>
    {order.error && <p role="alert">{order.error}</p>}</section>;
}
