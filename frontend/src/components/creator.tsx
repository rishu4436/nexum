"use client";
import Link from "next/link";
import {useEffect,useRef,useState} from "react";
import { ArrowUpRight, Download, Monitor, Plus, Smartphone, Upload, WandSparkles } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { type Launch,formatAda } from "@/lib/domain";
import {defaults,designSchema,shareParams,widgetSnippet,type Design,type Totals} from "@/lib/distribution";
import {uploadedLogo} from "@/lib/logos";
import {useApp,api} from "./state";
import {ErrorNotice} from "./ui";
import {selectedLogo,uploadLogo} from "./logo-input";
import {type Channel,CampaignHero,CopyAction,cover,demoKey,demoRead,demoStats,loadDesign,skin,styleKey} from "./campaign";

const palette=["#71f0c2","#74c5ff","#aa9bff","#ff91bf","#ffbc70","#f5df69"];
export function Distribution({sale,channels,projectId}:{sale:Launch;channels:Channel[];projectId?:string}){
  const demo=sale.network==="demo";
  const [channel,select]=useState(""), [origin,where]=useState("");
  const [size,resize]=useState(320), [d,change]=useState<Design>(defaults),[dirty,edit]=useState(false);
  const [busy,wait]=useState(false),[notice,say]=useState(""),[error,warn]=useState("");
  const [preview,setPreview]=useState<"widget"|"link">("widget");
  const iframe=useRef<HTMLIFrameElement>(null);
  const [reload,refresh]=useState(0);
  useEffect(()=>{
    where(location.origin);
    const c=new URLSearchParams(location.search).get("campaign");
    if(c&&channels.some(v=>v.id===c))select(c);
  },[sale.id,channels.length]);
  useEffect(()=>{
    let active=true;wait(true);warn("");say("");edit(false);change(defaults);
    loadDesign(sale.id,channel,demo).then(v=>{if(active)change(v);}).catch(()=>{if(active)warn("Could not load this design. Reload before saving changes.");}).finally(()=>{if(active)wait(false);});
    return ()=>{active=false};
  },[channel,sale.id,demo,reload]);
  function update(value:Partial<Design>){edit(true);change(prev=>({...prev,...value}));say("");warn("");}
  const params=shareParams(sale.network,channel,d);
  const magic=origin+"/buy/"+sale.id+"?"+params;
  const sample=new URLSearchParams({network:sale.network,preview:"1",lots:d.lots,...(channel?{campaign:channel}:{}),...(demo?{demo:"1"}:{})});
  const attrs=origin?widgetSnippet(origin,sale.id,sale.network,channel,d,uploadedLogo(sale.description)??""):"";
  useEffect(()=>{
    function send(){iframe.current?.contentWindow?.postMessage({type:"nexum-preview",sale:sale.id,design:d},location.origin);}
    function receive(e:MessageEvent){if(e.source===iframe.current?.contentWindow&&e.origin===location.origin&&e.data?.type==="nexum-ready")send();}
    window.addEventListener("message",receive);send();
    return ()=>window.removeEventListener("message",receive);
  },[d,sale.id,preview,channel]);
  async function save(){
    wait(true);warn("");say("");
    try{
      const cleaned={...d,site:d.site.trim().replace(/\/$/,"")};
      const ok=designSchema.safeParse({...cleaned,wallpaper:""});
      if(!ok.success)throw new Error("Enter a positive lot count and an HTTPS website origin without a path.");
      if(BigInt(d.lots)>BigInt(sale.capLots))throw new Error("Default lots exceed sale capacity.");
      if(demo){localStorage.setItem(styleKey(sale.id,channel),JSON.stringify(cleaned));say("Saved in this browser. Uploaded Demo artwork stays on this device.");}
      else{
        cleaned.wallpaper=await uploadLogo(d.wallpaper,true);
        await api("studio/"+projectId+"/design",{campaign:channel,design:cleaned});say("Published to your checkout and widget.");
      }
      change(cleaned);edit(false);
    }catch(e){warn(e instanceof Error?e.message:"Unable to save design.");}finally{wait(false);}
  }
  const download=()=>{
    const svg=document.getElementById("launch-qr");if(!svg)return;
    const a=document.createElement("a"); a.href=URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(svg)],{type:"image/svg+xml"}));
    a.download=sale.symbol+"-checkout.svg";a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000);
  };
  return <div className="stack designer" style={skin(d)}>
    <div className="panel row between wrap"><div><h2>Checkout designer</h2><p>One launch, one link for each audience.</p></div>
    <label className="field">Campaign<select value={channel} disabled={busy} onChange={e=>select(e.target.value)}><option value="">Direct traffic</option>{channels.map(v=><option key={v.id} value={v.id}>{v.name}</option>)}</select></label></div>
    <div className="design-grid">
      <section className="panel stack"><h3 className="row"><WandSparkles size={17}/> Appearance</h3>
        <fieldset disabled={busy} className="design-fields stack">
          <div className="brand-cover" style={skin(d)}>{cover(d.wallpaper)&&<img alt="Campaign banner" src={cover(d.wallpaper)}/>}<label className="button secondary"><Upload size={15}/>{d.wallpaper?"Replace":"Upload"} banner<input hidden aria-label="Campaign banner file" type="file" accept="image/png,image/jpeg,image/webp" onChange={async e=>{
            const f=e.target.files?.[0];e.target.value="";if(!f)return;
            wait(true);try{update({wallpaper:await selectedLogo(f,true)});}catch{warn("Choose a valid PNG, JPEG or WebP up to 2 MB.");}finally{wait(false);}
          }}/></label></div>
          <div className="row between"><small>3:1 · Up to 2 MB</small>{d.wallpaper&&<button className="text-link" onClick={()=>update({wallpaper:""})}>Remove banner</button>}</div>
          <label className="field">Accent color<input type="color" value={d.accent} onChange={e=>update({accent:e.target.value})}/></label>
          <div className="swatches">{palette.map(color=><button key={color} aria-pressed={d.accent===color} aria-label={"Use "+color} style={{background:color}} onClick={()=>update({accent:color})}/>)}</div>
          <div className="two-grid"><label className="field">Widget theme<select value={d.theme} onChange={e=>update({theme:e.target.value as Design["theme"]})}><option value="dark">Dark</option><option value="light">Light</option><option value="auto">System</option></select></label>
          <label className="field">Default lots<input inputMode="numeric" value={d.lots} maxLength={8} onChange={e=>update({lots:e.target.value.replace(/\D/g,"")})}/></label></div>
          <label className="field">Widget type<select value={d.mode} onChange={e=>update({mode:e.target.value as Design["mode"]})}><option value="inline">Inline</option><option value="modal">Popup</option><option value="floating">Floating button</option></select></label>
          {d.mode==="floating"&&<><label className="field">Placement<select value={d.corner} onChange={e=>update({corner:e.target.value as Design["corner"]})}><option value="right">Bottom right</option><option value="left">Bottom left</option></select></label>
          <label className="field">Button style<select value={d.icon} onChange={e=>update({icon:e.target.value as Design["icon"]})}><option value="solid">Solid</option><option value="ring">Filled with ring</option><option value="outline">Outline</option></select></label></>}
          {!demo&&<label className="field">Allowed website<input placeholder="https://your-project.example" value={d.site} onChange={e=>update({site:e.target.value})}/><small>Only this HTTPS origin and the configured host list may embed the preview.</small></label>}
          <button className="button primary" disabled={!dirty} onClick={save}>{busy?"Working…":demo?"Save design":"Publish design"}</button>
          <button className="text-link" onClick={()=>refresh(n=>n+1)}>Revert changes</button>
        </fieldset>
        <ErrorNotice message={error}/>{notice&&<p role="status" className="positive">{notice}</p>}
      </section>
      <section className="panel preview-stage stack">
        <div className="row between wrap"><div className="segmented"><button aria-pressed={preview==="widget"} onClick={()=>setPreview("widget")}>Widget</button><button aria-pressed={preview==="link"} onClick={()=>setPreview("link")}>Magic Link</button></div>
          <div className="segmented">{[320,480].map(w=><button key={w} onClick={()=>resize(w)} aria-pressed={size===w}>{w===320?<Smartphone size={14}/>:<Monitor size={14}/>} {w} px</button>)}</div></div>
        {preview==="link"?<div style={{maxWidth:size,width:"%",marginInline:"auto"}}><CampaignHero launch={sale} design={d} query={{campaign:channel}}/><p className="notice">Protected sale · {d.lots||"0"} lots</p></div>:
        <div className="widget-stage" style={{maxWidth:size}}><iframe ref={iframe} title={demo?"Demo widget":"Widget preview"} className="widget-frame" src={"/embed/"+sale.id+"?"+sample}/>
          {d.mode==="floating"&&<div className={"launcher-preview "+d.icon} style={{alignSelf:d.corner==="right"?"flex-end":"flex-start"}}>{sale.symbol.slice(0,4)}</div>}
          {d.mode==="modal"&&<span className="launcher-preview">View launch</span>}</div>}
        <small>Preview only · Wallet approvals always open on NEXUM.</small>
      </section>
    </div>
    <section className="panel stack"><div className="row between wrap"><h2>Share your launch</h2><Link href="/docs/widget" className="text-link">Integration guide ↗</Link></div>
      {dirty&&<p className="notice">Save changes before sharing the new design.</p>}
      {demo&&<small>{sale.id.startsWith("demo-project-") ? "This simulation is saved in this browser only. Links and widget previews require access to the same local profile." : "Demo links open a simulation. Banner images and analytics are local to this browser."}</small>}
      {origin&&<div className="distribution-link"><div className="stack"><label className="field">Magic Link<input aria-label={demo?"Demo link":"Magic Link"} readOnly value={magic} onFocus={e=>e.target.select()}/></label><div className="row wrap"><CopyAction label="Copy Magic Link" value={magic}/><a className="button secondary" target="_blank" rel="noreferrer" href={magic}>Open checkout <ArrowUpRight size={15}/></a></div></div>
      <div className="stack tight"><QRCodeSVG id="launch-qr" title="Magic Link QR code" size={114} marginSize={3} value={magic}/><button className="text-link" onClick={download}><Download size={14}/> Save QR</button></div></div>}
      <label className="field">Embed snippet<textarea className="code-input" readOnly value={attrs} onFocus={e=>e.target.select()}/></label><div className="row wrap"><CopyAction value={attrs} label="Copy snippet"/><a className="text-link" href={"/embed/"+sale.id+"?"+params} target="_blank" rel="noreferrer">Preview widget ↗</a></div>
    </section>
  </div>;
}

export function CreatorStats({rows,channels,demo=false}:{rows:Totals[];channels:Channel[];demo?:boolean}){
  const visits=rows.reduce((n,r)=>n+r.visits,0),quotes=rows.reduce((n,r)=>n+r.quotes,0),receipts=rows.reduce((n,r)=>n+r.receipts,0);
  const amount=rows.reduce((n,r)=>n+BigInt(r.principal),0n);
  return <section className="stack"><div className="stat-cards">
    {[[ "Visits",visits],["Quote conversion",visits?(quotes/visits*100).toFixed(1)+"%":"—"],[demo?"Virtual contributions":"Confirmed receipts",receipts],["Principal",formatAda(amount)]].map(([k,v])=><div className="panel stack tight" key={k}><small>{k}</small><strong>{v}</strong></div>)}</div>
    <section className="panel stack"><div className="row between wrap"><h2>Campaign performance</h2><Link href="/studio/distribution" className="text-link">Create a link ↗</Link></div>
      <p>A visit counts once per checkout session and campaign. Quote conversion measures visits with a successful quote. {demo?"Simulation data stays in this browser.":"Only confirmed contributions count toward principal. Escrow is separate from treasury proceeds."}</p>
      <div className="table-scroll"><table><thead><tr>{["Channel","Visits","Quotes","Receipts","Wallets","Principal","Points"].map(v=><th key={v}>{v}</th>)}</tr></thead>
      <tbody>{[...rows,...channels.filter(c=>!rows.some(r=>r.campaign===c.id)).map(c=>({campaign:c.id,visits:0,quotes:0,receipts:0,wallets:0,principal:"0",points:0}))].map(r=>{
        const c=channels.find(v=>v.id===r.campaign);
        return <tr key={r.campaign}><td><b>{c?.name||r.campaign||"Direct"}</b><br/><small>{c?.channel||"Checkout"}</small></td><td>{r.visits}</td><td>{r.quotes}</td><td>{r.receipts}</td><td>{r.wallets}</td><td>{formatAda(r.principal)}</td><td>{r.points}</td></tr>;
      })}</tbody></table></div></section></section>;
}
export function DemoTools({sale,section}:{sale:Launch;section:string}){
  const app=useApp(),key=demoKey(sale.id,"channels");
  const [channels,setChannels]=useState<Channel[]>([]),[rows,stats]=useState<Totals[]>([]);
  const [error,warn]=useState("");
  useEffect(()=>{
    function load(){
      const items=demoRead<Channel[]>(key,[]);
      setChannels(items);
      stats(demoStats(sale.id,items,app.demo?.positions??[]));
    }
    load();window.addEventListener("storage",load);return ()=>window.removeEventListener("storage",load);
  },[key,sale.id,app.demo]);
  if(section==="distribution")return <Distribution key={sale.id} sale={sale} channels={channels}/>;
  if(section==="analytics")return <CreatorStats channels={channels} rows={rows} demo/>;
  return <section className="panel stack"><h2>Campaigns</h2><p>Create a channel to compare traffic and virtual contributions in this browser.</p>
    {channels.map(c=><Link key={c.id} className="position row between wrap" href={"/studio/distribution?campaign="+c.id}><b>{c.name}</b><span>{c.channel}</span><span className="text-link">Design checkout ↗</span></Link>)}
    <form className="stack" onSubmit={e=>{
      e.preventDefault();const form=new FormData(e.currentTarget);const name=String(form.get("name")).trim(),channel=String(form.get("channel")).trim();
      if(name.length<2||channel.length<2){warn("Enter a campaign name and channel.");return;}
      const points=Number(form.get("points"));
      if(!Number.isInteger(points) || points<0 || points>1000){warn("Use a whole number of points from 0 to 1,000.");return;}
      const next=[{id:"d-"+crypto.randomUUID(),name,channel,ends:sale.closesAt,points},...channels];
      try{localStorage.setItem(key,JSON.stringify(next));setChannels(next);warn("");e.currentTarget.reset();}catch{warn("Browser storage is unavailable.");}
    }}><div className="two-grid"><label className="field">Campaign name<input name="name" required maxLength={70}/></label><label className="field">Channel<input name="channel" placeholder="Newsletter" required maxLength={40}/></label></div>
    <label className="field">Points per virtual receipt<input type="number" name="points" required min="0" max="1000" defaultValue={0}/></label>
    <ErrorNotice message={error}/><button className="button primary"><Plus size={16}/> Create campaign</button></form></section>;
}
