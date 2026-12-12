"use client";

import { LaunchLogo } from "./token-logo";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowRight, Bookmark, Check, Copy, Fingerprint, LockKeyhole, Search, ShieldCheck, SlidersHorizontal, X } from "lucide-react";
import { formatAda, formatUnits, launchId, progress, shortId, type Launch } from "@/lib/domain";
import { MainnetBoard } from "./mainnet-markets";
import { TokenBoard } from "./token-board";
import { useApp } from "./state";
import { Countdown, DemoEntry, Empty, Modal, Status } from "./ui";

const phases = ["All", "Open", "Upcoming", "Full", "Awaiting finalization", "Resolved", "Saved"];
const empty = { min: "", max: "", creator: "", close: "" };
const size = 10;

export function phase(sale: Launch) {
  if (["successful", "failed"].includes(sale.status)) return "Resolved";
  if (sale.status === "upcoming") return "Upcoming";
  if (Date.now() >= sale.closesAt) return "Awaiting finalization";
  if (BigInt(sale.raisedLots) >= BigInt(sale.capLots)) return "Full";
  return sale.status === "open" ? "Open" : "Awaiting finalization";
}

export function Directory({ home = false }: { home?: boolean }) {
  const app = useApp();
  const router = useRouter();
  const params = useSearchParams();
  const storage = "nexum.saved." + (app.demo ? "demo" : app.network);
  const [saved, setSaved] = useState<string[]>([]);
  const [copy, setCopy] = useState("");
  const [cursor, setCursor] = useState(-1);
  const [editing, setEditing] = useState<typeof empty | null>(null);
  const [fallback, setFallback] = useState("");
  const search = params.get("q") || "";
  const q = search.trim().toLowerCase();
  const filter = params.get("phase") || "All";
  const sort = params.get("sort") || "Closing soon";
  const filters = { min: params.get("min") || "", max: params.get("max") || "", creator: params.get("creator") || "", close: params.get("close") || "" };
  const count = Object.values(filters).filter(Boolean).length;
  useEffect(() => {
    try { setSaved((localStorage.getItem(storage) || "").split(",").filter(Boolean)); }
    catch { setSaved([]); }
  }, [storage]);
  function change(values: Record<string,string>) {
    const next = new URLSearchParams(window.location.search);
    next.delete("page");
    for (const [key,value] of Object.entries(values)) value ? next.set(key,value) : next.delete(key);
    window.history.replaceState(null, "", window.location.pathname + (next.size ? "?" + next : ""));
    setCursor(-1);
  }
  function save(id: string) {
    const next = saved.includes(id) ? saved.filter(x => x !== id) : [...saved,id];
    setSaved(next);
    try { localStorage.setItem(storage,next.join(",")); } catch { /* Keep the selection for this visit. */ }
  }
  async function share(id: string) {
    const url = location.origin + "/launches/" + id;
    try { await navigator.clipboard.writeText(url); setCopy(id); setTimeout(() => setCopy(""),1800); }
    catch { setFallback(url); }
  }
  const exact = (s: Launch) => Number(Boolean(q) && (q === s.policyId || q === s.id));
  const found = app.launches.filter(s => {
    const price = Number(s.lotLovelace)/1e6;
    return (filter === "All" || (filter === "Saved" ? saved.includes(s.id) : phase(s) === filter))
      && [s.name,s.symbol,s.id,s.policyId].some(v => v.toLowerCase().includes(q))
      && price >= Number(filters.min) && (!filters.max || price <= Number(filters.max))
      && (!filters.close || s.closesAt <= Date.parse(filters.close + "T23:59:59Z"))
      && s.founder.toLowerCase().includes(filters.creator.trim().toLowerCase());
  }).sort((a,b) => exact(b)-exact(a) || (sort === "Lowest price" ? Number(BigInt(a.lotLovelace)-BigInt(b.lotLovelace))
    : sort === "Newest" ? b.opensAt-a.opensAt : phases.indexOf(phase(a))-phases.indexOf(phase(b)) || a.closesAt-b.closesAt) || a.id.localeCompare(b.id));
  const pages = Math.max(1,Math.ceil(found.length/size));
  const page = Math.max(1, Math.min(pages,parseInt(params.get("page") || "1",10) || 1));
  const rows = found.slice((page-1)*size,page*size);
  const direct = app.host.mainnet ? (/^[0-9a-f]{56}([0-9a-f]{2}){0,32}$/.test(q)?"/trade?asset="+q:"") : !app.demo && (launchId.safeParse(q).success ? "/launches/"+q : /^[0-9a-f]{56}([0-9a-f]{2}){0,32}$/.test(q) ? "/assets/"+q : "");
  const invalid = editing && editing.max && Number(editing.max) < Number(editing.min);
  return <>
    <section className={home ? "discovery" : "discovery compact"}>
      <div className="wave" aria-hidden="true">{[0,1].map(side => <svg key={side} viewBox="0 0 420 240" preserveAspectRatio="none">
        {Array.from({length:29},(_,i) => <path key={i} d={`M-20 ${25+i*7} C135 ${15+i*10} 165 ${265-i*6} 425 ${125+i*4}`} fill="none" stroke="currentColor" strokeDasharray="1 5" strokeWidth="1.6" strokeLinecap="round" />)}
      </svg>)}</div>
      <h1>{home ? <>Explore <span>Cardano</span> launches</> : "Launches"}</h1>
      <p>{home ? "Find a token, inspect its pool and trade, or explore protected launches." : "Compare sale terms and see how refunds work before connecting."}</p>
      <div className="search-field hero-search"><Search size={20}/><input aria-label="Search launches" placeholder="Search by name, ticker or policy ID" value={search} onChange={e=>change({q:e.target.value})}
        onKeyDown={e=>{
          if(e.key==="Escape") change({q:""});
          if(e.key==="ArrowDown" || e.key==="ArrowUp"){ e.preventDefault(); setCursor(Math.min(rows.length-1,Math.max(0,cursor+(e.key==="ArrowDown"?1:-1)))); }
          if(e.key==="Enter"){ const selected=rows[Math.max(cursor,0)]; if(selected) router.push("/launches/"+selected.id); else if(direct) router.push(direct); }
        }}/>{search && <button className="icon-button" aria-label="Clear search" onClick={()=>change({q:""})}><X size={16}/></button>}</div>
      {direct && <Link href={direct} className="text-link">Look up {(direct.startsWith("/assets") || direct.startsWith("/trade"))?"asset":"launch"} on chain →</Link>}
    </section>
    {home && app.host.mainnet && <MainnetBoard search={search}/>}
    {home && (app.demo || app.network === "preprod") && <TokenBoard search={search} />}
    <section aria-label="Launch directory">
      {home && <h2 className="section">Protected launches</h2>}
      <div className="directory-tools"><div className="choices">{phases.map(item=><button key={item} aria-pressed={filter===item} onClick={()=>change({phase:item})}>{item==="Saved" && <Bookmark size={14}/>}{item}</button>)}</div>
      <div className="row"><button className="button secondary" onClick={()=>setEditing(filters)}><SlidersHorizontal size={15}/>Filters {count||""}</button>
      <select aria-label="Sort launches" value={sort} onChange={e=>change({sort:e.target.value})}>{["Closing soon","Newest","Lowest price"].map(x=><option key={x}>{x}</option>)}</select></div></div>
      {count>0 && <div className="row wrap">{Object.entries(filters).map(([key,value])=>value&&<button className="chip break" key={key} onClick={()=>change({[key]:""})}>{key} {value} ×</button>)}</div>}
      {editing && <Modal title="Filter launches" onClose={()=>setEditing(null)}><form className="stack" onSubmit={e=>{e.preventDefault(); if(!invalid) {change(editing); setEditing(null);}}}>
        <div className="two-grid">{(["min","max"] as const).map(k=><label className="field" key={k}>{k==="min"?"From":"To"} (ADA per lot)<input type="number" min="0" step="0.000001" value={editing[k]} onChange={e=>setEditing({...editing,[k]:e.target.value})}/></label>)}</div>
        {invalid && <p role="alert" className="negative">The upper price must be at least the lower price.</p>}
        <label className="field">Closes by (UTC)<input type="date" value={editing.close} onChange={e=>setEditing({...editing,close:e.target.value})}/></label>
        {!app.demo && <label className="field">Creator address or key hash<input value={editing.creator} onChange={e=>setEditing({...editing,creator:e.target.value})}/></label>}
        <div className="row between"><button type="button" className="button secondary" onClick={()=>setEditing(empty)}>Reset</button><button className="button primary" disabled={Boolean(invalid)}>Apply filters</button></div>
      </form></Modal>}
      {fallback && <Modal title="Copy launch link" onClose={()=>setFallback("")}><input aria-label="Launch URL" readOnly value={fallback} onFocus={e=>e.target.select()}/></Modal>}
      {app.catalogError && !app.demo && <div className="notice row wrap" role="alert">Couldn’t refresh launches. Check the last update before acting.<button className="button secondary" onClick={app.refresh}>Retry</button></div>}
      {rows.length ? <div className="directory"><div className="sale-row labels"><span>Launch</span><span>Status</span><span>Price / lot</span><span>Sold / cap</span><span>Deadline</span><span>Share</span></div>
        {rows.map((s,i)=>{
          const state=phase(s), pct=progress(s.raisedLots,s.capLots), liked=saved.includes(s.id);
          return <article key={s.id} className={"sale-row"+(cursor===i?" highlighted":"")}>
            <div className="row"><button aria-label={"Save "+s.name} aria-pressed={liked} className="icon-button" onClick={()=>save(s.id)}><Bookmark size={17} fill={liked?"currentColor":"none"}/></button>
            <Link className="row sale-name" href={"/launches/"+s.id} aria-label={"View launch "+s.name}><LaunchLogo launch={s}/><span><strong>{s.name}</strong><small>{s.symbol} · {shortId(s.policyId || s.id,5)}</small></span></Link></div>
            <Status value={state==="Full"?"full":state==="Awaiting finalization"?"awaiting finalization":s.status}/>
            <div><strong>{formatAda(s.lotLovelace)}</strong><small>{formatUnits(s.lotTokens)} {s.symbol} / lot</small></div>
            <div><span>{formatUnits(s.raisedLots)} / {formatUnits(s.capLots)}</span><div className="progress"><span style={{width:pct+"%"}}/></div></div>
            <div><span>{state==="Upcoming"?"Opens ":state==="Resolved"?"Closed":state==="Awaiting finalization"?"Ended":<Countdown closesAt={s.closesAt}/>}</span><small>{new Date(state==="Upcoming"?s.opensAt:s.closesAt).toISOString().slice(0,16).replace("T"," ")} UTC</small></div>
            <button className="icon-button" aria-label={"Copy link to "+s.name} onClick={()=>share(s.id)}>{copy===s.id?<Check size={17}/>:<Copy size={16}/>}</button>
          </article>;
        })}</div> : app.loading ? <div className="loading-list" role="status">Loading launches…</div> : !app.catalogError && <Empty title={app.host.mainnet?"Protected launches are on Preprod":app.launches.length?"No launches match these filters":"No launches indexed yet"} description={app.host.mainnet?"Open the Demo site to explore protected sales with test ADA.":app.launches.length?"Try another name or widen your filters.":"Published sales appear here after indexing."}>{app.host.mainnet?<DemoEntry/>:<button className="button secondary" onClick={()=>change({...empty,q:"",phase:"All"})}>Clear search and filters</button>}</Empty>}
      <div className="directory-foot row between wrap"><small role="status">{app.loading?"Refreshing":found.length+" launch"+(found.length===1?"":"es")} · {app.demo?"Simulated":app.host.mainnet?"Mainnet":"Test ADA"}</small>
      {pages>1 && <div className="row"><button className="button secondary" disabled={page===1} onClick={()=>change({page:String(page-1)})}>Previous</button>{page} / {pages}<button className="button secondary" disabled={page===pages} onClick={()=>change({page:String(page+1)})}>Next</button></div>}
      {home && <Link className="text-link" href="/launches">Explore launches <ArrowRight size={15}/></Link>}</div>
    </section>
    {home && <section className="guide stack" id="protection"><div className="row between wrap"><h2>How protected sales work</h2><DemoEntry/></div>
      <div className="three-grid">{([[Fingerprint,"Check the Passport","Compare supply, treasury and verified terms with the project’s claims."],[LockKeyhole,"Contribute in lots","Your principal and a refundable deposit stay in escrow until resolution."],[ShieldCheck,"Claim or refund","After finalization, receive tokens or recover your principal. Your deposit returns either way. Network fees are separate."]] as const).map(([Icon,title,body])=><div key={String(title)} className="panel stack"><Icon size={23} className="accent"/><h3>{String(title)}</h3><p>{String(body)}</p></div>)}</div>
    </section>}
  </>;
}
