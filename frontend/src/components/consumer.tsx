"use client";
import { TradingChart } from "./trading-chart";
import { SwapRewards } from "./swap-rewards";

import { TokenLogo, LaunchLogo } from "./token-logo";
import Link from "next/link";
import { Activity, ArrowRight, Bookmark, ChartNoAxesCombined, ExternalLink, ShieldCheck, Wallet } from "lucide-react";
import { useEffect, useState } from "react";

import { demoResolve, readDemoLaunches } from "@/lib/demo";
import { amountForLots, formatAda, formatUnits, hash, launchId, paymentAddress, shortId, type BeneficiaryVesting, type Position, type TransactionObservation } from "@/lib/domain";
import { api, useApp, useData } from "./state";
import { Back, DemoEntry, Empty, ErrorNotice, Explorer, Heading, Status } from "./ui";
import { useMainnetBalance } from "./account";
import type { MainnetPool } from "@/lib/server/mainnet-markets";
import { MainnetBoard, MainnetChart, useFeed, usd as poolPrice } from "./mainnet-markets";
import { unitPattern } from "@/lib/swap";
import { RecentOrders } from "./exchange-order";
import { SwapPanel } from "./swap";
import { SwapReceipt } from "./swap-receipt";
import { useTokenDecimals, useTokenPrecisions } from "./token-decimals";
import { formatToken } from "@/lib/token-units";
import { LaunchServiceNotice, TransactionAction } from "./checkout";

type Market = { name: string; symbol: string; source: string; url: string; observedAt: string; price: number; change: number; volume: number; marketCap: number };
const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 3 });
const compactUsd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", notation: "compact" });

export function MarketCard() {
  const market = useData<{ asset: Market | null }>("market");
  const coin = market.data?.asset;
  return <section className="panel market-card stack"><div className="row between"><div className="row"><span className="signal-icon violet"><Activity size={18} /></span><div><h2>Mainnet reference market</h2><small className="muted">Read-only pricing feed</small></div></div>{coin && <a href={coin.url} rel="noreferrer" target="_blank" className="source">{coin.source} <ExternalLink size={13} /></a>}</div>
    {coin ? <div className="table-scroll"><table><thead><tr><th>Asset</th><th>Price</th><th>24h change</th><th>24h volume</th><th>Market cap</th><th>As of</th></tr></thead><tbody><tr><td><Link className="table-name" href="/assets/ada"><TokenLogo asset="lovelace" size={25}/>Cardano</Link></td><td>{usd.format(coin.price)}</td><td className={coin.change < 0 ? "negative" : "positive"}>{Number.isFinite(coin.change) ? `${coin.change > 0 ? "+" : ""}${coin.change.toFixed(2)}%` : "—"}</td><td>{Number.isFinite(coin.volume) ? compactUsd.format(coin.volume) : "—"}</td><td>{Number.isFinite(coin.marketCap) ? compactUsd.format(coin.marketCap) : "—"}</td><td>{new Date(coin.observedAt).toLocaleString()}</td></tr></tbody></table></div>
      : <p>{market.loading ? "Checking the Cardano reference feed…" : "The pricing source is currently unavailable."}</p>}
  </section>;
}

export function Trade({ onConnect, asset, orderId }: { onConnect: () => void; asset?: string; orderId?:string }) {
  const app = useApp();
  const open = app.launches.filter((launch) => launch.status === "open");
  const [selected, setSelected] = useState("");
  const [lots, setLots] = useState("1");
  const [pro, setPro] = useState(false);
  const sale = open.find((launch) => launch.id === selected) ?? open[0];
  const valid = /^[1-9]\d{0,11}$/.test(lots) && (!sale || BigInt(lots) <= BigInt(sale.capLots) - BigInt(sale.raisedLots));
  const live = !app.demo && app.host.mode !== "demo" && !app.host.readOnly && app.network === "preprod";
  return <><Heading title="Trade" subtitle={app.demo ? "Practice swaps and contributions with virtual assets." : live ? "Swap on Cardano Preprod or review a protected contribution." : "Compare Cardano reference prices or review a protected contribution."} />
    {(live || app.demo) && <SwapPanel key={String(!!app.demo)+asset+orderId} initialAsset={asset} orderId={orderId} onConnect={onConnect} />}
    <div className="detail-grid"><div className="stack"><div className="panel stack"><div className="row"><ChartNoAxesCombined size={19} className="accent" /><h2>{app.demo?"Simulated contributions":"Protected launches"}</h2></div><p>{app.demo?"Review a fixed-price sale with virtual ADA.":"A launch uses the founder’s fixed sale price. Review the sale terms separately from the pool quote above."}</p></div></div>
      <div className="panel checkout stack"><div className="row between"><h2>Fixed-price contribution</h2><div className="segmented"><button aria-pressed={!pro} onClick={() => setPro(false)}>Simple</button><button aria-pressed={pro} onClick={() => setPro(true)}>Pro</button></div></div>
        {sale ? <><div className="field"><label htmlFor="trade-sale">Launch</label><select id="trade-sale" value={sale.id} onChange={(event) => setSelected(event.target.value)}>{open.map((launch) => <option key={launch.id} value={launch.id}>{launch.name} · {launch.symbol}</option>)}</select></div><div className="field"><label htmlFor="trade-lots">Lots</label><input id="trade-lots" inputMode="numeric" value={lots} onChange={(event) => setLots(event.target.value)} /></div>
          <div className="row between"><span>Principal</span><strong>{valid ? formatAda(amountForLots(lots, sale.lotLovelace)) : "—"}</strong></div><div className="row between"><span>Conditional output</span><strong>{valid ? `${formatUnits(amountForLots(lots, sale.lotTokens))} ${sale.symbol}` : "—"}</strong></div>
          {valid && <div className="row between total"><span>Locked with deposit</span><strong>{formatAda(BigInt(lots)*BigInt(sale.lotLovelace)+BigInt(sale.positionDeposit))}</strong></div>}
          {pro && <div className="soft-panel stack"><div className="row between"><span>Route</span><strong>{app.demo?"Simulation":"Authenticated sale state"}</strong></div><div className="row between"><span>Refundable deposit</span><strong>{formatAda(sale.positionDeposit)}</strong></div><div className="row between"><span>Network fee</span><strong>Shown at review</strong></div></div>}
          {valid ? <Link className="button primary full" href={`/buy/${sale.id}?lots=${lots}`}>Review contribution <ArrowRight size={16} /></Link> : <ErrorNotice message="Enter a whole number of lots within the remaining capacity." />}
        </> : <><p>Open sales appear as a protected contribution route.</p><Link href="/launches" className="button secondary">Browse launches</Link></>}
      </div>
    </div>
  </>;
}

type WalletData = { assets: Record<string, string> | null; positions: Position[]; vesting: BeneficiaryVesting[];
  activity: { hash: string; action: string; status: string }[]; observedAt: number | null; network: string; availability: string };

export function Portfolio({ tracker, onConnect }: { tracker: boolean; onConnect: () => void }) {
  const app = useApp();
  const [input, setInput] = useState("");
  const [tracked, setTracked] = useState("");
  const [error, setError] = useState("");
  const address = tracker ? tracked : app.wallet?.address;
  const result = useData<WalletData>(address && app.launchesEnabled ? `wallet/${address}` : null, app.revision, "refresh-and-error");
  const liveBalance=useMainnetBalance(address);
  const launchOffline = !app.demo && !app.host.mainnet && !app.launchesEnabled;
  const assets = app.host.mainnet?liveBalance.assets:app.demo ? { lovelace: app.demo.balance, ...app.demo.tokens } : result.data?.assets;
  const positions = app.demo?.positions ?? result.data?.positions ?? [];
  const [group,setGroup] = useState("All");
  const [term,setTerm] = useState("");
  const [limit,setLimit] = useState(10);
  function bucket(p: Position) {
    return ["refundable","claimable"].includes(p.status) ? "Action needed" : ["claimed","refunded"].includes(p.status) ? "History" : "Pending";
  }
  const groups=["Action needed","Pending","History"];
  const visible=positions.filter(p=>(group==="All"||bucket(p)===group) &&
    [p.receipt,p.launchId,app.launches.find(s=>s.id===p.launchId)?.name].some(x=>x?.toLowerCase().includes(term.toLowerCase().trim())))
    .sort((a,b)=>groups.indexOf(bucket(a))-groups.indexOf(bucket(b)));
  const refresh = app.refresh;
  const pending = positions.some(({ status }) => status === "pending");
  useEffect(() => {
    if (!address || !pending) return;
    const timer = window.setInterval(refresh, 8000);
    return () => window.clearInterval(timer);
  }, [address, pending, refresh]);
  const entries = Object.entries(assets ?? {}).filter(([, value]) => BigInt(value) !== 0n);
  const { decimals, loading: readingDecimals } = useTokenPrecisions(entries.map(([unit]) => unit), app.demo ? "demo" : app.network);
  return <><Heading title={tracker ? "Address tracker" : "Portfolio"} subtitle={tracker ? "Read balances for one public payment address." : "See balances, escrow positions, completed claims, and refunds."}>
    <div className="row wrap">{address && !app.demo && <button className="button secondary" disabled={result.loading} onClick={refresh}>Refresh portfolio</button>}{app.launchesEnabled && <Link href={tracker ? "/portfolio" : "/portfolio/tracker"} className="button secondary">{tracker ? "My portfolio" : "Track address"}</Link>}{!app.host.mainnet && <><Link href="/positions" className="button secondary">Find receipt</Link><Link href="/portfolio/earn" className="button secondary">Earn <ArrowRight size={15} /></Link></>}</div></Heading>
    {tracker && app.launchesEnabled && <form className="panel tracker-form row" onSubmit={(event) => { event.preventDefault(); const parsed = paymentAddress.safeParse(input.trim()); if (!parsed.success) setError("Enter a testnet payment address"); else { setError(""); setTracked(parsed.data); } }}><input aria-label="Testnet payment address" value={input} onChange={(event) => setInput(event.target.value)} placeholder="addr_test1…" required /><button className="button primary">Look up</button></form>}
    <ErrorNotice message={error || result.error || liveBalance.error || ""} />
    {(result.error || result.data?.availability === "unavailable") && <div className="notice" role="status">Some chain evidence is unavailable. Known positions are shown with their last observed state. <button className="button secondary" disabled={result.loading} onClick={refresh}>Refresh chain data</button></div>}
    {!tracker && <RecentOrders />}
    {launchOffline && <LaunchServiceNotice />}
    {launchOffline ? null : !tracker && !app.demo && !address ? <Empty title={app.host.readOnly ? "Connect a testnet wallet" : "Connect to see your positions"} description={app.host.readOnly ? "Connect an extension to view its receive address. Balances need a Preprod provider." : app.host.mainnet?"Connect a Mainnet wallet to view your ADA and tokens.":"Balances are read from your selected test network."}><button className="button primary" onClick={onConnect}><Wallet size={16} /> Connect wallet</button><DemoEntry /></Empty> : <>
      <div className="three-grid portfolio-stats"><section className="panel stack"><small className="muted">{app.demo ? "Virtual ADA" : "ADA balance"}</small><strong>{assets ? formatAda(assets.lovelace ?? "0") : "—"}</strong></section><section className="panel stack"><small className="muted">Positions</small><strong>{result.loading || (result.error && !result.data) ? "—" : positions.length}</strong></section><section className="panel stack"><small className="muted">Distinct tokens</small><strong>{!assets ? "—" : Math.max(0, entries.filter(([unit]) => unit !== "lovelace").length)}</strong></section></div>
      <section className="section panel stack"><div className="row between wrap"><h2>Positions</h2>{address && <code>{shortId(address)}</code>}</div>
      {positions.length>0 && <div className="directory-tools"><div className="choices">{["All",...groups].map(x=><button key={x} aria-pressed={group===x} onClick={()=>{setGroup(x);setLimit(10)}}>{x}</button>)}</div><input aria-label="Filter positions" placeholder="Launch or receipt" value={term} onChange={e=>setTerm(e.target.value)}/></div>}
      {visible.length ? visible.slice(0,limit).map((position) => {
        const launch = app.launches.find((item) => item.id === position.launchId);
        const demoOpen = Boolean(app.demo && ["locked","claimable","refundable"].includes(position.status));
        function simulate(outcome: "claimed" | "refunded") {
          if (!app.demo) return;
          try { app.setDemo(demoResolve(app.demo, position.receipt, outcome)); }
          catch (cause) { setError(cause instanceof Error ? cause.message : "Simulation unavailable"); }
        }
        return <article className="position row between wrap" key={position.launchId + ":" + position.receipt}><div className="stack tight"><Link className="text-link" href={`/launches/${position.launchId}`}>{launch && <LaunchLogo launch={launch} size={24}/>}{launch?.name ?? shortId(position.launchId)}</Link><span className="muted small">{formatAda(position.principal)} principal · {position.lots} lots{launch && " · "+formatAda(launch.positionDeposit)+" deposit"}</span>{position.txHash && <Explorer tx={position.txHash} network={app.network} />}{!app.demo && <Link className="text-link small" href={"/positions/" + position.receipt + "?sale=" + position.launchId + (position.contributionHash ? "&tx=" + position.contributionHash : "")}>Receipt {shortId(position.receipt, 7)}</Link>}</div><div className="stack tight"><Status value={position.status} />{position.observation === "unavailable" && <small>Last known{position.observedAt ? " · " + new Date(position.observedAt).toLocaleTimeString() : ""}</small>}</div>
          {demoOpen && <div className="row wrap">
            {position.status !== "refundable" && <button className="button secondary" onClick={() => simulate("claimed")}>Simulate successful claim</button>}
            {position.status !== "claimable" && <button className="button secondary" onClick={() => simulate("refunded")}>Simulate failed-sale refund</button>}
            {position.status === "locked" && <small>The outcome applies to all receipts for this simulated sale.</small>}
          </div>}
          {!tracker && !app.demo && position.observation === "verified" && ["claimable", "refundable"].includes(position.status) && <TransactionAction label={position.status === "claimable" ? "Claim tokens" : "Request refund"} request={{ action: position.status === "claimable" ? "settle" : "refund", saleId: position.launchId, receipt: position.receipt }} onConnect={onConnect} />}</article>;
      }) : <p>{positions.length ? "No matching positions." : result.error ? "Positions unavailable. Refresh chain data above." : result.loading ? "Reading balance and positions…" : result.data?.availability === "unavailable" ? "No local positions are known while chain data is unavailable." : "No recorded contribution positions for this address."}</p>}{visible.length>limit && <button className="button secondary" onClick={()=>setLimit(limit+10)}>Show more positions</button>}</section>
      {!app.demo && !tracker && <section className="section panel stack"><h2>Beneficiary vesting</h2>{result.data?.vesting.length ? result.data.vesting.map((vesting) => <VestingPosition key={vesting.originalHash + "#" + vesting.originalIndex} vesting={vesting} onConnect={onConnect} />) :
        <p>{result.loading ? "Checking registered vesting locks…" : "No recorded vesting locks for this payment address."}</p>}</section>}
      {!app.demo && Boolean(result.data?.activity.length) && <section className="section panel stack"><h2>Transaction activity</h2>{result.data?.activity.slice(0, 15).map((entry) => <Link className="search-result" key={entry.hash} href={`/transactions/${entry.hash}`}><span className="row"><code>{shortId(entry.hash, 7)}</code><span>{entry.action.replaceAll("-", " ")}</span></span><Status value={entry.status} /></Link>)}</section>}
      <section className="section panel stack"><h2>Assets</h2>{entries.length ? <div className="table-scroll"><table><thead><tr><th>Asset unit</th><th>Balance</th></tr></thead><tbody>{entries.map(([unit, value]) => <tr key={unit}><td><span className="row"><TokenLogo asset={unit} size={26}/>{unit === "lovelace" ? (app.demo ? "ADA" : <Link className="text-link" href="/assets/ada">ADA</Link>) : app.demo ? unit : <Link className="text-link" title={unit} href={(app.host.mainnet ? "/trade?asset=" : "/assets/") + unit}>{shortId(unit)}</Link>}</span></td><td>{unit === "lovelace" ? formatAda(value) : readingDecimals ? "…" : formatToken(value, decimals[unit]) + (decimals[unit] === null ? " raw units" : "")}</td></tr>)}</tbody></table></div> : <p>No assets are available for this address.</p>}</section>
    </>}
  </>;
}

function VestingPosition({ vesting, onConnect }: { vesting: BeneficiaryVesting; onConnect: () => void }) {
  const app = useApp();
  return <article className="soft-panel stack">
    <div className="row between wrap"><Link className="text-link" href={"/launches/" + vesting.launchId}>{vesting.policyId && <TokenLogo asset={vesting.policyId+(vesting.assetNameHex??"")} size={26}/>}{vesting.name}</Link><Status value={vesting.status} /></div>
    <div className="data-grid"><div><small>Original units</small><strong>{formatUnits(vesting.allocation)}</strong></div><div><small>Remaining</small><strong>{vesting.remaining === null ? "Unavailable" : formatUnits(vesting.remaining)}</strong></div><div><small>Claimable now</small><strong>{vesting.claimable === null ? "Unavailable" : formatUnits(vesting.claimable)}</strong></div></div>
    {vesting.remaining!==null && <div className="stack tight"><small>Released or recovered · {formatUnits(BigInt(vesting.allocation)-BigInt(vesting.remaining))} units</small><div className="progress"><span style={{width:Number((BigInt(vesting.allocation)-BigInt(vesting.remaining))*100n/BigInt(vesting.allocation))+"%"}}/></div></div>}
    <p>Starts {new Date(vesting.startsAt).toLocaleString()} · Fully vested {new Date(vesting.endsAt).toLocaleString()} · Locker recovery {new Date(vesting.recoveryAt).toLocaleString()}</p>
    <small>Beneficiary <code className="break">{vesting.beneficiary}</code></small>
    {vesting.policyId && <small>Policy and asset <code className="break">{vesting.policyId}.{vesting.assetNameHex}</code></small>}
    <span className="row wrap small">Initial lock <Explorer tx={vesting.originalHash} network={app.network} /> #{vesting.originalIndex}</span>
    {vesting.resolutionHash && <span className="row wrap small">Resolution <Explorer tx={vesting.resolutionHash} network={app.network} /></span>}
    {vesting.currentRef && BigInt(vesting.claimable ?? "0") > 0n && <TransactionAction label="Claim vested units" onConnect={onConnect} request={{ action: "vesting-claim", saleId: vesting.launchId, vestingRef: vesting.currentRef }} />}
  </article>;
}

export function FindPosition({ id, sale, tx, onConnect }: { id?: string; sale?: string; tx?: string; onConnect: () => void }) {
  const app = useApp();
  const [tracking,setTracking]=useState("");
  useEffect(()=>{if(!app.demo)setTracking(localStorage.getItem("nexum.lastTx")||"")},[app.demo]);
  const [receipt, setReceipt] = useState(id ?? "");
  const [launch, setLaunch] = useState(sale ?? "");
  const [creation, setCreation] = useState(tx ?? "");
  const [lookup, setLookup] = useState(id && sale ? { receipt: id, sale, creation: tx ?? "" } : null);
  const [error, setError] = useState("");
  const result = useData<Position>(app.launchesEnabled && lookup ? `positions/${encodeURIComponent(lookup.receipt)}?sale=${encodeURIComponent(lookup.sale)}${lookup.creation ? "&tx=" + encodeURIComponent(lookup.creation) : ""}` : null, app.revision);
  const position = result.data;
  if(app.demo) return <><Back href="/portfolio" label="Portfolio" /><Heading title="Demo receipts" subtitle="Simulation records are stored in this browser."/><section className="panel stack">{app.demo.positions.length?app.demo.positions.map(p=><div key={p.receipt} className="position row between wrap"><code className="break">{p.receipt}</code><Status value={p.status}/></div>):<Link href="/launches" className="text-link">Explore sample launches →</Link>}</section></>;
  if (!app.launchesEnabled) return <><Back href="/portfolio" label="Portfolio" /><Heading title="Find a contribution receipt" /><LaunchServiceNotice /></>;
  return <><Back href="/portfolio" label="Portfolio" /><Heading title="Find a contribution receipt" subtitle="Read and resolve an on-chain position without needing the original project link or account history." />
    <div className="panel stack"><h2>Track by transaction</h2><label className="field">Transaction hash<input value={tracking} onChange={e=>setTracking(e.target.value.trim())} placeholder="64-character transaction hash"/></label>
    {hash.safeParse(tracking).success ? <Link className="button secondary" href={"/transactions/"+tracking}>Track transaction →</Link>:tracking && <p role="alert">Enter the full transaction hash.</p>}</div>
    <form className="section panel stack" onSubmit={(event) => {
      event.preventDefault();
      if (!hash.safeParse(receipt.trim()).success || !launchId.safeParse(launch.trim()).success) { setError("Enter the exact launch ID and receipt token name"); return; }
      if (creation.trim() && !hash.safeParse(creation.trim()).success) { setError("Use the exact contribution transaction hash"); return; }
      setError(""); setLookup({ receipt: receipt.trim(), sale: launch.trim(), creation: creation.trim() });
    }}><h2>Find by receipt</h2><label className="field">Launch ID<input value={launch} onChange={(event) => setLaunch(event.target.value)} required /></label><label className="field">Receipt token name<input value={receipt} onChange={(event) => setReceipt(event.target.value)} required /></label><label className="field">Original contribution transaction hash (optional)<input value={creation} onChange={(event) => setCreation(event.target.value)} /></label><button className="button primary" disabled={Boolean(app.demo)}>Find receipt</button>{app.demo && <p>Exit demo mode to look up a live receipt.</p>}<ErrorNotice message={error || result.error} /></form>
    {position && <section className="section panel stack"><div className="row between"><h2>Receipt evidence</h2><Status value={position.status} /></div><div className="row between"><span>Principal</span><strong>{formatAda(position.principal)}</strong></div><code className="break">{position.buyer}</code>
      {position.txHash && <Explorer tx={position.txHash} network={app.network} />}
      {position.observation === "unavailable" && <p>Current chain evidence is unavailable. The last known status is shown.</p>}
      <p>When a sale has resolved, the transaction pays the address already bound to the receipt.</p>{position.observation === "verified" && ["claimable", "refundable"].includes(position.status) && <TransactionAction label={position.status === "claimable" ? "Review token claim" : "Review refund"} request={{ action: position.status === "claimable" ? "settle" : "refund", receipt: position.receipt, saleId: position.launchId }} onConnect={onConnect} />}</section>}
  </>;
}

export function Rewards({ onConnect }: { onConnect: () => void }) {
  const app = useApp();
  const result = useData<{ credits: { hash: string; campaign: string; points: number; principal: string; status: string }[] }>(app.wallet && app.launchesEnabled ? `rewards/${app.wallet.address}` : null, app.revision);
  const credits = app.demo ? app.demo.positions.flatMap(item => item.campaign ? [{
    hash: item.receipt, campaign: item.campaign, points: item.points ?? 0, principal: item.principal,
    status: ["refunded","refundable"].includes(item.status) ? "failed sale" : "simulated",
  }] : []) : result.data?.credits ?? [];
  return <><Heading title="Rewards" subtitle="Track your NEXUM and Alpha Points." />
    <section className="panel widget-callout"><div><h2>Booster campaigns</h2><p>Track verified purchases and claim funded project rewards.</p></div><Link className="button secondary" href="/boosters">Open Booster →</Link></section>
    <SwapRewards onConnect={onConnect}/><ErrorNotice message={result.error} />
    {!app.host.mainnet && <section className="section panel stack"><h2>Project campaign receipts</h2><p>Founders define credits for individual launches. Open an active campaign link and contribute during its eligibility window. A confirmed receipt earns project points separately from both balances. Failed sales earn zero points.</p>{!app.demo && !app.launchesEnabled ? <LaunchServiceNotice /> : credits.length ? <div className="table-scroll"><table><thead><tr><th>Campaign</th><th>Principal</th><th>Points</th><th>Status</th><th>Confirmation</th></tr></thead><tbody>{credits.map((item) => <tr key={`${item.hash}-${item.campaign}`}><td>{item.campaign}</td><td>{formatAda(item.principal)}</td><td>{item.points}</td><td><Status value={item.status} /></td><td>{app.demo ? "Virtual receipt" : <Explorer tx={item.hash} network={app.network} />}</td></tr>)}</tbody></table></div> : <p>{app.demo ? "Use a simulated campaign link to practice earning virtual project points." : !app.wallet ? "Connect to check eligible receipts." : result.loading ? "Checking receipts…" : result.error ? "Activity unavailable." : "No confirmed campaign contributions for the connected wallet."}</p>}
      {!app.wallet && app.launchesEnabled && <button className="button secondary" onClick={onConnect}><Wallet size={16} /> Connect wallet</button>}</section>}
  </>;
}

export function Earn() {
  const app = useApp();
  const { data, loading } = useData<{ pools: { project: string; pool: string; symbol: string; apy: number; tvlUsd: number; source: string }[] }>(app.demo ? null : "market/earn");
  return <><Back href="/portfolio" label="Portfolio" /><Heading title="Earn opportunities" subtitle="Read-only Cardano mainnet rates. Rates vary and deposits involve protocol risk." /><div className="panel stack"><div className="row between"><h2>Cardano pools</h2><a className="source" href="https://defillama.com/yields?chain=Cardano" target="_blank" rel="noreferrer">DefiLlama <ExternalLink size={13} /></a></div>{data?.pools.length ? <div className="table-scroll"><table><thead><tr><th>Pool</th><th>Protocol</th><th>Reported APY</th><th>TVL</th></tr></thead><tbody>{data.pools.map((pool) => <tr key={pool.pool}><td>{pool.symbol}</td><td>{pool.project}</td><td>{pool.apy.toFixed(2)}%</td><td>{compactUsd.format(pool.tvlUsd)}</td></tr>)}</tbody></table></div> : <p>{app.demo ? "Live rates are hidden in demo mode." : loading ? "Loading published pool rates…" : "No pool rates are available from the current source."}</p>}</div></>;
}

export function Asset({ id }: { id: string }) {
  const app = useApp();
  const [watched, setWatched] = useState(false);
  const result = useData<{ unit: string; quantity: string; source: string; observedAt: number }>(id === "ada" || app.demo ? null : `assets/${encodeURIComponent(id)}`);
  const {decimals,loading}=useTokenDecimals(result.data?.unit,app.network);
  useEffect(() => { setWatched((localStorage.getItem("nexum.watchlist") ?? "").split(",").includes(id)); }, [id]);
  function toggle() {
    const previous = (localStorage.getItem("nexum.watchlist") ?? "").split(",").filter(Boolean);
    localStorage.setItem("nexum.watchlist", (watched ? previous.filter((item) => item !== id) : [...previous, id]).join(","));
    setWatched(!watched);
  }
  return <><Back href="/" label="Explore" /><Heading title={id === "ada" ? "Cardano · ADA" : "Asset detail"} subtitle={id === "ada" ? "Mainnet reference market" : shortId(id)}>{!app.demo && <button className="button secondary" aria-pressed={watched} onClick={toggle}><Bookmark size={16} />{watched ? "Watching" : "Watch asset"}</button>}</Heading>
    {id === "ada" && !app.demo ? <div className="stack"><MarketCard /><PriceHistory /></div> : result.data ? <div className="panel stack"><h2 className="row"><TokenLogo asset={id}/>Indexed asset</h2><code className="break">{result.data.unit}</code>{app.network === "preprod" && !app.demo && !app.host.readOnly && <Link className="text-link" href={"/trade?asset=" + result.data.unit}>Check Minswap liquidity <ArrowRight size={16}/></Link>}<div className="row between"><span>Indexed quantity</span><strong>{loading?"…":formatToken(result.data.quantity,decimals)+(decimals===null?" raw units":"")}</strong></div><small>{result.data.source} · {new Date(result.data.observedAt).toLocaleString()}</small></div> : <Empty title="Source unavailable" description={result.error || "Asset data is unavailable in this context."} />}
  </>;
}

type Candle = { time: number; open: number; high: number; low: number; close: number };

function PriceHistory() {
  const [range, setRange] = useState<"48h" | "30d">("48h");
  const { data, loading } = useData<{ candles: Candle[]; source: string }>(`market/candles?range=${range}`);
  const candles = data?.candles;
  const movingAverage = candles && candles.length >= 20 ? candles.slice(-20).reduce((sum, candle) => sum + candle.close, 0) / 20 : null;
  return <section className="panel stack" aria-label="ADA price history"><div className="row between wrap"><div><h2>ADA/USD price history</h2><small>Completed candles · Kraken market data</small></div><div className="segmented"><button aria-pressed={range === "48h"} onClick={() => setRange("48h")}>48 hours</button><button aria-pressed={range === "30d"} onClick={() => setRange("30d")}>30 days</button></div></div>
    {candles?.length ? <><TradingChart data={candles} label="ADA/USD price candles"/>{movingAverage !== null && <small>20-period close average · {usd.format(movingAverage)}</small>}<details><summary>Accessible candle table</summary><div className="table-scroll"><table><thead><tr><th>UTC open</th><th>Open</th><th>High</th><th>Low</th><th>Close</th></tr></thead><tbody>{candles.map((candle) => <tr key={candle.time}><td>{new Date(candle.time).toISOString().slice(0, 16).replace("T", " ")}</td><td>{usd.format(candle.open)}</td><td>{usd.format(candle.high)}</td><td>{usd.format(candle.low)}</td><td>{usd.format(candle.close)}</td></tr>)}</tbody></table></div></details></> : <p>{loading ? "Reading current candle history…" : "No completed candles are available from this source."}</p>}
  </section>;
}

export function TrackTransaction({ id }: { id: string }) {
  const app = useApp();
  const [revision, setRevision] = useState(0);
  const [retryError, setRetryError] = useState("");
  const [busy, setBusy] = useState(false);
  const exists = !app.demo && hash.safeParse(id).success;
  const { data, error, loading } = useData<TransactionObservation>(exists && app.launchesEnabled ? `transactions/${id}` : null, revision,"refresh-and-error");
  useEffect(() => {
    if (!app.launchesEnabled || !exists) return;
    const timer = setInterval(() => setRevision((value) => value + 1), 8000);
    return () => clearInterval(timer);
  }, [app.launchesEnabled, exists]);
  async function retry() {
    setBusy(true); setRetryError("");
    try { await api("transactions/retry", { hash: id }); setRevision((value) => value + 1); }
    catch (cause) { setRetryError(cause instanceof Error ? cause.message : "The provider could not retry."); }
    finally { setBusy(false); }
  }
  return <><Back href="/portfolio" label="Portfolio" /><Heading title="Transaction status" subtitle={shortId(id)} /><ErrorNotice message={error || retryError} /><section className="panel stack">
    <div className="row wrap"><ShieldCheck className="accent" size={19} /><h2>Chain verification</h2>{data && <Status value={data.swap && data.status === "confirmed" ? "Order confirmed" : data.status} />}</div>
    {exists && !app.launchesEnabled ? <LaunchServiceNotice /> : <p>{!exists ? "Choose a valid Live transaction hash." : data?.status === "confirmed" ? "NEXUM observed the matching transaction outputs." : data?.status === "expired" || data?.status === "rejected" ? "The original operation ended. Return to the sale for a fresh review." : loading ? "Checking the selected network…" : "Waiting for indexed transaction evidence."}</p>}
    {data?.swap && <SwapReceipt data={data} />}
    {data?.observation && <p className="small muted">Provider observation {data.observation}{data.observedAt ? " · " + new Date(data.observedAt).toLocaleString() : ""}</p>}
    {exists && <><code className="break">{id}</code><Explorer tx={id} network={app.network} /></>}
    {app.launchesEnabled && data?.canRetry && data.observation !== "unavailable" && <button className="button secondary" disabled={busy} onClick={retry}>Retry original signed transaction</button>}
    {data?.saleId && <Link className="text-link" href={`/launches/${data.saleId}`}>Open sale <ArrowRight size={16} /></Link>}
    {data?.saleId && data.receipt && <Link className="text-link" href={"/positions/" + data.receipt + "?sale=" + data.saleId}>Find receipt <ArrowRight size={16} /></Link>}
  </section></>;
}

export function MainnetTrade({poolId,asset,orderId,onConnect}:{poolId?:string;asset?:string;orderId?:string;onConnect:()=>void}){
  const [revision,refresh]=useState(0);
  const markets=useFeed<MainnetPool[]>("/market-feed",revision);
  const explicit=asset && unitPattern.test(asset)?asset:undefined;
  const pool=poolId?markets?.data?.find(p=>p.id===poolId):explicit?markets?.data?.find(p=>p.swapAsset===explicit):markets?.data?.find(p=>p.swapAsset);
  const unit=poolId?pool?.swapAsset:explicit??pool?.swapAsset;
  return <><Heading title="Trade" subtitle="Review liquidity, compare prices and swap on Cardano Mainnet."/>
    {unit?<SwapPanel key={unit+orderId} initialAsset={unit} orderId={orderId} mainnetPool={pool} onConnect={onConnect}/>:<>
    {pool?<section className="panel stack"><h2>{pool.name}</h2><p>Price {poolPrice(pool.price)} · Direct swaps require a supported Minswap V2 ADA pool.</p><MainnetChart pool={pool}/></section>:
    <p role="status">{markets?.error??(!markets?"Loading Cardano pools…":"Choose a listed pool to view its market.")} {markets?.error&&<button onClick={()=>refresh(n=>n+1)}>Retry</button>}</p>}<MainnetBoard/></>}</>;
}
