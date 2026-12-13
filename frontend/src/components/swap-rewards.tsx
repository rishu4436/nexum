"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, RefreshCw } from "lucide-react";
import { demoCode, demoCreditKey } from "@/lib/referral";
import { CopyValue } from "./token-board";
import { FEE_TREASURY, REFERRAL_POINTS, SETTLEMENT_MIN, summarizePoints, type FeeAccount } from "@/lib/alpha";
import { displayUnits } from "@/lib/swap";
import { walletMessage, type WalletSession } from "@/lib/wallet";
import { api, useApp, useData } from "./state";
import { ErrorNotice, Explorer, Modal } from "./ui";

type Invoice = { split?:{address:string;gross:string;share:string}; hash:string; receipt:string; cbor:string; amount:string; treasury:string; networkFee:string };
export function SwapRewards({onConnect}:{onConnect:()=>void}) {
  const app=useApp();
  const [version,refresh]=useState(0);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [review,setReview]=useState<{invoice:Invoice;wallet:WalletSession}|null>(null);
  const address=app.wallet?.address;
  const active=!!address && !app.demo && app.network!=="yaci";
  const result=useData<FeeAccount>(active?"exchange/account?address="+encodeURIComponent(address!):null,version+app.revision,"refresh-and-error");
  const account=active?result.data:null;
  const summary=app.demo?summarizePoints(app.demo.swapFills??[],Date.now(),true):account?.points;
  const network=app.network==="mainnet"?"Mainnet":app.network==="preprod"?"Preprod":"Local";
  const ada=app.demo?"Demo ADA":app.network==="mainnet"?"ADA":"tADA";
  const pending=account?.pendingOrders||account?.paymentHash||account?.referrals.pending||summary?.unpriced;
  const code=app.demo?demoCode(app.demo.startedAt):account?.referralCode;
  const [origin,setOrigin]=useState("");
  const [practicePoints,setPracticePoints]=useState(0);
  useEffect(()=>{
    setOrigin(location.origin);
    if(!code || !app.demo) return;
    const key=demoCreditKey(code);
    const read=()=>setPracticePoints(localStorage.getItem(key)==="1"?REFERRAL_POINTS:0);
    read(); window.addEventListener("storage",read);
    return ()=>window.removeEventListener("storage",read);
  },[code,!!app.demo]);
  const link=origin && code ? origin+"/trade?"+(app.demo?"demo=1&practice=":"ref=")+code : "";
  const nexum=app.demo?practicePoints:account?.referrals.points;
  const qualified=app.demo?practicePoints/REFERRAL_POINTS:account?.referrals.qualified;
  useEffect(()=>{
    if(!active||!pending) return;
    const timer=setInterval(()=>{if(!document.hidden)refresh(v=>v+1);},25000);
    return ()=>clearInterval(timer);
  },[pending,active]);
  useEffect(()=>{setReview(null);setError("");},[address]);
  async function perform(task:()=>Promise<void>) {
    if(busy)return;
    setBusy(true);setError("");
    try{await task();}catch(e){setError(walletMessage(e));}finally{setBusy(false);refresh(v=>v+1);}
  }
  const due=BigInt(account?.owed??0);
  const payable=BigInt(account?.payable??due);
  const progress=summary?.next?Math.min(100,Number(BigInt(summary.today.volume)*100n/BigInt(summary.next))):summary?100:0;
  return <><section className="panel stack" aria-label="NEXUM Points">
    <div><small>{app.demo?"Simulation":network+" referral campaign"}</small><h2>NEXUM Points</h2></div>
    <div className="stat-cards">
      <div className="panel stack tight"><small>Lifetime referral points</small><strong>{nexum??"—"}</strong></div>
      <div className="panel stack tight"><small>Qualified wallets</small><strong>{qualified??"—"}</strong></div>
      <div className="panel stack tight"><small>Awaiting first purchase</small><strong>{app.demo?0:account?.referrals.pending??"—"}</strong></div>
    </div>
    <p>Invite a new wallet to NEXUM. Earn {REFERRAL_POINTS} NEXUM Point when its first referred purchase fills. This balance tracks participation for NEXUM’s own future TGE.</p>
    {link?<div className="stack tight"><label className="field">Your {app.demo?"practice":"referral"} link<input value={link} readOnly onFocus={e=>e.currentTarget.select()}/></label>
      <div className="row wrap"><CopyValue value={link} label="Copy referral link"/>{app.demo&&<a href={link} target="_blank" rel="noopener" className="text-link">Try as a referred friend ↗</a>}</div></div>
      :!app.demo&&!app.wallet&&<button className="button primary" onClick={onConnect}>Connect for your referral link</button>}
    <small>{app.demo?"Practice with a separate virtual wallet in a new tab of this browser.":"An invite attaches at the new wallet’s first signed order. Each payment credential can qualify once."}{!app.demo&&app.network==="preprod"&&" Preprod records test participation."}</small>
  </section>
  <section className="panel stack" aria-label="Alpha Points">
    <div className="row between wrap"><div><small>{app.demo?"Simulation":"Cardano "+network}</small><h2>Alpha Points</h2></div>
      {active&&<button className="button secondary" disabled={busy} onClick={()=>refresh(v=>v+1)}><RefreshCw size={15}/> Refresh</button>}</div>
    <div className="stat-cards">
      <div className="panel stack tight"><small>15-day Alpha balance</small><strong>{summary?.total??"—"}</strong></div>
      <div className="panel stack tight"><small>Alpha today · UTC</small><strong>{summary?.today.points??"—"}</strong></div>
      <div className="panel stack tight"><small>Purchase volume today · USD equivalent</small><strong>{summary?"$"+displayUnits(summary.today.volume):"—"}</strong></div>
      <div className="panel stack tight"><small>Expire at midnight UTC</small><strong>{summary?.expiring??"—"}</strong></div>
    </div>
    {summary&&<div className="stack tight"><small>Next point at ${displayUnits(summary.next)} in purchases today</small>
      <progress aria-label="Progress toward next point" max="100" value={progress} style={{width:"100%",accentColor:"var(--accent)"}}/></div>}
    <p>Projects can use Alpha Points for future token sales and airdrops. Confirmed purchases earn 1 point at $2 per UTC day, then one more for every doubling. Daily points have no cap and stay in your balance for 15 UTC days.</p>
    <small>{app.demo?"Demo uses a fixed $1 reference per virtual ADA.":"Purchase volume uses the last completed hourly ADA/USD close from Coinbase at execution."}</small>
    {!!summary?.unpriced&&<small role="status">{summary.unpriced} confirmed purchase(s) awaiting a reference price.</small>}
    {!!summary?.days.some(day=>day.buys>0)&&<details><summary>Daily activity</summary><div className="table-scroll"><table><thead><tr><th>UTC date</th><th>Buys</th><th>USD equivalent</th><th>Alpha Points</th></tr></thead><tbody>
      {summary.days.filter(d=>d.buys).map(d=><tr key={d.day}><td>{new Date(d.day).toISOString().slice(0,10)}</td><td>{d.buys}</td><td>${displayUnits(d.volume)}</td><td>{d.points}</td></tr>)}</tbody></table></div></details>}
    <section className="soft-panel stack"><h3>Swap fee statement</h3>
      <div className="row between wrap"><span>{app.demo?"Virtual fees paid":"Accrued platform fees"}</span>
        <strong>{app.demo?displayUnits(app.demo.simulatedFees??"0")+" "+ada:account?displayUnits(due)+" "+ada:"—"}</strong></div>
      {account&&<div className="row between"><span>Total fees paid</span><b>{displayUnits(account.paid)} {ada}</b></div>}
      <small>{app.demo?"Demo deducts 0.1% in virtual ADA on each completed swap.":"Each verified fill accrues 0.1% of the ADA bought or sold. Settle from 2 "+ada+" per creator or separately for ordinary swaps. Your wallet approves the exact payment and network fee."}</small>
      {!!account?.creatorCount&&<details className="stack"><summary>Creator-linked fees</summary>
        <small>Each balance includes both shares. At settlement the largest eligible creator balance splits 50/50, rounded down for the creator. Ordinary fees go to NEXUM. Smaller balances carry forward.</small>
        <strong>{account.creatorCount} open creator balance(s)</strong>
        <small>{payable>=SETTLEMENT_MIN?"Ready to settle: "+displayUnits(payable)+" "+ada:"No balance has reached the settlement minimum yet."}</small>
      </details>}
      {account?.pendingOrders? <small>{account.pendingOrders} order(s) awaiting final chain evidence.</small>:null}
      {account?.paymentHash?<div className="row wrap"><span>Payment pending</span><Explorer tx={account.paymentHash} network={app.network}/>
        <button className="button secondary" disabled={busy} onClick={()=>void perform(async()=>{await api("exchange/fee-retry",{address});})}>Check or resend original payment</button></div>:
      active&&payable>=SETTLEMENT_MIN&&<button className="button primary" disabled={busy} onClick={()=>void perform(async()=>{
        const wallet=app.wallet!;
        const invoice=await api<Invoice>("exchange/fee-review",{address:wallet.address,network:wallet.network,utxos:await wallet.getUtxos()});
        await wallet.validate();
        if(invoice.treasury!==(app.network==="mainnet"?app.health?.treasury:FEE_TREASURY)||BigInt(invoice.amount)!==payable||
          invoice.split?.share!==account?.creatorShare||
          (invoice.split && (BigInt(invoice.split.gross)>payable||BigInt(invoice.split.gross)<SETTLEMENT_MIN||BigInt(invoice.split.gross)/2n!==BigInt(invoice.split.share)))) throw new Error("The statement changed. Refresh before signing.");
        setReview({invoice,wallet});
      })}>Review fee payment</button>}
    </section>
    <ErrorNotice message={error||result.error}/>
    <div className="row wrap">{!app.demo&&!app.wallet&&<button className="button primary" onClick={onConnect}>Connect wallet</button>}<Link className="button secondary" href="/trade">Open Trade <ArrowUpRight size={14}/></Link></div>
    {review&&app.wallet===review.wallet&&<Modal title="Pay accrued swap fees" onClose={()=>{if(!busy)setReview(null);}}>
      <div className="stack"><h3>{displayUnits(review.invoice.amount)} {ada} total platform fee</h3>
      {review.invoice.split&&<><strong>Creator receives {displayUnits(review.invoice.split.share)} {ada}</strong>
        <code className="break">{review.invoice.split.address}</code>
        <small>Included in your existing fee. This payment sends both shares together.</small></>}
      <strong>NEXUM receives {displayUnits(String(BigInt(review.invoice.amount)-BigInt(review.invoice.split?.share??0)))} {ada}</strong>
      <small>{app.network} treasury</small><code className="break">{review.invoice.treasury}</code>
      <div className="row between"><span>Network fee</span><b>{displayUnits(review.invoice.networkFee)} {ada}</b></div>
      <ErrorNotice message={error}/><button className="button primary" disabled={busy} onClick={()=>void perform(async()=>{
        await review.wallet.validate();
        const witnesses=await review.wallet.signTx(review.invoice.cbor);
        await api("exchange/fee-pay",{receipt:review.invoice.receipt,witnesses});setReview(null);
      })}>{busy?"Waiting for wallet…":"Sign fee payment"}</button></div>
    </Modal>}
  </section></>;
}
