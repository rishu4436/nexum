"use client";
import { feeFor, adaSide } from "@/lib/alpha";
import { TokenLogo } from "./token-logo";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowDownUp, ChartCandlestick, ChevronDown, ExternalLink, Globe, RefreshCw, Search, Waves } from "lucide-react";
import { useEffect, useState } from "react";
import { shortId } from "@/lib/domain";
import { formatToken, parseToken } from "@/lib/token-units";
import { useTokenDecimals } from "./token-decimals";
import { assetSymbol, demoHistory, number, priceOf, type Market, type Point } from "@/lib/markets";
import { calculate, displayUnits, MIN, unitPattern, type Pool } from "@/lib/swap";
import { api, useApp, useData } from "./state";
import { ErrorNotice, Explorer, Modal } from "./ui";
import { CopyValue, TokenBoard, useMarkets } from "./token-board";
import { Share } from "./campaign";
import { linkedCreator } from "@/lib/creator-link";
import { CreatorTerms } from "./creator-terms";
import type { MainnetPool } from "@/lib/server/mainnet-markets";
import { MainnetChart, MainnetBoard } from "./mainnet-markets";
import { MarketChart } from "./market-chart";
import { useOrder, walletInput } from "./exchange-order";
import { ExternalTerms, useRoutePicker } from "./route-picker";

export function SwapPanel({ onConnect, initialAsset, orderId, mainnetPool }: { onConnect: () => void; initialAsset?: string;orderId?:string;mainnetPool?:MainnetPool }) {
  const app=useApp();
  const {markets}=useMarkets();
  const demo=!!app.demo;
  const mainnet=!!app.host.mainnet;
  const query=useSearchParams();
  const booster=query.get("booster");
  const [unit,select]=useState(initialAsset??"");
  const asset=demo?markets.find(m=>m.asset===unit)?.asset??markets[0].asset:unitPattern.test(unit)?unit:MIN;
  const market:Market=markets.find(m=>m.asset===asset)??{asset,symbol:assetSymbol(asset),name:mainnet?(mainnetPool?.name??"Cardano native token"):"Preprod native token"};
  const [picker,pick]=useState(false);
  const [ada,reverse]=useState(true);
  const [input,setInput]=useState("5");
  const [bps,slippage]=useState(50);
  const [revision,refresh]=useState(0);
  const [balance,setBalance]=useState<{owner:string;assets:Record<string,string>}|null>(null);
  const [balanceError,setBalanceError]=useState("");
  const active=!demo && app.host.mode!=="demo" && (app.host.mode==="live" || !!app.health) && (app.network==="preprod" || mainnet);
  const creator=active&&!orderId?linkedCreator(query,asset,app.network,app.wallet?.address,app.health?.treasury):undefined;
  function removeCreator(){
    const url=new URL(location.href);
    url.searchParams.delete("creator");
    history.replaceState(null,"",url);
  }
  const order=useOrder(market.symbol,orderId,onConnect,creator,removeCreator);
  const data=useData<Pool>(active?"exchange/pool?asset="+asset:null,revision,"refresh");
  const pool=demo?market.pool:data.data;
  const series=useData<Point[]>(active&&!mainnet&&pool?"exchange/history?asset="+asset:null,Math.floor(revision/4),"refresh");
  const points=demo&&pool?demoHistory(pool):series.data??[];
  const account=app.wallet;
  useEffect(()=>{
    if(!account || !active)return;
    let stale=false;
    setBalanceError("");
    walletInput(account).then(body=>api<Record<string,string>>("exchange/balance",body)).then(assets=>{
      if(!stale)setBalance({owner:account.address,assets});
    }).catch(()=>{if(!stale)setBalanceError("Wallet balance unavailable. Check the wallet network and reconnect.");});
    return ()=>{stale=true;};
  },[account,active,app.revision]);
  useEffect(()=>{
    if(!active || order.step!==0)return;
    const id=setInterval(()=>{if(!document.hidden)refresh(n=>n+1);},30000);
    return ()=>clearInterval(id);
  },[active,order.step]);
  const adaLabel=demo?"Demo ADA":mainnet?"ADA":"tADA";
  const from=ada?"tADA":"token";
  const {decimals,loading:decimalsLoading}=useTokenDecimals(asset,demo?"demo":app.network);
  const raw=decimals===null&&!decimalsLoading;
  const token=raw?market.symbol+" (raw units)":market.symbol;
  const pay=ada?adaLabel:token,receive=ada?token:adaLabel;
  const payDecimals=ada?6:decimals,receiveDecimals=ada?decimals:6;
  const amount=decimalsLoading?0n:parseToken(input,payDecimals)??0n;
  const directQuote=pool&&calculate(pool,from,amount,bps);
  const routing=useRoutePicker({
    enabled:mainnet && active && app.network==="mainnet" && !!app.health && !app.health.readOnly && !!directQuote && !order.panel && !order.busy,
    pool,amount,buy:ada,decimals,token,slippage:bps,revision,preferDirect:!!booster,
  });
  const quote=routing.selected??directQuote;
  const assets=account&&balance?.owner===account.address?balance.assets:null;
  const walletAda=app.demo?.balance??assets?.lovelace;
  const available=ada?walletAda:app.demo?app.demo.tokens[market.symbol]??"0":assets?assets[asset]??"0":undefined;
  const reserve=demo?4200000n:6000000n;
  const insufficient=available!==undefined && (amount>BigInt(available) || BigInt(walletAda??0)<(ada?amount:0n)+4000000n);
  function percent(n:number){
    if(!available)return;
    const total=BigInt(available), spendable=ada?total-reserve:total;
    const part=total*BigInt(n)/100n;
    setInput(formatToken(spendable<=0n?0n:part>spendable?spendable:part,payDecimals).replaceAll(",",""));
  }
  function choose(m:Market){
    select(m.asset);pick(false);reverse(true);setInput("5");
    history.replaceState(null,"","/trade?asset="+m.asset);
  }
  const first=points[0]?.price,last=points.at(-1)?.price;
  const change=last&&first&&points.length>1?(last-first)/first*100:null;
  return <section className="exchange" aria-label={demo?"Simulated exchange":"Minswap exchange"}>
    <aside className="asset-rail stack">
      <div className="row between wrap"><div className="row"><TokenLogo asset={asset} preview={mainnetPool?.image} size={46}/><div><h2>{market.symbol}</h2><small>{market.name}</small></div></div>
        <span className="network-tag">{demo?"Demo":mainnet?"Mainnet":"Preprod"}</span></div>
      <div className="row wrap socials">
        {market.x?<a href={"https://x.com/"+market.x} target="_blank" rel="noopener noreferrer" title={"@"+market.x} aria-label="X account">𝕏</a>:<span title="X account unavailable">𝕏</span>}
        {market.website?<a href={market.website} target="_blank" rel="noopener noreferrer" title={market.website} aria-label="Project website"><Globe size={17}/></a>:<span title="Website unavailable"><Globe size={17}/></span>}
        <a href="#token-chart" aria-label="Token chart"><ChartCandlestick size={18}/></a>
        <code title={asset}>{demo?asset:shortId(asset,5)}</code><CopyValue value={asset} label="Copy asset ID"/><Share title={market.symbol} path={"/trade?asset="+asset+(demo?"&demo=1":"")} asset={active?asset:undefined}/>
      </div>
      {!market.x && !market.website && <small>{demo?"Fictional token · Social links unavailable":"No social links supplied for this asset."}</small>}
      {market.launch && <Link className="text-link" href={"/passport/"+market.launch}>Launch Passport <ExternalLink size={13}/></Link>}
      <div className="pool-metrics">
        <div><small>Spot price{raw?" per raw unit":""}</small><strong>{pool&&!decimalsLoading?number(priceOf(pool,decimals)):"—"} {adaLabel}</strong></div>
        {mainnet?<div><small>24h volume · USD</small><strong>{mainnetPool?.volume?number(Number(mainnetPool.volume)):"—"}</strong></div>:<div><small>Sample change</small><strong className={change!==null&&change<0?"negative":"accent"}>{change===null?"—":(change>0?"+":"")+change.toFixed(2)+"%"}</strong></div>}
        <div><small>ADA reserve</small><strong>{pool?number(Number(pool.ada)/1e6):"—"}</strong></div>
        <div><small>Token reserve{raw?" (raw units)":""}</small><strong>{pool&&!decimalsLoading?formatToken(pool.min,decimals):"—"}</strong></div>
      </div>
      {mainnet?<MainnetChart pool={mainnetPool}/>:<div id="token-chart"><MarketChart points={points} symbol={market.symbol} loading={data.loading||series.loading} key={asset} error={data.error||series.error} demo={demo}/></div>}
      {!demo && <details><summary>Asset identity & liquidity</summary><div className="stack"><code className="break">{asset}</code>
        {pool && <div className="row">Pool output <Explorer tx={pool.ref.split("#")[0]} network={app.network}/></div>}
        <small>Confirm the asset ID before signing. Anyone can issue tokens with the same ticker. {raw?"Decimals unavailable. Use raw integer units.":decimalsLoading?"":"Token precision · "+decimals+" decimal places."}</small>
        {mainnet?<Link className="text-link" href={"/widgets?asset="+asset}>Embed this pair ↗</Link>:<a className="text-link" href="https://testnet-preprod.minswap.org/liquidity/create-pool" rel="noopener noreferrer" target="_blank">Create a Preprod pool <ExternalLink size={14}/></a>}</div></details>}
    </aside>
    <div className="trade-main stack">
      <div className="journey" aria-label="Swap progress">{["Quote","Review","Order","Receipt"].map((s,i)=><span key={s} className={i<=order.step?"lit":""}>{s}</span>)}</div>
      {order.panel??<>
        <div className="row between wrap"><h2>Swap your assets</h2><button className="button secondary" disabled={!!order.busy} onClick={()=>pick(true)}><Search size={15}/> More tokens</button></div>
        <div className="trade-grid">
          <div className="stack trade-entry">
            <div className="row between wrap"><small>{available!==undefined&&(ada||!decimalsLoading)?"Balance · "+formatToken(available,payDecimals)+(!ada&&raw?" raw units":""):account?"Reading balance…":"Wallet disconnected"}</small>
              <div className="segmented">{[25,50,75,100].map(n=><button key={n} disabled={!available || !!order.busy || (!ada&&decimalsLoading)} onClick={()=>percent(n)}>{n===100?"Max":n+"%"}</button>)}</div></div>
            <div className="swap-fields">
              <div className="swap-field stack"><label htmlFor="swap-in">You pay</label><div className="row between"><input id="swap-in" inputMode={payDecimals?"decimal":"numeric"} disabled={!!order.busy||(!ada&&decimalsLoading)} value={input} placeholder="0" maxLength={24} onChange={e=>setInput(e.target.value)}/><button className="swap-coin" disabled={!!order.busy} onClick={()=>pick(true)}><TokenLogo asset={ada?"lovelace":asset} size={21}/>{pay}<ChevronDown size={14}/></button></div></div>
              <button className="icon-button swap-direction" aria-label="Reverse swap direction" disabled={!!order.busy} onClick={()=>{reverse(!ada);setInput("");}}><ArrowDownUp size={17}/></button>
              <div className="swap-field stack"><small>You receive · estimate</small><div className="row between"><output>{quote?formatToken(quote.expected,receiveDecimals):"—"}</output><button className="swap-coin" disabled={!!order.busy} onClick={()=>pick(true)}><TokenLogo asset={ada?asset:"lovelace"} size={21}/>{receive}<ChevronDown size={14}/></button></div></div>
            </div>
            <small>{demo?"Simulation only · Virtual balances":routing.selected?"Check the ADA required for fees, deposit and change at the provider.":ada?"Max reserves 6 "+adaLabel+" for fees, deposit and change.":"Order requires extra "+adaLabel+" for fees and deposit."}</small>
            <ErrorNotice message={balanceError||data.error||(insufficient&&!routing.selected?"Insufficient funds for this order.":pool&&input&&!quote&&!decimalsLoading?"Enter a positive amount producing at least one output unit.":"")}/>
          </div>
          <div className="swap-details stack">
            <div className="row between"><h3>Transaction details</h3>{!demo&&<button className="copy-mini" aria-label="Refresh pool quote" onClick={()=>refresh(v=>v+1)}><RefreshCw size={16} className={data.loading?"accent":""}/></button>}</div>
            {routing.menu}
            {creator?<CreatorTerms address={creator} unit={adaLabel} remove={removeCreator} disabled={!!order.busy}/>:
              active&&!orderId&&query.has("creator")&&<div className="soft-panel stack tight">
                <small>Creator credit is off. Check the token, network and creator address. Self-referrals and treasury wallets are excluded.</small>
                <button type="button" className="button secondary" disabled={!!order.busy} onClick={removeCreator}>Remove creator</button>
              </div>}
            <div className="row between"><span>1 {pay}</span><strong>{quote?number(Number(quote.expected)/Number(amount)*10**((payDecimals??0)-(receiveDecimals??0)))+" "+receive:"—"}</strong></div>
            <div className="row between"><span>Price impact</span><strong>{quote?.impact!=null?quote.impact.toFixed(3)+"%":"—"}</strong></div>
            {!routing.selected&&<>
              <div className="row between"><span>NEXUM fee · 0.1% on fill</span><strong>{directQuote?displayUnits(feeFor(adaSide(from,String(amount),directQuote.expected)))+" "+adaLabel+(ada?"":" est."):"—"}</strong></div>
              <div className="row between"><span>Pool fee included</span><strong>{directQuote?directQuote.fee/100+"%":"—"}</strong></div>
            </>}
            <div className="row between wrap"><span>Max slippage</span><div className="segmented">{[50,100,200].map(n=><button key={n} disabled={!!order.busy} aria-pressed={bps===n} onClick={()=>slippage(n)}>{n/100}%</button>)}</div></div>
            <div className="row between"><span>Minimum out</span><strong>{quote?formatToken(quote.minimum,receiveDecimals)+" "+receive:"—"}</strong></div>
            {routing.selected?<><ExternalTerms quote={routing.selected}/>{routing.review}</>:<>
            <div className="row between route-bar"><Waves size={16}/><strong>{demo?"Simulated pool":"Minswap V2"}</strong> · Direct</div>
            <small>2 {adaLabel} batcher fee + 2 {adaLabel} returnable deposit. Network fee at review. {demo?"Platform fees are simulated.":<>Platform fees accrue separately on completed swaps. <a className="text-link" href="/rewards">Settle from 2 {adaLabel} ↗</a></>}</small>
            <button className="button primary" disabled={routing.comparing || (!demo && (!app.health || app.health.readOnly)) || !directQuote || !pool || !!order.busy || insufficient} onClick={()=>{if(directQuote&&pool)order.prepare({asset,from,amount:String(amount),pool:pool.ref,slippage:bps,minimum:directQuote.minimum},directQuote.expected);}}>
              {order.busy || (routing.comparing?"Comparing routes…":!pool ? data.loading?"Checking liquidity…":"No verified pool" : demo?"Simulate swap":account?"Review swap":"Connect wallet to swap")}</button>
            <ErrorNotice message={order.error}/>
            </>}
          </div>
        </div>
      </>}
    </div>
    {picker && <Modal title="Choose a token" onClose={()=>pick(false)}>{mainnet?<MainnetBoard picker onChoose={()=>pick(false)}/>:<TokenBoard picker choose={choose}/>}</Modal>}
  </section>;
}
