"use client";

import Link from "next/link";
import {
  Activity, ArrowRight, BookOpen, ChevronRight, CircleHelp, ExternalLink, Fingerprint,
  LockKeyhole, Menu, Radar, Rocket, Search, ShieldCheck, Sparkles, Wallet, X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { amountForLots, formatAda, formatUnits, launchId, quoteLaunch, type Launch } from "@/lib/domain";
import { newDemo, readDemoLaunches } from "@/lib/demo";
import { discoverWallets, prepareSocialWallet, SOCIAL_WALLET, walletMessage } from "@/lib/wallet";
import { api, useApp, useData } from "./state";
import { Back, Brand, Countdown, DemoEntry, Empty, ErrorNotice, Explorer, Funding, Heading, LaunchCard, Modal, navigation, Status, WalletButton } from "./ui";
import { Contribution, TransactionAction } from "./checkout";
import { Asset, Earn, FindPosition, MarketCard, Portfolio, Rewards, TrackTransaction, Trade } from "./consumer";
import { Studio, WidgetDocs } from "./studio";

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
    if (app.host.mode === "both" && query.demo === "1" && !app.demo && page !== "embed" && !liveHandoff) app.enterDemo();
  }, [query.demo, app.demo, app.enterDemo, app.host.mode, page, id]);

  if (page === "embed") return <Embed id={id} query={query} />;
  const studio = page === "studio";
  const active = ["launches", "passport", "buy"].includes(page) ? "/launches" : `/${page}`;
  let content;
  if (studio) content = <Studio section={id} projectId={sub} onConnect={openWallet} />;
  else if (page === "launches" && !id) content = <Launches />;
  else if (["launches", "passport", "buy"].includes(page) && id) content = <LaunchPage id={id} view={page} query={query} onConnect={openWallet} />;
  else if (page === "trade") content = <Trade />;
  else if (page === "portfolio") content = id === "earn" ? <Earn /> : <Portfolio tracker={id === "tracker"} onConnect={openWallet} />;
  else if (page === "rewards") content = <Rewards onConnect={openWallet} />;
  else if (page === "positions") content = <FindPosition id={id} sale={query.sale} tx={query.tx} onConnect={openWallet} />;
  else if (page === "transactions" && id) content = <TrackTransaction id={id} />;
  else if (page === "assets" && id) content = <Asset id={id} />;
  else if (page === "docs" && id === "widget") content = <WidgetDocs />;
  else if (!page) content = <Explore />;
  else content = <Empty title="Page unavailable" description="This address does not match a NEXUM workspace."><Link className="button secondary" href="/">Back to Explore</Link></Empty>;

  return <>
    <a className="skip-link" href="#main">Skip to content</a>
    {app.demo && <div className="demo-bar"><span><Activity size={15} /> <strong>Demo mode</strong> · Virtual balances · Wallet actions are off</span><div className="row"><button onClick={() => app.setDemo(newDemo(Date.now()))}>Reset demo</button>{app.host.mode === "both"
      ? <button onClick={() => { app.setDemo(null); if (query.demo === "1") window.location.replace(window.location.pathname.startsWith("/buy/demo") ? "/launches" : window.location.pathname); }}>Exit demo <X size={13} /></button>
      : app.host.liveUrl && <a href={app.host.liveUrl}>Open Live site <ExternalLink size={13} /></a>}</div></div>}
    <header className="topbar"><div className="topbar-inner">
      <Brand />
      {!studio && <nav className={`topnav ${mobileOpen ? "expanded" : ""}`} aria-label="App navigation">{navigation.map(({ href, label, icon: Icon }) => <Link key={href} aria-current={active === href ? "page" : undefined} href={href} onClick={() => setMobileOpen(false)}><Icon size={16} />{label}</Link>)}</nav>}
      {studio && <span className="studio-identifier">Creator Studio</span>}
      <div className="header-tools">
        <button className="icon-button search-trigger" aria-label="Find launches" onClick={() => setSearchOpen(true)}><Search size={19} /></button>
        <span className="network-tag"><span />{app.demo ? "Demo" : app.network === "yaci" ? "Yaci" : "Preprod"}</span>
        <button className="icon-button ai-trigger" aria-label="Open Passport assistant" onClick={() => setAssistantOpen(true)}><Sparkles size={18} /></button>
        <Link href={studio ? "/" : "/studio"} className="studio-link">{studio ? "Back to App" : "Studio"} <ExternalLink size={13} /></Link>
        {app.demo ? <Link href="/portfolio" className="button secondary wallet-button"><Wallet size={16} /><span>Demo wallet</span></Link> : <WalletButton address={app.wallet?.address} onClick={openWallet} />}
        {!studio && <button className="icon-button mobile-menu" aria-label="Toggle navigation" aria-expanded={mobileOpen} onClick={() => setMobileOpen(!mobileOpen)}><Menu size={22} /></button>}
      </div>
    </div></header>
    <main id="main" className={`page ${studio ? "studio-page" : ""}`}>{app.host.mode === "live" && app.host.readOnly && <div className="notice" role="status">Connect a Cardano testnet wallet to view your receive address. Preprod transactions require provider and storage setup.</div>}{app.walletNotice && !app.demo && <div className="notice" role="status">{app.walletNotice}</div>}{content}</main>
    <footer className="footer"><span>NEXUM · Cardano DevX</span><Link href="/docs/widget">Integration docs <ArrowRight size={13} /></Link><a href="https://github.com/rishu4436/nexum" target="_blank" rel="noreferrer">Source <ExternalLink size={12} /></a></footer>
    {!studio && <nav className="mobile-nav" aria-label="Mobile navigation">{navigation.map(({ href, label, icon: Icon }) => <Link key={href} href={href} aria-current={active === href ? "page" : undefined}><Icon size={18} />{label}</Link>)}</nav>}
    {walletOpen && <WalletDialog onClose={() => setWalletOpen(false)} />}
    {searchOpen && <SearchDialog onClose={() => setSearchOpen(false)} />}
    {assistantOpen && <Assistant onClose={() => setAssistantOpen(false)} sale={phaseLaunch(page, id)} />}
  </>;
}

function phaseLaunch(page: string, id?: string) {
  return ["launches", "passport", "buy"].includes(page) && id ? id : undefined;
}

function WalletDialog({ onClose }: { onClose: () => void }) {
  const app = useApp();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [installed, setInstalled] = useState(() => discoverWallets());
  const active = useRef<AbortController | null>(null);
  const canUseGoogle = !app.wallet && app.network === "preprod" && Boolean(app.health?.nufiEnabled);
  useEffect(() => {
    if (canUseGoogle) void prepareSocialWallet().catch(() => { /* The connect action can retry initialization. */ });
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
      {app.wallet ? <><div className="soft-panel stack"><strong>{app.wallet.label}</strong><span>{app.network === "yaci" ? "Local Yaci" : "Cardano Preprod"}</span><span className="muted">Receive address</span><code className="break">{app.wallet.address}</code><button className="button secondary" onClick={() => navigator.clipboard?.writeText(app.wallet!.address).catch(() => setError("Copy the receive address shown above."))}>Copy receive address</button></div>
        {app.network === "preprod" && (app.host.readOnly ? <p>Confirm that your wallet is set to Preprod. This view shows its receive address.</p> : <p>Fund this address with Preprod test ADA for the contribution, deposit, network fee, and script collateral. <a className="text-link" href="https://docs.cardano.org/cardano-testnets/tools/faucet" rel="noreferrer" target="_blank">Open Cardano testnet faucet</a></p>)}
        {app.wallet.id === SOCIAL_WALLET && <p className="small">Disconnect ends your NEXUM session and asks NuFi to sign out of the embedded wallet.</p>}
        <button className="button secondary" onClick={async () => { await app.disconnect(); onClose(); }}>Disconnect wallet</button></> : <>
        {!app.health && (app.healthError ? <ErrorNotice message="NEXUM could not identify its network. Reload this page to try again." /> : <p role="status" className="small muted">Identifying the NEXUM network…</p>)}
        <button className="button primary full" disabled={Boolean(busy) || !canUseGoogle} onClick={() => connect(SOCIAL_WALLET)}>Continue with Google <ChevronRight size={16} /></button>
        {app.health && !app.health.nufiEnabled && <p className="small muted">{app.network === "yaci" ? "NuFi Google onboarding uses Cardano Preprod." : "NuFi Google onboarding requires a configured Preprod provider."}</p>}
        <h3>Connect an existing Cardano wallet</h3>
        {app.health && <p>Use a compatible CIP-30 browser on {app.network === "yaci" ? "your local Yaci chain" : "Cardano Preprod"}.</p>}
        {installed.length ? installed.map(({ id, name }) => <button key={id} disabled={Boolean(busy) || !app.health} className="button secondary full" onClick={() => connect(id)}><Wallet size={16} /> {busy === id ? "Waiting for wallet…" : name}<ChevronRight size={16} /></button>) : <div className="notice"><CircleHelp size={16} /> No CIP-30 extension detected in this browser. Unlock Eternl, Lace, or another compatible extension and keep this dialog open.</div>}
        {app.host.mode === "both" ? <button className="button secondary" onClick={() => { app.enterDemo(); onClose(); }}>Open demo instead</button> : <DemoEntry />}
      </>}
    </div>
  </Modal>{busy === SOCIAL_WALLET && <div className="wallet-startup notice">
    <span role="status">Opening NuFi. Select <strong>Allow</strong> in NuFi, then choose your Google account.</span>
    <button className="button secondary" onClick={() => active.current?.abort(new Error("Wallet connection cancelled."))}>Cancel wallet connection</button>
  </div>}</>;
}

function SearchDialog({ onClose }: { onClose: () => void }) {
  const app = useApp();
  const [query, setQuery] = useState("");
  const matches = findLaunches(app.launches, query);
  const exact = launchId.safeParse(query.trim());
  return <Modal title="Find launches or assets" onClose={onClose}><div className="stack">
    <div className="search-field"><Search size={18} /><input autoFocus aria-label="Search term" placeholder="Name, ticker, policy ID or launch ID" value={query} onChange={(event) => setQuery(event.target.value)} /></div>
    {matches.slice(0, 8).map((launch) => <Link key={launch.id} className="search-result" href={`/launches/${launch.id}`} onClick={onClose}><span>{launch.name} <small>{launch.symbol}</small></span><ChevronRight size={16} /></Link>)}
    {exact.success && !matches.length && <Link className="button secondary" href={`/launches/${exact.data}`} onClick={onClose}>Look up launch on chain <ArrowRight size={16} /></Link>}
    {/^[0-9a-f]{56}([0-9a-f]{2}){0,32}$/.test(query.trim()) && <Link className="button secondary" href={`/assets/${query.trim()}`} onClick={onClose}>Look up exact asset unit <ArrowRight size={16} /></Link>}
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
    <p>Ask about custody, issuance, refund rights, or vesting evidence.</p>
    <div className="row wrap">{["How do refunds work?", "What is verified?", "How does vesting work?"].map((item) => <button className="chip" key={item} onClick={() => ask(item)} disabled={busy}>{item}</button>)}</div>
    <form className="stack" onSubmit={(event) => { event.preventDefault(); void ask(text); }}><label htmlFor="ask">Question</label><textarea id="ask" value={text} onChange={(event) => setText(event.target.value)} maxLength={350} required /><button disabled={busy} className="button primary"><Sparkles size={16} />{busy ? "Reading facts…" : "Ask assistant"}</button></form>
    <ErrorNotice message={error} />{reply && <div className="soft-panel stack" aria-live="polite"><span>{reply.answer}</span><small>{reply.source}{reply.observedAt ? ` · ${new Date(reply.observedAt).toLocaleString()}` : ""}</small>{reply.claims.map((claim) => <div key={claim.label} className="row between"><span>{claim.label}</span>{claim.txHash ? <Explorer tx={claim.txHash} network={app.network} /> : <Status value={claim.status} />}</div>)}</div>}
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
  const market = useData<{ asset: { price: number; change: number; observedAt: string } | null }>(app.demo ? null : "market");
  const open = app.launches.filter((sale) => sale.status === "open");
  const featured = open[0];
  return <>
    <section className="hero"><div className="hero-content"><div className="eyebrow"><Radar size={16} /> Cardano launch terminal</div>
      <h1>Explore with evidence.</h1><p>Discover token launches with transparent terms, on-chain escrow, and independent refunds.</p>
      <div className="row wrap"><Link className="button primary" href="/launches">Explore launches <ArrowRight size={17} /></Link><DemoEntry variant="glass" /></div>
    </div><div className="hero-art" aria-hidden="true"><div className="orbit outer" /><div className="orbit middle" /><div className="orbit inner" /><div className="art-core"><img src="/brand/nexum-mark.svg" alt="" width="82" height="82" /></div><span className="orbit-node one" /><span className="orbit-node two" /><span className="orbit-node three" /></div></section>
    <div className="signal-strip">
      <div><span className="signal-icon violet"><Rocket size={17} /></span><div><small>Open launches</small><strong>{app.loading ? "—" : open.length}</strong></div></div>
      <div><span className="signal-icon teal"><LockKeyhole size={17} /></span><div><small>Settlement</small><strong>Protected escrow</strong></div></div>
      <div><span className="signal-icon amber"><Activity size={17} /></span><div><small>{app.demo ? "Market mode" : "ADA · Mainnet reference"}</small><strong>{app.demo ? "Simulation" : market.data?.asset ? `$${market.data.asset.price.toFixed(3)}` : "Price unavailable"}</strong></div></div>
      <div><span className="signal-icon violet"><Fingerprint size={17} /></span><div><small>Execution network</small><strong>{app.demo ? "Demo" : app.network === "yaci" ? "Yaci devnet" : "Cardano Preprod"}</strong></div></div>
    </div>
    <section className="section"><div className="section-heading"><div><h2>{app.demo ? "Sample launches" : "Protected launches"}</h2><p>Compare funding targets, price, and buyer protections.</p></div><Link href="/launches" className="text-link">View all <ArrowRight size={16} /></Link></div>
      {featured ? <div className="three-grid">{app.launches.slice(0, 3).map((launch, index) => <LaunchCard key={launch.id} launch={launch} index={index} />)}</div> : <div className="dashboard-grid">
        <Empty title={app.loading ? "Loading launches" : "No launches indexed yet"} description={app.catalogError || (app.availability === "unconfigured" ? "Published launches require a configured Preprod indexer." : "Published launches will appear here once their on-chain state is indexed.")}><DemoEntry label="Open demo" /></Empty>
        <div className="panel protection stack"><span className="signal-icon teal"><ShieldCheck size={20} /></span><h3>Buyer protections</h3><div className="row align-start"><LockKeyhole size={16} /><span>Contributions stay in separate escrow positions.</span></div><div className="row align-start"><Fingerprint size={16} /><span>Verify price, supply, and sale outcome in the Launch Passport.</span></div><div className="row align-start"><ShieldCheck size={16} /><span>Unsuccessful sales allow refunds without founder approval.</span></div></div>
      </div>}
    </section>
    {!app.demo && <section className="section"><MarketCard /></section>}
    {!app.demo && watched.length > 0 && <section className="section panel stack"><h2>Watchlist</h2>{watched.map((item) => <Link key={item} href={`/assets/${item}`} className="search-result"><span>{item === "ada" ? "Cardano · ADA" : `${item.slice(0, 14)}…${item.slice(-6)}`}</span><ArrowRight size={16} /></Link>)}</section>}
  </>;
}

function Launches() {
  const app = useApp();
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const found = findLaunches(app.launches, search).filter((launch) => filter === "all" || filter === (launch.status === "successful" || launch.status === "failed" ? "closed" : launch.status));
  return <><Heading title="Launches" subtitle="Find fixed-price sales and review their verified terms." /><div className="row between wrap filter-bar"><div className="segmented" aria-label="Filter launches">{["all", "open", "upcoming", "closed"].map((value) => <button key={value} aria-pressed={filter === value} onClick={() => setFilter(value)}>{value}</button>)}</div><div className="search-field"><Search size={17} /><input aria-label="Search launches" placeholder="Search by name, ticker, or policy" value={search} onChange={(event) => setSearch(event.target.value)} /></div></div>
    {found.length ? <div className="three-grid">{found.map((launch, index) => <LaunchCard key={launch.id} launch={launch} index={index} />)}</div> : <Empty title={app.loading ? "Loading launches" : "No matching launches"} description={app.catalogError || "Try a different search."}><DemoEntry /></Empty>}</>;
}

export function useLaunch(id: string | undefined, demoPreview = false, explicitLive = false) {
  const app = useApp();
  const demoSale = app.host.mode !== "live" && id?.startsWith("demo-")
    ? (app.demo ? app.launches : demoPreview ? readDemoLaunches(newDemo(Date.now())) : []).find((launch) => launch.id === id) : undefined;
  const lookup = useData<Launch>(app.host.mode !== "demo" && (explicitLive || !app.demo) && id && launchId.safeParse(id).success ? `launches/${id}` : null, app.revision, "refresh");
  return { launch: demoSale ?? lookup.data, error: lookup.error, loading: lookup.loading };
}

function Passport({ launch }: { launch: Launch }) {
  return <section className="panel stack passport"><div className="row between"><div className="row"><Fingerprint size={20} className="accent" /><h2>Launch Passport</h2></div><span className="muted small">{launch.network === "demo" ? "Sample claims" : "Chain evidence"}</span></div>
    {launch.claims.map((claim) => <details className="claim" key={claim.label}><summary><span><strong>{claim.label}</strong><small>{claim.value}</small></span><Status value={claim.status} /></summary><div className="claim-detail"><p>{claim.detail}</p>{claim.txHash && <Explorer tx={claim.txHash} network={launch.network} />}</div></details>)}
  </section>;
}

function LaunchPage({ id, view, query, onConnect }: { id: string; view: string; query: Record<string, string>; onConnect: () => void }) {
  const app = useApp();
  const { launch, error, loading } = useLaunch(id);
  if (query.network && (launch ? query.network !== launch.network : !id.startsWith(query.network + "-"))) {
    return <><Back /><Empty title="Network mismatch" description="The checkout link belongs to a different network." /></>;
  }
  if (!launch) return <><Back /><Empty title={loading ? "Reading launch" : "Launch unavailable"} description={error || "Check the launch ID and selected site."}>{id.startsWith("demo-") && <DemoEntry label="Open demo" />}</Empty></>;
  return <><Back /><Heading title={view === "passport" ? `${launch.name} Passport` : launch.name} subtitle={launch.description}><Status value={launch.status} /></Heading>
    <div className="detail-grid"><div className="stack"><section className="panel launch-overview stack"><div className="row between"><div className="row"><span className="token-icon violet">{launch.symbol.slice(0, 2)}</span><div><h2>{launch.symbol} sale</h2><span className="muted">Fixed price · Escrow protected</span></div></div><span className="row small muted"><Countdown closesAt={launch.closesAt} /></span></div>
      <Funding launch={launch} /><div className="data-grid"><div><small>Cap</small><strong>{formatAda(amountForLots(launch.capLots, launch.lotLovelace))}</strong></div><div><small>Fixed supply</small><strong>{formatUnits(launch.supply)}</strong></div><div><small>{launch.network === "demo" ? "Close (UTC)" : "Close"}</small><strong>{launch.network === "demo" ? new Date(launch.closesAt).toLocaleString("en-US", { timeZone: "UTC" }) : new Date(launch.closesAt).toLocaleString()}</strong></div></div>
      {launch.stateTx && <div className="row between muted small wrap"><span>Indexed {new Date(launch.observedAt).toLocaleTimeString()}</span><Link className="text-link" href={`/assets/${launch.policyId}${launch.assetNameHex}`}>Asset identity <ArrowRight size={14} /></Link><Explorer tx={launch.stateTx} network={launch.network} /></div>}
    </section><Passport launch={launch} /></div>
    <aside className="stack"><Contribution launch={launch} amount={query.lots} campaign={query.campaign} onConnect={onConnect} />
      {launch.network !== "demo" && launch.status === "awaiting-close" && Date.now() >= launch.closesAt && <section className="panel stack"><h3>Resolve sale outcome</h3><p>Any wallet can record the outcome after the deadline.</p><TransactionAction label="Finalize sale" request={{ action: "finalize", saleId: launch.id }} onConnect={onConnect} variant="secondary" /></section>}
      {view !== "passport" && <Link href={`/passport/${launch.id}`} className="button secondary full"><BookOpen size={16} /> Open Passport <ArrowRight size={16} /></Link>}
    </aside></div>
  </>;
}

function Embed({ id, query }: { id?: string; query: Record<string, string> }) {
  const { launch, loading, error } = useLaunch(id, query.network === "demo" && query.demo === "1", Boolean(query.network && query.network !== "demo"));
  const [lots, setLots] = useState(/^\d{1,8}$/.test(query.lots ?? "") ? query.lots : "1");
  if (query.network && id && !id.startsWith(query.network + "-")) return <div className="embed-shell"><Empty title="Network mismatch" description="Update the widget configuration to the launch's network." /></div>;
  if (!launch) return <div className="embed-shell"><Empty title={loading ? "Loading sale" : "Launch unavailable"} description={error || "Check the configured launch ID and network."} /></div>;
  if (query.network && query.network !== launch.network) return <div className="embed-shell"><Empty title="Network mismatch" description="Update the widget configuration to the launch's network." /></div>;
  let quote;
  try { quote = quoteLaunch(launch, lots, Date.now()); } catch { /* Invalid amounts and closed sales have no quote. */ }
  const params = new URLSearchParams({ lots, network: launch.network });
  if (query.campaign && /^[a-z0-9-]{2,48}$/.test(query.campaign)) params.set("campaign", query.campaign);
  if (launch.network === "demo") params.set("demo", "1");
  const theme = query.theme === "light" ? "embed-light" : query.theme === "auto" ? "embed-auto" : "";
  const checkout = "/buy/" + launch.id + "?" + params.toString();
  return <main className={`embed-shell ${theme}`}><section className="panel checkout stack"><div className="row between"><span className="row"><ShieldCheck className="accent" size={18} />{launch.network === "demo" ? "Demo preview" : launch.network === "yaci" ? "Local Yaci" : "Cardano Preprod"}</span><Status value={launch.status} /></div><h1>{launch.name}</h1><Funding launch={launch} /><label htmlFor="embed-lots">Whole lots</label><input id="embed-lots" inputMode="numeric" value={lots} onChange={(event) => setLots(event.target.value)} /><div className="row between"><span>Contribution</span><strong>{quote ? formatAda(quote.principal) : "Unavailable"}</strong></div><div className="row between"><span>Conditional allocation</span><strong>{quote ? `${formatUnits(quote.allocation)} ${launch.symbol}` : "—"}</strong></div>{quote && <><a className="button primary full" href={checkout} target="_blank" rel="noopener noreferrer">Review on NEXUM <ExternalLink size={16} /></a><a className="text-link" href={checkout} target="_top" rel="noopener noreferrer">Open checkout in this tab</a></>}<a href={`/passport/${launch.id}${launch.network === "demo" ? "?demo=1" : ""}`} target="_blank" rel="noopener noreferrer" className="text-link">Launch Passport <ExternalLink size={14} /></a></section></main>;
}
