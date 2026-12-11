"use client";
import { useState } from "react";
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
  const all=candles(points,minutes);
  const data=all.slice(-Math.max(5,Math.ceil(all.length/zoom)));
  const latest=data.at(-1);
  const left=12,right=650,bottom=254;
  const high=Math.max(...data.map(p=>p.high)), low=Math.min(...data.map(p=>p.low));
  const span=high-low || high*.01 || 1;
  const y=(v:number)=>18+(high-v)*220/span;
  const x=(i:number)=>left+(i+.5)*(right-left)/data.length;
  const width=Math.min(16,(right-left)/data.length*.64);
  const selected=hover!==null?data[hover]??latest:latest;
  const line=data.slice(4).map((_,i)=>x(i+4)+","+y(data.slice(i,i+5).reduce((s,p)=>s+p.close,0)/5)).join(" ");
  const summary=selected && <div className="chart-values"><span>{new Date(selected.time).toISOString().slice(0,16).replace("T"," ")+" UTC"}</span>
    <span>O {number(selected.open)}</span><span>H {number(selected.high)}</span><span>L {number(selected.low)}</span><span>C {number(selected.close)}</span></div>;
  const plot=latest && data.length>1?<svg className="ohlc" viewBox="0 0 760 286" role="img" aria-label={symbol+" price candles in ADA"} tabIndex={0}
    onPointerMove={e=>{const box=e.currentTarget.getBoundingClientRect(); focus(Math.max(0,Math.min(data.length-1,Math.floor(((e.clientX-box.left)/box.width*760-left)/(right-left)*data.length))));}}
    onPointerLeave={()=>focus(null)} onKeyDown={e=>{if(["ArrowLeft","ArrowRight"].includes(e.key)){e.preventDefault();focus(Math.max(0,Math.min(data.length-1,(hover??data.length-1)+(e.key==="ArrowLeft"?-1:1))));}}}>
    {[0,.25,.5,.75,1].map(f=><g key={f}><path d={"M12 "+(18+f*220)+" H650"} stroke="#27434a" strokeDasharray="4 5"/><text x={660} y={22+f*220}>{number(high-span*f)}</text></g>)}
    {fib && [.236,.382,.5,.618,.786].map((f,i)=><g key={f}><path d={"M12 "+(18+f*220)+" H650"} stroke={["#ff8877","#efa846","#ffe170","#71f0c2","#5cc9fa"][i]}/><text x="15" y={13+f*220}>{f}</text></g>)}
    {data.map((p,i)=>{
      const color=p.close>=p.open?"#65eabb":"#ff8793";
      return <g key={p.time}><line x1={x(i)} x2={x(i)} y1={y(p.low)} y2={y(p.high)} stroke={color} strokeWidth={1.5}/>
        <rect x={x(i)-width/2} y={y(Math.max(p.open,p.close))} width={width} height={Math.max(3,Math.abs(y(p.close)-y(p.open)))} rx={1.2} fill={color}/></g>;
    })}
    {sma && <polyline points={line} fill="none" stroke="#fdc46d" strokeWidth={2}/>}
    {hover!==null && data[hover] && <path d={"M"+x(hover)+" 8 V"+bottom+" M12 "+y(data[hover].close)+" H650"} stroke="#b5d9d3" strokeDasharray="4 4"/>}
    {[0,Math.floor(data.length/2),data.length-1].map((i,j)=><text key={j} x={j===0?12:j===1?320:650} y="278" textAnchor={j===0?"start":j===1?"middle":"end"}>{new Date(data[i].time).toISOString().slice(11,16)}</text>)}
  </svg>:<p className="plot-empty">{loading?"Reading reserve history…":error || "Too few observations for this interval. Choose a shorter interval or check again later."}</p>;
  const tools=<div className="row wrap between"><div className="segmented">{[5,15,60,240].map(m=><button key={m} onClick={()=>{interval(m);focus(null);}} aria-pressed={m===minutes}>{m<60?m+"m":m/60+"h"}</button>)}</div>
    <div className="segmented"><button onClick={()=>average(!sma)} aria-pressed={sma} disabled={data.length<5}>SMA 5</button><button aria-pressed={fib} onClick={()=>retrace(!fib)}>Fib</button>
      <button aria-label="Zoom out" disabled={zoom===1} onClick={()=>change(zoom-1)}><Minus size={14}/></button>
      <button aria-label="Zoom in" disabled={data.length<=5} onClick={()=>change(zoom+1)}><Plus size={14}/></button></div></div>;
  const detail=<>{tools}{summary}{plot}<small>{demo?"Simulated price series":"Indexed Preprod reserve snapshots"} · {points.length} observations · {symbol} priced in ADA · Empty intervals omitted</small></>;
  return <div className="chart-frame stack">
    <div className="row between"><strong>Price history</strong><button className="copy-mini" aria-label="Expand chart" onClick={()=>expand(true)}><Maximize2 size={17}/></button></div>
    {detail}
    {open && <Modal title={symbol+" / ADA · Chart"} onClose={()=>expand(false)}><div className="expanded-plot stack">{detail}</div></Modal>}
  </div>;
}
