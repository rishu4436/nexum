"use client";

import { ArrowDownUp, ExternalLink, RefreshCw, Waves } from "lucide-react";
import { useEffect, useState } from "react";
import { parseAda, shortId } from "@/lib/domain";
import { calculate, displayUnits, MIN, ticker, unitPattern, type Pool } from "@/lib/swap";
import { TransactionAction } from "./checkout";
import { useApp, useData } from "./state";
import { ErrorNotice, Explorer } from "./ui";

export function SwapPanel({ onConnect, initialAsset }: { onConnect: () => void; initialAsset?: string }) {
  const app = useApp();
  const [asset, setAsset] = useState(initialAsset && unitPattern.test(initialAsset) ? initialAsset : MIN);
  const [custom, setCustom] = useState(asset === MIN ? "" : asset);
  const [ada, setAda] = useState(true);
  const [input, setInput] = useState("5");
  const [bps, setBps] = useState(50);
  const [revision, refresh] = useState(0);
  const { data: pool, loading, error } = useData<Pool>("swaps/pool?asset=" + asset, revision, "refresh");
  const address = app.wallet?.address;
  const { data: wallet } = useData<{assets: Record<string, string> | null}>(address ? "wallet/" + address : null, app.revision);
  useEffect(() => {
    const timer = setInterval(() => { if (!document.hidden) refresh(n => n + 1); }, 30000);
    return () => clearInterval(timer);
  }, []);
  function choose(unit: string) {
    setAsset(unit); setAda(true); setInput("5"); refresh(n => n + 1);
  }
  const from = ada ? "tADA" : "token";
  const pay = ada ? "tADA" : ticker(asset), receive = ada ? ticker(asset) : "tADA";
  const payAsset = ada ? undefined : asset, receiveAsset = ada ? asset : undefined;
  const fractional = ada || asset === MIN;
  const valid = fractional ? /^\d{1,11}(\.\d{1,6})?$/.test(input) : /^\d{1,17}$/.test(input);
  const amount = valid ? (fractional ? parseAda(input) : BigInt(input)) : 0n;
  const quote = pool && calculate(pool, from, amount, bps);
  const available = wallet?.assets?.[ada ? "lovelace" : asset];
  const rate = quote && Number(quote.expected) / Number(amount) * (asset === MIN ? 1 : ada ? 1e6 : 1e-6);
  return <section className="panel swap-shell" aria-label="Minswap exchange">
    <aside className="swap-pool stack">
      <div className="row accent"><Waves size={20} /> Minswap V2</div>
      <h2>tADA / {asset === MIN ? "MIN" : shortId(asset, 4)}</h2>
      <div className="stack"><small>Pool reserves · Preprod</small>
        <strong>{pool ? displayUnits(pool.ada) : "—"} tADA</strong>
        <strong>{pool ? displayUnits(pool.min, asset) : "—"} {ticker(asset)}</strong>
        {pool && <div className="row small">Pool output <Explorer tx={pool.ref.split("#")[0]} network="preprod" /></div>}
      </div>
      <details open={asset !== MIN}><summary>Token identity</summary><code className="break small">{asset}</code></details>
      <details><summary>Trade a launched token</summary><div className="stack">
        <label htmlFor="swap-id">Policy ID + hex asset name</label>
        <input id="swap-id" value={custom} onChange={e => setCustom(e.target.value.trim().toLowerCase())} placeholder="Paste asset ID" />
        <button className="button secondary" disabled={!unitPattern.test(custom)} onClick={() => choose(custom)}>Find direct pool</button>
        <small>Use unlocked tokens to open a pool. Set the initial price and sign on Minswap, then return here.</small>
        <a className="text-link" href="https://testnet-preprod.minswap.org/liquidity/create-pool" target="_blank" rel="noopener noreferrer">Create Preprod pool <ExternalLink size={14}/></a>
      </div></details>
      {asset !== MIN && <button className="button secondary" onClick={() => choose(MIN)}>Back to MIN</button>}
    </aside>
    <div className="swap-ticket stack">
      <div className="row between"><h2>Swap your assets</h2><button className="icon-button" aria-label="Refresh pool quote" onClick={() => refresh(n => n + 1)}><RefreshCw size={17} className={loading ? "accent" : ""} /></button></div>
      <div className="swap-fields">
        <div className="swap-field stack"><div className="row between wrap"><label htmlFor="swap-in">You pay</label>{available && <small>At address · {displayUnits(available, payAsset)}</small>}</div>
          <div className="row between"><input id="swap-in" inputMode={fractional ? "decimal" : "numeric"} value={input} placeholder="0" maxLength={18} onChange={e => setInput(e.target.value)}/><span className="swap-coin">{pay}</span></div>
        </div>
        <button className="icon-button swap-direction" aria-label="Reverse swap direction" onClick={() => { setAda(!ada); setInput(""); }}><ArrowDownUp size={18}/></button>
        <div className="swap-field stack"><small>You receive · estimate</small><div className="row between"><output>{quote ? displayUnits(quote.expected, receiveAsset) : "—"}</output><span className="swap-coin">{receive}</span></div></div>
      </div>
      <small>{pool ? "Chain time · " + new Date(pool.observedAt).toLocaleTimeString() : loading ? "Checking pool reserves…" : "Quote unavailable"}{asset !== MIN && " · Token amounts in raw units"}</small>
      <ErrorNotice message={error || (input && !quote && pool ? "Enter a positive amount that produces at least one output unit." : "")} />
    </div>
    <div className="swap-details stack">
      <h3>Transaction details</h3>
      <div className="row between"><span>1 {pay}</span><strong>{rate ? Number(rate.toPrecision(6)) + " " + receive : "—"}</strong></div>
      <div className="row between"><span>Price impact</span><strong>{quote ? quote.impact.toFixed(3) + "%" : "—"}</strong></div>
      <div className="row between"><span>Pool fee included</span><strong>{quote ? quote.fee / 100 + "%" : "—"}</strong></div>
      <div className="row between wrap"><span>Max slippage</span><div className="segmented">{[50,100,200].map(n => <button key={n} aria-pressed={bps === n} onClick={() => setBps(n)}>{n/100}%</button>)}</div></div>
      <div className="row between"><span>Minimum out</span><strong>{quote ? displayUnits(quote.minimum, receiveAsset) + " " + receive : "—"}</strong></div>
      <small>2 tADA batcher fee + 2 tADA returnable deposit. Network fee shown at review.</small>
      <TransactionAction label={quote ? (app.wallet ? "Review swap" : "Connect wallet to swap") : loading ? "Checking liquidity…" : "Enter a valid swap"}
        onConnect={onConnect} request={{ action: "swap", swap: quote && pool ? { asset, from, amount: String(amount), pool: pool.ref, minimum: quote.minimum, slippage: bps } : undefined }} />
    </div>
  </section>;
}
