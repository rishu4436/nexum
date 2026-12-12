"use client";
import { useEffect, useState } from "react";
import type { Candle } from "@/lib/markets";
import type { MainnetPool } from "@/lib/server/mainnet-markets";
import { TradingChart } from "./trading-chart";
import { Brand, WalletButton } from "./ui";
import { useApp } from "./state";
import { WalletDialog } from "./workspace";
import { RecentOrders } from "./exchange-order";
import { SwapRewards } from "./swap-rewards";
import { DirectOrder } from "./mainnet-order";

function useFeed<T>(path:string|null, revision:number){
  const [result,set]=useState<{path:string;revision:number;data?:T;error?:string}>();
  useEffect(()=>{
    if(!path) return;
    const controller=new AbortController();
    fetch(path,{signal:controller.signal}).then(async r=>{
      if(!r.ok) throw new Error("Market data is temporarily unavailable.");
      return r.json() as Promise<T>;
    }).then(data=>{if(!controller.signal.aborted)set({path,revision,data});},
      ()=>{if(!controller.signal.aborted)set({path,revision,error:"Market data is temporarily unavailable."});});
    return ()=>controller.abort();
  },[path,revision]);
  return result?.path===path && result?.revision===revision?result:undefined;
}
const usd=(value:string|null)=>value==null?"—":Number(value).toLocaleString("en-US",{style:"currency",currency:"USD",maximumSignificantDigits:6});
export function MainnetMarkets({demoUrl,section,initialPool,orderId}:{demoUrl?:string;section?:string;initialPool?:string;orderId?:string}){
  const app=useApp();
  const [walletOpen,openWallet]=useState(false);
  const [id,select]=useState(initialPool);
  const [receipt,setReceipt]=useState(orderId);
  const [interval,choose]=useState("hour");
  const [revision,refresh]=useState(0);
  const markets=useFeed<MainnetPool[]>("/market-feed",revision);
  const pool=id?markets?.data?.find(p=>p.id===id):markets?.data?.[0];
  const history=useFeed<Candle[]>(pool?"/market-feed?pool="+pool.id+"&interval="+interval:null,revision);
  const error=markets?.error||history?.error;
  return <><header className="topbar"><div className="topbar-inner"><Brand/><span className="network-tag">Cardano Mainnet</span><a className="text-link" href="/widgets">Widgets</a>
    {app.wallet?<button className="button secondary" onClick={()=>void app.disconnect()}>Disconnect {app.wallet.label}</button>:<WalletButton onClick={()=>openWallet(true)}/>}
    {demoUrl && <a className="button secondary" href={demoUrl}>Open Preprod Demo ↗</a>}</div></header>
    {walletOpen && <WalletDialog onClose={()=>openWallet(false)}/>}
    <main className="mainnet-markets stack"><div><small>LIVE MARKETS</small><h1>Cardano markets</h1>
    <p>Explore Mainnet liquidity and trade history. Select a Minswap V2 ADA pair to review a direct swap.</p></div>
    {!section && <section className="panel widget-callout"><div><h2>Let visitors swap on your website</h2><p>Add an ADA/token swap to your project with one embed. Existing projects and new launches can use a supported Minswap V2 pool.</p></div><a className="button primary" href="/widgets">Build your widget →</a></section>}
    {section && !["trade","app","markets","portfolio","rewards"].includes(section) && <div className="notice">This workspace is available on the Preprod Demo.{demoUrl && <> <a href={demoUrl}>Open Demo</a></>}</div>}
    {error && <div role="alert" className="notice">{error} <button onClick={()=>refresh(n=>n+1)}>Retry</button></div>}
    {app.walletNotice && <p role="status">{app.walletNotice}</p>}
    {section==="rewards" && <SwapRewards onConnect={()=>openWallet(true)}/>}
    {section==="portfolio" && <RecentOrders/>}
    <div className="mainnet-grid"><section className="panel stack"><h2>Pool discovery</h2>
    {markets?.data?.map(p=><button key={p.id} className="pool-choice" aria-pressed={pool?.id===p.id} onClick={()=>{select(p.id);setReceipt(undefined);window.history.replaceState(null,"","/trade?pool="+p.id);}}>
      {p.image && <img loading="lazy" referrerPolicy="no-referrer" src={p.image} width="28" height="28" alt=""/>}
      <span><strong>{p.name}</strong><small>{p.dex}</small></span><span>{usd(p.price)}</span></button>)}
    {!markets && <p>Loading Cardano pools…</p>}{markets?.data?.length===0 && <p>No pools returned by the index.</p>}</section>
    <section className="panel stack"><div className="row between wrap"><div><h2>{pool?.name??"Pool history"}</h2><small>Base token price in USD · Volume in USD</small></div>
      <div className="segmented">{["hour","day"].map(v=><button key={v} aria-pressed={interval===v} onClick={()=>choose(v)}>{v==="hour"?"1h":"1d"}</button>)}</div></div>
    {pool && <div className="pool-metrics"><div><small>Last price</small><strong>{usd(pool.price)}</strong></div><div><small>24h volume</small><strong>{usd(pool.volume)}</strong></div><div><small>Liquidity</small><strong>{usd(pool.liquidity)}</strong></div></div>}
    {history?.data?.length?<TradingChart data={history.data} label={(pool?.name??"Pool")+" Mainnet price and volume"}/>:!error && <p>{history?.data?"Waiting for an indexed trade.":id&&markets?.data&&!pool?"This pool is outside the current directory. Select a listed pool.":"Loading pool history…"}</p>}
    {pool && <a className="text-link" href={"https://www.geckoterminal.com/cardano/pools/"+pool.id} target="_blank" rel="noopener noreferrer">View pool on GeckoTerminal ↗</a>}
    <DirectOrder key={pool?.id??"loading"} asset={pool?.swapAsset} orderId={receipt} onConnect={()=>openWallet(true)}/>
    <div className="row wrap">{pool?.swapAsset && <a href={"/widgets?asset="+pool.swapAsset}>Embed this pair ↗</a>}<a href="/portfolio">Order receipts</a><a href="/rewards">Points &amp; fees</a></div>
    <small>Market data by <a href="https://www.coingecko.com/">CoinGecko</a> / GeckoTerminal</small></section></div></main></>;
}
