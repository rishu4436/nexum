"use client";

import { LaunchLogo } from "./token-logo";
import { cleanDescription } from "@/lib/logos";
import Link from "next/link";
import { ArrowDownUp, ArrowLeft, ArrowRight, CircleAlert, Compass, ExternalLink, Gauge, Gift, LayoutGrid, Rocket, Wallet, X } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { amountForLots, formatAda, formatUnits, progress, shortId, type Launch } from "@/lib/domain";
import { useApp } from "./state";

export const navigation = [
  { href: "/", label: "Explore", icon: Compass }, { href: "/trade", label: "Trade", icon: ArrowDownUp },
  { href: "/launches", label: "Launches", icon: Rocket }, { href: "/portfolio", label: "Portfolio", icon: LayoutGrid },
  { href: "/boosters", label: "Booster", icon: Rocket },
  { href: "/rewards", label: "Rewards", icon: Gift },
];

export function Status({ value }: { value: string }) {
  const tone = ["successful", "verified", "confirmed", "open", "claimable"].includes(value) ? "good" :
    ["failed", "contradicted"].includes(value) ? "bad" : ["upcoming", "full", "awaiting finalization", "awaiting-close", "stale", "submitted", "refundable"].includes(value) ? "warn" : "neutral";
  return <span className={`status ${tone}`}><span />{value.replaceAll("-", " ")}</span>;
}

export function Brand() {
  return <Link href="/" className="brand" aria-label="NEXUM home"><img src="/brand/nexum-mark.svg" alt="" width="26" height="26" /><span>NEXUM</span></Link>;
}

export function Heading({ title, subtitle, children }: { title: string; subtitle?: string; children?: ReactNode }) {
  return <div className="page-heading"><div><h1>{title}</h1>{subtitle && <p>{subtitle}</p>}</div>{children}</div>;
}

export function Empty({ title, description, children }: { title: string; description: string; children?: ReactNode }) {
  return <div className="empty panel"><span className="empty-icon"><Gauge size={21} /></span><h3>{title}</h3><p>{description}</p>{children && <div className="row center">{children}</div>}</div>;
}

export function ErrorNotice({ message }: { message: string }) {
  return message ? <div className="notice error" role="alert"><CircleAlert size={17} /><span>{message}</span></div> : null;
}

export function Back({ href = "/launches", label = "Launches" }: { href?: string; label?: string }) {
  return <Link className="back" href={href}><ArrowLeft size={15} /> {label}</Link>;
}

export function Explorer({ tx, network }: { tx: string; network: string }) {
  if (network !== "preprod" && network!=="mainnet") return <code title={tx}>{shortId(tx, 7)}</code>;
  return <a className="source" href={`https://${network==="preprod"?"preprod.":""}cardanoscan.io/transaction/${tx}`} target="_blank" rel="noreferrer">{shortId(tx, 6)} <ExternalLink size={12} /></a>;
}

export function Modal({ title, children, onClose, suspended = false }: { title: string; children: ReactNode; onClose: () => void; suspended?: boolean }) {
  const element = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = element.current;
    if (!dialog) return;
    if (suspended && dialog.open) dialog.close();
    else if (!suspended && !dialog.open) dialog.showModal();
  }, [suspended]);
  return <dialog ref={element} className="modal" aria-label={title} onCancel={(event) => { event.preventDefault(); onClose(); }}>
    <div className="modal-head"><h2>{title}</h2><button className="icon-button" aria-label="Close" onClick={onClose}><X size={20} /></button></div><div className="modal-body">{children}</div>
  </dialog>;
}

export function WalletButton({ address, onClick }: { address?: string; onClick: () => void }) {
  return <button className="button secondary wallet-button" aria-label={address ? "Connected wallet" : "Connect wallet"} onClick={onClick}><Wallet size={16} /> <span>{address ? shortId(address, 5) : "Connect wallet"}</span></button>;
}

export function DemoEntry({ label = "Try demo", variant = "secondary" }: { label?: string; variant?: "secondary" | "glass" }) {
  const app = useApp();
  if (app.demo) return null;
  if (app.host.mode === "live") return app.host.demoUrl
    ? <a className={`button ${variant}`} href={app.host.demoUrl}>Open Demo site <ExternalLink size={14} /></a> : null;
  return <button className={`button ${variant}`} onClick={app.enterDemo}>{label}</button>;
}

export function Countdown({ closesAt }: { closesAt: number }) {
  const [now,setNow]=useState<number>();
  useEffect(()=>{
    setNow(Date.now());
    const timer=window.setInterval(()=>setNow(Date.now()),60000);
    return ()=>window.clearInterval(timer);
  },[]);
  if(now===undefined) return <span>—</span>;
  const hours = Math.max(0, Math.ceil((closesAt - now) / 3_600_000));
  return <span>{hours === 0 ? "Ended" : hours >= 24 ? `${Math.floor(hours / 24)}d ${hours % 24}h` : `${hours}h left`}</span>;
}

export function Funding({ launch }: { launch: Launch }) {
  const pct = progress(launch.raisedLots, launch.capLots);
  return <div className="funding">
    <div className="row between"><strong>{formatAda(amountForLots(launch.raisedLots, launch.lotLovelace))}</strong><span className="muted">{formatAda(amountForLots(launch.minLots, launch.lotLovelace))} target</span></div>
    <small>{formatUnits(launch.raisedLots)} of {formatUnits(launch.capLots)} lots · {pct}% of capacity</small>
    <div className="progress" role="progressbar" aria-label="Share of sale capacity" aria-valuenow={pct}><span style={{ width: `${pct}%` }} /></div>
  </div>;
}

export function LaunchCard({ launch, index }: { launch: Launch; index: number }) {

  return <article className="panel launch-card">
    <div className="row between"><LaunchLogo launch={launch} size={42}/><Status value={launch.status} /></div>
    <h3>{launch.name}</h3><p>{cleanDescription(launch.description)}</p>
    <Funding launch={launch} />
    <div className="row between launch-footer"><span>{formatUnits(launch.lotTokens)} {launch.symbol} / lot</span><Link className="text-link" href={`/launches/${launch.id}`}>View launch <ArrowRight size={15} /></Link></div>
  </article>;
}
