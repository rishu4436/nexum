"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, RefreshCw } from "lucide-react";
import { FEE_TREASURY, SETTLEMENT_MIN, summarizePoints, type FeeAccount } from "@/lib/alpha";
import { displayUnits } from "@/lib/swap";
import { walletMessage, type WalletSession } from "@/lib/wallet";
import { api, useApp, useData } from "./state";
import { ErrorNotice, Explorer, Modal } from "./ui";

type Invoice = { hash:string; receipt:string; cbor:string; amount:string; treasury:string; networkFee:string };
export function SwapRewards({onConnect}:{onConnect:()=>void}) {
  const app=useApp();
  const [version,refresh]=useState(0);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [review,setReview]=useState<{invoice:Invoice;wallet:WalletSession}|null>(null);
  const address=app.wallet?.address;
  const active=!!address && !app.demo && app.network==="preprod";
  const result=useData<FeeAccount>(active?"exchange/account?address="+encodeURIComponent(address!):null,version+app.revision,"refresh-and-error");
  const account=active?result.data:null;
  const summary=app.demo?summarizePoints(app.demo.swapFills??[],Date.now(),true):account?.points;
  const ada=app.demo?"Demo ADA":"tADA";
  const pending=account?.pendingOrders||account?.paymentHash;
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
  const progress=summary?.next?Math.min(100,Number(BigInt(summary.today.volume)*100n/BigInt(summary.next))):summary?100:0;
  return <section className="panel stack" aria-label="NEXUM swap points">
    <div className="row between wrap"><div><small>{app.demo?"Simulation":"Cardano Preprod"}</small><h2>NEXUM Points</h2></div>
      {active&&<button className="button secondary" disabled={busy} onClick={()=>refresh(v=>v+1)}><RefreshCw size={15}/> Refresh</button>}</div>
    <div className="stat-cards">
      <div className="panel stack tight"><small>15-day points</small><strong>{summary?.total??"—"}</strong></div>
      <div className="panel stack tight"><small>Points today · UTC</small><strong>{summary?.today.points??"—"} / 10</strong></div>
      <div className="panel stack tight"><small>Net eligible volume today</small><strong>{summary?displayUnits(summary.today.volume)+" "+ada:"—"}</strong></div>
      <div className="panel stack tight"><small>Expire at midnight UTC</small><strong>{summary?.expiring??"—"}</strong></div>
    </div>
    {summary&&<div className="stack tight"><small>{summary.next?"Next point at "+displayUnits(summary.next)+" "+ada+" in net purchases today":"Daily cap reached"}</small>
      <progress aria-label="Progress toward next point" max="100" value={progress} style={{width:"100%",accentColor:"var(--accent)"}}/></div>}
    <p>Buy {app.demo?"ARC with Demo ADA":"Preprod MIN with tADA"} through NEXUM. The first point takes 2 {ada} in daily buys after deducting same-day sales of the eligible asset. Each doubling adds one point, up to 10 per UTC day. Points expire after 15 UTC days. They have no cash value.</p>
    {!!summary?.days.some(day=>day.buys>0)&&<details><summary>Daily activity</summary><div className="table-scroll"><table><thead><tr><th>UTC date</th><th>Buys</th><th>Net volume</th><th>Points</th></tr></thead><tbody>
      {summary.days.filter(d=>d.buys||d.sold!=="0").map(d=><tr key={d.day}><td>{new Date(d.day).toISOString().slice(0,10)}</td><td>{d.buys}</td><td>{displayUnits(d.volume)} {ada}</td><td>{d.points}</td></tr>)}</tbody></table></div></details>}
    <section className="soft-panel stack"><h3>Swap fee statement</h3>
      <div className="row between wrap"><span>{app.demo?"Virtual fees paid":"Accrued platform fees"}</span>
        <strong>{app.demo?displayUnits(app.demo.simulatedFees??"0")+" "+ada:account?displayUnits(due)+" "+ada:"—"}</strong></div>
      {account&&<div className="row between"><span>Paid to NEXUM</span><b>{displayUnits(account.paid)} tADA</b></div>}
      <small>{app.demo?"Demo deducts 0.1% in virtual ADA on each completed swap.":"Each verified fill accrues 0.1% of the ADA bought or sold. At 2 tADA, settle the balance before your next order. Your wallet approves the exact payment and network fee."}</small>
      {account?.pendingOrders? <small>{account.pendingOrders} order(s) awaiting final chain evidence.</small>:null}
      {account?.paymentHash?<div className="row wrap"><span>Payment pending</span><Explorer tx={account.paymentHash} network="preprod"/>
        <button className="button secondary" disabled={busy} onClick={()=>void perform(async()=>{await api("exchange/fee-retry",{address});})}>Check or resend original payment</button></div>:
      active&&due>=SETTLEMENT_MIN&&<button className="button primary" disabled={busy} onClick={()=>void perform(async()=>{
        const wallet=app.wallet!;
        const invoice=await api<Invoice>("exchange/fee-review",{address:wallet.address,network:wallet.network,utxos:await wallet.getUtxos()});
        await wallet.validate();
        if(invoice.treasury!==FEE_TREASURY||BigInt(invoice.amount)!==due) throw new Error("The statement changed. Refresh before signing.");
        setReview({invoice,wallet});
      })}>Review fee payment</button>}
    </section>
    <ErrorNotice message={error||result.error}/>
    <div className="row wrap">{!app.demo&&!app.wallet&&<button className="button primary" onClick={onConnect}>Connect wallet</button>}<Link className="button secondary" href="/trade">Open Trade <ArrowUpRight size={14}/></Link></div>
    {review&&app.wallet===review.wallet&&<Modal title="Pay accrued swap fees" onClose={()=>{if(!busy)setReview(null);}}>
      <div className="stack"><h3>{displayUnits(review.invoice.amount)} tADA to NEXUM</h3><small>Preprod treasury</small><code className="break">{review.invoice.treasury}</code>
      <div className="row between"><span>Network fee</span><b>{displayUnits(review.invoice.networkFee)} tADA</b></div>
      <ErrorNotice message={error}/><button className="button primary" disabled={busy} onClick={()=>void perform(async()=>{
        await review.wallet.validate();
        const witnesses=await review.wallet.signTx(review.invoice.cbor);
        await api("exchange/fee-pay",{receipt:review.invoice.receipt,witnesses});setReview(null);
      })}>{busy?"Waiting for wallet…":"Sign fee payment"}</button></div>
    </Modal>}
  </section>;
}
