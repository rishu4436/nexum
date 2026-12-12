import { TokenLogo } from "./token-logo";
import type { TransactionObservation } from "@/lib/domain";
import { displayUnits, ticker, type SwapReview } from "@/lib/swap";
import { Explorer } from "./ui";

export function SwapAmounts({ swap }: { swap: SwapReview }) {
  const ada = swap.from === "tADA";
  return <div className="soft-panel stack">
    <div className="row between">You pay <strong>{displayUnits(swap.amount, ada ? undefined : swap.asset)} {ada ? "tADA" : ticker(swap.asset)}</strong></div>
    <div className="row between">Minimum received <strong>{displayUnits(swap.minimum, ada ? swap.asset : undefined)} {ada ? ticker(swap.asset) : "tADA"}</strong></div>
    {swap.feeVersion===1&&<small>NEXUM accrues 0.1% of the ADA traded on a verified fill. Open Rewards for your fee statement.</small>}
    <span className="small">Minswap V2 · 2 tADA batcher fee + 2 tADA returnable deposit</span>
    <code className="break small">{swap.asset}</code>
    <small>Order expires at {new Date(swap.expiry).toLocaleTimeString()}. Cancellation may take longer and cost up to 0.5 tADA in tips.</small>
  </div>;
}

export function SwapReceipt({ data }: { data: TransactionObservation }) {
  const { swap, execution } = data;
  if (!swap || data.status !== "confirmed") return null;
  const ada = swap.from === "tADA";
  return <div className="stack" role="status">
    <div className="row swap-progress"><strong className="row"><TokenLogo asset={ada?"lovelace":swap.asset} size={24}/>{ada ? "tADA" : ticker(swap.asset)}</strong><span className={execution?.state === "filled" ? "done" : ""} /><strong className="row"><TokenLogo asset={ada?swap.asset:"lovelace"} size={24}/>{ada ? ticker(swap.asset) : "tADA"}</strong></div>
    {execution?.state === "filled" && execution.received ? <><h3>Swap complete</h3><strong className="accent">Received {displayUnits(execution.received, ada ? swap.asset : undefined)} {ada ? ticker(swap.asset) : "tADA"}</strong></> :
      execution?.state === "returned" ? <h3>Input returned · No swap</h3> :
      <><h3>{execution?.state === "waiting" ? "Order placed · Awaiting Minswap" : "Order placed · Checking payout"}</h3>
        <p>Keep this transaction link. The order is confirmed and the payout is still unverified. Avoid placing it again.</p></>}
    <SwapAmounts swap={swap} />
    {execution?.tx && <div className="row">Order spend <Explorer network="preprod" tx={execution.tx} /></div>}
  </div>;
}
