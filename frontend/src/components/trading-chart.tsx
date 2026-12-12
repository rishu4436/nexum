"use client";
import { useEffect, useRef } from "react";
import { createChart, CandlestickSeries, HistogramSeries, LineSeries, ColorType, type UTCTimestamp } from "lightweight-charts";
import { number, type Candle } from "@/lib/markets";

export function TradingChart({data,label,sma=false,fib=false,onFocus}:{
  data:Candle[]; label:string; sma?:boolean; fib?:boolean; onFocus?:(index:number|null)=>void
}) {
  const host=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    if(!host.current || !data.length) return;
    const chart=createChart(host.current,{
      autoSize:true, layout:{background:{type:ColorType.Solid,color:"#091821"},textColor:"#b6cbd0",attributionLogo:true},
      grid:{vertLines:{color:"#142b33"},horzLines:{color:"#20343d"}},
      timeScale:{timeVisible:true,secondsVisible:false,borderVisible:false},rightPriceScale:{borderVisible:false},
      handleScroll:{vertTouchDrag:false},
    });
    const bars=chart.addSeries(CandlestickSeries,{upColor:"#65eabb",downColor:"#ff8793",wickUpColor:"#65eabb",wickDownColor:"#ff8793",borderVisible:false,
      priceFormat:{type:"custom",minMove:Math.pow(10,Math.floor(Math.log10(Math.min(...data.map(d=>d.low))))-4),formatter:number}});
    const times=data.map(d=>Math.floor(d.time/1000) as UTCTimestamp);
    bars.setData(data.map((d,i)=>({...d,time:times[i]})));
    if(data.some(d=>d.volume!==undefined)){
      const volumes=chart.addSeries(HistogramSeries,{priceScaleId:"volume",priceFormat:{type:"volume"},lastValueVisible:false,priceLineVisible:false});
      volumes.priceScale().applyOptions({scaleMargins:{top:.82,bottom:0}});
      bars.priceScale().applyOptions({scaleMargins:{top:.1,bottom:.24}});
      volumes.setData(data.flatMap((d,i)=>d.volume===undefined?[]:[{time:times[i],value:d.volume,color:d.close>=d.open?"#27785e":"#934854"}]));
    }
    if(sma){
      chart.addSeries(LineSeries,{color:"#ffc472",lineWidth:2,lastValueVisible:false,priceLineVisible:false})
        .setData(data.slice(4).map((_,i)=>({time:times[i+4],value:data.slice(i,i+5).reduce((s,c)=>s+c.close,0)/5})));
    }
    if(fib){
      const lo=Math.min(...data.map(d=>d.low)),hi=Math.max(...data.map(d=>d.high));
      for(const level of [.236,.382,.5,.618,.786]) bars.createPriceLine({price:hi-(hi-lo)*level,color:"#88acba",lineWidth:1,title:String(level)});
    }
    chart.subscribeCrosshairMove(e=>onFocus?.(typeof e.time==="number"?times.indexOf(e.time):null));
    chart.timeScale().fitContent();
    return ()=>chart.remove();
  },[data,sma,fib,onFocus]);
  return <><div className="ohlc trading-plot" role="img" tabIndex={0} aria-label={label} ref={host}
    onKeyDown={e=>{if(!onFocus || !["ArrowLeft","ArrowRight"].includes(e.key)) return;
      e.preventDefault();const el=e.currentTarget;const index=Math.min(data.length-1,Math.max(0,Number(el.dataset.index??(data.length-1))+(e.key==="ArrowLeft"?-1:1)));
      el.dataset.index=String(index);onFocus(index);}}/>
    <small><a href="https://www.tradingview.com/" target="_blank" rel="noopener noreferrer">TradingView Lightweight Charts™</a> · Copyright © 2025 TradingView, Inc.</small></>;
}
