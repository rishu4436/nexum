"use client";

import Link from "next/link";
import { Activity, ArrowRight, Bookmark, ChartNoAxesCombined, ExternalLink, Gift, ShieldCheck, Wallet } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { demoResolve, readDemoLaunches } from "@/lib/demo";
import { amountForLots, formatAda, formatUnits, hash, launchId, paymentAddress, shortId, type Position } from "@/lib/domain";
import { useApp, useData } from "./state";
import { Back, Empty, ErrorNotice, Explorer, Heading, Status } from "./ui";
import { TransactionAction } from "./checkout";

type Market = { name: string; symbol: string; source: string; url: string; observedAt: string; price: number; change: number; volume: number; marketCap: number };
const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 3 });
const compactUsd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", notation: "compact" });

export function MarketCard() {
  const market = useData<{ asset: Market | null }>("market");
  const coin = market.data?.asset;
  return <section className="panel market-card stack"><div className="row between"><div className="row"><span className="signal-icon violet"><Activity size={18} /></span><div><h2>Mainnet reference market</h2><small className="muted">Read-only pricing feed</small></div></div>{coin && <a href={coin.url} rel="noreferrer" target="_blank" className="source">{coin.source} <ExternalLink size={13} /></a>}</div>
    {coin ? <div className="table-scroll"><table><thead><tr><th>Asset</th><th>Price</th><th>24h change</th><th>24h volume</th><th>Market cap</th><th>As of</th></tr></thead><tbody><tr><td><Link className="table-name" href="/assets/ada"><span className="token-icon small-token violet">ADA</span>Cardano</Link></td><td>{usd.format(coin.price)}</td><td className={coin.change < 0 ? "negative" : "positive"}>{Number.isFinite(coin.change) ? `${coin.change > 0 ? "+" : ""}${coin.change.toFixed(2)}%` : "—"}</td><td>{Number.isFinite(coin.volume) ? compactUsd.format(coin.volume) : "—"}</td><td>{Number.isFinite(coin.marketCap) ? compactUsd.format(coin.marketCap) : "—"}</td><td>{new Date(coin.observedAt).toLocaleString()}</td></tr></tbody></table></div>
      : <p>{market.loading ? "Checking the Cardano reference feed…" : "The pricing source is currently unavailable."}</p>}
  </section>;
}

export function Trade() {
  const app = useApp();
  const open = app.launches.filter((launch) => launch.status === "open");
  const [selected, setSelected] = useState("");
  const [lots, setLots] = useState("1");
  const [pro, setPro] = useState(false);
  const sale = open.find((launch) => launch.id === selected) ?? open[0];
  const valid = /^[1-9]\d{0,11}$/.test(lots) && (!sale || BigInt(lots) <= BigInt(sale.capLots) - BigInt(sale.raisedLots));
  return <><Heading title="Trade" subtitle="Compare Cardano reference prices or review a protected contribution." />
    <div className="detail-grid"><div className="stack">{!app.demo && <MarketCard />}{pro && !app.demo && <PriceHistory />}<div className="panel stack"><div className="row"><ChartNoAxesCombined size={19} className="accent" /><h2>Market execution</h2></div><p>Mainnet prices are read-only. Verified testnet DEX routes and fills are currently unavailable.</p></div></div>
      <div className="panel checkout stack"><div className="row between"><h2>Fixed-price contribution</h2><div className="segmented"><button aria-pressed={!pro} onClick={() => setPro(false)}>Simple</button><button aria-pressed={pro} onClick={() => setPro(true)}>Pro</button></div></div>
        {sale ? <><div className="field"><label htmlFor="trade-sale">Launch</label><select id="trade-sale" value={sale.id} onChange={(event) => setSelected(event.target.value)}>{open.map((launch) => <option key={launch.id} value={launch.id}>{launch.name} · {launch.symbol}</option>)}</select></div><div className="field"><label htmlFor="trade-lots">Lots</label><input id="trade-lots" inputMode="numeric" value={lots} onChange={(event) => setLots(event.target.value)} /></div>
          <div className="row between"><span>Principal</span><strong>{valid ? formatAda(amountForLots(lots, sale.lotLovelace)) : "—"}</strong></div><div className="row between"><span>Conditional output</span><strong>{valid ? `${formatUnits(amountForLots(lots, sale.lotTokens))} ${sale.symbol}` : "—"}</strong></div>
          {pro && <div className="soft-panel stack"><div className="row between"><span>Route</span><strong>Authenticated sale state</strong></div><div className="row between"><span>Refundable deposit</span><strong>{formatAda(sale.positionDeposit)}</strong></div><div className="row between"><span>Network fee</span><strong>Shown at review</strong></div></div>}
          {valid ? <Link className="button primary full" href={`/buy/${sale.id}?lots=${lots}`}>Review contribution <ArrowRight size={16} /></Link> : <ErrorNotice message="Enter a whole number of lots within the remaining capacity." />}
        </> : <><p>Open sales appear as a protected contribution route.</p><Link href="/launches" className="button secondary">Browse launches</Link></>}
      </div>
    </div>
  </>;
}

type WalletData = { assets: Record<string, string>; positions: Position[]; activity: { hash: string; action: string; status: string }[]; observedAt: number; network: string };

export function Portfolio({ tracker, onConnect }: { tracker: boolean; onConnect: () => void }) {
  const app = useApp();
  const [input, setInput] = useState("");
  const [tracked, setTracked] = useState("");
  const [error, setError] = useState("");
  const address = tracker ? tracked : app.wallet?.address;
  const result = useData<WalletData>(address && !app.demo ? `wallet/${address}` : null, app.revision);
  const assets = app.demo ? { lovelace: app.demo.balance, ...app.demo.tokens } : result.data?.assets;
  const positions = app.demo?.positions ?? result.data?.positions ?? [];
  const entries = Object.entries(assets ?? {}).filter(([, value]) => BigInt(value) !== 0n);
  return <><Heading title={tracker ? "Address tracker" : "Portfolio"} subtitle={tracker ? "Read balances for one public payment address." : "See balances, escrow positions, completed claims, and refunds."}>
    <div className="row wrap"><Link href={tracker ? "/portfolio" : "/portfolio/tracker"} className="button secondary">{tracker ? "My portfolio" : "Track address"}</Link><Link href="/positions" className="button secondary">Find receipt</Link><Link href="/portfolio/earn" className="button secondary">Earn <ArrowRight size={15} /></Link></div></Heading>
    {tracker && <form className="panel tracker-form row" onSubmit={(event) => { event.preventDefault(); const parsed = paymentAddress.safeParse(input.trim()); if (!parsed.success) setError("Enter a testnet payment address"); else { setError(""); setTracked(parsed.data); } }}><input aria-label="Testnet payment address" value={input} onChange={(event) => setInput(event.target.value)} placeholder="addr_test1…" required /><button className="button primary">Look up</button></form>}
    <ErrorNotice message={error || result.error} />
    {!tracker && !app.demo && !address ? <Empty title="Connect to see your positions" description="Balances are read from your selected test network."><button className="button primary" onClick={onConnect}><Wallet size={16} /> Connect wallet</button><button className="button secondary" onClick={app.enterDemo}>Try demo</button></Empty> : <>
      <div className="three-grid portfolio-stats"><section className="panel stack"><small className="muted">{app.demo ? "Virtual ADA" : "ADA balance"}</small><strong>{assets ? formatAda(assets.lovelace ?? "0") : "—"}</strong></section><section className="panel stack"><small className="muted">Positions</small><strong>{result.loading ? "—" : positions.length}</strong></section><section className="panel stack"><small className="muted">Token units</small><strong>{result.loading ? "—" : Math.max(0, entries.filter(([unit]) => unit !== "lovelace").length)}</strong></section></div>
      <section className="section panel stack"><h2>Positions</h2>{positions.length ? positions.map((position) => {
        const launch = app.launches.find((item) => item.id === position.launchId);
        const demoOpen = Boolean(app.demo && position.status === "locked");
        function simulate(outcome: "claimed" | "refunded") {
          if (!app.demo) return;
          try { app.setDemo(demoResolve(app.demo, position.receipt, outcome)); }
          catch (cause) { setError(cause instanceof Error ? cause.message : "Simulation unavailable"); }
        }
        return <article className="position row between wrap" key={position.receipt}><div className="stack tight"><Link className="text-link" href={`/launches/${position.launchId}`}>{launch?.name ?? shortId(position.launchId)}</Link><span className="muted small">{formatAda(position.principal)} principal · {position.lots} lots</span>{position.txHash && <Explorer tx={position.txHash} network={app.network} />}</div><Status value={position.status} />
          {demoOpen && <div className="row wrap"><button className="button secondary" onClick={() => simulate("claimed")}>Simulate successful claim</button><button className="button secondary" onClick={() => simulate("refunded")}>Simulate failed-sale refund</button></div>}
          {!tracker && !app.demo && ["claimable", "refundable"].includes(position.status) && <TransactionAction label={position.status === "claimable" ? "Claim tokens" : "Request refund"} request={{ action: position.status === "claimable" ? "settle" : "refund", saleId: position.launchId, receipt: position.receipt }} onConnect={onConnect} />}</article>;
      }) : <p>{result.loading ? "Reading balance and positions…" : "No recorded contribution positions for this address."}</p>}</section>
      {!app.demo && Boolean(result.data?.activity.length) && <section className="section panel stack"><h2>Transaction activity</h2>{result.data?.activity.slice(0, 15).map((entry) => <Link className="search-result" key={entry.hash} href={`/transactions/${entry.hash}`}><span className="row"><code>{shortId(entry.hash, 7)}</code><span>{entry.action.replaceAll("-", " ")}</span></span><Status value={entry.status} /></Link>)}</section>}
      <section className="section panel stack"><h2>Assets</h2>{entries.length ? <div className="table-scroll"><table><thead><tr><th>Asset unit</th><th>Balance</th></tr></thead><tbody>{entries.map(([unit, value]) => <tr key={unit}><td>{unit === "lovelace" ? "ADA" : app.demo ? unit : <Link className="text-link" title={unit} href={`/assets/${unit}`}>{shortId(unit)}</Link>}</td><td>{unit === "lovelace" ? formatAda(value) : formatUnits(value)}</td></tr>)}</tbody></table></div> : <p>No assets are available for this address.</p>}</section>
    </>}
  </>;
}

export function FindPosition({ id, sale, onConnect }: { id?: string; sale?: string; onConnect: () => void }) {
  const app = useApp();
  const [receipt, setReceipt] = useState(id ?? "");
  const [launch, setLaunch] = useState(sale ?? "");
  const [lookup, setLookup] = useState(id && sale ? { receipt: id, sale } : null);
  const [error, setError] = useState("");
  const result = useData<Position>(!app.demo && lookup ? `positions/${encodeURIComponent(lookup.receipt)}?sale=${encodeURIComponent(lookup.sale)}` : null, app.revision);
  const position = result.data;
  return <><Back href="/portfolio" label="Portfolio" /><Heading title="Find a contribution receipt" subtitle="Read and resolve an on-chain position without needing the original project link or account history." />
    <form className="panel stack" onSubmit={(event) => {
      event.preventDefault();
      if (!hash.safeParse(receipt.trim()).success || !launchId.safeParse(launch.trim()).success) { setError("Enter the exact launch ID and receipt token name"); return; }
      setError(""); setLookup({ receipt: receipt.trim(), sale: launch.trim() });
    }}><label className="field">Launch ID<input value={launch} onChange={(event) => setLaunch(event.target.value)} required /></label><label className="field">Receipt token name<input value={receipt} onChange={(event) => setReceipt(event.target.value)} required /></label><button className="button primary" disabled={Boolean(app.demo)}>Find receipt</button>{app.demo && <p>Exit demo mode to look up a live receipt.</p>}<ErrorNotice message={error || result.error} /></form>
    {position && <section className="section panel stack"><div className="row between"><h2>Authenticated receipt</h2><Status value={position.status} /></div><div className="row between"><span>Principal</span><strong>{formatAda(position.principal)}</strong></div><code className="break">{position.buyer}</code><p>When a sale has resolved, the transaction pays the address already bound to the receipt.</p>{position.status !== "locked" && <TransactionAction label={position.status === "claimable" ? "Review token claim" : "Review refund"} request={{ action: position.status === "claimable" ? "settle" : "refund", receipt: position.receipt, saleId: position.launchId }} onConnect={onConnect} />}</section>}
  </>;
}

export function Rewards({ onConnect }: { onConnect: () => void }) {
  const app = useApp();
  const result = useData<{ credits: { hash: string; campaign: string; points: number; principal: string; status: string }[] }>(app.wallet && !app.demo ? `rewards/${app.wallet.address}` : null, app.revision);
  const credits = result.data?.credits ?? [];
  return <><Heading title="Rewards" subtitle="Non-monetary points for confirmed, eligible campaign contributions." /><ErrorNotice message={result.error} />
    <div className="panel reward-banner"><span className="signal-icon violet"><Gift size={22} /></span><div><small>Recorded points</small><strong>{credits.reduce((sum, item) => sum + item.points, 0).toLocaleString()}</strong></div></div>
    <section className="section panel stack"><h2>Campaign activity</h2>{credits.length ? <div className="table-scroll"><table><thead><tr><th>Campaign</th><th>Principal</th><th>Points</th><th>Status</th><th>Confirmation</th></tr></thead><tbody>{credits.map((item) => <tr key={`${item.hash}-${item.campaign}`}><td>{item.campaign}</td><td>{formatAda(item.principal)}</td><td>{item.points}</td><td><Status value={item.status} /></td><td><Explorer tx={item.hash} network={app.network} /></td></tr>)}</tbody></table></div> : <p>{app.demo ? "Demo activity does not earn points." : "No confirmed campaign contributions for the connected wallet."}</p>}
      {!app.wallet && !app.demo && <button className="button secondary" onClick={onConnect}><Wallet size={16} /> Connect wallet</button>}</section>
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
  useEffect(() => { setWatched((localStorage.getItem("nexum.watchlist") ?? "").split(",").includes(id)); }, [id]);
  function toggle() {
    const previous = (localStorage.getItem("nexum.watchlist") ?? "").split(",").filter(Boolean);
    localStorage.setItem("nexum.watchlist", (watched ? previous.filter((item) => item !== id) : [...previous, id]).join(","));
    setWatched(!watched);
  }
  return <><Back href="/" label="Explore" /><Heading title={id === "ada" ? "Cardano · ADA" : "Asset detail"} subtitle={id === "ada" ? "Mainnet reference market" : shortId(id)}><button className="button secondary" aria-pressed={watched} onClick={toggle}><Bookmark size={16} />{watched ? "Watching" : "Watch asset"}</button></Heading>
    {id === "ada" && !app.demo ? <div className="stack"><MarketCard /><PriceHistory /></div> : result.data ? <div className="panel stack"><h2>Indexed asset</h2><code className="break">{result.data.unit}</code><div className="row between"><span>Indexed quantity</span><strong>{formatUnits(result.data.quantity)}</strong></div><small>{result.data.source} · {new Date(result.data.observedAt).toLocaleString()}</small></div> : <Empty title="Source unavailable" description={result.error || "Asset data is unavailable in this context."} />}
  </>;
}

type Candle = { time: number; open: number; high: number; low: number; close: number };

function PriceHistory() {
  const [range, setRange] = useState<"48h" | "30d">("48h");
  const { data, loading } = useData<{ candles: Candle[]; source: string }>(`market/candles?range=${range}`);
  const plot = useRef<HTMLCanvasElement>(null);
  const candles = data?.candles;
  useEffect(() => {
    const canvas = plot.current;
    if (!canvas || !candles?.length) return;
    const draw = () => {
      const width = canvas.clientWidth;
      const height = 196;
      if (width < 10) return;
      canvas.width = Math.floor(width * window.devicePixelRatio);
      canvas.height = Math.floor(height * window.devicePixelRatio);
      const context = canvas.getContext("2d");
      if (!context) return;
      context.scale(window.devicePixelRatio, window.devicePixelRatio);
      const lowest = Math.min(...candles.map((candle) => candle.low));
      const highest = Math.max(...candles.map((candle) => candle.high));
      const spread = highest - lowest || 1;
      const chartWidth = width - 54;
      const chartHeight = height - 24;
      const y = (price: number) => 10 + ((highest - price) / spread) * chartHeight;
      context.font = "11px system-ui";
      for (let line = 0; line <= 4; line++) {
        const tick = highest - (spread * line / 4);
        const top = y(tick);
        context.fillStyle = "#a2afc2";
        context.fillText(usd.format(tick), chartWidth + 5, top + 4);
        context.strokeStyle = "#263248";
        context.beginPath(); context.moveTo(0, top); context.lineTo(chartWidth, top); context.stroke();
      }
      const space = chartWidth / candles.length;
      const barWidth = Math.max(2, space * .58);
      for (const [index, candle] of candles.entries()) {
        const center = space * (index + .5);
        const up = candle.close >= candle.open;
        context.fillStyle = context.strokeStyle = up ? "#55d9ae" : "#ed8c9b";
        context.beginPath(); context.moveTo(center, y(candle.low)); context.lineTo(center, y(candle.high)); context.stroke();
        context.fillRect(center - barWidth / 2, Math.min(y(candle.open), y(candle.close)), barWidth, Math.max(1, Math.abs(y(candle.close) - y(candle.open))));
      }
    };
    const observer = new ResizeObserver(draw);
    observer.observe(canvas);
    draw();
    return () => observer.disconnect();
  }, [candles]);
  const movingAverage = candles && candles.length >= 20 ? candles.slice(-20).reduce((sum, candle) => sum + candle.close, 0) / 20 : null;
  return <section className="panel stack" aria-label="ADA price history"><div className="row between wrap"><div><h2>ADA/USD price history</h2><small>Completed candles · Kraken market data</small></div><div className="segmented"><button aria-pressed={range === "48h"} onClick={() => setRange("48h")}>48 hours</button><button aria-pressed={range === "30d"} onClick={() => setRange("30d")}>30 days</button></div></div>
    {candles?.length ? <><canvas ref={plot} className="market-chart" aria-hidden="true" />{movingAverage !== null && <small>20-period close average · {usd.format(movingAverage)}</small>}<details><summary>Accessible candle table</summary><div className="table-scroll"><table><thead><tr><th>UTC open</th><th>Open</th><th>High</th><th>Low</th><th>Close</th></tr></thead><tbody>{candles.map((candle) => <tr key={candle.time}><td>{new Date(candle.time).toISOString().slice(0, 16).replace("T", " ")}</td><td>{usd.format(candle.open)}</td><td>{usd.format(candle.high)}</td><td>{usd.format(candle.low)}</td><td>{usd.format(candle.close)}</td></tr>)}</tbody></table></div></details></> : <p>{loading ? "Reading current candle history…" : "No completed candles are available from this source."}</p>}
  </section>;
}

export function TrackTransaction({ id }: { id: string }) {
  const app = useApp();
  const [revision, setRevision] = useState(0);
  const exists = hash.safeParse(id).success;
  const { data, error, loading } = useData<{ hash: string; status: string; saleId?: string; receipt?: string }>(exists && !app.demo ? `transactions/${id}` : null, revision);
  useEffect(() => { const timer = setInterval(() => setRevision((value) => value + 1), 8000); return () => clearInterval(timer); }, []);
  return <><Back href="/portfolio" label="Portfolio" /><Heading title="Transaction status" subtitle={shortId(id)} /><ErrorNotice message={error} /><section className="panel stack"><div className="row"><ShieldCheck className="accent" size={19} /><h2>Chain verification</h2>{data && <Status value={data.status} />}</div><p>{data?.status === "confirmed" ? "NEXUM observed the matching transaction outputs." : loading ? "Checking the selected network…" : "Waiting for indexed transaction evidence."}</p>{exists && <Explorer tx={id} network={app.network} />}{data?.saleId && <Link className="text-link" href={`/launches/${data.saleId}`}>Open sale <ArrowRight size={16} /></Link>}</section></>;
}
