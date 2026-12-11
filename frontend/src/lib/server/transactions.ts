import "server-only";

import { TxBuilder, addWitnesses, deserializeAddress, resolveTxHash, type BuiltTx, type UTxO } from "@meshsdk/core";
import { TeamVesting, teamVestingAddress } from "nexum-off-chain";
import { z } from "zod";

import { chainName, hash, launchId, paymentAddress, positive, quoteLaunch, safeSlug, type Position } from "../domain";
import { getChain, publishedVesting, readLaunch, saleAt, verifiedWallet, type Chain } from "./chain";
import { credit, discardReview, getCampaign, intentByHash, intentById, linkMint, linkVesting, markSubmitting, pendingProjectIntent, projectForLaunch, readProject, saveIntent, updateIntent, userIntents, type Credit, type Intent, type IntentEvidence, type Session } from "./db";
import { HttpError } from "./http";

const hex = z.string().regex(/^(?:[0-9a-f]{2})+$/).max(24_000);
const wallet = z.object({ address: paymentAddress, utxos: z.array(hex).min(1).max(40), network: chainName });
const projectId = z.uuid();
const saleAction = z.enum(["contribute", "finalize", "settle", "refund", "recover-inventory"]);
const vestingAction = z.enum(["vesting-lock", "vesting-claim", "vesting-recover"]);
export const transactionInput = z.object({
  wallet, action: z.enum(["initialize", ...saleAction.options, ...vestingAction.options]),
  projectId: projectId.optional(), saleId: launchId.optional(),
  lots: positive.optional(), receipt: hash.optional(), stateTx: hash.optional(), campaign: safeSlug.optional(),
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
  initialize: "Mint fixed supply and initialize sale", contribute: "Lock contribution in escrow",
  finalize: "Finalize the funding outcome", settle: "Claim tokens and settle treasury proceeds",
  refund: "Refund principal and deposit", "recover-inventory": "Recover unreserved inventory",
  "vesting-lock": "Lock the team allocation", "vesting-claim": "Claim vested units", "vesting-recover": "Recover unclaimed vesting",
};

export async function prepareTransaction(input: z.infer<typeof transactionInput>, user?: Session) {
  const chain = await getChain();
  const { action } = input;
  if (chain.name !== input.wallet.network) throw new HttpError(409, "The selected network changed. Reconnect the wallet.");
  const payer = await verifiedWallet(chain, input.wallet.address, input.wallet.utxos).catch(asIssue);
  const owner = input.wallet.address;
  const evidence: IntentEvidence = {};
  let selection: Parameters<typeof inspect>[3];
  let built: BuiltTx;

  try {
    if (action === "initialize" || action === "vesting-lock") {
      const project = input.projectId && readProject(input.projectId);
      if (!project || !user || user.network !== chain.name || user.address !== owner || project.owner !== owner || project.network !== chain.name) {
        throw new HttpError(403, "Verify the project's founder wallet before this action");
      }
      if (pendingProjectIntent(project.id, action)) throw new HttpError(409, "This draft already has a pending transaction. Check its status before retrying.");
      evidence.projectId = project.id;
      if (action === "initialize") {
        if (project.mintTx) throw new HttpError(409, "This project already initialized its sale");
        const seed = payer.utxos.find((utxo) => utxo.output.address === owner && utxo.output.amount.length === 1 && BigInt(amount(utxo, "lovelace")) > 5_000_000n);
        if (!seed) throw new HttpError(409, "The founder change address needs a funded ADA input for one-shot issuance");
        const id = `${chain.name}-${seed.input.txHash}-${seed.input.outputIndex}`;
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
        const principal = action === "vesting-claim" ? vesting.datum.beneficiary : vesting.datum.locker;
        if (principal.kind !== "key" || principal.hash !== payer.key) throw new HttpError(403, "This wallet cannot authorize the vesting action");
        const engine = new TeamVesting(chain.network, chain.provider);
        built = action === "vesting-claim" ? await engine.claim(vesting.current, chain.now, payer.wallet) : await engine.recover(vesting.current, chain.now, payer.wallet);
        selection = { address: owner, unit: launch.policyId + launch.assetNameHex };
      }
    }

    const review = await inspect(chain, built, evidence, selection);
    const expires = Math.min(Date.now() + 240_000, built.validity?.until ?? Infinity);
    if (expires <= Date.now()) throw new HttpError(409, "The transaction window expired. Request a fresh review.");
    let existing = intentByHash(built.txHash);
    if (existing?.status === "prepared" && existing.expires <= Date.now()) { discardReview(existing.id); existing = undefined; }
    if (existing && (existing.status !== "prepared" || existing.owner !== owner || existing.action !== action ||
      JSON.stringify(existing.evidence) !== JSON.stringify(evidence))) {
      throw new HttpError(409, "An earlier review already exists for this transaction body");
    }
    const id = existing?.id ?? saveIntent({ hash: built.txHash, network: chain.name, owner, action, cbor: built.tx, evidence, expires });
    return { id, cbor: built.tx, hash: built.txHash, title: titles[action], expiresAt: existing?.expires ?? expires, ...review };
  } catch (error) {
    asIssue(error);
  }
}

export async function submitTransaction({ id, witnesses }: z.infer<typeof submissionInput>) {
  const intent = intentById(id);
  if (!intent) throw new HttpError(404, "Transaction review was not found");
  if (intent.status === "submitted" || intent.status === "confirmed" || intent.status === "submitting") return { hash: intent.hash, status: intent.status };
  if (intent.expires <= Date.now()) throw new HttpError(409, "Review expired. Build a new transaction.");
  const chain = await getChain();
  if (chain.name !== intent.network) throw new HttpError(409, "Transaction was reviewed for a different network");
  let signed: string;
  try { signed = await addWitnesses(intent.cbor, witnesses); }
  catch { throw new HttpError(400, "The wallet did not return a valid CIP-30 witness set"); }
  if (resolveTxHash(signed) !== intent.hash) throw new HttpError(400, "Signed bytes do not match the reviewed transaction");
  if (!markSubmitting(id)) throw new HttpError(409, "This transaction is already being submitted or review expired");
  try {
    const submitted = await chain.provider.submitTx(signed);
    if (submitted !== intent.hash) throw new Error("unexpected transaction ID");
    updateIntent(id, "submitted");
    return { hash: intent.hash, status: "submitted" };
  } catch {
    return { hash: intent.hash, status: "submitting" };
  }
}

export async function confirmTransaction(chain: Chain, intent: Intent) {
  if (chain.name !== intent.network) throw new HttpError(409, "Transaction belongs to a different network");
  if (!['submitting', 'submitted', 'confirmed'].includes(intent.status)) return { status: intent.status };
  let outputs: UTxO[];
  try { outputs = await chain.provider.fetchUTxOs(intent.hash); }
  catch { return { status: intent.status === "confirmed" ? "unknown" : "submitted" }; }
  if (!outputs.length) return { status: intent.status === "confirmed" ? "unknown" : "submitted" };
  const expected = intent.evidence.output;
  const actual = outputs.find((output) => output.input.outputIndex === expected?.index && output.output.address === expected?.address);
  if (!actual || !expected || (expected.unit && amount(actual, expected.unit) !== expected.quantity) ||
      amount(actual, "lovelace") !== expected.lovelace || (expected.datum && actual.output.plutusData !== expected.datum)) {
    updateIntent(intent.id, "failed");
    return { status: "failed" };
  }
  const { projectId, saleId } = intent.evidence;
  if (intent.action === "initialize" && projectId && saleId) linkMint(projectId, saleId, intent.hash);
  if (intent.action === "vesting-lock" && projectId) linkVesting(projectId, intent.hash, expected.index);
  if (intent.action === "contribute") credit(intent);
  updateIntent(intent.id, "confirmed");
  return { status: "confirmed", saleId, receipt: intent.evidence.receipt, outputIndex: expected.index };
}

export async function walletPositions(chain: Chain, address: string): Promise<Position[]> {
  const intents = userIntents(address, chain.name);
  const contributed = intents.filter(({ action, status }) => action === "contribute" && status === "confirmed");
  const results = await Promise.allSettled(contributed.slice(0, 30).map(async (intent) => {
    const { receipt, saleId, principal, lots } = intent.evidence;
    if (!receipt || !saleId || !principal || !lots) return;
    const resolution = intents.find(({ action, status, evidence }) => ["settle", "refund"].includes(action) && status === "confirmed" && evidence.saleId === saleId && evidence.receipt === receipt);
    const position: Position = { receipt, launchId: saleId, buyer: address, principal, lots, txHash: intent.hash, status: "locked" };
    if (resolution) return { ...position, status: resolution.action === "settle" ? "claimed" : "refunded", txHash: resolution.hash } as Position;
    const sale = saleAt(chain, saleId);
    const [{ state }] = await Promise.all([sale.readState(), sale.readPosition(receipt)]);
    return { ...position, status: state.outcome === "successful" ? "claimable" : state.outcome === "failed" ? "refundable" : "locked" } as Position;
  }));
  return results.flatMap((result) => result.status === "fulfilled" && result.value ? [result.value] : []);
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
