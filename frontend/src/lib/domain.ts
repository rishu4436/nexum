import { z } from "zod";

export const chainName = z.enum(["preprod", "yaci", "mainnet"]);
export type ChainName = z.infer<typeof chainName>;
export const hash = z.string().regex(/^[0-9a-f]{64}$/);
export const policy = z.string().regex(/^[0-9a-f]{56}$/);
export const quantity = z.string().regex(/^(0|[1-9]\d{0,18})$/);
export const positive = quantity.refine((value) => value !== "0", "Enter a positive amount");
export const paymentAddress = z.string().regex(/^addr_test1[0-9a-z]{30,110}$/);
export const launchId = z.string().regex(/^(preprod|yaci)-(?:v2-)?[0-9a-f]{64}-(0|[1-9]\d{0,4})$/);
export const assetId = z.string().regex(/^[0-9a-f]{56}([0-9a-f]{2}){0,32}$/);
export const safeSlug = z.string().regex(/^[a-z0-9][a-z0-9-]{1,47}$/);

export const websiteUrl = z.string().trim().max(160).url().refine(value => {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password && url.hostname.includes(".");
  } catch { return false; }
}, "Use a public HTTPS website");
export const xHandle = z.string().trim().regex(/^[A-Za-z0-9_]{1,15}$/, "Enter the X handle without @");
export const description = z.object({
  website: websiteUrl.optional(), x: xHandle.optional(),
  name: z.string().trim().min(2).max(70),
  symbol: z.string().trim().regex(/^[A-Z0-9]{2,12}$/),
  description: z.string().trim().min(10).max(360),
});

export const saleTerms = z.object({
  name: z.string().trim().regex(/^[A-Za-z0-9_-]{1,31}$/).refine((name) => name !== "NEXUM_STATE"),
  supply: positive,
  lotTokens: positive,
  lotLovelace: positive,
  minLots: positive,
  capLots: positive,
  opensAt: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
  closesAt: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  treasury: paymentAddress,
}).superRefine((terms, context) => {
  if (BigInt(terms.minLots) > BigInt(terms.capLots)) context.addIssue({ code: "custom", path: ["capLots"], message: "Cap must be at least the minimum target" });
  if (BigInt(terms.capLots) * BigInt(terms.lotTokens) > BigInt(terms.supply)) context.addIssue({ code: "custom", path: ["supply"], message: "The sale allocation exceeds the fixed supply" });
  if (BigInt(terms.lotLovelace) < 2_000_000n) context.addIssue({ code: "custom", path: ["lotLovelace"], message: "Each lot must cost at least 2 ADA" });
  if (terms.closesAt <= terms.opensAt) context.addIssue({ code: "custom", path: ["closesAt"], message: "The close must be after the opening" });
});

export const vestingTerms = z.object({
  beneficiary: paymentAddress, units: positive,
  startsAt: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
  endsAt: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  recoveryAt: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
}).refine(({ startsAt, endsAt, recoveryAt }) => startsAt < endsAt && endsAt < recoveryAt,
  "Use increasing start, end, and recovery times");

export type SaleTerms = z.infer<typeof saleTerms>;
export type VestingTerms = z.infer<typeof vestingTerms>;
export type ProjectDescription = z.infer<typeof description>;
export type SaleStatus = "upcoming" | "open" | "awaiting-close" | "successful" | "failed";
export type ClaimStatus = "verified" | "declared" | "unknown" | "contradicted" | "stale";

export interface PassportClaim {
  label: string;
  value: string;
  status: ClaimStatus;
  detail: string;
  txHash?: string;
}

export interface Launch extends ProjectDescription {
  id: string;
  network: ChainName | "demo";
  status: SaleStatus;
  policyId: string;
  assetNameHex: string;
  address: string;
  founder: string;
  treasury: string;
  supply: string;
  lotTokens: string;
  lotLovelace: string;
  minLots: string;
  capLots: string;
  raisedLots: string;
  outstanding: string;
  inventory: string;
  positionDeposit: string;
  opensAt: number;
  closesAt: number;
  observedAt: number;
  stateTx: string | null;
  claims: PassportClaim[];
}

export interface Position {
  launchId: string;
  receipt: string;
  buyer: string;
  lots: string;
  principal: string;
  status: "locked" | "claimable" | "refundable" | "claimed" | "refunded" | "pending";
  txHash?: string;
  contributionHash?: string;
  observation?: "verified" | "pending" | "unavailable";
  observedAt?: number;
}

export interface BeneficiaryVesting {
  launchId: string;
  originalHash: string;
  originalIndex: number;
  currentRef?: string;
  resolutionHash?: string;
  policyId: string;
  assetNameHex: string;
  name: string;
  beneficiary: string;
  allocation: string;
  remaining: string | null;
  claimable: string | null;
  startsAt: number;
  endsAt: number;
  recoveryAt: number;
  status: "not-started" | "vesting" | "fully-vested" | "claimed" | "recovered" | "unavailable";
}

export interface Quote {
  saleId: string;
  network: Launch["network"];
  lots: string;
  principal: string;
  allocation: string;
  deposit: string;
  expiresAt: number;
  stateTx: string | null;
}

export interface PreparedTransaction {
  swap?: import("./swap").SwapReview;
  id: string;
  hash: string;
  cbor: string;
  title: string;
  fee: string;
  expiresAt: number;
  ledgerExpiresAt?: number | null;
  collateral?: string;
  outputs: { address: string; value: { unit: string; quantity: string }[] }[];
}

export interface TransactionObservation {
  swap?: import("./swap").SwapReview;
  execution?: import("./swap").Execution;
  hash: string;
  status: string;
  observation?: string | null;
  observedAt?: number | null;
  canRetry?: boolean;
  saleId?: string;
  receipt?: string;
}

const ADA = 1_000_000n;

export function parseAda(value: string): bigint {
  if (!/^\d{1,11}(\.\d{1,6})?$/.test(value)) throw new Error("Enter ADA with up to six decimal places");
  const [whole, fraction = ""] = value.split(".");
  return BigInt(whole) * ADA + BigInt(fraction.padEnd(6, "0"));
}

export function formatUnits(value: string | bigint): string {
  return BigInt(value).toLocaleString("en-US");
}

export function formatAda(value: string | bigint): string {
  const total = BigInt(value);
  const sign = total < 0n ? "−" : "";
  const units = total < 0n ? -total : total;
  const fraction = (units % ADA).toString().padStart(6, "0").replace(/0+$/, "");
  return `${sign}${formatUnits(units / ADA)}${fraction ? `.${fraction}` : ""} ADA`;
}

export function amountForLots(lots: string | bigint, perLot: string | bigint): string {
  return (BigInt(lots) * BigInt(perLot)).toString();
}

export function progress(raised: string, target: string): number {
  if (BigInt(target) <= 0n) return 0;
  const percentage = BigInt(raised) * 100n / BigInt(target);
  return Number(percentage > 100n ? 100n : percentage < 0n ? 0n : percentage);
}

export function statusAt(outcome: "open" | "successful" | "failed", opensAt: number, closesAt: number, now: number, atCap = false): SaleStatus {
  if (outcome !== "open") return outcome;
  if (now < opensAt) return "upcoming";
  if (now >= closesAt || atCap) return "awaiting-close";
  return "open";
}

export function quoteLaunch(launch: Launch, lotsString: string, now: number): Quote {
  const lots = BigInt(positive.parse(lotsString));
  if (launch.status !== "open" || now >= launch.closesAt) throw new Error("This launch is outside its contribution window");
  if (lots > BigInt(launch.capLots) - BigInt(launch.raisedLots)) throw new Error("Amount exceeds remaining sale capacity");
  return {
    saleId: launch.id, network: launch.network, lots: lots.toString(),
    principal: amountForLots(lots, launch.lotLovelace), allocation: amountForLots(lots, launch.lotTokens),
    deposit: launch.positionDeposit, stateTx: launch.stateTx,
    expiresAt: Math.min(now + 60_000, launch.closesAt),
  };
}

export function parseLaunchId(id: string) {
  const [network, ...rest] = launchId.parse(id).split("-");
  const version: 1 | 2 = rest[0] === "v2" ? 2 : 1;
  const [txHash, index] = version === 2 ? rest.slice(1) : rest;
  return { network: chainName.parse(network), version, anchor: { txHash: hash.parse(txHash), outputIndex: Number(index) } };
}

export function shortId(value: string, length = 9): string {
  return value.length > length * 2 + 1 ? `${value.slice(0, length)}…${value.slice(-length)}` : value;
}
