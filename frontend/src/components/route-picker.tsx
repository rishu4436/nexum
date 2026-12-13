"use client";
import { useEffect, useMemo, useState } from "react";
import { ExternalLink } from "lucide-react";
import { betterRoute, providerUrl, routeInput, type RouteInput, type RouteQuote, type RouteResponse } from "@/lib/routing";
import type { Pool } from "@/lib/swap";
import { formatToken } from "@/lib/token-units";
import { api } from "./state";
import { Modal } from "./ui";

interface Options {
  enabled: boolean;
  pool?: Pool | null;
  amount: bigint | null;
  buy: boolean;
  decimals: number | null;
  token: string;
  slippage: number;
  revision: number;
  preferDirect: boolean;
}

const ada = (value: string | null) => value === null ? "Unknown" : formatToken(value, 6) + " ADA";
const matches = (result: RouteResponse, input: RouteInput) =>
  result.expiresAt > Date.now() && result.request.asset === input.asset && result.request.side === input.side &&
  result.request.amount === input.amount && result.request.slippage === input.slippage && result.request.decimals === input.decimals;

function compare(input: RouteInput) {
  let timer: ReturnType<typeof setTimeout>;
  const timeout = new Promise<null>(resolve => { timer = setTimeout(() => resolve(null), 9000); });
  return Promise.race([api<RouteResponse>("exchange/routes", input), timeout])
    .then(result => result && matches(result, input) ? result : null)
    .catch(() => null)
    .finally(() => clearTimeout(timer));
}

// Keep external selection outside the transaction builder. Remote estimates
// can only lead to a fresh provider review, never to a wallet action.
export function useRoutePicker({enabled, pool, amount, buy, decimals, token, slippage, revision, preferDirect}: Options) {
  const [pinned, pin] = useState<boolean>();
  const direct = pinned ?? preferDirect;
  const [record, setRecord] = useState<{ key: string; result: RouteResponse | null }>();
  const request = useMemo(() => {
    if (!enabled || !pool || !amount || direct) return null;
    const parsed = routeInput.safeParse({ asset: pool.asset, amount: String(amount), side: buy ? "buy" : "sell", slippage, decimals });
    return parsed.success ? parsed.data : null;
  }, [enabled, pool, amount, buy, slippage, decimals, direct]);
  const key = request ? JSON.stringify([request, pool?.ref, pool?.observedAt, revision]) : "";
  useEffect(() => {
    if (!request) { setRecord(undefined); return; }
    let current = true;
    let expiry: ReturnType<typeof setTimeout>;
    const timer = setTimeout(async () => {
      const result = await compare(request);
      if (!current) return;
      setRecord({ key, result });
      if (result) expiry = setTimeout(() => setRecord({ key, result: null }), result.expiresAt - Date.now());
    }, 400);
    return () => { current = false; clearTimeout(timer); clearTimeout(expiry); };
  }, [request, key]);

  const result = record?.key === key ? record?.result : undefined;
  const ready = result && result.expiresAt > Date.now() && pool && pool.observedAt + 180_000 > Date.now();
  const selected = ready && request ? betterRoute(request, pool, result.routes) : null;
  const menu = enabled && <>
    <div className="row between wrap">
      <strong>Routing</strong>
      <div className="segmented" aria-label="Swap routing">
        <button type="button" aria-pressed={!direct} onClick={() => pin(false)}>Auto</button>
        <button type="button" aria-pressed={direct} onClick={() => pin(true)}>Direct</button>
      </div>
    </div>
    <small role="status">
      {direct ? "Direct Minswap V2 · NEXUM wallet review" : !request ? "Enter a valid order to compare routes." :
        result === undefined ? "Comparing routes · Direct remains available" :
        ready && result.routes.length ? (1 + result.routes.length) + " estimates · " +
          (buy ? "Tokens per ADA spent" : "ADA after route fees") + " · Network fees excluded" :
          "Direct only · No fresh external estimate"}
    </small>
  </>;
  return {
    direct, menu, selected, comparing: !!request && result === undefined,
    review: selected && request && pool
      ? <ExternalReview key={key + selected.provider} request={request} initial={selected} pool={pool} token={token}/>
      : null,
  };
}

export function ExternalTerms({quote}: {quote: RouteQuote}) {
  const input = quote.paths.reduce((sum, path) => sum + BigInt(path.input), 0n);
  return <>
    <div className="row between wrap"><span>Route fees</span><strong>{ada(quote.fees)}</strong></div>
    <div className="row between wrap"><span>Returnable deposit</span><strong>{ada(quote.deposit)}</strong></div>
    <div className="route-bar stack">
      <strong>{quote.provider} · External</strong>
      {quote.paths.map((path, index) => <small key={index}>
        {quote.paths.length > 1 && (Number(BigInt(path.input) * 10000n / input) / 100) + "% · "}{path.venues.join(" → ")}
      </small>)}
    </div>
    <small>Sign at {quote.provider}. External trades earn no NEXUM points or Booster credit. Network fees are extra.</small>
  </>;
}

function ExternalReview({request, initial, pool, token}: {
  request: RouteInput; initial: RouteQuote; pool: Pool; token: string;
}) {
  const [review, setReview] = useState<{ quote: RouteQuote; until: number }>();
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const buy = request.side === "buy";
  const pay = formatToken(request.amount, buy ? 6 : request.decimals) + " " + (buy ? "ADA" : token);
  const output = (value: string) => formatToken(value, buy ? request.decimals : 6) + " " + (buy ? token : "ADA");
  useEffect(() => {
    if (!review) return;
    const timer = setTimeout(() => { setReview(undefined); setMessage("Estimate expired. Review again."); }, review.until - Date.now());
    return () => clearTimeout(timer);
  }, [review]);

  async function refresh() {
    setPending(true);
    setMessage("");
    try {
      const next = await compare(request);
      if (!next || pool.observedAt + 180_000 <= Date.now()) {
        setMessage("Cannot refresh this route. Refresh the pool quote or choose Direct.");
        return;
      }
      const picked = betterRoute(request, pool, next.routes);
      if (!picked || picked.provider !== initial.provider) {
        setMessage("The route changed. Refresh the pool quote or choose Direct.");
        return;
      }
      setReview({ quote: picked, until: next.expiresAt });
    } catch { setMessage("Cannot refresh this route. Retry or choose Direct."); }
    finally { setPending(false); }
  }

  return <>
    <button className="button primary" disabled={pending} onClick={refresh}>
      {pending ? "Refreshing estimate…" : "Review " + initial.provider + " route"}
    </button>
    {message && <small role="alert">{message}</small>}
    {review && <Modal title={"Review " + review.quote.provider + " route"} onClose={() => setReview(undefined)}>
      <div className="stack">
        <strong>Cardano Mainnet · {pay} → {output(review.quote.expected)}</strong>
        <div>Minimum at {request.slippage / 100}% slippage · {output(review.quote.minimum)}</div>
        <ExternalTerms quote={review.quote}/>
        <code className="break">{request.asset}</code>
        <small>The provider calculates a new quote. Check the asset ID, amount, route, slippage, minimum and all fees there. NEXUM cannot track this order.</small>
        <a className="button primary" target="_blank" rel="noopener noreferrer" href={providerUrl(review.quote.provider, request)}
          onClick={event => { if (Date.now() >= review.until) event.preventDefault(); setReview(undefined); }}>
          Continue to {review.quote.provider} <ExternalLink size={16}/>
        </a>
      </div>
    </Modal>}
  </>;
}
