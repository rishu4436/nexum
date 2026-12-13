"use client";
import { useCallback,useEffect,useRef,useState } from "react";
import Link from "next/link";
import { assetSymbol } from "@/lib/markets";
import { MIN,unitPattern } from "@/lib/swap";
import type { TransactionObservation } from "@/lib/domain";
import { DirectOrder } from "./mainnet-order";
import { Brand,Explorer } from "./ui";
import { WalletDialog } from "./workspace";
import { useApp } from "./state";

const EXAMPLE_MAINNET="8ebb4f0eb39543cdab83eb35f5f194798817eaaa3061872b4101efdb0014df104d4554455241";
const isHash=(v:unknown):v is string=>typeof v==="string" && /^[a-f0-9]{64}$/.test(v);
const outcomes=["Checking placement","Order placed","Swap filled","Input returned","Order rejected"] as const;
type Outcome=typeof outcomes[number];
type Receipt={hash:string;state:Outcome};
function describe(status?:TransactionObservation|null):Outcome{
  if(status?.execution?.state==="filled")return "Swap filled";
  if(status?.execution?.state==="returned")return "Input returned";
  if(status?.status==="rejected")return "Order rejected";
  return status?.status==="confirmed"?"Order placed":"Checking placement";
}
type Props={query:Record<string,string>;network:"preprod"|"mainnet"};
const accentColor=(s:string|undefined)=>s && /^#[a-f0-9]{6}$/i.test(s)?s:"#71f0c2";
function embedPath(asset:string,accent:string){return "/widget/swap?"+new URLSearchParams({asset,accent});}
export function WidgetBuilder({network,query}:Props){
  const [asset,setAsset]=useState(query.asset??(network==="mainnet"?EXAMPLE_MAINNET:MIN));
  const [accent,setAccent]=useState("#71f0c2"),[origin,setOrigin]=useState(""),[copied,setCopied]=useState("");
  useEffect(()=>setOrigin(location.origin),[]);
  const unit=asset.trim().toLowerCase(),valid=unitPattern.test(unit);
  const path=embedPath(unit,accent);
  const code=valid&&origin?'<iframe src="'+origin+path.replaceAll("&","&amp;")+'" title="NEXUM token swap" width="100%" height="570" sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox" style="border:0;max-width:520px" loading="lazy"></iframe>':"";
  return <main className="widget-builder stack"><div className="row between"><Brand/><Link href="/">Markets</Link></div>
    <header><span className="network-tag">Cardano {network==="mainnet"?"Mainnet":"Preprod"}</span><h1>Swap widget</h1>
      <p>Let visitors buy or sell your token from your website. Direct orders open a wallet review and return a receipt to your page.{network==="mainnet"&&" External routes open at the provider for review and tracking."}</p></header>
    <div className="widget-columns"><section className="panel stack"><h2>Configure your pair</h2>
      <label>Token asset ID<input value={asset} autoCapitalize="none" spellCheck={false} onChange={e=>{setAsset(e.target.value);setCopied("");}}/></label>
      <small>Enter the policy ID followed by the hexadecimal asset name. Any project can embed a supported Minswap V2 ADA pool.</small>
      <label>Accent color <input type="color" value={accent} onChange={e=>{setAccent(e.target.value);setCopied("");}}/></label>
      {valid?<><label>Website embed<textarea rows={4} value={code} readOnly onFocus={e=>e.target.select()}/></label>
      <button className="button primary" disabled={!code} onClick={async()=>{try{await navigator.clipboard.writeText(code);setCopied("Copied");}catch{setCopied("Select and copy the embed above.");}}}>{copied||"Copy embed code"}</button></>:<p role="status">Enter a valid Cardano asset ID to preview the widget.</p>}
      {network==="preprod"&&<Link className="text-link" href="/docs/widget">Protected-sale checkout widgets ↗</Link>}
    </section><section className="stack"><h2>Live preview</h2>
    {valid&&<iframe title="Swap widget preview" className="widget-preview" src={path}/>}</section></div></main>;
}
export function SwapEmbed({network,query}:Props){
  const asset=query.asset??"", accent=accentColor(query.accent);
  const popup=useRef<Window|null>(null),nonce=useRef("");
  const [fallback,setFallback]=useState(""),[waiting,setWaiting]=useState(false);
  const [receipt,setReceipt]=useState<Receipt|null>(null);
  useEffect(()=>{
    function received(e:MessageEvent){
      if(e.origin!==location.origin || e.source!==popup.current || !e.source || !nonce.current) return;
      const m=e.data;
      if(m?.type!=="nexum:swap-status" || m.nonce!==nonce.current || m.asset!==asset || !isHash(m.hash) || !outcomes.includes(m.state))return;
      setReceipt({hash:m.hash,state:m.state});setWaiting(false);
    }
    window.addEventListener("message",received);
    return ()=>window.removeEventListener("message",received);
  },[asset]);
  useEffect(()=>{
    if(!waiting)return;
    const timer=setInterval(()=>{if(popup.current?.closed)setWaiting(false);},600);
    return ()=>clearInterval(timer);
  },[waiting]);
  function open(side:"buy"|"sell",amount:string,atomic?:string,direct?:boolean,hash?:string){
    if(popup.current && !popup.current.closed && (waiting || hash)){popup.current.focus();return;}
    const token=crypto.randomUUID();nonce.current=token;
    const params=new URLSearchParams({asset,side,amount,channel:token});
    if(atomic)params.set("atomic",atomic);
    if(direct)params.set("direct","1");
    if(hash)params.set("order",hash);
    const url="/swap-review?"+params;
    const win=window.open(url,"_blank","popup,width=540,height=760");
    popup.current=win;setFallback(win?"":url);setWaiting(!!win);
  }
  return <main className="embedded-swap stack" style={{borderTopColor:accent}}><div className="row between"><strong>NEXUM Swap</strong><span className="network-tag">{network==="mainnet"?"Mainnet":"Preprod"}</span></div>
    {!unitPattern.test(asset)?<p>Missing or invalid token asset ID.</p>:<>
      {receipt?<div className="panel stack" role="status"><h2>{receipt.state}</h2><Explorer tx={receipt.hash} network={network}/>
        <button className="button secondary" onClick={()=>open("buy","5",undefined,true,receipt.hash)}>Open order receipt</button>
        <button onClick={()=>{popup.current=null;nonce.current="";setReceipt(null);}}>New swap</button></div>:
      <DirectOrder asset={asset} handoff={open} preferDirect={!!query.booster||query.direct==="1"} onConnect={()=>{}}/>}
      {waiting && <p role="status">Review the order in the NEXUM window. You can return here at any time.</p>}
      {fallback && <a className="text-link" href={fallback} target="_blank" rel="noopener noreferrer">Open swap review in a new tab ↗</a>}
      <details><summary>Token identity</summary><code className="break">{asset}</code></details></>}
    <a href="/widgets" target="_blank" rel="noopener noreferrer" className="text-link">Get this widget ↗</a></main>;
}
export function SwapApproval({network,query}:Props){
  const asset=query.asset??"",channel=query.channel??"";
  const [walletOpen,openWallet]=useState(false);
  const app=useApp();
  const notify=useCallback((hash:string,status?:TransactionObservation|null)=>{
    if(/^[a-f0-9-]{36}$/.test(channel) && window.opener && isHash(hash))window.opener.postMessage({type:"nexum:swap-status",nonce:channel,asset,hash,state:describe(status)},location.origin);
  },[channel,asset]);
  return <main className="embedded-swap stack"><Brand/><span className="network-tag">Cardano {network==="mainnet"?"Mainnet":"Preprod"}</span>
    {unitPattern.test(asset)?<><strong>{assetSymbol(asset)} · Wallet review</strong><code className="break">{asset}</code>
      <DirectOrder asset={asset} initialSide={query.side==="sell"?"sell":"buy"} initialAmount={query.amount??"5"} initialAtomic={query.atomic} preferDirect={query.direct==="1"}
        orderId={isHash(query.order)?query.order:undefined} onStatus={notify} onConnect={()=>openWallet(true)}/></>:<p>Invalid token asset ID.</p>}
    {app.walletNotice&&<p role="status">{app.walletNotice}</p>}{walletOpen && <WalletDialog onClose={()=>openWallet(false)}/>}</main>;
}
