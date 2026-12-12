"use client";
import { TradingChart } from "./trading-chart";
import { useMemo, useState } from "react";
import { Maximize2, Minus, Plus } from "lucide-react";
import { candles, number, type Point } from "@/lib/markets";
import { Modal } from "./ui";

export function MarketChart({points,symbol,loading,error,demo}:{points:Point[];symbol:string;loading:boolean;error:string;demo:boolean}){
  const [minutes,interval]=useState(60);
  const [hover,focus]=useState<number|null>(null);
  const [sma,average]=useState(false);
  const [fib,retrace]=useState(false);
  const [zoom,change]=useState(1);
  const [open,expand]=useState(false);
  const data=useMemo(()=>{
    const all=candles(points,minutes);
    return all.slice(-Math.max(5,Math.ceil(all.length/zoom)));
  },[points,minutes,zoom]);
  const selected=(hover!==null?data[hover]:undefined)??data.at(-1);
  const summary=selected && <div className="chart-values"><span>{new Date(selected.time).toISOString().slice(0,16).replace("T"," ")+" UTC"}</span>
    <span>O {number(selected.open)}</span><span>H {number(selected.high)}</span><span>L {number(selected.low)}</span><span>C {number(selected.close)}</span></div>;
  const plot=data.length?<TradingChart data={data} label={symbol+" price candles in ADA"} sma={sma} fib={fib} onFocus={focus}/>:
    <p className="plot-empty">{loading?"Reading pair history…":error || "Waiting for a verified trade in the indexed history."}</p>;
  const tools=<div className="row wrap between"><div className="segmented">{[5,15,60,240].map(m=><button key={m} onClick={()=>{interval(m);focus(null);}} aria-pressed={m===minutes}>{m<60?m+"m":m/60+"h"}</button>)}</div>
    <div className="segmented"><button onClick={()=>average(!sma)} aria-pressed={sma} disabled={data.length<5}>SMA 5</button><button aria-pressed={fib} onClick={()=>retrace(!fib)}>Fib</button>
      <button aria-label="Zoom out" disabled={zoom===1} onClick={()=>change(zoom-1)}><Minus size={14}/></button>
      <button aria-label="Zoom in" disabled={data.length<=5} onClick={()=>change(zoom+1)}><Plus size={14}/></button></div></div>;
  const detail=<>{tools}{summary}{plot}<small>{demo?"Simulated price series":"Verified Preprod exact-input swaps · last 24 pool transactions · volume in tADA"} · {points.length} observations · {symbol} priced in ADA · Empty intervals omitted</small></>;
  return <div className="chart-frame stack">
    <div className="row between"><strong>Price history</strong><button className="copy-mini" aria-label="Expand chart" onClick={()=>expand(true)}><Maximize2 size={17}/></button></div>
    {detail}
    {open && <Modal title={symbol+" / ADA · Chart"} onClose={()=>expand(false)}><div className="expanded-plot stack">{detail}</div></Modal>}
  </div>;
}
