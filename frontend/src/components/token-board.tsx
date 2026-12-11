"use client";
import Link from "next/link";
import { useState, useEffect } from "react";
import { ArrowUpRight, Check, Copy, Search, Star } from "lucide-react";
import { shortId } from "@/lib/domain";
import { combineMarkets, simulatedMarkets, priceOf, number, type Market } from "@/lib/markets";
import { MIN, unitPattern, type Pool } from "@/lib/swap";
import { useApp, useData } from "./state";
import { ErrorNotice } from "./ui";

export function useMarkets(){
  const app=useApp();
  const source=useData<Pool[]>(app.demo || app.host.mode==="demo" || (app.host.mode==="both" && !app.health) || app.network!=="preprod" ? null : "exchange/markets",app.revision,"refresh");
  return {...source, markets:app.demo ? simulatedMarkets(app.demo) : combineMarkets(source.data ?? [],app.launches)};
}
export function Coin({symbol}:{symbol:string}){
  const hue=Array.from(symbol).reduce((n,c)=>n*13+c.charCodeAt(0),0)%360;
  return <span className="coin-art" aria-hidden style={{background:"linear-gradient(135deg,hsl("+hue+" 78% 84%),hsl("+((hue+47)%360)+" 62% 58%))"}}>{symbol.slice(0,2).toUpperCase()}</span>;
}
export function CopyValue({value,label}:{value:string;label:string}){
  const [state,setState]=useState("");
  return <><button className="copy-mini" aria-label={state==="ok"?"Copied":label} title={value} onClick={async()=>{
    try { await navigator.clipboard.writeText(value); setState("ok"); setTimeout(()=>setState(""),1600); } catch { setState("manual"); }
  }}>{state==="ok"?<Check size={15}/>:<Copy size={15}/>}</button>{state==="manual" && <input aria-label={label} readOnly value={value} onFocus={e=>e.currentTarget.select()}/>}</>;
}
export function TokenBoard({search="",picker=false,choose}:{search?:string;picker?:boolean;choose?:(market:Market)=>void}){
  const app=useApp();
  const {markets,loading,error}=useMarkets();
  const [filter,setFilter]=useState("All tokens");
  const [input,setInput]=useState("");
  const [limit,setLimit]=useState(6);
  const [minimum,setMinimum]=useState("0");
  const [pins,setPins]=useState<string[]>([]);
  const store="nexum.pins."+(app.demo?"demo":"preprod");
  useEffect(()=>{try{ setPins((localStorage.getItem(store) || "").split(",").filter(Boolean)); }catch{ setPins([]); }},[store]);
  const query=(picker?input:search).trim().toLowerCase();
  const rows=markets.filter(m=>(filter!=="Favorites" || pins.includes(m.asset)) &&
    (filter!=="Launches" || m.launch) && (filter!=="With liquidity" || m.pool) &&
    Number(m.pool?.ada ?? 0)>=Number(minimum)*1e6 &&
    [m.name,m.symbol,m.asset].some(s=>s.toLowerCase().includes(query)));
  if(filter==="With liquidity") rows.sort((a,b)=>Number(b.pool!.ada)-Number(a.pool!.ada));
  const unit=app.demo?"Demo ADA":"tADA";
  return <section id={picker?undefined:"tokens"} className={"token-board"+(picker?" token-picker":"")} aria-label="Token discovery">
    {picker && <div className="search-field"><Search size={16}/><input aria-label="Find a token" placeholder="Ticker, name or asset ID" value={input} onChange={e=>setInput(e.target.value)} /></div>}
    <div className="row between wrap board-tools">
      <div className="choices">{["All tokens","Favorites","With liquidity","Launches"].map(f=><button key={f} aria-pressed={filter===f} onClick={()=>{setFilter(f);setLimit(6);}}>{f==="Favorites"&&<Star size={14}/>}{f}</button>)}</div>
      <select aria-label="Minimum ADA reserve" value={minimum} onChange={e=>setMinimum(e.target.value)}><option value="0">All reserves</option>{[100,1000,10000,100000].map(n=><option key={n} value={n}>{n.toLocaleString("en-US")}+ {unit}</option>)}</select>
    </div>
    <ErrorNotice message={error}/>
    <div className="board-list">
      <div className="board-row board-head"><span>Token</span><span>Price · {unit}</span><span>ADA reserve</span><span>Pool fee</span><span>Market</span><span /></div>
      {rows.slice(0,limit).map(m=>{
        const saved=pins.includes(m.asset);
        const href="/trade?asset="+m.asset;
        const body=<><span className="row"><Coin symbol={m.symbol}/><span className="board-name"><strong>{m.symbol}</strong><small>{m.asset.startsWith("demo-") || m.asset===MIN?m.name:shortId(m.asset,6)}</small></span></span>
          <strong>{m.pool ? number(priceOf(m.pool)) : "—"}</strong>
          <span>{m.pool ? number(Number(m.pool.ada)/1e6) : "—"}</span><span>{m.pool ? m.pool.feeA/100+"%" : "—"}</span>
          <span className="board-tag">{app.demo?"Simulated":m.pool?"Minswap V2":"Check pool"}</span><ArrowUpRight size={17}/></>;
        return <div key={m.asset} className="board-entry">
          <button className="copy-mini" aria-label={"Favorite "+m.symbol} aria-pressed={saved} onClick={()=>{
            const next=saved?pins.filter(v=>v!==m.asset):[m.asset,...pins];setPins(next);
            try{localStorage.setItem(store,next.join(","));}catch{/* Keep session selection. */}
          }}><Star size={16} fill={saved?"currentColor":"none"}/></button>
          {choose?<button className="board-row" onClick={()=>choose(m)}>{body}</button>:<Link className="board-row" href={href}>{body}</Link>}
        </div>;
      })}
      {!rows.length && <p className="board-empty">{loading?"Reading pool reserves…":"No matching tokens. Try another name or asset ID."}</p>}
      {!app.demo && unitPattern.test(query) && !rows.some(m=>m.asset===query) && <Link className="button secondary" href={"/trade?asset="+query}>Check this asset on Minswap</Link>}
    </div>
    <div className="row between wrap board-foot"><small>{app.demo?"Simulated markets · Virtual balances":"Recent Preprod pools · Prices per raw unit except MIN · Token names are unverified"}</small>{rows.length>limit && <button className="text-link" onClick={()=>setLimit(limit+10)}>Show more tokens</button>}</div>
  </section>;
}
