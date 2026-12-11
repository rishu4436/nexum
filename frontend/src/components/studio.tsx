"use client";

import { LogoInput, uploadLogo } from "./logo-input";
import { TokenLogo } from "./token-logo";
import { cleanDescription, uploadedLogo, withLogo } from "@/lib/logos";
import Link from "next/link";
import {
  ArrowLeft, ArrowRight, BarChart3, BookOpen, CalendarClock, Check, CodeXml, Copy, FolderOpen, Gauge,
  LayoutDashboard, LockKeyhole, Plus, Rocket, ShieldCheck, SquareArrowOutUpRight, Wallet,
} from "lucide-react";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { QRCodeCanvas } from "qrcode.react";

import { publicMetadata } from "@/lib/markets";
import { description, formatAda, formatUnits, parseAda, saleTerms, shortId, vestingTerms, type ChainName, type ProjectDescription, type SaleTerms, type VestingTerms } from "@/lib/domain";
import { walletMessage } from "@/lib/wallet";
import { api, useApp, useData } from "./state";
import { Empty, ErrorNotice, Explorer, Heading, Status } from "./ui";
import { TransactionAction } from "./checkout";

type Campaign = { id: string; name: string; channel: string; starts: number; ends: number; points: number };
type Project = {
  id: string; owner: string; network: ChainName; metadata: ProjectDescription; terms: SaleTerms; vesting: VestingTerms | null;
  launchId: string | null; mintTx: string | null; vestingTx: string | null; published: boolean;
  campaigns: Campaign[]; credits: { buyer: string; campaign: string; principal: string; points: number; hash: string }[];
};
type StudioData = { projects: Project[]; transactions: { hash: string; action: string; status: string; projectId?: string }[] };

const studioNav = [
  { id: "", label: "Overview", icon: LayoutDashboard }, { id: "projects", label: "Projects", icon: FolderOpen },
  { id: "launches", label: "Launches", icon: Rocket }, { id: "vesting", label: "Vesting", icon: LockKeyhole },
  { id: "treasury", label: "Treasury", icon: Wallet }, { id: "campaigns", label: "Campaigns", icon: CalendarClock },
  { id: "distribution", label: "Distribution", icon: SquareArrowOutUpRight }, { id: "analytics", label: "Analytics", icon: BarChart3 },
  { id: "developers", label: "Developers", icon: CodeXml },
];

export function Studio({ section = "", projectId, onConnect }: { section?: string; projectId?: string; onConnect: () => void }) {
  const app = useApp();
  const auth = useData<{ session: { address: string; network: ChainName } | null }>(app.demo ? null : "auth/session", app.revision);
  const verified = Boolean(auth.data?.session && app.wallet && auth.data.session.address === app.wallet.address && auth.data.session.network === app.network);
  const studio = useData<StudioData>(verified ? "studio" : null, app.revision);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const projects = studio.data?.projects ?? [];
  const project = projectId ? projects.find((item) => item.id === projectId) : undefined;

  async function verify() {
    if (!app.wallet) return onConnect();
    setBusy(true); setError("");
    try {
      const { id, message } = await api<{ id: string; message: string }>("auth/challenge", { address: app.wallet.address, network: app.network });
      const proof = await app.wallet.signData(message);
      await api("auth/verify", { id, ...proof });
      app.refresh();
    } catch (cause) { setError(walletMessage(cause)); }
    finally { setBusy(false); }
  }

  let content;
  if (section === "developers") content = <WidgetDocs />;
  else if (app.demo) content = section==="new" ? <DraftForm address="Demo treasury"/> : <DemoStudio section={section}/>;
  else if (app.host.readOnly) content = <><Heading title="Creator Studio" subtitle="Manage projects, launch terms, vesting, and distribution." /><Empty title="Preprod setup pending" description="Studio will open for founder drafts and wallet approvals after the Preprod provider and storage are configured." /></>;
  else if (!verified) content = <><Heading title="Creator Studio" subtitle="Manage projects, launch terms, vesting, and distribution." /><ErrorNotice message={error} />
    <Empty title={app.wallet ? "Verify project ownership" : "Connect a founder wallet"} description={app.wallet ? "Sign a Studio login challenge. Funding and contract actions each require their own wallet approval." : "Explore App publicly or connect a testnet wallet to create and manage projects."}>
      <button className="button primary" onClick={verify} disabled={busy}>{app.wallet ? <ShieldCheck size={17} /> : <Wallet size={17} />}{busy ? "Waiting for signature…" : app.wallet ? "Verify wallet" : "Connect wallet"}</button>
    </Empty></>;
  else if (section === "new") content = <DraftForm key={app.wallet!.address} address={app.wallet!.address} />;
  else if (project) content = <ProjectDetail project={project} transactions={studio.data?.transactions.filter((item) => item.projectId === project.id) ?? []} onConnect={onConnect} />;
  else if (["campaigns", "distribution", "vesting", "treasury", "analytics"].includes(section)) content = <StudioTools section={section} projects={projects} onConnect={onConnect} />;
  else content = <>
    <Heading title={section === "projects" ? "Projects" : section === "launches" ? "Launch execution" : "Studio overview"} subtitle="Manage your drafts and track confirmed sale activity."><Link className="button primary" href="/studio/new"><Plus size={17} /> New project</Link></Heading>
    <ErrorNotice message={studio.error} />
    {!section && <div className="three-grid"><Metric label="Projects" value={String(projects.length)} /><Metric label="Published launches" value={String(projects.filter((item) => item.published).length)} /><Metric label="Vesting locks" value={String(projects.filter((item) => item.vestingTx).length)} /></div>}
    <section className="section panel stack"><h2>{section === "launches" ? "Launch plans" : "Your projects"}</h2>{projects.length ? projects.map((item) => <Link href={`/studio/projects/${item.id}`} key={item.id} className="search-result"><span className="row"><TokenLogo asset="" description={item.metadata.description} size={32}/><strong>{item.metadata.name}</strong> <small>{item.metadata.symbol}</small></span><span className="row"><Status value={item.published ? "published" : item.mintTx ? "initialized" : "draft"} /><ArrowRight size={16} /></span></Link>) : <p>{studio.loading ? "Loading projects…" : "No drafts yet. Create a project to define its fixed supply, target, and escrow terms."}</p>}</section>
  </>;

  return <div className="creator-layout"><aside className="creator-menu" aria-label="Studio navigation"><div className="creator-menu-title"><span className="signal-icon violet"><Gauge size={17} /></span><div><strong>Creator Studio</strong><small>Founder workspace</small></div></div>
    <nav>{studioNav.map(({ id, label, icon: Icon }) => <Link key={id} href={id ? `/studio/${id}` : "/studio"} aria-current={section === id ? "page" : undefined}><Icon size={17} />{label}</Link>)}</nav>
    <Link href="/" className="back-to-app"><ArrowLeft size={15} /> Back to App</Link></aside><div className="creator-main">{content}</div></div>;
}

function DemoStudio({section}: {section:string}) {
  const app=useApp();
  const [selected,setSelected]=useState("demo-arc");
  const [theme,setTheme]=useState("dark");
  const [width,setWidth]=useState(320);
  const [campaign,setCampaign]=useState("");
  const [origin,setOrigin]=useState("");
  useEffect(()=>{setOrigin(location.origin);setSelected(sessionStorage.getItem("nexum.demo.sale")||"demo-arc");setCampaign(sessionStorage.getItem("nexum.demo.channel")||"")},[]);
  const sale=app.launches.find(s=>s.id===selected)??app.launches[0];
  if(!sale) return null;
  const receipts=app.demo?.positions.filter(p=>p.launchId===sale.id)??[];
  const params=new URLSearchParams({demo:"1",network:"demo",theme});
  if(campaign) params.set("campaign",campaign);
  return <><Heading title={studioNav.find(n=>n.id===section && section)?.label||"Creator Studio"} subtitle="Practice with virtual sales. No wallet, mint or real payout."><Link className="button primary" href="/studio/new"><Plus size={16}/>New project</Link></Heading>
  {["","projects","launches"].includes(section)?<>
    <div className="three-grid"><Metric label="Sample launches" value={String(app.launches.length)}/><Metric label="Contributions" value={String(app.demo?.positions.length)}/><Metric label="Network" value="Simulation"/></div>
    <section className="section panel stack"><h2>Launch activity</h2>{app.launches.map(s=><Link className="position row between wrap" key={s.id} href={"/launches/"+s.id}><div><strong>{s.name}</strong><p>{s.raisedLots} / {s.capLots} lots · {formatAda(s.lotLovelace)} per lot</p></div><Status value={s.status}/><ArrowRight size={16}/></Link>)}</section>
  </>:<div className="stack"><label className="field">Sample launch<select value={selected} onChange={e=>{setSelected(e.target.value);sessionStorage.setItem("nexum.demo.sale",e.target.value)}}>{app.launches.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
    {section==="vesting" && <section className="panel stack"><h2>Example release schedule</h2><p>Illustrative allocation of 1,000 {sale.symbol} to a separate beneficiary. No lock is funded.</p>{[0,25,50,75,100].map(v=><div key={v} className="stack tight"><div className="row between"><span>Day {v*4/25}</span><strong>{v*10} units vested</strong></div><div className="progress"><span style={{width:v+"%"}}/></div></div>)}</section>}
    {section==="treasury" && <section className="panel stack"><h2>Demo treasury</h2><p>Only successful claims release principal.</p><Metric label="Settled principal from your simulations" value={formatAda(receipts.filter(p=>p.status==="claimed").reduce((a,p)=>a+BigInt(p.principal),0n))}/></section>}
    {section==="analytics" && <div className="three-grid">{["locked","claimed","refunded"].map(status=><Metric key={status} label={"Your "+status+" positions"} value={String(receipts.filter(p=>p.status===status).length)}/>)}</div>}
    {section==="campaigns" && <section className="panel stack"><h2>Campaign link</h2><label className="field">Campaign ID<input value={campaign} placeholder="community-launch" maxLength={48} onChange={e=>setCampaign(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g,""))}/></label><p>Try a labeled link in this tab. Demo does not credit rewards.</p>{/^[a-z0-9][a-z0-9-]{1,47}$/.test(campaign)&&<Link href="/studio/distribution" className="button primary" onClick={()=>sessionStorage.setItem("nexum.demo.channel",campaign)}>Preview campaign</Link>}</section>}
    {section==="distribution" && <section className="panel stack"><h2>Preview widget</h2><div className="row wrap"><select aria-label="Theme" value={theme} onChange={e=>setTheme(e.target.value)}>{["dark","light","auto"].map(t=><option key={t}>{t}</option>)}</select>{[320,480].map(w=><button key={w} className="button secondary" onClick={()=>setWidth(w)} aria-pressed={width===w}>{w} px</button>)}</div>
      <label className="field">Demo link<input readOnly value={origin+"/buy/"+sale.id+"?"+params}/></label>
      <iframe className="widget-frame" style={{width}} title="Demo widget" src={"/embed/"+sale.id+"?"+params}/><Link className="text-link" href="/docs/widget">Integration guide →</Link></section>}
    </div>}
  </>;
}

function Metric({ label, value }: { label: string; value: string }) {
  return <section className="panel metric-card"><small>{label}</small><strong>{value}</strong></section>;
}

type Fields = { logo:string; website: string; x: string; name: string; symbol: string; description: string; token: string; supply: string; lotTokens: string; price: string; minimum: string; cap: string; opens: string; closes: string; treasury: string; beneficiary: string; vestUnits: string; vestStart: string; vestEnd: string; recovery: string };

function isoInput(time: number) {
  const date = new Date(time);
  return new Date(time - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

function DraftForm({ address }: { address: string }) {
  const app = useApp();
  const router = useRouter();
  const [step, setStep] = useState(0);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [vesting, setVesting] = useState(false);
  const [fields, setFields] = useState<Fields>(() => {
    const now = app.demo?.startedAt ?? Date.now();
    return { logo:"", website: "", x: "", name: "", symbol: "", description: "", token: "", supply: "100000", lotTokens: "100", price: "2", minimum: "10", cap: "100", opens: isoInput(now), closes: isoInput(now + 24 * 3_600_000), treasury: address, beneficiary: "", vestUnits: "1000", vestStart: isoInput(now + 24 * 3_600_000), vestEnd: isoInput(now + 8 * 24 * 3_600_000), recovery: isoInput(now + 30 * 24 * 3_600_000) };
  });
  const cacheKey="nexum.draft."+(app.demo?"demo":app.network)+"."+address;
  const [restored,setRestored]=useState(false);
  const [saved,setSaved]=useState(false);
  useEffect(()=>{
    try {
      const raw=sessionStorage.getItem(cacheKey);
      if(raw){ const draft=JSON.parse(raw); setFields({logo:"",website:"", x:"", ...draft.fields}); setVesting(draft.vesting); }
    } catch { /* Storage may be disabled. */ }
    setRestored(true);
  },[cacheKey]);
  useEffect(()=>{
    if(!restored) return;
    try {sessionStorage.setItem(cacheKey,JSON.stringify({fields,vesting}));setSaved(true);} catch {setSaved(false);}
  },[cacheKey,fields,vesting,restored]);
  const integer=(s:string)=>/^\d{1,19}$/.test(s)?BigInt(s):0n;
  const inventory=integer(fields.cap)*integer(fields.lotTokens);
  const treasury=integer(fields.supply)-inventory;
  const available=treasury-(vesting?integer(fields.vestUnits):0n);
  const steps = ["Identity", "Issuance", "Vesting", "Sale terms", "Review"];
  function field(label: string, key: keyof Fields, type = "text", required = true) {
    return <label key={key} className="field">{label}{key === "description" ? <textarea value={fields[key]} onChange={(event) => setFields({ ...fields, [key]: event.target.value })} required maxLength={360} /> : <input type={type} value={fields[key]} onChange={(event) => setFields({ ...fields, [key]: key === "symbol" ? event.target.value.toUpperCase() : event.target.value })} required={required} />}</label>;
  }
  function parseDraft() {
    return {
      metadata: description.parse({ name: fields.name, symbol: fields.symbol, description: fields.description, website: fields.website.trim() || undefined, x: fields.x.trim().replace(/^@/, "") || undefined }),
      terms: saleTerms.parse({ name: fields.token, supply: fields.supply, lotTokens: fields.lotTokens, lotLovelace: parseAda(fields.price).toString(), minLots: fields.minimum, capLots: fields.cap, opensAt: new Date(fields.opens).getTime(), closesAt: new Date(fields.closes).getTime(), treasury: fields.treasury }),
      ...(vesting && { vesting: vestingTerms.parse({ beneficiary: fields.beneficiary, units: fields.vestUnits, startsAt: new Date(fields.vestStart).getTime(), endsAt: new Date(fields.vestEnd).getTime(), recoveryAt: new Date(fields.recovery).getTime() }) }),
    };
  }
  const [readingLogo,readLogo]=useState(false);
  const [previewSaved,setPreviewSaved]=useState(false);
  async function next(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if(readingLogo || busy)return; setError("");
    try {
      if (step === 0) description.parse({ name: fields.name, symbol: fields.symbol, description: fields.description, website: fields.website.trim() || undefined, x: fields.x.trim().replace(/^@/, "") || undefined });
      if(step===1 && (!/^[a-zA-Z0-9_-]{1,31}$/.test(fields.token)||fields.token==="NEXUM_STATE"||!integer(fields.supply)||!integer(fields.lotTokens))) throw new Error("Check asset name, supply and lot units.");
      if(step===2 && vesting && !(new Date(fields.vestStart)<new Date(fields.vestEnd) && new Date(fields.vestEnd)<new Date(fields.recovery) && integer(fields.vestUnits)>0n)) throw new Error("Check the allocation and release dates.");
      if(step===3) {
        if(available<0n) throw new Error("Sale inventory and vesting exceed the fixed supply.");
        if(!app.demo) parseDraft();
        else if(!integer(fields.minimum)||integer(fields.minimum)>integer(fields.cap)||parseAda(fields.price)<2000000n||fields.opens>=fields.closes) throw new Error("Check the target, cap, dates and minimum price of 2 ADA.");
      }
      if (step < steps.length - 1) { setStep((value) => value + 1); return; }
      setBusy(true);
      if(app.demo){setPreviewSaved(true);return;}
      const draft = parseDraft();
      const meta=publicMetadata(draft.metadata);
      if(fields.logo)withLogo(meta.description,"a".repeat(43));
      const id=await uploadLogo(fields.logo);
      const project = await api<Project>("studio/projects", { ...draft, metadata:{...meta,description:withLogo(meta.description,id)} });
      try {sessionStorage.removeItem(cacheKey);} catch {}
      app.refresh(); router.push(`/studio/projects/${project.id}`);
    } catch (cause) { setError(message(cause)); }
    finally { setBusy(false); }
  }
  return <><Heading title="New project" subtitle="Define a fixed-supply token and protected sale before signing." /><ol className="wizard-steps">{steps.map((item, index) => <li key={item} className={step === index ? "current" : index < step ? "done" : ""}><span>{index < step ? <Check size={13} /> : index + 1}</span>{item}</li>)}</ol>
    <div className="preview-layout"><form className="panel stack wizard" onSubmit={next}><h2>{steps[step]}</h2><ErrorNotice message={error} />
      {step === 0 && <><LogoInput value={fields.logo} change={logo=>setFields(prev=>({...prev,logo}))} busy={readLogo}/>{field("Project name", "name")}{field("Ticker", "symbol")}{field("Project description", "description")}{field("Website · optional HTTPS URL", "website", "url", false)}{field("X handle · optional", "x", "text", false)}</>}
      {step === 1 && <><div className="two-grid">{field("On-chain token name", "token")}<small>{new TextEncoder().encode(fields.token).length} / 31 bytes · letters, numbers, _ or -</small>{field("Fixed total supply in units", "supply")}</div>{field("Tokens per lot", "lotTokens")}<p>Sale inventory is reserved on chain. Extra minted units go to the declared treasury.</p></>}
      {step === 2 && <><label className="row"><input type="checkbox" checked={vesting} onChange={(event) => setVesting(event.target.checked)} /> Lock a team allocation using ContractsLibrary</label>{vesting && <>{field("Beneficiary payment address", "beneficiary")}{field("Team allocation in units", "vestUnits")}<div className="two-grid">{field("Vesting starts (local time)", "vestStart", "datetime-local")}{field("Fully vested (local time)", "vestEnd", "datetime-local")}</div>{field("Locker recovery opens (local time)", "recovery", "datetime-local")}</>}<p>After the stated recovery date, the locker may recover the remaining allocation.</p></>}
      {step === 3 && <><div className="two-grid">{field("ADA per lot", "price")}{field("Minimum lots", "minimum")}{field("Cap in lots", "cap")}</div><div className="two-grid">{field("Opens (local time)", "opens", "datetime-local")}{field("Closes (local time)", "closes", "datetime-local")}</div>{field("Treasury payment address", "treasury")}</>}
      {step === 4 && <><div className="soft-panel stack"><h3 className="row"><TokenLogo asset="" preview={fields.logo}/>{fields.name} · {fields.symbol}</h3><p>{fields.description}</p><div className="row between"><span>Fixed supply</span><strong>{fields.supply} units</strong></div><div className="row between"><span>Funding target / cap</span><strong>{fields.minimum} / {fields.cap} lots</strong></div><div className="row between"><span>Closes</span><strong>{fields.closes && new Date(fields.closes).toLocaleString()} local</strong></div><code className="break">{fields.treasury}</code></div><p>Save this draft to review each on-chain transaction separately.</p></>}
      <div className="row between"><button type="button" className="button secondary" disabled={step === 0} onClick={() => { setError(""); setPreviewSaved(false); setStep(step - 1); }}><ArrowLeft size={15} /> Back</button><button className="button primary" disabled={busy||readingLogo}>{busy ? "Saving…" : step === steps.length - 1 ? app.demo?"Finish simulation":"Save draft" : "Continue"}<ArrowRight size={16} /></button></div>
    </form>
    <aside className="panel stack"><small>{saved?"Draft saved in this tab":"Local draft"} · {app.demo?"Simulation":app.network}</small>
      <h2 className="row"><TokenLogo asset="" preview={fields.logo} size={44}/>{fields.name||"Launch preview"} {fields.symbol}</h2>
      <div className="row between wrap">Fixed supply <strong>{fields.supply}</strong></div>
      <div className="row between wrap">Sale inventory <strong>{formatUnits(inventory)}</strong></div>
      <div className="row between wrap">Treasury at mint <strong>{formatUnits(treasury)}</strong></div>
      <div className="row between wrap">Vesting plan <strong>{vesting?fields.vestUnits:"0"}</strong></div>
      <div className="row between wrap total">Unallocated <strong>{formatUnits(available)}</strong></div>
      {available<0n && <p className="negative">Allocation exceeds supply.</p>}
      <p>{fields.lotTokens} units per lot at {fields.price} ADA</p>
      {restored && <small>Opens {new Date(fields.opens).toUTCString()}<br/>Closes {new Date(fields.closes).toUTCString()}</small>}
      {vesting && <><p>Vesting requires a separate funded lock.</p><code className="break">{fields.beneficiary}</code><small>{new Date(fields.vestStart).toUTCString()} to {new Date(fields.vestEnd).toUTCString()}</small></>}
      {previewSaved && <p className="positive" role="status">Simulation complete. No token was minted.</p>}
    </aside></div>
  </>;
}

function message(error: unknown) {
  if (error && typeof error === "object" && "issues" in error && Array.isArray(error.issues)) return error.issues[0]?.message ?? "Review the entered terms";
  return walletMessage(error);
}

function ProjectDetail({ project, transactions, onConnect }: { project: Project; transactions: StudioData["transactions"]; onConnect: () => void }) {
  const app = useApp();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [metadata, setMetadata] = useState({...project.metadata,description:cleanDescription(project.metadata.description)});
  const [logo,setLogo]=useState(uploadedLogo(project.metadata.description)??"");
  const [readingLogo,readLogo]=useState(false);
  const pending = (action: string) => transactions.find((item) => item.action === action && ["submitted", "submitting"].includes(item.status));
  async function publish() {
    setBusy(true); setError("");
    try { await api(`studio/${project.id}/publish`, {}); app.refresh(); }
    catch (cause) { setError(message(cause)); }
    finally { setBusy(false); }
  }
  return <><Link className="back" href="/studio/projects"><ArrowLeft size={16} /> Projects</Link><Heading title={project.metadata.name} subtitle={cleanDescription(project.metadata.description)}><TokenLogo asset="" description={project.metadata.description} size={46}/><Status value={project.published ? "published" : "draft"} /></Heading>
    <section className="panel stack"><div className="row between"><h2>Launch execution</h2><button className="button secondary" onClick={() => setEditing(!editing)}>{editing ? "Close editor" : "Edit profile"}</button></div><ErrorNotice message={error} />
      {editing && <form className="stack soft-panel" onSubmit={async (event) => { event.preventDefault();
        if(readingLogo || busy)return;
        setBusy(true);setError("");
        try {
          if(logo)withLogo(metadata.description,"a".repeat(43));
          const id=await uploadLogo(logo);
          await api(`studio/${project.id}/metadata`,{...metadata,description:withLogo(metadata.description,id)});
          setLogo(id);setEditing(false);app.refresh();
        } catch (cause) { setError(message(cause)); }
        finally{setBusy(false);}
      }}><LogoInput value={logo} change={setLogo} busy={readLogo}/><label className="field">Name<input value={metadata.name} onChange={(event) => setMetadata({ ...metadata, name: event.target.value })} /></label><label className="field">Ticker<input value={metadata.symbol} onChange={(event) => setMetadata({ ...metadata, symbol: event.target.value.toUpperCase() })} /></label><label className="field">Description<textarea value={metadata.description} onChange={(event) => setMetadata({ ...metadata, description: event.target.value })} /></label><button disabled={busy||readingLogo} className="button primary">Save profile</button></form>}
      <Step title="Mint and initialize" detail="Issue the fixed supply and reserve sale inventory.">{project.mintTx ? <Explorer tx={project.mintTx} network={project.network} /> : pending("initialize") ? <Link className="button secondary" href={`/transactions/${pending("initialize")!.hash}`}>Track mint</Link> : <TransactionAction label="Review initialization" request={{ action: "initialize", projectId: project.id }} onConnect={onConnect} />}</Step>
      {project.vesting && <Step title="Lock team vesting" detail={`${formatUnits(project.vesting.units)} units. Recovery after ${new Date(project.vesting.recoveryAt).toLocaleString()}.`}>{project.vestingTx ? <Explorer tx={project.vestingTx} network={project.network} /> : pending("vesting-lock") ? <Link className="button secondary" href={`/transactions/${pending("vesting-lock")!.hash}`}>Track vesting</Link> : project.mintTx ? <TransactionAction label="Review lock" request={{ action: "vesting-lock", projectId: project.id }} onConnect={onConnect} /> : <span className="muted">Awaiting mint</span>}</Step>}
      <Step title="Publish launch and Passport" detail="Profile information is declared. Supply, price, and state come from chain data.">{project.published && project.launchId ? <Link className="button secondary" href={`/launches/${project.launchId}`}>Open public launch <ArrowRight size={15} /></Link> : <button className="button primary" disabled={!project.mintTx || Boolean(project.vesting && !project.vestingTx) || busy} onClick={publish}>{busy ? "Verifying evidence…" : "Publish launch"}</button>}</Step>
    </section>
    {project.launchId && <section className="section"><Distribution project={project} /></section>}
  </>;
}

function Step({ title, detail, children }: { title: string; detail: string; children: ReactNode }) {
  return <article className="position row between wrap"><div className="stack tight"><h3>{title}</h3><p>{detail}</p></div>{children}</article>;
}

function StudioTools({ section, projects, onConnect }: { section: string; projects: Project[]; onConnect: () => void }) {
  const [selected, setSelected] = useState("");
  useEffect(()=>{setSelected(sessionStorage.getItem("nexum.studio.project")||"")},[]);
  const current = projects.find((project) => project.id === selected) ?? projects[0];
  const app = useApp();
  const launch = useData<{ outstanding: string; inventory: string; raisedLots: string; lotLovelace: string; status: string; claims: { label: string; value: string; detail: string }[] }>(current?.launchId ? `launches/${current.launchId}` : null, app.revision);
  const names: Record<string, string> = { distribution: "Distribution", campaigns: "Campaigns", vesting: "Team vesting", treasury: "Treasury", analytics: "Analytics" };
  return <><Heading title={names[section]} subtitle="Review information for the selected project." />
    {!current ? <Empty title="No projects" description="Create a draft or initialize a sale to use this workspace."><Link className="button primary" href="/studio/new">New project</Link></Empty> : <>
      <label className="field project-select">Project<select value={current.id} onChange={(event) => {setSelected(event.target.value);sessionStorage.setItem("nexum.studio.project",event.target.value)}}>{projects.map((item) => <option value={item.id} key={item.id}>{item.metadata.name}</option>)}</select></label>
      {section === "distribution" && <Distribution key={current.id} project={current} />}
      {section === "campaigns" && <Campaigns project={current} />}
      {section === "analytics" && <Analytics project={current} />}
      {section === "vesting" && <section className="panel stack"><h2>Vesting schedule</h2><ErrorNotice message={launch.error} />{current.vesting ? <><div className="data-grid"><div><small>Allocation</small><strong>{formatUnits(current.vesting.units)} units</strong></div><div><small>Fully vested</small><strong>{new Date(current.vesting.endsAt).toLocaleString()}</strong></div><div><small>Recovery opens</small><strong>{new Date(current.vesting.recoveryAt).toLocaleString()}</strong></div></div><p>{launch.data?.claims.find((claim) => claim.label === "Team vesting")?.detail ?? "Publish on-chain evidence by confirming the lock from the project page."}</p>
        {current.vestingTx && current.launchId && <div className="row wrap"><TransactionAction onConnect={onConnect} label="Review vested claim" request={{ action: "vesting-claim", saleId: current.launchId }} /><TransactionAction onConnect={onConnect} label="Review locker recovery" request={{ action: "vesting-recover", saleId: current.launchId }} variant="secondary" /></div>}</> : <p>This project has no team vesting schedule.</p>}</section>}
      {section === "treasury" && <section className="panel stack"><h2>Treasury account</h2><code className="break">{current.terms.treasury}</code><ErrorNotice message={launch.error} />
        {launch.data && <><div className="data-grid"><div><small>Outstanding sold lots</small><strong>{formatUnits(launch.data.outstanding)}</strong></div><div><small>Inventory lots</small><strong>{formatUnits(launch.data.inventory)}</strong></div><div><small>Settled proceeds</small><strong>{formatAda(launch.data.status === "successful" ? (BigInt(launch.data.raisedLots) - BigInt(launch.data.outstanding)) * BigInt(launch.data.lotLovelace) : 0n)}</strong></div></div><p>Treasury proceeds transfer with buyer settlement. Unsold allocation recovery keeps the stock owed to buyers.</p>
          {["successful", "failed"].includes(launch.data.status) && BigInt(launch.data.inventory) > BigInt(launch.data.outstanding) && <TransactionAction label="Review inventory recovery" onConnect={onConnect} request={{ action: "recover-inventory", saleId: current.launchId! }} />}</>}
      </section>}
    </>}
  </>;
}

function Campaigns({ project }: { project: Project }) {
  const app = useApp();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError("");
    const form = new FormData(event.currentTarget);
    try {
      await api(`studio/${project.id}/campaigns`, { name: form.get("name"), channel: form.get("channel"), starts: Date.now(), ends: new Date(String(form.get("end"))).getTime(), points: Number(form.get("points")) });
      app.refresh();
    } catch (cause) { setError(message(cause)); }
    finally { setBusy(false); }
  }
  return <section className="panel stack"><h2>Campaigns</h2><ErrorNotice message={error} />{project.campaigns.map((campaign) => <div className="position row between" key={campaign.id}><div className="stack tight"><strong>{campaign.name}</strong><small>{campaign.channel} · Ends {new Date(campaign.ends).toLocaleString()}</small></div><span>{campaign.points} points</span></div>)}
    {project.published ? <form className="stack" onSubmit={create}><div className="two-grid"><label className="field">Campaign name<input name="name" required maxLength={70} /></label><label className="field">Channel<input name="channel" required maxLength={40} /></label><label className="field">End time<input name="end" type="datetime-local" required /></label><label className="field">Points per confirmed receipt<input name="points" type="number" min={0} max={1000} defaultValue={10} required /></label></div><button className="button primary" disabled={busy}><Plus size={16} /> Create campaign</button></form> : <p>Publish the launch to create campaigns.</p>}
  </section>;
}

function Analytics({ project }: { project: Project }) {
  const receipts = project.credits;
  return <div className="stack"><div className="three-grid"><Metric label="Attributed receipts" value={String(receipts.length)} /><Metric label="Observed wallets" value={String(new Set(receipts.map((credit) => credit.buyer)).size)} /><Metric label="Attributed principal" value={formatAda(receipts.reduce((sum, credit) => sum + BigInt(credit.principal), 0n))} /></div>
    <section className="panel stack"><h2>Campaign breakdown</h2><p>Counts are confirmed contribution receipts linked to a campaign. They measure wallets and escrowed principal.</p>{project.campaigns.length ? <div className="table-scroll"><table><thead><tr><th>Campaign</th><th>Channel</th><th>Receipts</th><th>Points</th></tr></thead><tbody>{project.campaigns.map((campaign) => { const rows = receipts.filter((credit) => credit.campaign === campaign.id); return <tr key={campaign.id}><td>{campaign.name}</td><td>{campaign.channel}</td><td>{rows.length}</td><td>{rows.reduce((sum, row) => sum + row.points, 0)}</td></tr>; })}</tbody></table></div> : <p>No campaign attribution yet.</p>}</section></div>;
}

function Distribution({ project }: { project: Project }) {
  const [origin, setOrigin] = useState("");
  const [theme, setTheme] = useState("dark");
  const [campaign, setCampaign] = useState("");
  const [width,setWidth]=useState(320);
  const [copied, setCopied] = useState("");
  useEffect(() => setOrigin(window.location.origin), []);
  if (!project.published || !project.launchId) return <Empty title="Distribution opens after publishing" description="Publish this launch to generate its first-party checkout and widget." />;
  const settings = new URLSearchParams({network:project.network,theme,...(campaign && {campaign})});
  const magic = `${origin}/buy/${project.launchId}${campaign ? `?campaign=${campaign}` : ""}`;
  const snippet = `<script src="${origin}/sdk/v1/nexum.js" defer></script>\n<nexum-widget sale="${project.launchId}" network="${project.network}" theme="${theme}"${campaign ? ` campaign="${campaign}"` : ""}></nexum-widget>`;
  async function copy(value: string, type: string) {
    try { await navigator.clipboard.writeText(value); setCopied(type); }
    catch { setCopied("unavailable"); }
  }
  return <section className="panel stack"><div className="row between"><div className="row"><CodeXml size={20} className="accent" /><h2>Share the launch</h2></div><Link className="text-link" href="/docs/widget">Widget docs <ArrowRight size={15} /></Link></div>
    <div className="two-grid"><label className="field">Widget theme<select value={theme} onChange={(event) => setTheme(event.target.value)}><option value="dark">Dark</option><option value="light">Light</option><option value="auto">System</option></select></label><label className="field">Campaign<select value={campaign} onChange={(event) => setCampaign(event.target.value)}><option value="">Direct</option>{project.campaigns.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}</select></label></div>
    <div className="row wrap">{[320,480].map(w=><button key={w} className="button secondary" aria-pressed={width===w} onClick={()=>setWidth(w)}>{w} px</button>)}</div>
    <iframe title="Widget preview" className="widget-frame" style={{width}} src={"/embed/"+project.launchId+"?"+settings}/>
    <div className="distribution-link"><div className="stack"><label className="field">Magic Link<input readOnly value={magic} /></label><button className="button secondary" onClick={() => copy(magic, "link")}><Copy size={15} /> {copied === "link" ? "Copied" : "Copy Magic Link"}</button></div>{origin && <QRCodeCanvas value={magic} size={98} marginSize={3} title="Magic Link QR code" />}</div><label className="field">Embed snippet<textarea className="code-input" readOnly value={snippet} /></label><div className="row wrap"><button className="button secondary" onClick={() => copy(snippet, "snippet")}><Copy size={15} /> {copied === "snippet" ? "Copied" : "Copy snippet"}</button><a className="button primary" href={`/embed/${project.launchId}?${settings}`} target="_blank" rel="noreferrer">Preview widget <SquareArrowOutUpRight size={15} /></a></div>{copied === "unavailable" && <ErrorNotice message="Clipboard access is unavailable. Select the link or snippet to copy it." />}
  </section>;
}

export function WidgetDocs() {
  const [origin, setOrigin] = useState("");
  useEffect(() => setOrigin(window.location.origin), []);
  const app=useApp();
  return <><Heading title="Widget SDK" subtitle="Display an authenticated sale on an external website and hand off signing to NEXUM." /><div className="two-grid"><section className="panel stack"><div className="row"><CodeXml size={20} className="accent" /><h2>HTML embed</h2></div><pre>{`<script src="${origin || "https://your-nexum-origin"}/sdk/v1/nexum.js" defer></script>\n<nexum-widget sale="${app.demo?"demo-arc":"PUBLIC_LAUNCH_ID"}" network="${app.demo?"demo":app.network}" theme="dark"></nexum-widget>`}</pre><p>Set the launch ID and use dark, light, or auto theme. Add an active campaign ID for receipt-based attribution.</p></section><section className="panel stack"><div className="row"><BookOpen size={20} className="accent" /><h2>JavaScript and React</h2></div><pre>{`const widget = NexumWidget.mount(container, {\n  sale: launchId, network: "${app.demo?"demo":app.network}", mode: "inline"\n});\nwidget.destroy();`}</pre><p>In React, mount inside an effect and return <code>widget.destroy</code> from the cleanup. Review and signing open at NEXUM in a first-party tab.</p><a className="text-link" href="https://github.com/rishu4436/nexum" target="_blank" rel="noreferrer">Repository <SquareArrowOutUpRight size={14} /></a></section></div>
    <section className="section panel stack"><h2>Before sharing</h2><p>Allow your exact HTTPS site origin in NEXUM_EMBED_ORIGINS at build time. A blocked frame usually means the scheme, host or port does not match.</p><p>Open both Passport and checkout in fresh tabs. Verify the network, campaign and lot count. If popups are blocked, use the same-tab link inside the widget.</p><p>Link visits do not confirm a contribution. Verify the indexed receipt in Studio analytics. Never request wallet signatures inside the external page.</p></section></>;
}
