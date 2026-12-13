"use client";

import { DemoWalletDesk, WalletDesk } from "./account";
import { CampaignHero, useBrand, cover, skin } from "./campaign";
import {campaignId} from "@/lib/distribution";
import { TokenLogo, LaunchLogo } from "./token-logo";
import { cleanDescription } from "@/lib/logos";
import { MainnetBoard } from "./mainnet-markets";
import { Directory, phase } from "./directory";
import Link from "next/link";
import {
  Activity, ArrowRight, BookOpen, ChevronRight, CircleHelp, ExternalLink, Fingerprint,
  Menu, Search, ShieldCheck, Sparkles, Wallet, X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { amountForLots, formatAda, formatUnits, launchId, quoteLaunch, type Launch } from "@/lib/domain";
import { newDemo, readDemoLaunches } from "@/lib/demo";
import { discoverWallets, prepareSocialWallet, SOCIAL_WALLET, walletMessage } from "@/lib/wallet";
import { api, useApp, useData } from "./state";
import { Back, Brand, Countdown, DemoEntry, Empty, ErrorNotice, Explorer, Funding, Heading, Modal, navigation, Status, WalletButton } from "./ui";
import { Contribution, TransactionAction } from "./checkout";
import { MainnetTrade, Asset, Earn, FindPosition, Portfolio, Rewards, TrackTransaction, Trade } from "./consumer";
import { Studio, WidgetDocs } from "./studio";
import { Boosters } from "./boosters";

export function Workspace({ route, query }: { route: string[]; query: Record<string, string> }) {
  const [page = "", id, sub] = route;
  const app = useApp();
  const [walletOpen, setWalletOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const openWallet = () => setWalletOpen(true);

  useEffect(() => {
    const liveHandoff = ["buy", "passport", "launches"].includes(page) && launchId.safeParse(id).success;
    if (app.host.mode === "both" && app.demoLoaded && query.demo === "1" && !app.demo && page !== "embed" && !liveHandoff) app.enterDemo();
  }, [query.demo, app.demoLoaded, app.demo, app.enterDemo, app.host.mode, page, id]);

  if (page === "embed" && !app.host.mainnet) return <Embed key={JSON.stringify([id,query.lots])} id={id} query={query} />;
  const studio = page === "studio";
  const active = page==="app"?"/":page==="markets"||page==="assets"?"/trade":["launches", "passport", "buy"].includes(page) ? "/launches" : `/${page}`;
  let content;
  if (studio) content = <Studio section={id} projectId={sub} onConnect={openWallet} />;
  else if (page === "boosters") {
    // Wait for the requested wallet mode before mounting an editable form.
    const loadingMode = app.host.mode === "both" && (!app.demoLoaded || (query.demo === "1" && !app.demo));
    content = loadingMode ? <p role="status">Loading Booster...</p> : <Boosters key={id??"directory"} id={id} onConnect={openWallet} />;
  }
  else if (page === "launches" && !id) content = <Directory />;
  else if (!app.host.mainnet && ["launches", "passport", "buy"].includes(page) && id) content = <LaunchPage id={id} view={page} query={query} onConnect={openWallet} />;
  else if (app.host.mainnet && (["trade","markets","assets"].includes(page))) content = <MainnetTrade key={JSON.stringify([query.pool,query.asset,id,query.order])} asset={page==="assets"?id:query.asset} poolId={query.pool} orderId={query.order} onConnect={openWallet}/>;
  else if (app.host.mainnet && (["positions","transactions","buy","passport","embed"].includes(page) || (page==="launches" && id) || (page==="portfolio" && id))) content = <Empty title="Protected launch tools" description="Launch creation, protected contributions and claims are available on Cardano Preprod."><DemoEntry/></Empty>;
  else if (page === "trade") content = <Trade onConnect={openWallet} asset={query.asset} orderId={query.order} />;
  else if (page === "portfolio") content = id === "earn" ? <Earn /> : <Portfolio tracker={id === "tracker"} onConnect={openWallet} />;
  else if (page === "rewards") content = <Rewards onConnect={openWallet} />;
  else if (page === "positions") content = <FindPosition id={id} sale={query.sale} tx={query.tx} onConnect={openWallet} />;
  else if (page === "transactions" && id) content = <TrackTransaction id={id} />;
  else if (page === "assets" && id) content = <Asset id={id} />;
  else if (page === "docs" && id === "widget") content = <WidgetDocs />;
  else if (!page || page === "app") content = <Explore />;
  else content = <Empty title="Page unavailable" description="This address does not match a NEXUM workspace."><Link className="button secondary" href="/">Back to Explore</Link></Empty>;

  return <>
    <a className="skip-link" href="#main">Skip to content</a>
    {app.host.mainnet && <div className="demo-bar"><span><strong>Live · Cardano Mainnet</strong> · ADA</span><DemoEntry/></div>}
    {app.host.preprodDemo && <div className="demo-bar"><span><strong>Demo · Cardano Preprod</strong> · Test ADA</span>
      {app.host.liveUrl && <a href={app.host.liveUrl}>Mainnet markets ↗</a>}</div>}
    {app.demo && <div className="demo-bar"><span><Activity size={15} /> <strong>Demo mode</strong> · Simulation · No wallet required</span><div className="row"><button onClick={() => {
        for(const key of Object.keys(localStorage))if(key.startsWith("nexum.demo.creator.v1/"))localStorage.removeItem(key);
        app.setDemo(newDemo(Date.now()));location.reload();
      }}>Reset demo</button>{app.host.mode === "both"
      ? <button onClick={() => { app.setDemo(null); if (query.demo === "1") window.location.replace(window.location.pathname.startsWith("/buy/demo") ? "/launches" : window.location.pathname); }}>Exit demo <X size={13} /></button>
      : app.host.liveUrl && <a href={app.host.liveUrl}>Open Live site <ExternalLink size={13} /></a>}</div></div>}
    <header className="topbar"><div className="topbar-inner">
      <Brand />
      {!studio && <nav className={`topnav ${mobileOpen ? "expanded" : ""}`} aria-label="App navigation">{navigation.map(({ href, label, icon: Icon }) => <Link key={href} aria-current={active === href ? "page" : undefined} href={href} onClick={() => setMobileOpen(false)}><Icon size={16} />{label}</Link>)}{mobileOpen && <><button className="button secondary" onClick={()=>{setMobileOpen(false);setSearchOpen(true)}}>Find launches</button><button className="button secondary" onClick={()=>{setMobileOpen(false);setAssistantOpen(true)}}>Passport assistant</button></>}</nav>}
      {studio && <span className="studio-identifier">Creator Studio</span>}
      <div className="header-tools">
        <button className="icon-button search-trigger" aria-label="Find launches" onClick={() => setSearchOpen(true)}><Search size={19} /></button>
        <span className="network-tag" title={app.demo ? "Simulation" : app.host.mainnet?"Live · ADA":"Live · Test ADA"}><span />{app.demo ? "Demo" : app.host.mainnet ? "Mainnet" : app.network === "yaci" ? "Yaci" : "Preprod"}</span>
        <button className="icon-button ai-trigger" aria-label="Open Passport assistant" onClick={() => setAssistantOpen(true)}><Sparkles size={18} /></button>
        <Link href={studio ? "/" : "/studio"} className="studio-link">{studio ? "Back to App" : "Studio"} <ExternalLink size={13} /></Link>
        {app.demo ? <button onClick={openWallet} className="button secondary wallet-button" aria-label="Demo wallet"><Wallet size={16} /><span>Demo wallet</span></button> : <WalletButton address={app.wallet?.address} onClick={openWallet} />}
        {!studio && <button className="icon-button mobile-menu" aria-label="Toggle navigation" aria-expanded={mobileOpen} onClick={() => setMobileOpen(!mobileOpen)}><Menu size={22} /></button>}
      </div>
    </div></header>
    <main id="main" className={`page ${studio ? "studio-page" : ""}`}>{app.host.mode === "live" && !app.host.mainnet && app.host.readOnly && <div className="notice" role="status">Connect a Cardano testnet wallet to view your receive address. Preprod transactions require provider and storage setup.</div>}{app.walletNotice && !app.demo && <div className="notice" role="status">{app.walletNotice}</div>}{(!page || page==="app") && (app.host.preprodDemo || app.host.mainnet) && <section className="panel widget-callout"><div><h2>Put a swap on your website</h2><p>Preview a {app.host.mainnet?"Mainnet":"Preprod"} token swap and copy the embed for your project.</p></div><Link className="button primary" href="/widgets">Build your widget →</Link></section>}{content}</main>
    <footer className="footer"><span>NEXUM · Cardano DevX</span><Link href="/#protection">How sales work</Link><Link href="/studio">Creator Studio</Link><Link href="/portfolio">Portfolio</Link><Link href="/docs/widget">Integration docs <ArrowRight size={13} /></Link><a href="https://github.com/rishu4436/nexum" target="_blank" rel="noreferrer">Source <ExternalLink size={12} /></a></footer>
    {!studio && <nav className="mobile-nav" aria-label="Mobile navigation">{navigation.filter(item=>item.href!=="/rewards").map(({ href, label, icon: Icon }) => <Link key={href} href={href} aria-current={active === href ? "page" : undefined}><Icon size={18} />{label}</Link>)}<button aria-expanded={mobileOpen} onClick={()=>{window.scrollTo(0,0);setMobileOpen(!mobileOpen)}}><Menu size={18}/>More</button></nav>}
    {walletOpen && (app.demo ? <Modal title="Demo wallet" onClose={()=>setWalletOpen(false)}><DemoWalletDesk close={()=>setWalletOpen(false)}/></Modal> : <WalletDialog onClose={() => setWalletOpen(false)} />)}
    {searchOpen && <SearchDialog onClose={() => setSearchOpen(false)} />}
    {assistantOpen && <Assistant onClose={() => setAssistantOpen(false)} sale={phaseLaunch(page, id)} />}
  </>;
}

function phaseLaunch(page: string, id?: string) {
  return ["launches", "passport", "buy"].includes(page) && id ? id : undefined;
}

export function WalletDialog({ onClose }: { onClose: () => void }) {
  const app = useApp();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [search,setSearch]=useState("");
  const [installed, setInstalled] = useState(() => discoverWallets());
  const active = useRef<AbortController | null>(null);
  const canUseGoogle = !app.wallet && app.network !== "yaci" && Boolean(app.health?.nufiEnabled);
  useEffect(() => {
    if (canUseGoogle) void prepareSocialWallet(undefined,app.network).catch(() => { /* The connect action can retry initialization. */ });
  }, [canUseGoogle]);
  useEffect(() => {
    const timer = window.setInterval(() => setInstalled(discoverWallets()), 500);
    return () => {
      window.clearInterval(timer);
      active.current?.abort(new Error("Wallet connection cancelled."));
    };
  }, []);
  async function connect(id: string) {
    const attempt = new AbortController();
    active.current = attempt;
    setBusy(id); setError("");
    try { await app.connect(id, attempt.signal); active.current = null; onClose(); }
    catch (cause) { setError(walletMessage(cause)); }
    finally { active.current = null; setBusy(""); }
  }
  return <><Modal title={app.wallet ? "Connected wallet" : "Connect Cardano wallet"} onClose={onClose} suspended={busy === SOCIAL_WALLET}>
    <div className="stack"><ErrorNotice message={error} />
      {app.wallet ? <WalletDesk close={onClose}/> : <>
        <div className="wallet-intro"><span className="network-tag">{app.network==="mainnet"?"Cardano Mainnet · ADA":app.network==="yaci"?"Local Yaci":"Cardano Preprod · Test ADA"}</span><p>Connect to review a transaction. You approve each signature separately.</p></div>
        <section className="wallet-choice social-choice stack tight"><h3>Embedded wallet</h3><p>Open or create a NuFi wallet with your Google account. No extension required.</p>
        {!app.health && (app.healthError ? <ErrorNotice message="NEXUM could not identify its network. Reload this page to try again." /> : <p role="status" className="small muted">Identifying the NEXUM network…</p>)}
        <button className="button primary full" disabled={Boolean(busy) || !canUseGoogle} onClick={() => connect(SOCIAL_WALLET)}><span className="google-mark" aria-hidden="true">G</span>Continue with Google <ChevronRight size={16} /></button>
        {app.health && !app.health.nufiEnabled && <p className="small muted">{app.network === "yaci" ? "NuFi Google onboarding uses Cardano Preprod." : "Google onboarding is unavailable for this network."}</p>}
        </section>
        <section className="wallet-choice stack tight"><div className="row between"><h3>External wallets</h3><small>CIP-30</small></div>
        {installed.length>3&&<input placeholder="Find a wallet" aria-label="Find a wallet" value={search} onChange={e=>setSearch(e.target.value)}/>}
        {app.health && <p>Use a compatible CIP-30 browser on {app.network === "yaci" ? "your local Yaci chain" : app.host.mainnet?"Cardano Mainnet":"Cardano Preprod"}.</p>}
        {installed.length ? installed.filter(v=>installed.length<=3||v.name.toLowerCase().includes(search.trim().toLowerCase())).map(({ id, name }) => <button key={id} disabled={Boolean(busy) || !app.health} className="button secondary full" onClick={() => connect(id)}><Wallet size={16} /> {busy === id ? "Waiting for wallet…" : name}<ChevronRight size={16} /></button>) : <div className="notice"><CircleHelp size={16} /> No CIP-30 extension detected in this browser. Unlock Eternl, Lace, or another compatible extension and keep this dialog open.</div>}
        </section>
        {app.host.mode === "both" ? <button className="button secondary" onClick={() => { app.enterDemo(); onClose(); }}>Open demo instead</button> : <DemoEntry />}
      </>}
    </div>
  </Modal>{busy === SOCIAL_WALLET && <div className="wallet-startup notice">
    <span role="status">Opening NuFi. This can take up to a minute. When the prompt appears, select <strong>Allow</strong> and choose your Google account.</span>
    <button className="button secondary" onClick={() => active.current?.abort(new Error("Wallet connection cancelled."))}>Cancel wallet connection</button>
  </div>}</>;
}

function SearchDialog({ onClose }: { onClose: () => void }) {
  const app = useApp();
  const [query, setQuery] = useState("");
  if(app.host.mainnet)return <Modal title="Find a Mainnet pool" onClose={onClose}><MainnetBoard picker onChoose={onClose}/></Modal>;
  const matches = findLaunches(app.launches, query);
  const exact = launchId.safeParse(query.trim());
  return <Modal title="Find launches or assets" onClose={onClose}><div className="stack">
    <div className="search-field"><Search size={18} /><input autoFocus aria-label="Search term" placeholder="Name, ticker, policy ID or launch ID" value={query} onChange={(event) => setQuery(event.target.value)} /></div>
    {matches.slice(0, 8).map((launch) => <Link key={launch.id} className="search-result" href={`/launches/${launch.id}`} onClick={onClose}><span className="row"><LaunchLogo launch={launch} size={28}/>{launch.name} <small>{launch.symbol} · {launch.policyId.slice(-8)||launch.id}</small></span><ChevronRight size={16} /></Link>)}
    {!app.demo && exact.success && !matches.length && <Link className="button secondary" href={`/launches/${exact.data}`} onClick={onClose}>Look up launch on chain <ArrowRight size={16} /></Link>}
    {!app.demo && /^[0-9a-f]{56}([0-9a-f]{2}){0,32}$/.test(query.trim()) && <Link className="button secondary" href={`/assets/${query.trim()}`} onClick={onClose}>Look up exact asset unit <ArrowRight size={16} /></Link>}
    {!matches.length && !exact.success && <p>No matching launches in this workspace.</p>}
  </div></Modal>;
}

function Assistant({ sale, onClose }: { sale?: string; onClose: () => void }) {
  const app = useApp();
  const [text, setText] = useState("");
  const [reply, setReply] = useState<{ answer: string; source: string; claims: Launch["claims"]; observedAt: number | null }>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function ask(question: string) {
    if (!question.trim()) return;
    setError(""); setBusy(true); setText(question);
    try {
      if (app.demo) {
        const sample = app.launches.find((launch) => launch.id === sale);
        setReply({ answer: "In this simulation, a failed sale returns the buyer's principal and deposit. A successful sale settles the treasury payment when the buyer claims tokens. Demo balances and schedules are virtual.", source: "NEXUM protocol rules · demo", claims: sample?.claims ?? [], observedAt: null });
      } else setReply(await api("assistant", { text: question, ...(sale && { sale }) }));
    } catch (cause) { setError(walletMessage(cause)); }
    finally { setBusy(false); }
  }
  return <Modal title="Passport assistant" onClose={onClose}><div className="stack">
    {app.host.mainnet?<><p>Use the Preprod Passport assistant to explore protected-sale terms, vesting and refund evidence.</p><DemoEntry/></>:<>
    <p>Ask about custody, issuance, refund rights, or vesting evidence.</p>
    <div className="row wrap">{["How do refunds work?", "What is verified?", "How does vesting work?"].map((item) => <button className="chip" key={item} onClick={() => ask(item)} disabled={busy}>{item}</button>)}</div>
    <form className="stack" onSubmit={(event) => { event.preventDefault(); void ask(text); }}><label htmlFor="ask">Question</label><textarea id="ask" value={text} onChange={(event) => setText(event.target.value)} maxLength={350} required /><button disabled={busy} className="button primary"><Sparkles size={16} />{busy ? "Reading facts…" : "Ask assistant"}</button></form>
    <ErrorNotice message={error} />{reply && <div className="soft-panel stack" aria-live="polite"><span>{reply.answer}</span><small>{reply.source}{reply.observedAt ? ` · ${new Date(reply.observedAt).toLocaleString()}` : ""}</small>{reply.claims.map((claim) => <div key={claim.label} className="row between"><span>{claim.label}</span>{claim.txHash ? <Explorer tx={claim.txHash} network={app.network} /> : <Status value={claim.status} />}</div>)}</div>}</>}
  </div></Modal>;
}

function findLaunches(launches: Launch[], value: string) {
  const q = value.trim().toLowerCase();
  return launches.filter((launch) => [launch.name, launch.symbol, launch.id, launch.policyId].some((part) => part.toLowerCase().includes(q)));
}

function Explore() {
  const app = useApp();
  const [watched, setWatched] = useState<string[]>([]);
  useEffect(() => {
    const items = (localStorage.getItem("nexum.watchlist") ?? "").split(",");
    setWatched(items.filter((item) => item === "ada" || /^[0-9a-f]{56}([0-9a-f]{2}){0,32}$/.test(item)).slice(0, 20));
  }, []);
  return <>
    <Directory home />

    {!app.demo && watched.length > 0 && <section className="section panel stack"><h2>Watchlist</h2>{watched.map((item) => <Link key={item} href={`/assets/${item}`} className="search-result"><span className="row"><TokenLogo asset={item} size={26}/>{item === "ada" ? "Cardano · ADA" : `${item.slice(0, 14)}…${item.slice(-6)}`}</span><ArrowRight size={16} /></Link>)}</section>}
  </>;
}

export function useLaunch(id: string | undefined, demoPreview = false, explicitLive = false) {
  const app = useApp();
  const demoSale = app.host.mode !== "live" && id?.startsWith("demo-")
    ? (app.demo ? app.launches : demoPreview ? readDemoLaunches(newDemo(Date.now())) : []).find((launch) => launch.id === id) : undefined;
  const lookup = useData<Launch>(app.host.mode !== "demo" && (explicitLive || !app.demo) && id && launchId.safeParse(id).success ? `launches/${id}` : null, app.revision, "refresh");
  return { launch: demoSale ?? lookup.data, error: lookup.error, loading: lookup.loading };
}

function LocalClose({ time }: { time: number }) {
  const [text,setText]=useState("");
  useEffect(()=>setText(new Date(time).toLocaleString()),[time]);
  return text ? <span>Local close · {text}</span> : null;
}

function Passport({ launch }: { launch: Launch }) {
  const [copied,setCopied] = useState("");
  return <section className="panel stack passport"><div className="row between"><div className="row"><Fingerprint size={20} className="accent" /><h2>Launch Passport</h2></div><span className="muted small">{launch.network === "demo" ? "Sample claims" : "Chain evidence"}</span></div>
    <p>Verification applies to individual facts. Project descriptions come from the creator.</p>
    {launch.policyId && <details className="claim"><summary>Identity and payout addresses</summary>
      {Object.entries({Policy:launch.policyId, Sale:launch.address,Treasury:launch.treasury,Founder:launch.founder}).map(([key,value])=><div key={key} className="claim-detail stack"><div className="row between"><strong>{key}</strong><button className="button secondary" onClick={async()=>{try{await navigator.clipboard.writeText(value);setCopied(key)}catch{setCopied("manual")}}}>{copied===key?"Copied":"Copy"}</button></div><code className="break">{value}</code></div>)}
      {copied==="manual" && <p>Select the address above to copy it manually.</p>}</details>}
    <details className="claim"><summary>Sale terms and deposits</summary><div className="claim-detail stack">
      <span>{formatUnits(launch.lotTokens)} {launch.symbol} per lot · {formatAda(launch.lotLovelace)}</span>
      <span>Sale inventory at mint · {formatUnits(amountForLots(launch.capLots,launch.lotTokens))} units</span>
      <span>Returnable deposit · {formatAda(launch.positionDeposit)} per position</span>
      <span>Opens {new Date(launch.opensAt).toUTCString()}</span><span>Closes {new Date(launch.closesAt).toUTCString()}</span>
      <LocalClose time={launch.closesAt}/>
    </div></details>
    {launch.claims.map((claim) => <details className="claim" key={claim.label}><summary><span><strong>{claim.label}</strong><small>{claim.value}</small></span><Status value={claim.status} /></summary><div className="claim-detail"><p>{claim.detail}</p>{claim.txHash && <Explorer tx={claim.txHash} network={launch.network} />}</div></details>)}
  </section>;
}

function LaunchPage({ id, view, query, onConnect }: { id: string; view: string; query: Record<string, string>; onConnect: () => void }) {
  const app = useApp();
  const { launch, error, loading } = useLaunch(id);
  const design=useBrand(launch?.id??"",query);
  if (query.network && (launch ? query.network !== launch.network : !id.startsWith(query.network + "-"))) {
    return <><Back /><Empty title="Network mismatch" description="The checkout link belongs to a different network." /></>;
  }
  if (!launch) return <><Back /><Empty title={loading ? "Reading launch" : "Launch unavailable"} description={error || "Check the launch ID and selected site."}>{id.startsWith("demo-") && <DemoEntry label="Open demo" />}</Empty></>;
  return <div className="branded-checkout" style={skin(design)}><Back /><Heading title={view === "passport" ? `${launch.name} Passport` : launch.name} subtitle={cleanDescription(launch.description)}><Status value={phase(launch)==="Full"?"full":phase(launch)==="Awaiting finalization"?"awaiting finalization":launch.status} /></Heading>
    <div className="detail-grid"><div className="stack"><CampaignHero launch={launch} design={design} query={query} visit/><section className="panel launch-overview stack"><div className="row between"><div className="row"><LaunchLogo launch={launch} size={46}/><div><h2>{launch.symbol} sale</h2><span className="muted">Fixed price · Escrow protected</span></div></div><span className="row small muted"><Countdown closesAt={launch.closesAt} /></span></div>
      <Funding launch={launch} /><div className="data-grid"><div><small>Cap</small><strong>{formatAda(amountForLots(launch.capLots, launch.lotLovelace))}</strong></div><div><small>Fixed supply</small><strong>{formatUnits(launch.supply)}</strong></div><div><small>{launch.network === "demo" ? "Close (UTC)" : "Close"}</small><strong>{launch.network === "demo" ? new Date(launch.closesAt).toISOString().slice(0,16).replace("T"," ") : new Date(launch.closesAt).toLocaleString()}</strong></div></div>
      {launch.stateTx && <div className="row between muted small wrap"><span>Indexed {new Date(launch.observedAt).toLocaleTimeString()}</span><Link className="text-link" href={`/assets/${launch.policyId}${launch.assetNameHex}`}>Asset identity <ArrowRight size={14} /></Link><Explorer tx={launch.stateTx} network={launch.network} /></div>}
    </section><Passport launch={launch} /></div>
    <aside className="stack"><Contribution key={launch.id} launch={launch} amount={query.lots} campaign={campaignId(query.campaign)||undefined} onConnect={onConnect} />
      {launch.network !== "demo" && launch.status === "awaiting-close" && Date.now() >= launch.closesAt && <section className="panel stack"><h3>Resolve sale outcome</h3><p>Any wallet can record the outcome after the deadline.</p><TransactionAction label="Finalize sale" request={{ action: "finalize", saleId: launch.id }} onConnect={onConnect} variant="secondary" /></section>}
      {view !== "passport" && <Link href={`/passport/${launch.id}?${new URLSearchParams(query)}`} className="button secondary full"><BookOpen size={16} /> Open Passport <ArrowRight size={16} /></Link>}
    </aside></div>
  </div>;
}

function Embed({ id, query }: { id?: string; query: Record<string, string> }) {
  const { launch, loading, error } = useLaunch(id, query.network === "demo" && query.demo === "1", Boolean(query.network && query.network !== "demo"));
  const design=useBrand(launch?.id??"",query,true);
  const [lots, setLots] = useState(/^[1-9]\d{0,7}$/.test(query.lots ?? "") ? query.lots : "1");
  const [interactive,setInteractive]=useState(false);
  useEffect(()=>setInteractive(true),[]);
  if (query.network && id && !id.startsWith(query.network + "-")) return <div className="embed-shell"><Empty title="Network mismatch" description="Update the widget configuration to the launch's network." /></div>;
  if (!launch) return <div className="embed-shell"><Empty title={loading ? "Loading sale" : "Launch unavailable"} description={error || "Check the configured launch ID and network."} /></div>;
  if (query.network && query.network !== launch.network) return <div className="embed-shell"><Empty title="Network mismatch" description="Update the widget configuration to the launch's network." /></div>;
  let quote;
  try { quote = quoteLaunch(launch, lots, Date.now()); } catch { /* Invalid amounts and closed sales have no quote. */ }
  const params = new URLSearchParams({ lots, network: launch.network });
  if (query.campaign && /^[a-z0-9-]{2,48}$/.test(query.campaign)) params.set("campaign", query.campaign);
  if (launch.network === "demo") params.set("demo", "1");
  const selectedTheme=query.preview==="1"?design.theme:query.theme||design.theme;
  const theme = selectedTheme==="light"?"embed-light":selectedTheme==="auto"?"embed-auto":"";
  if(launch.network==="demo"){params.set("accent",design.accent);params.set("theme",selectedTheme);}
  const checkout = "/buy/" + launch.id + "?" + params.toString();
  return <main className={`embed-shell branded-checkout ${theme}`} style={skin(design)}><section className="panel checkout stack">{cover(design.wallpaper)&&<img className="embed-banner" src={cover(design.wallpaper)} alt=""/>}<div className="row between"><span className="row"><ShieldCheck className="accent" size={18} />{launch.network === "demo" ? "Demo preview" : launch.network === "yaci" ? "Local Yaci" : "Cardano Preprod"}</span><Status value={phase(launch)==="Full"?"full":phase(launch)==="Awaiting finalization"?"awaiting finalization":launch.status} /></div><h1 className="row"><LaunchLogo launch={launch}/>{launch.name}</h1><Funding launch={launch} />{phase(launch)==="Open"?<><label htmlFor="embed-lots">Whole lots</label><input id="embed-lots" disabled={!interactive} inputMode="numeric" value={lots} onChange={(event) => setLots(event.target.value)} /><div className="row between"><span>Contribution</span><strong>{quote ? formatAda(quote.principal) : "Unavailable"}</strong></div><div className="row between"><span>Conditional allocation</span><strong>{quote ? `${formatUnits(quote.allocation)} ${launch.symbol}` : "—"}</strong></div>{quote && <div className="row between"><span>Refundable deposit</span><strong>{formatAda(quote.deposit)}</strong></div>}{!quote && <p>Choose a whole lot count within remaining capacity.</p>}</>:<p>{phase(launch)==="Full"?"Sale full · Awaiting close":phase(launch)} · {new Date(launch.closesAt).toUTCString()}</p>}{quote && <><a className="button primary full" href={checkout} target="_blank" rel="noopener noreferrer">Review on NEXUM <ExternalLink size={16} /></a><a className="text-link" href={checkout} target="_top" rel="noopener noreferrer">Open checkout in this tab</a></>}<a href={`/passport/${launch.id}?${params}`} target="_blank" rel="noopener noreferrer" className="text-link">Launch Passport <ExternalLink size={14} /></a></section></main>;
}
