import { TokenLogo } from "./token-logo";
import type { TransactionObservation } from "@/lib/domain";
import { displayUnits, type SwapReview } from "@/lib/swap";
import { assetSymbol } from "@/lib/markets";
import { formatToken } from "@/lib/token-units";
import { useTokenDecimals } from "./token-decimals";
import { useApp } from "./state";
import { Explorer } from "./ui";

function useReceiptToken(asset?:string) {
  const app=useApp();
  const {decimals,loading}=useTokenDecimals(asset,app.demo?"demo":app.network);
  const label=asset ? assetSymbol(asset)+(decimals===null&&!loading?" (raw units)":"") : "";
  const adaLabel=app.demo?"Demo ADA":app.network==="mainnet"?"ADA":"tADA";
  return {label,adaLabel,network:app.network,format:(value:string)=>loading?"…":formatToken(value,decimals)};
}

export function SwapAmounts({ swap }: { swap: SwapReview }) {
  const {label,adaLabel,format}=useReceiptToken(swap.asset);
  const ada = swap.from === "tADA";
  return <div className="soft-panel stack">
    <div className="row between">You pay <strong>{ada ? displayUnits(swap.amount) : format(swap.amount)} {ada ? adaLabel : label}</strong></div>
    <div className="row between">Minimum received <strong>{ada ? format(swap.minimum) : displayUnits(swap.minimum)} {ada ? label : adaLabel}</strong></div>
    {swap.feeVersion===1&&<small>NEXUM accrues 0.1% of the ADA traded on a verified fill. Open Rewards for your fee statement.</small>}
    <span className="small">Minswap V2 · 2 {adaLabel} batcher fee + 2 {adaLabel} returnable deposit</span>
    <code className="break small">{swap.asset}</code>
    <small>Order expires at {new Date(swap.expiry).toLocaleTimeString()}. Cancellation may take longer and cost up to 0.5 {adaLabel} in tips.</small>
  </div>;
}

export function SwapReceipt({ data }: { data: TransactionObservation }) {
  const { swap, execution } = data;
  const {label,adaLabel,format,network}=useReceiptToken(swap?.asset);
  if (!swap || data.status !== "confirmed") return null;
  const ada = swap.from === "tADA";
  return <div className="stack" role="status">
    <div className="row swap-progress"><strong className="row"><TokenLogo asset={ada?"lovelace":swap.asset} size={24}/>{ada ? adaLabel : label}</strong><span className={execution?.state === "filled" ? "done" : ""} /><strong className="row"><TokenLogo asset={ada?swap.asset:"lovelace"} size={24}/>{ada ? label : adaLabel}</strong></div>
    {execution?.state === "filled" && execution.received ? <><h3>Swap complete</h3><strong className="accent">Received {ada ? format(execution.received) : displayUnits(execution.received)} {ada ? label : adaLabel}</strong></> :
      execution?.state === "returned" ? <h3>Input returned · No swap</h3> :
      <><h3>{execution?.state === "waiting" ? "Order placed · Awaiting Minswap" : "Order placed · Checking payout"}</h3>
        <p>Keep this transaction link. The order is confirmed and the payout is still unverified. Avoid placing it again.</p></>}
    <SwapAmounts swap={swap} />
    {execution?.tx && <div className="row">Order spend <Explorer network={network} tx={execution.tx} /></div>}
  </div>;
}
