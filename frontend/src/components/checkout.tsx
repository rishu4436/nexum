"use client";

import Link from "next/link";
import { ArrowRight, Check, CircleHelp, LockKeyhole, ShieldCheck, Timer, Wallet } from "lucide-react";
import { useEffect, useState } from "react";

import { demoContribute } from "@/lib/demo";
import { formatAda, formatUnits, quoteLaunch, shortId, type Launch, type PreparedTransaction, type Quote, type TransactionObservation } from "@/lib/domain";
import { SOCIAL_WALLET, walletMessage, type WalletSession } from "@/lib/wallet";
import { api, useApp } from "./state";
import { ErrorNotice, Explorer, Modal, Status } from "./ui";

type Action = "initialize" | "contribute" | "settle" | "refund" | "finalize" | "recover-inventory" | "vesting-lock" | "vesting-claim" | "vesting-recover";
type Request = { action: Action; saleId?: string; projectId?: string; lots?: string; stateTx?: string; receipt?: string; campaign?: string; vestingRef?: string };

export function TransactionAction({ label, request, onConnect, variant = "primary" }: {
  label: string; request: Request; onConnect: () => void; variant?: "primary" | "secondary";
}) {
  const app = useApp();
  const [review, setReview] = useState<PreparedTransaction | null>(null);
  const [reviewWallet, setReviewWallet] = useState<WalletSession | null>(null);
  const [step, setStep] = useState<"idle" | "building" | "signing" | "broadcasting" | "submitted" | "confirmed" | "failed">("idle");
  const [status, setStatus] = useState<TransactionObservation | null>(null);
  const [error, setError] = useState("");

  async function requestReview() {
    if (!app.wallet) return onConnect();
    setError("");
    setStep("building");
    try {
      const active = app.wallet;
      const result = await api<PreparedTransaction>("transactions/review", {
        ...request,
        wallet: { address: active.address, network: active.network, utxos: await active.getUtxos() },
      });
      await active.validate();
      setReviewWallet(active);
      setReview(result);
    } catch (cause) { setError(walletMessage(cause)); }
    finally { setStep("idle"); }
  }

  async function sign() {
    if (!review || !app.wallet) return;
    setError("");
    setStep("signing");
    try {
      if (app.wallet !== reviewWallet || app.demo) throw new Error("The active account or mode changed. Close the review and request a new one.");
      if (Date.now() >= review.expiresAt) throw new Error("The review expired. Close it and refresh the quote.");
      const witnesses = await app.wallet.signTx(review.cbor);
      setStatus({ hash: review.hash, status: "uncertain" });
      window.localStorage.setItem("nexum.lastTx", review.hash);
      setStep("broadcasting");
      let next: "idle" | "submitted" = "submitted";
      try { setStatus(await api<TransactionObservation>("transactions/submit", { id: review.id, witnesses })); }
      catch (cause) {
        setError(walletMessage(cause));
        try {
          const observed = await api<TransactionObservation>("transactions/" + review.hash);
          setStatus(observed);
          if (observed.status === "prepared") next = "idle";
        } catch { /* Keep the hash and unknown delivery for recovery. */ }
      }
      setStep(next);
    } catch (cause) { setError(walletMessage(cause)); setStep("idle"); }
  }

  useEffect(() => {
    if (step !== "submitted" || !review) return;
    let active = true;
    const look = async () => {
      try {
        const result = await api<TransactionObservation>(`transactions/${review.hash}`);
        if (!active) return;
        setStatus(result);
        if (result.status === "confirmed") setStep("confirmed");
        if (["rejected", "expired"].includes(result.status)) setStep("failed");
        if (result.status === "prepared") setStep("idle");
      } catch { /* The hash remains available while the indexer catches up. */ }
    };
    const timer = window.setInterval(look, 4000);
    void look();
    return () => { active = false; window.clearInterval(timer); };
  }, [step, review]);

  function close() {
    if (step === "signing" || step === "broadcasting") return;
    if (step === "submitted" || step === "confirmed" || step === "failed") {
      if (review) window.localStorage.setItem("nexum.lastTx", review.hash);
      app.refresh();
    }
    if (step === "idle" && review) void api("transactions/cancel", { id: review.id }).catch(() => {});
    setReview(null);
    setError("");
    setStep("idle");
  }

  return <>
    <button className={`button ${variant}`} disabled={step === "building" || Boolean(app.demo) || app.host.readOnly} onClick={requestReview}>{step === "building" ? "Building transaction…" : label}<ArrowRight size={15} /></button>
    {!review && <ErrorNotice message={error} />}
    {review && <Modal title={review.title} onClose={close} suspended={step === "signing" && reviewWallet?.id === SOCIAL_WALLET}>
      <ErrorNotice message={error} />
      {step === "broadcasting" || step === "submitted" || step === "confirmed" || step === "failed" ? <div className="stack">
        {step === "broadcasting" ? <p role="status">Sending signed transaction…</p> : <><Status value={status?.status ?? "uncertain"} /><p>{step === "confirmed" ? "Confirmed on the selected chain and matched to the reviewed output." : step === "failed" ? "This transaction ended. Close the review before requesting a new one." : "Track this hash as the provider indexes the signed transaction."}</p></>}
        {status?.observation && <p className="small muted">Provider observation {status.observation}{status.observedAt ? " · " + new Date(status.observedAt).toLocaleTimeString() : ""}</p>}
        {status?.canRetry && <button className="button secondary" onClick={async () => { try { setStatus(await api<TransactionObservation>("transactions/retry", { hash: review.hash })); } catch (cause) { setError(walletMessage(cause)); } }}>Retry original signed transaction</button>}
        <Explorer tx={review.hash} network={app.network} /><Link className="button secondary" href={`/transactions/${review.hash}`}>Track transaction <ArrowRight size={16} /></Link>
      </div> : <div className="stack">
        <div className="row between"><span>Network fee</span><strong>{formatAda(review.fee)}</strong></div>
        {review.collateral && <div className="row between"><span>Plutus collateral</span><strong>{formatAda(review.collateral)}</strong></div>}
        <div className="row between"><span>Network</span><strong>{app.network === "yaci" ? "Local Yaci" : "Cardano Preprod"}</strong></div>
        {app.wallet && <div className="row between"><span>Signing account</span><code title={app.wallet.address}>{shortId(app.wallet.address, 8)}</code></div>}
        <details open><summary>Exact transaction outputs</summary><div className="outputs">{review.outputs.map((output, index) => <div key={index}><code title={output.address}>{shortId(output.address, 11)}</code>{output.value.map((value) => <span key={value.unit}>{value.unit === "lovelace" ? formatAda(value.quantity) : `${formatUnits(value.quantity)} · ${shortId(value.unit, 6)}`}</span>)}</div>)}</div></details>
        <p className="muted"><Timer size={14} /> Review expires at {new Date(review.expiresAt).toLocaleTimeString()}.</p>
        {review.ledgerExpiresAt && <p className="small muted">Ledger validity ends at {new Date(review.ledgerExpiresAt).toLocaleTimeString()}.</p>}
        {!error && app.wallet !== reviewWallet && <ErrorNotice message="The active wallet changed. Close this review and start a new one." />}
        <button className="button primary full" disabled={step === "signing" || app.wallet !== reviewWallet || Boolean(app.demo)} onClick={sign}><Wallet size={16} /> {step === "signing" ? "Waiting for wallet…" : "Open wallet to sign"}</button>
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
