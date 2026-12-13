import "server-only";
import {checkpointStudio} from "./studio-snapshot";

import { TxBuilder, addWitnesses, deserializeAddress, resolveTxHash, type BuiltTx, type UTxO } from "@meshsdk/core";
import { Ed25519PublicKey, Ed25519Signature, HexBlob, Transaction, TransactionWitnessSet, TxCBOR } from "@meshsdk/core-cst";
import { TeamVesting, teamVestingAddress } from "nexum-off-chain";
import { z } from "zod";

import { chainName, hash, launchId, paymentAddress, positive, quoteLaunch, safeSlug } from "../domain";
import { getChain, publishedVesting, readLaunch, saleAt, verifiedWallet, type Chain } from "./chain";
import { acquireSubmission, commitConfirmation, discardReview, finishSubmission, getCampaign, intentByHash, intentById, pendingProjectIntents, projectForLaunch, readProject, recordObservation, saveIntent, type Credit, type Intent, type IntentEvidence, type Observation, type Session } from "./db";
import { unitPattern } from "../swap";
import { buildSwap, execution } from "./minswap";
import { HttpError } from "./http";

const hex = z.string().regex(/^(?:[0-9a-f]{2})+$/).max(24_000);
const wallet = z.object({ address: z.union([paymentAddress,z.string().regex(/^addr1[0-9a-z]{30,110}$/)]), utxos: z.array(hex).min(1).max(120), network: chainName });
const projectId = z.uuid();
const saleAction = z.enum(["contribute", "finalize", "settle", "refund", "recover-inventory"]);
const vestingAction = z.enum(["vesting-lock", "vesting-claim", "vesting-recover"]);
export const transactionInput = z.object({
  wallet, action: z.enum(["swap", "initialize", ...saleAction.options, ...vestingAction.options]),
  swap: z.object({
    asset: z.string().regex(unitPattern), from: z.enum(["tADA", "token"]), pool: z.string().regex(/^[0-9a-f]{64}#\d{1,5}$/),
    amount: z.string().regex(/^[1-9]\d{0,16}$/), minimum: z.string().regex(/^[1-9]\d{0,18}$/),
    slippage: z.union([z.literal(50), z.literal(100), z.literal(200)]),
  }).optional(),
  projectId: projectId.optional(), saleId: launchId.optional(),
  lots: positive.optional(), receipt: hash.optional(), stateTx: hash.optional(), campaign: safeSlug.optional(),
  vestingRef: z.string().regex(/^[0-9a-f]{64}#\d{1,5}$/).optional(),
});
export const submissionInput = z.object({ id: hash, witnesses: hex });

function asIssue(error: unknown): never {
  if (error instanceof HttpError || error instanceof z.ZodError) throw error;
  throw new HttpError(409, "The chain rejected this transaction plan. Refresh the sale, verify wallet funding and collateral, then review a new transaction.");
}

const amount = (utxo: UTxO, unit: string) => utxo.output.amount.find((asset) => asset.unit === unit)?.quantity ?? "0";

async function inspect(chain: Chain, built: BuiltTx, evidence: IntentEvidence, selection: { address: string; unit?: string; lovelace?: string; datum?: boolean }) {
  const parser = new TxBuilder({ network: chain.network, provider: chain.provider });
  const decoded = await parser.fromCbor(built.tx, { knownUtxos: [...built.inputs, ...built.referenceInputs] });
  if (decoded.txHash !== built.txHash || resolveTxHash(built.tx) !== built.txHash) throw new HttpError(409, "Transaction review bytes could not be verified");
  const candidate = decoded.outputs.find((output) => output.address === selection.address &&
    (!selection.unit || (output.value[selection.unit] ?? 0n) > 0n) &&
    (!selection.lovelace || output.value.lovelace?.toString() === selection.lovelace) &&
    (!selection.datum || output.datum?.type === "inline"));
  if (!candidate) throw new HttpError(409, "The reviewed transaction does not contain the expected output");
  evidence.output = {
    index: candidate.outputIndex, address: candidate.address, unit: selection.unit,
    quantity: selection.unit ? candidate.value[selection.unit]?.toString() : undefined,
    lovelace: candidate.value.lovelace?.toString(), datum: candidate.datum?.type === "inline" ? candidate.datum.data.content : undefined,
  };
  return {
    fee: decoded.fee.toString(), collateral: decoded.collateral?.total.toString(),
    outputs: decoded.outputs.map(({ address, value }) => ({ address, value: Object.entries(value).map(([unit, quantity]) => ({ unit, quantity: quantity.toString() })) })),
  };
}

const titles: Record<z.infer<typeof transactionInput>["action"], string> = {
  swap: "Review Minswap order", initialize: "Mint fixed supply and initialize sale", contribute: "Lock contribution in escrow",
  finalize: "Finalize the funding outcome", settle: "Claim tokens and settle treasury proceeds",
  refund: "Refund principal and deposit", "recover-inventory": "Recover unreserved inventory",
  "vesting-lock": "Lock the team allocation", "vesting-claim": "Claim vested units", "vesting-recover": "Recover unclaimed vesting",
};

export type SwapIntent = Pick<Intent, "hash" | "network" | "owner" | "action" | "cbor" | "evidence" | "expires" | "ledgerStart" | "ledgerEnd">;
export async function prepareTransaction(input: z.infer<typeof transactionInput>, user?: Session, sealReview?: (intent: SwapIntent) => string) {
  const { action } = input;
  const chain = await getChain(action==="swap" && !!sealReview);
  if (chain.name !== input.wallet.network) throw new HttpError(409, "The selected network changed. Reconnect the wallet.");
  const payer = await verifiedWallet(chain, input.wallet.address, input.wallet.utxos).catch(asIssue);
  const owner = input.wallet.address;
  const evidence: IntentEvidence = {};
  let selection: Parameters<typeof inspect>[3];
  let built: BuiltTx;

  try {
    if (action === "swap") {
      if (!sealReview) throw new HttpError(409, "Use the hosted exchange to review a swap.");
      const result = await buildSwap(chain, payer.wallet, owner, input.swap);
      built = result.built;
      selection = result.selection;
      evidence.swap = result.review;
    } else if (action === "initialize" || action === "vesting-lock") {
      const project = input.projectId && readProject(input.projectId);
      if (!project || !user || user.network !== chain.name || user.address !== owner || project.owner !== owner || project.network !== chain.name) {
        throw new HttpError(403, "Verify the project's founder wallet before this action");
      }
      const pending = pendingProjectIntents(project.id, action);
      const observations = await Promise.all(pending.map((intent) => confirmTransaction(chain, intent)));
      if (observations.some(({ status }) => status !== "expired" && status !== "rejected")) {
        throw new HttpError(409, "This draft already has a review or submission. Check its transaction status before retrying.");
      }
      evidence.projectId = project.id;
      if (action === "initialize") {
        if (project.mintTx) throw new HttpError(409, "This project already initialized its sale");
        const seed = payer.utxos.find((utxo) => utxo.output.address === owner && utxo.output.amount.length === 1 && BigInt(amount(utxo, "lovelace")) > 5_000_000n);
        if (!seed) throw new HttpError(409, "The founder change address needs a funded ADA input for one-shot issuance");
        const id = `${chain.name}-v2-${seed.input.txHash}-${seed.input.outputIndex}`;
        const sale = saleAt(chain, id, payer.wallet);
        const terms = project.terms;
        if (terms.closesAt <= chain.now) throw new HttpError(409, "Create a draft with a future close time");
        evidence.saleId = id;
        selection = { address: sale.address, unit: sale.stateUnit, datum: true };
        built = await sale.initialize({
          treasury: terms.treasury, tokenName: terms.name, supply: BigInt(terms.supply), lotTokens: BigInt(terms.lotTokens),
          lotLovelace: BigInt(terms.lotLovelace), minLots: BigInt(terms.minLots), capLots: BigInt(terms.capLots),
          opensAt: BigInt(terms.opensAt), closesAt: BigInt(terms.closesAt), stateDeposit: 4_000_000n, positionDeposit: 3_000_000n,
        });
      } else {
        if (!project.launchId || !project.vesting || project.vestingTx) throw new HttpError(409, "Confirm minting and define an unused vesting schedule first");
        const launch = await readLaunch(chain, project.launchId, project);
        const terms = project.vesting;
        const beneficiary = deserializeAddress(terms.beneficiary).pubKeyHash;
        if (!beneficiary) throw new HttpError(400, "Use a beneficiary payment key address");
        const unit = launch.policyId + launch.assetNameHex;
        const available = payer.utxos.reduce((total, output) => total + BigInt(amount(output, unit)), 0n);
        if (available < BigInt(terms.units)) throw new HttpError(409, "The wallet's indexed outputs do not yet contain the founder allocation. Wait for the wallet to sync and request a new review.");
        selection = { address: teamVestingAddress(), unit, datum: true };
        evidence.saleId = launch.id;
        built = await new TeamVesting(chain.network, chain.provider).lock({
          beneficiary: { kind: "key", hash: beneficiary }, locker: { kind: "key", hash: payer.key },
          vesting: [{ policyId: launch.policyId, assetName: launch.assetNameHex, total: BigInt(terms.units) }],
          startTime: terms.startsAt, endTime: terms.endsAt, recoveryTime: terms.recoveryAt,
        }, payer.wallet);
      }
    } else {
      if (!input.saleId) throw new HttpError(400, "Choose a launch first");
      const sale = saleAt(chain, input.saleId, payer.wallet);
      const launch = await readLaunch(chain, input.saleId);
      evidence.saleId = launch.id;
      if (action === "contribute") {
        if (!input.lots || !input.stateTx || input.stateTx !== launch.stateTx) throw new HttpError(409, "The sale state changed. Request a new quote.");
        const quote = quoteLaunch(launch, input.lots, chain.now);
        const { tx, receipt } = await sale.contribute(BigInt(input.lots));
        built = tx;
        if (!built.inputs.some((item) => item.txHash === input.stateTx && item.address === sale.address && item.value[sale.stateUnit] === 1n)) {
          throw new HttpError(409, "The sale state changed while building. Request a new quote.");
        }
        evidence.receipt = receipt;
        evidence.lots = quote.lots;
        evidence.principal = quote.principal;
        const campaign = input.campaign ? getCampaign(input.campaign) : undefined;
        if (campaign && projectForLaunch(launch.id)?.id === campaign.projectId && chain.now >= campaign.starts && chain.now < campaign.ends) {
          evidence.campaign = campaign.id;
          evidence.campaignPoints = campaign.points;
        }
        selection = { address: sale.address, unit: sale.policyId + receipt, datum: true };
      } else if (action === "finalize" || action === "recover-inventory") {
        if (action === "recover-inventory" && payer.key !== launch.founder) throw new HttpError(403, "Only the founder can reclaim unsold inventory");
        built = action === "finalize" ? await sale.finalize() : await sale.recoverInventory();
        selection = { address: sale.address, unit: sale.stateUnit, datum: true };
      } else if (action === "settle" || action === "refund") {
        if (!input.receipt) throw new HttpError(400, "Choose a contribution receipt");
        const { position } = await sale.readPosition(input.receipt);
        evidence.receipt = position.receipt;
        const principal = position.lots * BigInt(launch.lotLovelace);
        built = action === "settle" ? await sale.settle(position.receipt) : await sale.refund(position.receipt);
        selection = { address: position.buyer, datum: true,
          unit: action === "settle" ? launch.policyId + launch.assetNameHex : undefined,
          lovelace: action === "refund" ? (principal + BigInt(launch.positionDeposit)).toString() : undefined,
        };
      } else {
        const project = projectForLaunch(launch.id, false);
        if (!project) throw new HttpError(404, "This launch has no recorded team schedule");
        const vesting = await publishedVesting(chain, project, launch.policyId + launch.assetNameHex);
        if (!vesting?.current) throw new HttpError(409, "The current vesting output is unavailable or already spent");
        if (input.vestingRef && input.vestingRef !== vesting.current.input.txHash + "#" + vesting.current.input.outputIndex) {
          throw new HttpError(409, "This output is not the current authenticated vesting continuation");
        }
        const principal = action === "vesting-claim" ? vesting.datum.beneficiary : vesting.datum.locker;
        if (principal.kind !== "key" || principal.hash !== payer.key) throw new HttpError(403, "This wallet cannot authorize the vesting action");
        const engine = new TeamVesting(chain.network, chain.provider);
        built = action === "vesting-claim" ? await engine.claim(vesting.current, chain.now, payer.wallet) : await engine.recover(vesting.current, chain.now, payer.wallet);
        selection = { address: owner, unit: launch.policyId + launch.assetNameHex };
      }
    }

    const body = Transaction.fromCbor(TxCBOR(built.tx)).body();
    const ledgerStart = body.validityStartInterval() ?? null;
    const ledgerEnd = body.ttl() ?? null;
    const refs = [...body.inputs().toCore(), ...(body.collateral()?.toCore() ?? [])];
    const inputKeys = payer.utxos.filter(({ input: ref }) => refs.some(({ txId, index }) => ref.txHash === txId && ref.outputIndex === index))
      .map(({ output }) => deserializeAddress(output.address).pubKeyHash).filter(Boolean);
    evidence.requiredKeys = [...new Set<string>([...inputKeys, ...(body.requiredSigners()?.toCore() ?? [])])].sort();
    const review = await inspect(chain, built, evidence, selection);
    if (evidence.swap && (!evidence.output?.datum || (evidence.swap.from === "token" && evidence.output.quantity !== evidence.swap.amount))) {
      throw new HttpError(409, "The Minswap output does not match the reviewed order.");
    }
    const ledgerExpiresAt = ledgerEnd === null ? null : new TxBuilder({ network: chain.network, provider: chain.provider }).timeAt(ledgerEnd);
    const expires = Math.min(Date.now() + 180_000, ledgerExpiresAt ?? Infinity);
    if (expires <= Date.now()) throw new HttpError(409, "The transaction window expired. Request a fresh review.");
    if (sealReview && action === "swap") {
      const id = sealReview({ hash: built.txHash, network: chain.name, owner, action, cbor: built.tx, evidence, expires, ledgerStart, ledgerEnd });
      return { id, swap: evidence.swap, cbor: built.tx, hash: built.txHash, title: titles[action], expiresAt: expires, ledgerExpiresAt, ...review };
    }
    let existing = intentByHash(built.txHash);
    if (existing?.status === "prepared" && existing.expires <= Date.now()) { discardReview(existing.id); existing = undefined; }
    if (existing && (existing.status !== "prepared" || existing.owner !== owner || existing.action !== action ||
      JSON.stringify(existing.evidence) !== JSON.stringify(evidence))) {
      throw new HttpError(409, "An earlier review already exists for this transaction body");
    }
    const id = existing?.id ?? saveIntent({ hash: built.txHash, network: chain.name, owner, action, cbor: built.tx, evidence, expires, ledgerStart, ledgerEnd });
    if (!id) throw new HttpError(409, "Another review for this action is already open");
    return { id, swap: evidence.swap, cbor: built.tx, hash: built.txHash, title: titles[action], expiresAt: existing?.expires ?? expires, ledgerExpiresAt, ...review };
  } catch (error) {
    asIssue(error);
  }
}

export async function validateWitnesses(intent: Pick<SwapIntent,"hash"|"cbor"|"evidence">, input: string) {
  let witnessSet: TransactionWitnessSet;
  if (/^8[34]/.test(input)) {
    const signed = Transaction.fromCbor(TxCBOR(input));
    if (!signed.isValid() || signed.getId() !== intent.hash) throw new Error("Wallet changed the reviewed body");
    witnessSet = signed.witnessSet();
  } else witnessSet = TransactionWitnessSet.fromCbor(HexBlob(input));
  const keys = new Map<string, string>();
  for (const [rawKey, rawSignature] of witnessSet.vkeys()?.toCore() ?? []) {
    const key = Ed25519PublicKey.fromHex(rawKey);
    if (!key.verify(Ed25519Signature.fromHex(rawSignature), HexBlob(intent.hash))) throw new Error("Invalid transaction signature");
    keys.set(key.hash().hex(), rawKey);
  }
  if (!keys.size || intent.evidence.requiredKeys?.some((key) => !keys.has(key))) throw new Error("Missing required transaction witness");
  // Merge only verified vkeys. The review remains the source of scripts and redeemers.
  const walletWitnesses = new TransactionWitnessSet();
  if (witnessSet.vkeys()) walletWitnesses.setVkeys(witnessSet.vkeys()!);
  const signed = await addWitnesses(intent.cbor, walletWitnesses.toCbor());
  if (resolveTxHash(signed) !== intent.hash) throw new Error("Signed bytes do not match the reviewed transaction");
  return signed;
}

export async function submitTransaction({ id, witnesses }: z.infer<typeof submissionInput>) {
  const intent = intentById(id);
  if (!intent) throw new HttpError(404, "Transaction review was not found");
  if (intent.status !== "prepared") return retryTransaction(intent);
  if (intent.expires <= Date.now()) throw new HttpError(409, "The unsigned review expired. Request a fresh review.");
  const chain = await getChain();
  if (chain.name !== intent.network) throw new HttpError(409, "Transaction was reviewed for a different network");
  let signed: string;
  try { signed = await validateWitnesses(intent, witnesses); }
  catch { throw new HttpError(400, "The wallet did not return all valid signatures for this transaction review"); }
  if (intent.ledgerEnd !== null && chain.slot >= intent.ledgerEnd) throw new HttpError(409, "The ledger validity window ended. Refresh and review again.");
  return deliver(chain, intent, signed);
}

function providerError(error: unknown): { status?: number; detail: string } {
  let source: unknown = error;
  if (error instanceof Error) {
    try { source = JSON.parse(error.message); } catch { /* Transport errors are uncertain. */ }
  }
  if (typeof source === "string") {
    const message = source;
    try { source = JSON.parse(message); } catch { return { detail: message }; }
  }
  if (!source || typeof source !== "object") return { detail: "" };
  const data = source as { status?: number; status_code?: number; message?: string; error?: unknown; response?: { status?: number; data?: unknown } };
  const statuses = new Set([data.status_code, data.status, data.response?.status].filter((status) => status !== undefined));
  let detail = "";
  try {
    detail = JSON.stringify([data.message, data.error, data.response?.data, data instanceof Error ? undefined : data]);
  } catch { /* Unreadable responses are never definitive rejections. */ }
  return { status: statuses.size === 1 ? statuses.values().next().value : undefined, detail };
}

export function bodyRejected(error: unknown) {
  const { status, detail } = providerError(error);
  return (status === 400 || status === 422) &&
    detail.length <= 64_000 &&
    !/BadInputs|OutsideValidity|TranslationLogicMissingInput|UnknownInput|already|mempool|timeout|temporar|unavailable|ValueNotConserved/i.test(detail) &&
    /MissingVKeyWitnesses|InvalidWitnesses|FeeTooSmall|MaxTxSize/i.test(detail);
}

const observationState = (intent: Intent, slot: number) => ({
  swap: intent.evidence.swap,
  hash: intent.hash, status: intent.status, observation: intent.observation, observedAt: intent.observedAt,
  canRetry: Boolean(intent.signed && ["submitting", "uncertain", "submitted", "unknown"].includes(intent.status) &&
    (intent.ledgerEnd === null || slot < intent.ledgerEnd)),
  saleId: intent.evidence.saleId, receipt: intent.evidence.receipt, outputIndex: intent.evidence.output?.index,
});

export async function retryTransaction(intent: Intent) {
  const chain = await getChain();
  const result = await confirmTransaction(chain, intent);
  const current = intentById(intent.id) ?? intent;
  if (!result.canRetry || result.observation !== "missing" || (current.ledgerEnd !== null && chain.slot >= current.ledgerEnd)) return result;
  return deliver(chain, current);
}

async function deliver(chain: Chain, intent: Intent, signed?: string) {
  const lease = acquireSubmission(intent.id, signed);
  if (!lease) return observationState(intentById(intent.id) ?? intent, chain.slot);
  await checkpointStudio();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const submitted = await Promise.race([chain.provider.submitTx(lease.signed), new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("Transport timeout")), 12_000);
    })]);
    if (submitted !== intent.hash) throw new Error("unexpected transaction ID");
    finishSubmission(intent.id, lease.lease, "submitted");
  } catch (error) {
    finishSubmission(intent.id, lease.lease, "uncertain");
    const current = intentById(intent.id) ?? intent;
    const result = await confirmTransaction(chain, current);
    if (intent.status === "prepared" && result.status === "uncertain" && result.observation === "missing" && bodyRejected(error)) {
      recordObservation(intentById(intent.id) ?? current, "rejected", "missing");
    }
  } finally {
    clearTimeout(timer);
  }
  return observationState(intentById(intent.id) ?? intent, chain.slot);
}

export async function confirmTransaction(chain: Chain, intent: Intent) {
  intent = intentById(intent.id) ?? intent;
  if (chain.name !== intent.network) throw new HttpError(409, "Transaction belongs to a different network");
  if (["prepared", "rejected", "expired"].includes(intent.status)) return observationState(intent, chain.slot);
  function observed(status: Intent["status"], evidence: Observation, present = false) {
    recordObservation(intent, status, evidence, undefined, present);
    return observationState(intentById(intent.id) ?? intent, chain.slot);
  }
  let detail: { valid_contract?: boolean; slot?: number; hash?: string };
  try {
    detail = await chain.provider.get("txs/" + intent.hash);
  } catch (error) {
    if (providerError(error).status !== 404) return observed(intent.status === "confirmed" ? "unknown" : intent.status, "unavailable");
    if (intent.confirmedSlot !== null || intent.status === "confirmed") {
      return observed("unknown", chain.name === "preprod" ? "unavailable" : "rolled-back");
    }
    if (intent.acceptedAt !== null) return observed("unknown", "missing");
    // A cached or delayed public index cannot prove that the ledger rejected this hash.
    if (chain.name === "yaci" && intent.ledgerEnd !== null && chain.slot >= intent.ledgerEnd + 12) {
      return observed("expired", "missing");
    }
    return observed(intent.status, "missing");
  }
  if (detail?.hash !== intent.hash) return observed("unknown", "unavailable");
  if (detail.valid_contract === false) return observed("rejected", "mismatch", true);
  let outputs: UTxO[];
  try { outputs = await chain.provider.fetchUTxOs(intent.hash); }
  catch { return observed("unknown", "unavailable", true); }
  if (!outputs.length) return observed("unknown", "unavailable", true);
  const expected = intent.evidence.output;
  const actual = outputs.find((output) => output.input.outputIndex === expected?.index && output.output.address === expected?.address);
  if (!actual || !expected || (expected.unit && amount(actual, expected.unit) !== expected.quantity) ||
      amount(actual, "lovelace") !== expected.lovelace || (expected.datum && actual.output.plutusData !== expected.datum)) {
    return observed("unknown", "mismatch", true);
  }
  commitConfirmation(intent, Number(detail.slot ?? chain.slot), chain.slot, expected.index);
  const state = observationState(intentById(intent.id) ?? intent, chain.slot);
  if (intent.evidence.swap && state.status === "confirmed") {
    return { ...state, execution: await execution(chain, intent.hash, expected.index, intent.owner, intent.evidence.swap) };
  }
  return state;
}

export async function reconcileCredits(chain: Chain | null, entries: Credit[]) {
  const states = new Map<string, Promise<"open" | "successful" | "failed" | "unknown">>();
  return Promise.all(entries.slice(0, 60).map(async (entry) => {
    const intent = intentByHash(entry.hash);
    const saleId = intent?.evidence.saleId;
    if (!chain || !intent || !saleId || entry.network !== chain.name) return { ...entry, points: 0, status: "unknown" };
    const result = await confirmTransaction(chain, intent).catch(() => ({ status: "unknown" }));
    if (result.status !== "confirmed") return { ...entry, points: 0, status: "unknown" };
    let outcome = states.get(saleId);
    if (!outcome) {
      outcome = saleAt(chain, saleId).readState().then(({ state }) => state.outcome).catch(() => "unknown" as const);
      states.set(saleId, outcome);
    }
    const state = await outcome;
    return { ...entry, points: state === "failed" || state === "unknown" ? 0 : entry.points, status: state === "failed" ? "failed sale" : state === "unknown" ? "unknown" : "confirmed" };
  }));
}
