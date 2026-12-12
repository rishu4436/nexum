import { quoteLaunch, type Launch, type Position } from "./domain";

export const DEMO_BALANCE = "2500000000";
const HOUR = 3_600_000;

interface DemoState {
  swapFills?: import("./alpha").SwapFill[];
  simulatedFees?: string;
  pools?: Record<string, { ada:string; min:string }>;
  lastSwap?: { symbol:string; paid:string; received:string; time:number };
  startedAt: number;
  balance: string;
  positions: (Position & {campaign?:string})[];
  extra: Record<string, string>;
  tokens: Record<string, string>;
}

export function newDemo(now: number): DemoState {
  return { startedAt: now, balance: DEMO_BALANCE, positions: [], extra: {}, tokens: {} };
}

const fixtures = [
  { id: "demo-arc", name: "Arcline Protocol", symbol: "ARC", description: "A fixed-price launch for a community-governed liquidity and routing protocol.", raised: "650", target: "1000", cap: "2000", price: "10000000", lot: "50", status: "open" },
  { id: "demo-canopy", name: "Canopy Markets", symbol: "CNPY", description: "A treasury-backed experiment in open market data and verifiable liquidity.", raised: "240", target: "400", cap: "800", price: "5000000", lot: "25", status: "open" },
  { id: "demo-cinder", name: "Cinder Network", symbol: "CND", description: "A completed launch showing an underfunded sale and its independent refund path.", raised: "180", target: "600", cap: "1200", price: "2000000", lot: "10", status: "failed" },
] as const;

export function readDemoLaunches(state: DemoState): Launch[] {
  return fixtures.map((item) => ({
    id: item.id, name: item.name, symbol: item.symbol, description: item.description, network: "demo",
    status: item.status, policyId: "", assetNameHex: "", address: "", founder: "", treasury: "",
    supply: (BigInt(item.cap) * BigInt(item.lot) * 2n).toString(), lotTokens: item.lot,
    lotLovelace: item.price, minLots: item.target, capLots: item.cap,
    raisedLots: (BigInt(item.raised) + BigInt(state.extra[item.id] ?? "0")).toString(),
    outstanding: "0", inventory: item.cap, positionDeposit: "3000000",
    opensAt: state.startedAt - 48 * HOUR, closesAt: state.startedAt + (item.status === "failed" ? -4 : 26) * HOUR,
    observedAt: state.startedAt, stateTx: null,
    claims: [
      { label: "Fixed supply", value: "Demo issuance", status: "declared", detail: "This isolated example has no policy ID or on-chain evidence." },
      { label: "Team vesting", value: "Example schedule", status: "declared", detail: "The sample shows how a schedule would be displayed." },
      { label: "Liquidity", value: "Unknown", status: "unknown", detail: "No liquidity evidence is available in demo mode." },
    ],
  }));
}

export function demoContribute(state: DemoState, sale: Launch, lots: string, now: number, receipt: string, campaign?:string): DemoState {
  const quote = quoteLaunch(sale, lots, now);
  const remaining = BigInt(state.balance) - BigInt(quote.principal) - BigInt(quote.deposit);
  if (remaining < 0n) throw new Error("Virtual balance is too low");
  return {
    ...state, balance: remaining.toString(),
    positions: [...state.positions, { launchId: sale.id, receipt, ...(campaign?{campaign}:{}), buyer: "Demo wallet", lots, principal: quote.principal, status: "locked" }],
    extra: { ...state.extra, [sale.id]: (BigInt(state.extra[sale.id] ?? "0") + BigInt(lots)).toString() },
  };
}

export function demoResolve(state: DemoState, receipt: string, outcome: "claimed" | "refunded"): DemoState {
  const position = state.positions.find((item) => item.receipt === receipt);
  const launch = readDemoLaunches(state).find((item) => item.id === position?.launchId);
  if (!position || !launch || ["claimed", "refunded"].includes(position.status)) throw new Error("Demo position is already resolved or unavailable");
  const ada = BigInt(state.balance) + BigInt(launch.positionDeposit) + (outcome === "refunded" ? BigInt(position.principal) : 0n);
  const tokens = BigInt(state.tokens[launch.symbol] ?? "0") + BigInt(position.lots) * BigInt(launch.lotTokens);
  return {
    ...state, balance: ada.toString(),
    positions: state.positions.map((item) => item.receipt === receipt ? { ...item, status: outcome } : item),
    tokens: outcome === "claimed" ? { ...state.tokens, [launch.symbol]: tokens.toString() } : state.tokens,
  };
}

export type { DemoState };
