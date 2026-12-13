"use client";
import {useEffect,useState, type CSSProperties} from "react";
import Link from "next/link";
import { ArrowUpRight, Check, Copy, Globe, Share2, ShieldCheck } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { type Launch, formatAda, formatUnits } from "@/lib/domain";
import {campaignId,contrast,defaults,designSchema,shareParams,type Design,type Totals} from "@/lib/distribution";
import {linksFor} from "@/lib/markets";
import {logoKey,logoPath} from "@/lib/logos";
import {api,useApp} from "./state";
import {LaunchLogo} from "./token-logo";
import {Modal} from "./ui";
import {creatorPath} from "@/lib/creator-link";
import {CreatorTerms} from "./creator-terms";

export type Channel={id:string;name:string;channel:string;ends:number;points:number};
export const demoKey=(id:string,scope:string)=>"nexum.demo.creator.v1/"+id+"/"+scope;
export function demoRead<T,>(key:string,fallback:T):T {
  try{return JSON.parse(localStorage.getItem(key)??"null")??fallback;}catch{return fallback;}
}
export const cover=(value:string)=>logoKey.test(value)?logoPath(value):/^data:image\/(webp|png);base64,[\w+/=]+$/.test(value)?value:"";
export const skin=(d:Design)=>({"--brand":d.accent,"--ink":contrast(d.accent)} as CSSProperties);
export const styleKey=(sale:string,campaign:string)=>demoKey(sale,"brand/"+campaign);

export async function loadDesign(sale:string,campaign:string,demo:boolean){
  if(demo)return demoRead<Design>(styleKey(sale,campaign),demoRead<Design>(styleKey(sale,""),defaults));
  const data=await api<{design:Design|null}>("branding/"+sale+"?campaign="+encodeURIComponent(campaign));
  return data.design??defaults;
}
export function useBrand(sale:string,query:Record<string,string>,preview=false) {
  const app=useApp(), demo=sale.startsWith("demo-"), channel=campaignId(query.campaign);
  const [saved,setSaved]=useState<{key:string;value:Design}>();
  const key=sale+"/"+channel;
  useEffect(()=>{
    if(!sale || (demo&&app.host.mode==="live") || (!demo&&app.host.mode==="demo"))return;
    let active=true;
    if(preview && query.preview==="1" && window.parent!==window){
      function receive(e:MessageEvent){
        if(e.source!==window.parent || e.origin!==location.origin || e.data?.sale!==sale || e.data.type!=="nexum-preview")return;
        const d=e.data.design;
        if(d && designSchema.safeParse({...d,wallpaper:""}).success && typeof d.wallpaper==="string" && (!d.wallpaper||cover(d.wallpaper)))setSaved({key,value:d});
      }
      window.addEventListener("message",receive);
      window.parent.postMessage({type:"nexum-ready",sale},location.origin);
      return ()=>window.removeEventListener("message",receive);
    }
    loadDesign(sale,channel,demo).then(value=>{if(active)setSaved({key,value});}).catch(()=>{});
    return ()=>{active=false;};
  },[sale,key,channel,demo,preview,query.preview,app.host.mode]);
  const d=saved?.key===key?saved.value:defaults;
  return demo&&/^#[0-9a-f]{6}$/i.test(query.accent??"")&&query.preview!=="1"?{...d,accent:query.accent}:d;
}
export function recordEvent(launch:Launch,raw:string|undefined,event:"visit"|"quote"){
  const campaign=campaignId(raw);
  try{
    const key="nexum.visit/"+launch.id+"/"+campaign;
    const session=sessionStorage.getItem(key)??crypto.randomUUID();
    sessionStorage.setItem(key,session);
    if(launch.network==="demo"){
      const store=demoKey(launch.id,"visits");
      const sessions=demoRead<Record<string,{campaign:string;quoted:boolean}>>(store,{});
      sessions[session]={campaign,quoted:event==="quote"||!!sessions[session]?.quoted};
      localStorage.setItem(store,JSON.stringify(sessions));
    }else void api("visits/"+launch.id,{campaign,session,event}).catch(()=>{});
  }catch{/* An unavailable analytics store must never block checkout. */}
}
export function demoStats(sale:string,channels:Channel[],positions:{launchId:string;principal:string;campaign?:string;points?:number}[]):Totals[]{
  const sessions=Object.values(demoRead<Record<string,{campaign:string;quoted:boolean}>>(demoKey(sale,"visits"),{}));
  const entries=positions.filter(p=>p.launchId===sale);
  return [...new Set(["",...channels.map(c=>c.id),...sessions.map(s=>s.campaign),...entries.map(p=>p.campaign??"")])].map(campaign=>{
    const v=sessions.filter(s=>s.campaign===campaign), r=entries.filter(p=>(p.campaign??"")===campaign);
    return {campaign,visits:v.length,quotes:v.filter(s=>s.quoted).length,receipts:r.length,wallets:r.length?1:0,
      principal:String(r.reduce((a,p)=>a+BigInt(p.principal),0n)),points:r.reduce((sum,p)=>sum+(p.points??0),0)};
  });
}
export function CopyAction({value,label}:{value:string;label:string}){
  const [status,set]=useState("");
  return <><button type="button" className="button secondary" disabled={!value} onClick={async()=>{
    try{await navigator.clipboard.writeText(value);set("Copied");}catch{set("Select the text to copy manually.");}
    setTimeout(()=>set(""),2400);
  }}>{status==="Copied"?<Check size={15}/>:<Copy size={15}/>}{status==="Copied"?"Copied":label}</button>
  {status.length>10&&<small role="status">{status}</small>}</>;
}
export function Share({path,title,asset}:{path:string;title:string;asset?:string|null}){
  const app=useApp();
  const [origin,show]=useState("");
  const [consent,select]=useState("");
  const wallet=app.wallet;
  const eligible=asset&&!app.demo&&app.host.mode!=="demo"&&app.network!=="yaci";
  const creator=origin&&eligible&&wallet?.network===app.network?creatorPath(asset,wallet.address,app.network,app.health?.treasury):undefined;
  const enabled=!!creator&&creator===consent;
  const url=origin+(enabled?creator:path);
  return <><button type="button" className="copy-mini share-market" title={"Share "+title} aria-label={"Share "+title} onClick={()=>{select("");show(location.origin);}}><Share2 size={16}/></button>
  {origin&&<Modal title={"Share "+title} onClose={()=>show("")}><div className="stack share-panel">
    {creator&&wallet?<><label className="row"><input type="checkbox" checked={enabled} onChange={e=>select(e.target.checked?creator:"")}/>
      Create a Creator Magic Link</label>
      <small>Your full wallet address will be public in the link and QR code.</small>
      {enabled&&<CreatorTerms address={wallet.address} unit={app.network==="mainnet"?"ADA":"tADA"}/>}</>:
      eligible&&<small>{wallet?"Creator links require a payment wallet separate from the NEXUM treasury.":"Connect a wallet to share a Creator Magic Link and earn a share of direct swap fees."}</small>}
    <QRCodeSVG size={enabled?212:164} marginSize={3} value={url} title="Share QR code"/><label className="field">Magic Link<input readOnly value={url} onFocus={e=>e.target.select()}/></label>
    <CopyAction key={url} label="Copy Magic Link" value={url}/>{!!navigator.share&&<button className="button primary" onClick={()=>void navigator.share({title,url}).catch(()=>{})}>Share via device</button>}</div></Modal>}</>;
}
export function CampaignHero({launch,query,design,visit=false}:{launch:Launch;query:Record<string,string>;design:Design;visit?:boolean}){
  const {website,x}=linksFor(launch),image=cover(design.wallpaper);
  const campaign=campaignId(query.campaign);
  const app=useApp();
  const asset=launch.network==="demo"?({"demo-arc":"demo-arc","demo-canopy":"demo-cnpy"} as Record<string,string>)[launch.id]:launch.policyId+launch.assetNameHex;
  const params=shareParams(launch.network,campaign,{...design,lots:/^[1-9]\d{0,7}$/.test(query.lots)?query.lots:design.lots});
  useEffect(()=>{
    if (visit && (launch.network === "demo" || app.launchesEnabled)) recordEvent(launch,campaign,"visit");
  },[visit,launch.id,launch.network,campaign,app.launchesEnabled]);
  return <div className="campaign-hero" style={skin(design)}>
    <div className="campaign-art">{image?<img alt="" src={image}/>:<svg viewBox="0 0 600 120" preserveAspectRatio="none" aria-hidden="true">{Array.from({length:19},(_,i)=><path key={i} d={`M-20 ${90+i*4} C125 ${190-i*11},300 ${-140+i*12},415 ${28+i*4} S560 ${154-i*9},650 ${-10+i*5}`}/>)}</svg>}</div>
    <div className="campaign-body"><div className="row between"><LaunchLogo launch={launch} size={62}/><div className="row"><span className="network-tag">{app.demo?"Demo":launch.network}</span><Share path={"/buy/"+launch.id+"?"+params} title={launch.symbol}/></div></div>
      <div className="row between wrap"><strong className="campaign-name">{launch.name} <small> {launch.symbol}</small></strong><div className="row wrap">
      {website&&<a className="text-link" target="_blank" rel="noopener noreferrer" href={website}><Globe size={15}/> Website</a>}
      {x&&<a className="text-link" target="_blank" rel="noopener noreferrer" href={"https://x.com/"+x}>𝕏 @{x}</a>}
      {asset&&launch.network!=="yaci"&&<Link href={"/trade?asset="+asset+(app.demo?"&demo=1":"")} className="text-link">View market <ArrowUpRight size={15}/></Link>}</div></div>
      <div className="brand-facts"><span><small>Price per lot</small><b>{formatAda(launch.lotLovelace)}</b></span><span><small>Tokens per lot</small><b>{formatUnits(launch.lotTokens)} {launch.symbol}</b></span><span><small>Sale terms</small><b><ShieldCheck size={14}/> Protected</b></span></div>
    </div>
  </div>;
}
