import { z } from "zod";
import { description, quoteLaunch, saleTerms, statusAt, vestingTerms, type Launch, type Position } from "./domain";
import { demoMarkets } from "./markets";

export const DEMO_BALANCE = "2500000000";
const HOUR = 3_600_000;

const localAccount = z.string().trim().min(1).max(128);
export const simulatedDraft = z.object({
  metadata: description,
  terms: saleTerms.safeExtend({ treasury: localAccount }),
  vesting: vestingTerms.safeExtend({ beneficiary: localAccount }).optional(),
  logo: z.string().max(490000).regex(/^data:image\/(png|webp);base64,[A-Za-z0-9+/]+=*$/).optional(),
}).refine(({ terms, vesting }) => !vesting ||
  BigInt(vesting.units) + BigInt(terms.capLots) * BigInt(terms.lotTokens) <= BigInt(terms.supply),
  "Sale inventory and vesting exceed the fixed supply.");
const simulatedProject = simulatedDraft.safeExtend({ id: z.string().regex(/^demo-project-[0-9a-f]{32}$/) });

interface DemoState {
  booster?: import("./booster-demo").DemoBoost;
  projects?: z.infer<typeof simulatedProject>[];
  outcomes?: Record<string, "successful" | "failed">;
  swapFills?: import("./alpha").SwapFill[];
  simulatedFees?: string;
  pools?: Record<string, { ada:string; min:string }>;
  lastSwap?: { symbol:string; paid:string; received:string; time:number };
  startedAt: number;
  balance: string;
  positions: (Position & {campaign?:string; points?:number})[];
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

export function saveDemoProject(state: DemoState, draft: z.infer<typeof simulatedDraft>, now: number) {
  const project = simulatedProject.parse({ ...draft, id: "demo-project-" + crypto.randomUUID().replaceAll("-", "") });
  const symbol = project.metadata.symbol;
  if (project.terms.closesAt <= now) throw new Error("Choose a future closing time for the simulation.");
  if (["ADA", "TADA", "MIN"].includes(symbol) || demoMarkets.some(m => m.symbol === symbol) ||
      readDemoLaunches(state, now).some(s => s.symbol === symbol)) throw new Error("Choose a unique ticker for your virtual token.");
  return { ...state, projects: [project, ...(state.projects ?? [])] };
}

export function readDemoLaunches(state: DemoState, now = Date.now()): Launch[] {
  const samples = fixtures.map<Launch>((item) => ({
    id: item.id, name: item.name, symbol: item.symbol, description: item.description, network: "demo",
    status: state.outcomes?.[item.id] ?? item.status, policyId: "", assetNameHex: "", address: "", founder: "", treasury: "",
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
  if (!Array.isArray(state.projects)) return samples;
  for (const entry of state.projects) {
    const result = simulatedProject.safeParse(entry);
    if (!result.success) continue;
    const { id, metadata, terms, vesting } = result.data;
    const raisedLots = state.extra[id] ?? "0";
    samples.push({
      ...metadata, id, network: "demo", founder: "Demo wallet", treasury: terms.treasury,
      policyId: "", assetNameHex: "", address: "", stateTx: null, observedAt: now,
      status: statusAt(state.outcomes?.[id] ?? "open", terms.opensAt, terms.closesAt, now, BigInt(raisedLots) >= BigInt(terms.capLots)),
      supply: terms.supply, lotTokens: terms.lotTokens, lotLovelace: terms.lotLovelace, minLots: terms.minLots,
      capLots: terms.capLots, raisedLots, opensAt: terms.opensAt, closesAt: terms.closesAt,
      outstanding: "0", inventory: terms.capLots, positionDeposit: "3000000",
      claims: [
        { label: "Fixed supply", value: terms.supply + " virtual units", status: "declared", detail: "A local simulation. No token was minted." },
        { label: "Team vesting", value: vesting ? vesting.units + " units planned" : "None planned", status: "declared",
          detail: vesting ? "Simulated schedule for " + vesting.beneficiary + " ending " + new Date(vesting.endsAt).toUTCString() : "No team allocation was selected." },
        { label: "Liquidity", value: "Unknown", status: "unknown", detail: "This simulation has no trading pool." },
      ],
    });
  }
  return samples;
}

export function demoContribute(state: DemoState, sale: Launch, lots: string, now: number, receipt: string, campaign?:string, points = 0): DemoState {
  const current = readDemoLaunches(state, now).find(item => item.id === sale.id);
  if (!current || sale.network !== "demo" || state.positions.some(item => item.receipt === receipt)) throw new Error("Invalid simulated contribution");
  const quote = quoteLaunch(current, lots, now);
  const remaining = BigInt(state.balance) - BigInt(quote.principal) - BigInt(quote.deposit);
  if (remaining < 0n) throw new Error("Virtual balance is too low");
  return {
    ...state, balance: remaining.toString(),
    positions: [...state.positions, { launchId: sale.id, receipt, ...(campaign?{campaign, points}:{}), buyer: "Demo wallet", lots, principal: quote.principal, status: "locked" }],
    extra: { ...state.extra, [sale.id]: (BigInt(state.extra[sale.id] ?? "0") + BigInt(lots)).toString() },
  };
}

export function demoResolve(state: DemoState, receipt: string, outcome: "claimed" | "refunded"): DemoState {
  const position = state.positions.find((item) => item.receipt === receipt);
  const launch = readDemoLaunches(state).find((item) => item.id === position?.launchId);
  if (!position || !launch || ["claimed", "refunded"].includes(position.status)) throw new Error("Demo position is already resolved or unavailable");
  const result = outcome === "claimed" ? "successful" : "failed";
  if ((launch.status === "successful" || launch.status === "failed") && launch.status !== result) {
    throw new Error("This simulation already recorded a different sale outcome.");
  }
  const ada = BigInt(state.balance) + BigInt(launch.positionDeposit) + (outcome === "refunded" ? BigInt(position.principal) : 0n);
  const tokens = BigInt(state.tokens[launch.symbol] ?? "0") + BigInt(position.lots) * BigInt(launch.lotTokens);
  return {
    ...state, balance: ada.toString(), outcomes: { ...state.outcomes, [launch.id]: result },
    positions: state.positions.map(item => {
      if (item.launchId !== launch.id || item.status === "claimed" || item.status === "refunded") return item;
      return { ...item, status: item.receipt === receipt ? outcome : result === "failed" ? "refundable" : "claimable",
        points: result === "failed" ? 0 : item.points };
    }),
    tokens: outcome === "claimed" ? { ...state.tokens, [launch.symbol]: tokens.toString() } : state.tokens,
  };
}

export type { DemoState };
