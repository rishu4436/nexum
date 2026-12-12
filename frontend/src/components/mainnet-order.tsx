"use client";
import { useState } from "react";
import type { MainnetPool } from "@/lib/server/mainnet-markets";
import { calculate, displayUnits, type Pool } from "@/lib/swap";
import { parseAda } from "@/lib/domain";
import { useApp,useData } from "./state";
import { useOrder } from "./exchange-order";

export function MainnetOrder({pool,orderId,onConnect}:{pool?:MainnetPool;orderId?:string;onConnect:()=>void}){
  const app=useApp();
  const [buy,setBuy]=useState(true),[input,setInput]=useState("5"),[revision,refresh]=useState(0);
  const asset=pool?.swapAsset;
  const symbol=asset?pool?.name.split("/").map(s=>s.trim()).find(s=>s.toUpperCase()!=="ADA")??"token":"token";
  const order=useOrder(symbol,orderId,onConnect);
  const source=useData<Pool>(asset && app.health?.providerConfigured?"exchange/pool?asset="+asset:null,revision);
  const amount=buy?(/^\d{1,11}(\.\d{1,6})?$/.test(input)?parseAda(input):null):/^[1-9][0-9]{0,16}$/.test(input)?BigInt(input):null;
  const quote=source.data && amount && amount>0n && amount<=99999999999999999n?calculate(source.data,buy?"tADA":"token",amount,50):null;
  if(order.panel)return order.panel;
  if(!pool || !asset)return <small>{pool?"Direct swaps are available for supported Minswap V2 ADA pools.":""}</small>;
  return <section className="stack" aria-label="Mainnet swap"><h3>Swap on Mainnet</h3>
    <div className="segmented">{[true,false].map(side=><button key={String(side)} aria-pressed={buy===side} onClick={()=>{setBuy(side);setInput(side?"5":"");}}>{side?"Buy ":"Sell "}{symbol}</button>)}</div>
    <label>Pay {buy?"ADA":symbol+" (raw units)"}<input inputMode={buy?"decimal":"numeric"} value={input} onChange={e=>setInput(e.target.value)}/></label>
    {source.error && <p role="alert">{source.error}</p>}
    {quote && <p>Minimum received at 0.5% slippage · {displayUnits(quote.minimum,buy?asset:undefined)} {buy?symbol+" raw units":"ADA"}</p>}
    <small>0.1% NEXUM fee on a verified fill. Batcher fee limit 2 ADA, returnable deposit 2 ADA, plus the network fee.</small>
    {app.health?.readOnly && <p role="status">Order placement is pending Mainnet provider and fee configuration.</p>}
    {app.health?.providerConfigured && <button className="button secondary" onClick={()=>refresh(n=>n+1)}>Refresh pool quote</button>}
    <button className="button primary" disabled={!!order.busy || !quote || !app.health || app.health.readOnly} onClick={()=>{
      if(asset && amount && source.data && quote)order.prepare({asset,from:buy?"tADA":"token",pool:source.data.ref,amount:String(amount),minimum:quote.minimum,slippage:50},quote.expected);
    }}>{order.busy||(app.wallet?"Review swap":"Connect to review")}</button>
    {order.error && <p role="alert">{order.error}</p>}</section>;
}
