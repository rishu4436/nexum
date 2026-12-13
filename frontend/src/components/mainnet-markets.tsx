"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowUpRight, Star } from "lucide-react";
import type { Candle } from "@/lib/markets";
import type { MainnetPool } from "@/lib/server/mainnet-markets";
import { TokenLogo } from "./token-logo";
import { TradingChart } from "./trading-chart";
import { Share } from "./campaign";

export function useFeed<T>(path:string|null, revision:number){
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
export const usd=(value:string|null)=>value==null?"—":Number(value).toLocaleString("en-US",{style:"currency",currency:"USD",maximumSignificantDigits:6});

export function MainnetBoard({search="",picker=false,onChoose}:{search?:string;picker?:boolean;onChoose?:()=>void}){
  const [revision,refresh]=useState(0),[filter,setFilter]=useState("All tokens"),[input,setInput]=useState(""),[limit,more]=useState(6);
  const [pins,setPins]=useState<string[]>([]);
  const markets=useFeed<MainnetPool[]>("/market-feed",revision);
  const pinKey="nexum.pins.mainnet.pools";
  useEffect(()=>{try{setPins((localStorage.getItem(pinKey)||"").split(",").filter(Boolean));}catch{}},[]);
  const query=(picker?input:search).trim().toLowerCase();
  const rows=markets?.data?.filter(p=>(filter!=="Favorites"||pins.includes(p.id)) && (filter!=="Swappable"||p.swapAsset) &&
    [p.name,p.id,p.swapAsset].some(value=>value?.toLowerCase().includes(query)))??[];
  return <section className={"token-board"+(picker?" token-picker":"")} aria-label="Token discovery">
    {picker && <label className="field">Find a token<input value={input} onChange={e=>setInput(e.target.value)} placeholder="Name, ticker or asset ID"/></label>}
    <div className="board-tools choices">{["All tokens","Favorites","Swappable"].map(f=><button key={f} aria-pressed={filter===f} onClick={()=>{setFilter(f);more(6);}}>{f==="Favorites"&&<Star size={14}/>}{f}</button>)}</div>
    <div className="board-list"><div className="board-row board-head"><span>Token</span><span>Price · USD</span><span>Liquidity</span><span>24h volume</span><span>Market</span><span/></div>
    {rows.slice(0,limit).map(p=>{
      const saved=pins.includes(p.id),href="/trade?pool="+p.id;
      return <div className="board-entry" key={p.id}><button className="copy-mini" aria-label={"Favorite "+p.name} aria-pressed={saved} onClick={()=>{
        const next=saved?pins.filter(id=>id!==p.id):[...pins,p.id];setPins(next);try{localStorage.setItem(pinKey,next.join(","));}catch{}
      }}><Star size={16} fill={saved?"currentColor":"none"}/></button>
      <Link className="board-row" href={href} onClick={onChoose}><span className="row"><TokenLogo asset={p.swapAsset??p.id} preview={p.image}/><span className="board-name"><strong>{p.name}</strong><small>{p.dex}</small></span></span><strong>{usd(p.price)}</strong><span>{usd(p.liquidity)}</span><span>{usd(p.volume)}</span><span className="board-tag">{p.swapAsset?"Swap":"Market data"}</span><ArrowUpRight size={16}/></Link><Share title={p.name} path={href} asset={p.swapAsset}/></div>;
    })}</div>
    {!markets?<p role="status">Loading Cardano pools…</p>:markets.error?<p role="alert">{markets.error} <button onClick={()=>refresh(n=>n+1)}>Retry</button></p>:!rows.length&&<p>No matching pools.</p>}
    <div className="row between board-foot"><small>Mainnet · CoinGecko / GeckoTerminal</small>{rows.length>limit&&<button className="text-link" onClick={()=>more(n=>n+10)}>Show more tokens</button>}</div>
  </section>;
}
export function MainnetChart({pool}:{pool?:MainnetPool}){
  const [interval,choose]=useState("hour"),[revision,refresh]=useState(0);
  const history=useFeed<Candle[]>(pool?"/market-feed?pool="+pool.id+"&interval="+interval+"&token="+(pool.priceSide??"base"):null,revision);
  return <section className="stack" id="token-chart"><div className="row between wrap"><h3>Price history · USD</h3><div className="segmented">{["hour","day"].map(v=><button key={v} aria-pressed={interval===v} onClick={()=>choose(v)}>{v==="hour"?"1h":"1d"}</button>)}</div></div>
    {history?.data?.length?<TradingChart data={history.data} label={pool?.name+" Mainnet price and volume"}/>:history?.error?<p>{history.error} <button onClick={()=>refresh(n=>n+1)}>Retry</button></p>:<p>{!pool?"Price history unavailable for this pair.":history?"Waiting for indexed trades.":"Loading pool history…"}</p>}
    {pool&&<a className="text-link" href={"https://www.geckoterminal.com/cardano/pools/"+pool.id} target="_blank" rel="noreferrer">View pool on GeckoTerminal ↗</a>}</section>;
}
