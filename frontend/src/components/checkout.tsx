"use client";

import { LaunchLogo } from "./token-logo";
import { phase } from "./directory";
import Link from "next/link";
import { ArrowRight, Check, CircleHelp, LockKeyhole, ShieldCheck, Timer, Wallet } from "lucide-react";
import { useEffect, useState } from "react";

import { demoKey, demoRead, recordEvent, type Channel } from "./campaign";
import { campaignId } from "@/lib/distribution";
import { demoContribute } from "@/lib/demo";
import { formatAda, formatUnits, quoteLaunch, shortId, type Launch, type PreparedTransaction, type Quote, type TransactionObservation } from "@/lib/domain";
import { SOCIAL_WALLET, walletMessage, type WalletSession } from "@/lib/wallet";
import { api, useApp } from "./state";
import { ErrorNotice, Explorer, Modal, Status } from "./ui";

import { SwapAmounts, SwapReceipt } from "./swap-receipt";

type Action = "swap" | "initialize" | "contribute" | "settle" | "refund" | "finalize" | "recover-inventory" | "vesting-lock" | "vesting-claim" | "vesting-recover";
type Request = { action: Action; swap?: import("@/lib/swap").Swap; saleId?: string; projectId?: string; lots?: string; stateTx?: string; receipt?: string; campaign?: string; vestingRef?: string };

export function LaunchServiceNotice() {
  const app = useApp();
  return <div className="notice stack" role="status">{app.launchesNotice}
    {!app.launchesChecking && !app.host.mainnet && !app.host.readOnly && <button className="button secondary" onClick={app.refresh}>Check again</button>}
  </div>;
}

export function TransactionAction({ label, request, onConnect, variant = "primary", quoteExpiresAt, onExpired }: {
  label: string; request: Request; onConnect: () => void; variant?: "primary" | "secondary";
  quoteExpiresAt?: number; onExpired?: () => void;
}) {
  const app = useApp();
  const [review, setReview] = useState<PreparedTransaction | null>(null);
  const [reviewWallet, setReviewWallet] = useState<WalletSession | null>(null);
  const [step, setStep] = useState<"idle" | "building" | "signing" | "broadcasting" | "submitted" | "confirmed" | "failed">("idle");
  const [status, setStatus] = useState<TransactionObservation | null>(null);
  const [error, setError] = useState("");

  async function requestReview() {
    if (!app.launchesEnabled) return;
    if (quoteExpiresAt && Date.now() >= quoteExpiresAt) return onExpired?.();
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
    if (!review || !app.wallet || !app.launchesEnabled) return;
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
    let checking = false;
    const look = async () => {
      if (checking) return;
      checking = true;
      try {
        const result = await api<TransactionObservation>(`transactions/${review.hash}`);
        if (!active) return;
        setStatus(result);
        if (result.status === "confirmed" && (!review.swap || result.execution?.state === "filled" || result.execution?.state === "returned")) setStep("confirmed");
        if (["rejected", "expired"].includes(result.status)) setStep("failed");
        if (result.status === "prepared") setStep("idle");
      } catch { /* The hash remains available while the indexer catches up. */ }
      finally { checking = false; }
    };
    const timer = window.setInterval(look, review.swap ? 10000 : 4000);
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
    {!app.launchesEnabled ? <LaunchServiceNotice /> : !(quoteExpiresAt && Date.now() >= quoteExpiresAt) &&
      <button className={`button ${variant}`} disabled={(request.action === "swap" && !request.swap) || step === "building"} onClick={requestReview}>{step === "building" ? "Building transaction…" : label}<ArrowRight size={15} /></button>}
    {!review && <ErrorNotice message={error} />}
    {review && <Modal title={review.title} onClose={close} suspended={step === "signing" && reviewWallet?.id === SOCIAL_WALLET}>
      <div className="journey" aria-label="Transaction progress">{(review.swap ? ["Review","Wallet","Order","Payout"] : ["Review","Wallet","Pending","Receipt"]).map((title,i)=><span key={title} className={i<=(step==="confirmed"?3:step==="broadcasting"||step==="submitted"||step==="failed"?2:step==="signing"?1:0)?"lit":""}>{title}</span>)}</div>
      <ErrorNotice message={error} />
      {step === "broadcasting" || step === "submitted" || step === "confirmed" || step === "failed" ? <div className="stack">
        {step === "broadcasting" ? <p role="status">Sending signed transaction…</p> : <><Status value={review.swap && status?.status === "confirmed" ? "Order confirmed" : status?.status ?? "uncertain"} />{status?.swap && status.status === "confirmed" ? <SwapReceipt data={status} /> : <p>{step === "confirmed" ? "Confirmed on the selected chain and matched to the reviewed output." : step === "failed" ? "This transaction ended. Close the review before requesting a new one." : "Checking whether the transaction landed. Don’t submit again while confirmation is pending."}</p>}</>}
        {status?.observation && <p className="small muted">Provider observation {status.observation}{status.observedAt ? " · " + new Date(status.observedAt).toLocaleTimeString() : ""}</p>}
        {app.launchesEnabled && status?.canRetry && <button className="button secondary" onClick={async () => { try { setStatus(await api<TransactionObservation>("transactions/retry", { hash: review.hash })); } catch (cause) { setError(walletMessage(cause)); } }}>Retry original signed transaction</button>}
        <div className="soft-panel stack"><strong>{step==="confirmed"?"Transaction receipt":"Transaction details"}</strong><span>{review.title}</span><span>Network fee · {formatAda(review.fee)}</span><code className="break">{review.hash}</code></div>
        <Explorer tx={review.hash} network={app.network} /><Link className="button secondary" href={`/transactions/${review.hash}`}>Track transaction <ArrowRight size={16} /></Link>
      </div> : <div className="stack">
        {review.swap && <SwapAmounts swap={review.swap} />}
        <div className="row between"><span>Network fee</span><strong>{formatAda(review.fee)}</strong></div>
        {review.collateral && <div className="row between"><span>Plutus collateral</span><strong>{formatAda(review.collateral)}</strong></div>}
        <div className="row between"><span>Network</span><strong>{app.network === "yaci" ? "Local Yaci" : "Cardano Preprod"}</strong></div>
        {app.wallet && <div className="row between"><span>Signing account</span><code title={app.wallet.address}>{shortId(app.wallet.address, 8)}</code></div>}
        <details open><summary>Exact transaction outputs</summary><div className="outputs">{review.outputs.map((output, index) => <div key={index}><code className="break">{output.address}</code>{output.value.map((value) => <span key={value.unit}>{value.unit === "lovelace" ? formatAda(value.quantity) : `${formatUnits(value.quantity)} · ${shortId(value.unit, 6)}`}</span>)}</div>)}</div></details>
        <p className="muted"><Timer size={14} /> Review expires at {new Date(review.expiresAt).toLocaleTimeString()}.</p>
        {review.ledgerExpiresAt && <p className="small muted">Ledger validity ends at {new Date(review.ledgerExpiresAt).toLocaleTimeString()}.</p>}
        {!error && app.wallet !== reviewWallet && <ErrorNotice message="The active wallet changed. Close this review and start a new one." />}
        <button className="button primary full" disabled={step === "signing" || app.wallet !== reviewWallet || !app.launchesEnabled} onClick={sign}><Wallet size={16} /> {step === "signing" ? "Waiting for wallet…" : "Open wallet to sign"}</button>
      </div>}
    </Modal>}
  </>;
}

export function Contribution({ launch, amount, campaign, onConnect }: { launch: Launch; amount?: string; campaign?: string; onConnect: () => void }) {
  const app = useApp();
  const [lots, setLots] = useState(amount && /^\d{1,8}$/.test(amount) ? amount : "1");
  const [reviewed, setReviewed] = useState<Quote | null>(null);
  const [expired, setExpired] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState(false);
  const [loading, setLoading] = useState(false);

  const remaining=BigInt(launch.capLots)-BigInt(launch.raisedLots);
  const state=phase(launch);
  const valid=/^[1-9]\d{0,7}$/.test(lots) && BigInt(lots)<=remaining;
  const principal=valid?BigInt(lots)*BigInt(launch.lotLovelace):0n;
  useEffect(() => {
    if (!reviewed) return;
    const timer = window.setTimeout(() => setExpired(true), Math.max(0, reviewed.expiresAt - Date.now()));
    return () => window.clearTimeout(timer);
  }, [reviewed]);

  function change(value:string) {
    setLots(value); setReviewed(null); setExpired(false); setSuccess(false); setError("");
  }
  async function quote() {
    setError(""); setReviewed(null); setSuccess(false); setExpired(false); setLoading(true);
    try {
      const result = launch.network === "demo" ? quoteLaunch(launch, lots, Date.now()) : await api<Quote>(`quotes?sale=${encodeURIComponent(launch.id)}&lots=${encodeURIComponent(lots)}`);
      if (result.saleId !== launch.id || result.network !== launch.network || result.lots !== lots ||
          result.principal !== principal.toString() || result.deposit !== launch.positionDeposit ||
          result.allocation !== (BigInt(lots) * BigInt(launch.lotTokens)).toString() || !Number.isSafeInteger(result.expiresAt)) {
        throw new Error("The quote does not match this sale. Refresh the quote.");
      }
      setReviewed(result);
      if (result.expiresAt <= Date.now()) setExpired(true);
      else if (app.demo || app.launchesEnabled) recordEvent(launch,campaign,"quote");
    } catch (cause) { setError(walletMessage(cause)); }
    finally { setLoading(false); }
  }

  function simulate() {
    if (!app.demo || !reviewed) { app.enterDemo(); return; }
    if (Date.now() >= reviewed.expiresAt) return setExpired(true);
    try {
      const now = Date.now();
      const channel = demoRead<Channel[]>(demoKey(launch.id, "channels"), []).find(item =>
        item.id === campaignId(campaign) && item.ends > now && Number.isInteger(item.points) && item.points >= 0 && item.points <= 1000);
      app.setDemo(demoContribute(app.demo, launch, reviewed.lots, now, `demo-${crypto.randomUUID()}`, channel?.id, channel?.points));
      setSuccess(true);
      setReviewed(null);
    }
    catch (cause) { setError(walletMessage(cause)); }
  }

  return <section className="panel checkout stack" aria-label="Contribute">
    <div className="row between"><h2>Contribute</h2><ShieldCheck size={19} className="accent" /></div>
    {state==="Open" ? <>
    <div className="row between wrap"><label htmlFor="lots">Whole lots</label><small>{formatUnits(remaining)} available</small></div>
    <div className="lot-control"><button className="button secondary" disabled={loading || !valid || lots==="1"} aria-label="Remove one lot" onClick={()=>change(String(Number(lots)-1))}>−</button>
      <input id="lots" inputMode="numeric" maxLength={8} value={lots} disabled={loading} onChange={event=>change(event.target.value)} />
      <button className="button secondary" aria-label="Add one lot" disabled={loading || !valid || BigInt(lots)>=remaining || lots==="99999999"} onClick={()=>change(String(Number(lots)+1))}>+</button></div>
    <div className="row between"><span className="muted">Price per lot</span><strong>{formatAda(launch.lotLovelace)}</strong></div>
    {!valid ? <ErrorNotice message="Choose whole lots within the remaining capacity."/> : <div className="stack checkout-review" aria-live="polite">
      <div className="row between"><span>Principal</span><strong>{formatAda(principal)}</strong></div>
      <div className="row between"><span>Refundable deposit</span><strong>{formatAda(launch.positionDeposit)}</strong></div>
      <div className="row between total"><span>Locked before fees</span><strong>{formatAda(principal+BigInt(launch.positionDeposit))}</strong></div>
      <div className="soft-panel stack"><div className="row"><LockKeyhole size={15}/>After finalization</div>
        <div className="row between wrap"><span>Success</span><strong className="positive row"><LaunchLogo launch={launch} size={22}/>{formatUnits(BigInt(lots)*BigInt(launch.lotTokens))} {launch.symbol}</strong></div>
        <small>Plus the {formatAda(launch.positionDeposit)} deposit. Principal goes to the treasury.</small>
        <div className="row between wrap"><span>Refund</span><strong>{formatAda(principal+BigInt(launch.positionDeposit))}</strong></div>
      </div><small><CircleHelp size={14}/> {app.demo?"Virtual amounts only. No network fees.":"Network fees and any extra output ADA appear at wallet review."}</small>
    </div>}</> : <div className="soft-panel stack"><h3>{state==="Full"?"Sale full · Awaiting close":state==="Resolved"?launch.status==="successful"?"Sale successful":"Sale below target":state}</h3><p>{state==="Resolved"?"Check your receipt for a claim or refund.":state==="Upcoming"?new Date(launch.opensAt).toUTCString():state==="Full"?"All lots are taken. Closes "+new Date(launch.closesAt).toUTCString():"Anyone can record the outcome after close."}</p><Link href="/portfolio" className="text-link">Track your contribution →</Link></div>}
    {success && <div role="status" className="notice success"><Check size={16} /> Virtual contribution recorded. <Link href="/portfolio">View positions</Link></div>}
    <ErrorNotice message={error} />
    {reviewed && state==="Open" && <>
      {expired ? <p role="status">This quote expired. Refresh it to check the latest sale terms.</p> :
        <div className="notice success">Quote ready · {reviewed.lots} lots · {formatAda(BigInt(reviewed.principal)+BigInt(reviewed.deposit))} before fees · Expires at {new Date(reviewed.expiresAt).toLocaleTimeString()}</div>}
      {launch.network === "demo"
        ? !expired && <button className="button primary full" onClick={simulate}>Simulate contribution <ArrowRight size={16} /></button>
        : app.launchesEnabled && <TransactionAction label="Review transaction" onConnect={onConnect} quoteExpiresAt={reviewed.expiresAt} onExpired={() => setExpired(true)} request={{ action: "contribute", saleId: launch.id, lots: reviewed.lots, stateTx: reviewed.stateTx ?? undefined, campaign }} />}
    </>}
    {state==="Open" && launch.network !== "demo" && !app.launchesEnabled && <LaunchServiceNotice />}
    {state==="Open" && <button className={`button ${reviewed && !expired ? "secondary" : "primary"} full`} disabled={!valid || loading || launch.status !== "open"} onClick={quote}>{loading ? "Reading sale state…" : reviewed ? "Refresh quote" : launch.status === "open" ? "Get contribution quote" : "Contributions closed"} <ArrowRight size={16} /></button>}
  </section>;
}
