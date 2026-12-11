"use client";

import Link from "next/link";
import { ArrowRight, Check, CircleHelp, LockKeyhole, ShieldCheck, Timer, Wallet } from "lucide-react";
import { useEffect, useState } from "react";

import { demoContribute } from "@/lib/demo";
import { formatAda, formatUnits, quoteLaunch, shortId, type Launch, type PreparedTransaction, type Quote } from "@/lib/domain";
import { holdBrowserNetwork, walletMessage } from "@/lib/wallet";
import { api, useApp } from "./state";
import { ErrorNotice, Explorer, Modal, Status } from "./ui";

type Action = "initialize" | "contribute" | "settle" | "refund" | "finalize" | "recover-inventory" | "vesting-lock" | "vesting-claim" | "vesting-recover";
type Request = { action: Action; saleId?: string; projectId?: string; lots?: string; stateTx?: string; receipt?: string; campaign?: string };

export function TransactionAction({ label, request, onConnect, onConfirmed, variant = "primary" }: {
  label: string; request: Request; onConnect: () => void; onConfirmed?: () => void; variant?: "primary" | "secondary";
}) {
  const app = useApp();
  const [review, setReview] = useState<PreparedTransaction | null>(null);
  const [step, setStep] = useState<"idle" | "building" | "signing" | "submitted" | "confirmed" | "failed">("idle");
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");

  async function requestReview() {
    if (!app.wallet) return onConnect();
    setError("");
    setStep("building");
    try {
      await holdBrowserNetwork(app.wallet.api);
      if (await app.wallet.api.getChangeAddress() !== app.wallet.addressHex) throw new Error("Wallet account changed. Reconnect before reviewing.");
      const result = await api<PreparedTransaction>("transactions/review", {
        ...request,
        wallet: { address: app.wallet.address, network: app.network, utxos: (await app.wallet.api.getUtxos() ?? []).slice(0, 40) },
      });
      setReview(result);
    } catch (cause) { setError(walletMessage(cause)); }
    finally { setStep("idle"); }
  }

  async function sign() {
    if (!review || !app.wallet) return;
    setError("");
    setStep("signing");
    try {
      await holdBrowserNetwork(app.wallet.api);
      if (await app.wallet.api.getChangeAddress() !== app.wallet.addressHex) throw new Error("Reconnect the wallet for this account");
      if (Date.now() >= review.expiresAt) throw new Error("The review expired. Close it and refresh the quote.");
      const witnesses = await app.wallet.api.signTx(review.cbor, true);
      const result = await api<{ hash: string; status: string }>("transactions/submit", { id: review.id, witnesses });
      setStatus(result.status);
      setStep("submitted");
    } catch (cause) { setError(walletMessage(cause)); setStep("idle"); }
  }

  const refresh = app.refresh;
  useEffect(() => {
    if (step !== "submitted" || !review) return;
    let active = true;
    const look = async () => {
      try {
        const result = await api<{ status: string }>(`transactions/${review.hash}`);
        if (!active) return;
        setStatus(result.status);
        if (result.status === "confirmed") { setStep("confirmed"); refresh(); onConfirmed?.(); }
        if (result.status === "failed") { setStep("failed"); setError("Indexed outputs differ from the reviewed transaction."); }
      } catch { /* The hash remains available while the indexer catches up. */ }
    };
    const timer = window.setInterval(look, 4000);
    void look();
    return () => { active = false; window.clearInterval(timer); };
  }, [step, review, refresh, onConfirmed]);

  function close() {
    if (step === "signing") return;
    if (step === "submitted") {
      if (review) window.localStorage.setItem("nexum.lastTx", review.hash);
      refresh();
    }
    if (step === "idle" && review) void api("transactions/cancel", { id: review.id }).catch(() => {});
    setReview(null);
    setError("");
    setStep("idle");
  }

  return <>
    <button className={`button ${variant}`} disabled={step === "building" || Boolean(app.demo)} onClick={requestReview}>{step === "building" ? "Building transaction…" : label}<ArrowRight size={15} /></button>
    {!review && <ErrorNotice message={error} />}
    {review && <Modal title={review.title} onClose={close}>
      <ErrorNotice message={error} />
      {step === "submitted" || step === "confirmed" || step === "failed" ? <div className="stack">
        <Status value={status} /><p>{step === "confirmed" ? "Confirmed on the selected chain and matched to the reviewed output." : "NEXUM checks the chain before treating this transaction as confirmed."}</p>
        <Explorer tx={review.hash} network={app.network} /><Link className="button secondary" href={`/transactions/${review.hash}`}>Track transaction <ArrowRight size={16} /></Link>
      </div> : <div className="stack">
        <div className="row between"><span>Network fee</span><strong>{formatAda(review.fee)}</strong></div>
        {review.collateral && <div className="row between"><span>Plutus collateral</span><strong>{formatAda(review.collateral)}</strong></div>}
        <div className="row between"><span>Network</span><strong>{app.network === "yaci" ? "Local Yaci" : "Cardano Preprod"}</strong></div>
        {app.wallet && <div className="row between"><span>Signing account</span><code title={app.wallet.address}>{shortId(app.wallet.address, 8)}</code></div>}
        <details open><summary>Exact transaction outputs</summary><div className="outputs">{review.outputs.map((output, index) => <div key={index}><code title={output.address}>{shortId(output.address, 11)}</code>{output.value.map((value) => <span key={value.unit}>{value.unit === "lovelace" ? formatAda(value.quantity) : `${formatUnits(value.quantity)} · ${shortId(value.unit, 6)}`}</span>)}</div>)}</div></details>
        <p className="muted"><Timer size={14} /> Review expires at {new Date(review.expiresAt).toLocaleTimeString()}.</p>
        <button className="button primary full" disabled={step === "signing"} onClick={sign}><Wallet size={16} /> {step === "signing" ? "Waiting for wallet…" : "Open wallet to sign"}</button>
      </div>}
    </Modal>}
  </>;
}

export function Contribution({ launch, amount, campaign, onConnect }: { launch: Launch; amount?: string; campaign?: string; onConnect: () => void }) {
  const app = useApp();
  const [lots, setLots] = useState(amount && /^\d{1,8}$/.test(amount) ? amount : "1");
  const [reviewed, setReviewed] = useState<Quote | null>(null);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState(false);
  const [loading, setLoading] = useState(false);

  async function quote() {
    setError(""); setReviewed(null); setLoading(true);
    try {
      const result = launch.network === "demo" ? quoteLaunch(launch, lots, Date.now()) : await api<Quote>(`quotes?sale=${encodeURIComponent(launch.id)}&lots=${encodeURIComponent(lots)}`);
      setReviewed(result);
    } catch (cause) { setError(walletMessage(cause)); }
    finally { setLoading(false); }
  }

  function simulate() {
    if (!app.demo || !reviewed) { app.enterDemo(); return; }
    try { app.setDemo(demoContribute(app.demo, launch, reviewed.lots, Date.now(), `demo-${crypto.randomUUID()}`)); setSuccess(true); setReviewed(null); }
    catch (cause) { setError(walletMessage(cause)); }
  }

  return <section className="panel checkout stack" aria-label="Contribute">
    <div className="row between"><h2>Contribute</h2><ShieldCheck size={19} className="accent" /></div>
    <div className="field"><label htmlFor="lots">Whole lots</label><div className="input-with"><input id="lots" inputMode="numeric" value={lots} onChange={(event) => { setLots(event.target.value); setReviewed(null); setSuccess(false); }} /><span>LOTS</span></div></div>
    <div className="row between"><span className="muted">Price per lot</span><strong>{formatAda(launch.lotLovelace)}</strong></div>
    <div className="soft-panel row align-start"><LockKeyhole size={16} /><span>Funds stay in escrow. Claim tokens on success or recover your principal and deposit on failure.</span></div>
    {success && <div role="status" className="notice success"><Check size={16} /> Virtual contribution recorded. <Link href="/portfolio">View positions</Link></div>}
    <ErrorNotice message={error} />
    {reviewed && <div className="stack checkout-review"><div className="row between"><span>Principal</span><strong>{formatAda(reviewed.principal)}</strong></div><div className="row between"><span>Refundable deposit</span><strong>{formatAda(reviewed.deposit)}</strong></div><div className="row between"><span>Conditional allocation</span><strong>{formatUnits(reviewed.allocation)} {launch.symbol}</strong></div><p className="small muted"><CircleHelp size={14} /> Wallet review includes network fees.</p></div>}
    {reviewed && (launch.network === "demo"
      ? <button className="button primary full" onClick={simulate}>Simulate contribution <ArrowRight size={16} /></button>
      : <TransactionAction label="Review transaction" onConnect={onConnect} request={{ action: "contribute", saleId: launch.id, lots: reviewed.lots, stateTx: reviewed.stateTx ?? undefined, campaign }} />)}
    {!reviewed && <button className="button primary full" disabled={loading || launch.status !== "open"} onClick={quote}>{loading ? "Reading sale state…" : launch.status === "open" ? "Get contribution quote" : "Contributions closed"} <ArrowRight size={16} /></button>}
  </section>;
}
