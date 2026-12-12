import "server-only";

import {
  YaciProvider, deserializeAddress, serializeAddressObj, toMeshUtxo,
  type NetworkInput, type TxWallet, type UTxO,
} from "@meshsdk/core";
import {
  ProtectedSale, readTeamVesting, resolveYaciNetwork, teamVestingAddress, teamVestingProgress,
} from "nexum-off-chain";
import { DemeterProvider, validDemeterKey } from "nexum-off-chain/demeter";

import { chainName, formatAda, formatUnits, parseLaunchId, statusAt, type BeneficiaryVesting, type ChainName, type Launch, type PassportClaim } from "../domain";
import { mainnetMarketsHost } from "../host";
import { indexedSpend, spendLookup, spendRedeemer } from "./chain-evidence";
import { type Project, projectForLaunch } from "./db";
import { HttpError } from "./http";

export type Provider = YaciProvider | DemeterProvider;
export interface Chain {
  name: ChainName;
  provider: Provider;
  network: NetworkInput;
  now: number;
  slot: number;
}

export function configuredNetwork() {
  return chainName.parse(process.env.CARDANO_NETWORK || "preprod");
}

function loopback(value: string) {
  const url = new URL(value);
  if (url.protocol !== "http:" || !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) || url.username || url.password) {
    throw new HttpError(503, "Yaci endpoints must use loopback HTTP addresses");
  }
  return url.toString();
}

export function providerConfigured() {
  const chain = configuredNetwork();
  const provider = process.env.CARDANO_PROVIDER || (chain === "yaci" ? "yaci" : "demeter");
  if (chain === "yaci") return provider === "yaci";
  return provider === "demeter" && validDemeterKey((chain==="mainnet"?process.env.DEMETER_MAINNET_API_KEY:process.env.DEMETER_API_KEY)?.trim() ?? "");
}

let cached: { network:string; key: string; provider: DemeterProvider; genesis?: Promise<void> } | undefined;

function verifiedPublicProvider(network:"mainnet"|"preprod",key: string) {
  if (cached?.key !== key || cached.network!==network) cached = { network,key, provider: new DemeterProvider(network, key) };
  const state = cached;
  state.genesis ??= state.provider.get("genesis").then((genesis) => {
    if (Number(genesis?.network_magic) !== (network==="mainnet"?764824073:1)) throw new HttpError(503, "The Demeter port is on a different Cardano network");
  }).catch((error: unknown) => {
    state.genesis = undefined;
    throw error;
  });
  return state;
}

async function chainClock(provider: Provider) {
  const block = await provider.get("blocks/latest");
  const now = Number(block?.time) * 1000;
  const slot = Number(block?.slot);
  if (!Number.isSafeInteger(now) || now <= 0 || !Number.isSafeInteger(slot) || slot < 0 || Math.abs(Date.now() - now) > 180_000) {
    throw new HttpError(503, "The configured chain index is stale");
  }
  return { now, slot };
}

export async function getChain(exchange=false): Promise<Chain> {
  if ((mainnetMarketsHost() || configuredNetwork()==="mainnet") && !(exchange && mainnetMarketsHost() && configuredNetwork()==="mainnet")) throw new HttpError(403,"Mainnet transaction services are offline.");
  if (!providerConfigured()) throw new HttpError(503, "Configure a Cardano provider for this network");
  const name = configuredNetwork();
  try {
    if (name === "yaci") {
      const url = loopback(process.env.YACI_INDEXER_URL || "http://localhost:8080/api/v1/");
      const adminUrl = loopback(process.env.YACI_ADMIN_URL || "http://localhost:10000");
      const provider = new YaciProvider(url, adminUrl);
      const [network, clock] = await Promise.all([
        resolveYaciNetwork(provider),
        chainClock(provider),
      ]);
      return { name, provider, network, ...clock };
    }

    const { provider, genesis } = verifiedPublicProvider(name,(name==="mainnet"?process.env.DEMETER_MAINNET_API_KEY:process.env.DEMETER_API_KEY)!.trim());
    const [clock] = await Promise.all([chainClock(provider), genesis]);
    return { name, provider, network: name, ...clock };
  } catch (error) {
    if (error instanceof HttpError) throw error;
    const status = (error as { status?: number } | null)?.status;
    if (name === "preprod" && status === 401) throw new HttpError(503, "Demeter refused the configured Preprod port key");
    if (name === "preprod" && status === 429) throw new HttpError(503, "Demeter request limit reached. Try again shortly.");
    throw new HttpError(503, "The configured Cardano provider is unavailable");
  }
}

const readOnlyWallet: TxWallet = { getChangeAddress: async () => { throw new Error("Wallet required for a transaction"); } };

export function saleAt(chain: Chain, id: string, wallet = readOnlyWallet) {
  const { network, anchor, version } = parseLaunchId(id);
  if (network !== chain.name) throw new HttpError(409, "Sale belongs to a different Cardano network");
  return new ProtectedSale({ anchor, version, wallet, network: chain.network, provider: chain.provider });
}

export async function verifiedWallet(chain: Chain, address: string, cip30Utxos: string[]) {
  const prefix=chain.name==="mainnet"?"addr1":"addr_test1";
  const change = deserializeAddress(address);
  if (!change.pubKeyHash || !address.startsWith(prefix)) throw new HttpError(400, "Connect a compatible wallet payment address");
  const walletOutputs = cip30Utxos.map((data) => toMeshUtxo(data));
  const addresses = [...new Set(walletOutputs.map((utxo) => utxo.output.address))];
  if (!addresses.length) throw new HttpError(409, "The wallet has no UTxOs to verify on the selected network");
  if (addresses.length > 30) throw new HttpError(400, "Use a wallet account with at most 30 active payment addresses. No inputs were discarded.");
  for (const walletAddress of addresses) {
    const credentials = deserializeAddress(walletAddress);
    const sameStake = Boolean(change.stakeCredentialHash) && credentials.stakeCredentialHash === change.stakeCredentialHash;
    if (!walletAddress.startsWith(prefix) || !credentials.pubKeyHash || (walletAddress !== address && !sameStake)) {
      throw new HttpError(409, "Wallet inputs do not belong to the selected payment account");
    }
  }
  const available = (await Promise.all(addresses.map((value) => chain.provider.fetchAddressUTxOs(value)))).flat();
  const outRef = (utxo: UTxO) => `${utxo.input.txHash}#${utxo.input.outputIndex}`;
  const match = new Map(available.map((utxo) => [outRef(utxo), utxo]));
  const utxos = [...new Map(walletOutputs.map((output) => [outRef(output), match.get(outRef(output))])).values()].filter((utxo): utxo is UTxO => Boolean(utxo));
  if (!utxos.length) throw new HttpError(409, "No wallet inputs are unspent on the selected network. Check the wallet's network and funding.");
  const wallet: TxWallet = { getChangeAddress: async () => address, getUtxos: async () => utxos, getNetworkId: async () => chain.name==="mainnet"?1:0 };
  return { wallet, utxos, key: change.pubKeyHash };
}

type PublicProject = Pick<Project,"metadata"|"mintTx"|"owner"|"vesting"|"vestingTx"|"vestingIndex">;

export async function publishedVesting(chain: Chain, project: PublicProject, unit: string) {
  if (!project.vestingTx || project.vestingIndex === null || !project.vesting) return;
  const [outputs, details] = await Promise.all([chain.provider.fetchUTxOs(project.vestingTx), chain.provider.get("txs/" + project.vestingTx)]);
  if (details?.hash !== project.vestingTx || details.valid_contract === false) return;
  const original = outputs.find((utxo) => utxo.input.outputIndex === project.vestingIndex && utxo.output.address === teamVestingAddress());
  if (!original?.output.plutusData || original.output.scriptRef) return;
  const datum = readTeamVesting(original);
  const planned = project.vesting;
  if (datum.beneficiary.kind !== "key" || datum.beneficiary.hash !== deserializeAddress(planned.beneficiary).pubKeyHash ||
      datum.locker.kind !== "key" || datum.locker.hash !== deserializeAddress(project.owner).pubKeyHash ||
      datum.startTime !== planned.startsAt || datum.endTime !== planned.endsAt || datum.recoveryTime !== planned.recoveryAt ||
      datum.vesting.length !== 1 || datum.vesting[0].policyId + datum.vesting[0].assetName !== unit || datum.vesting[0].total !== BigInt(planned.units) ||
      original.output.amount.find((asset) => asset.unit === unit)?.quantity !== planned.units) {
    throw new HttpError(409, "Observed vesting terms differ from the project schedule");
  }
  let cursor = original;
  const unavailable = { original, datum, status: "unavailable" as const, current: undefined, resolutionHash: undefined };
  const reads = spendLookup(chain, original.output.address, unit);
  try {
    for (let hops = 0; hops <= 64; hops++) {
      const spend = await indexedSpend(chain, cursor, unit, reads);
      if (spend.state === "unspent") return { ...unavailable, status: "active" as const, current: spend.output };
      if (spend.state !== "spent") return unavailable;
      const action = await spendRedeemer(chain, spend.hash, cursor.input);
      if (!action || (action.constructor !== 0 && action.constructor !== 1)) return unavailable;
      if (action.constructor === 1) {
        return action.validFrom > datum.recoveryTime ? { ...unavailable, status: "recovered" as const, resolutionHash: spend.hash } : unavailable;
      }
      const progress = teamVestingProgress(datum, original, action.validFrom)[0];
      const required = progress.total - progress.claimable;
      if (required === 0n) return { ...unavailable, status: "claimed" as const, resolutionHash: spend.hash };
      const spendOutputs = await chain.provider.fetchUTxOs(spend.hash);
      const candidates = spendOutputs.filter(({ output }) => {
        const units = BigInt(output.amount.find((asset) => asset.unit === unit)?.quantity ?? "0");
        return output.address === cursor.output.address && output.plutusData === original.output.plutusData && !output.scriptRef &&
          output.amount.every((asset) => asset.unit === "lovelace" || asset.unit === unit) && units >= required;
      });
      if (candidates.length !== 1) return unavailable;
      cursor = candidates[0];
    }
  } catch { /* Return the verified initial lock separately from an unavailable continuation. */ }
  return unavailable;
}

export async function beneficiaryVesting(chain: Chain | null, project: Project): Promise<BeneficiaryVesting | undefined> {
  if (!project.launchId || !project.vesting || !project.vestingTx || project.vestingIndex === null) return;
  const plan = project.vesting;
  const empty = { launchId: project.launchId, originalHash: project.vestingTx, originalIndex: project.vestingIndex,
    name: project.metadata.name, beneficiary: plan.beneficiary, allocation: plan.units, startsAt: plan.startsAt, endsAt: plan.endsAt,
    recoveryAt: plan.recoveryAt, policyId: "", assetNameHex: "", remaining: null, claimable: null, status: "unavailable" as const };
  if (!chain) return empty;
  try {
    const sale = saleAt(chain, project.launchId);
    const { state } = await sale.readState();
    const { tokenNameHex } = state.terms;
    const linked = await publishedVesting(chain, project, sale.policyId + tokenNameHex);
    const identified = { ...empty, policyId: sale.policyId, assetNameHex: tokenNameHex };
    if (!linked || linked.status === "unavailable") return identified;
    if (linked.status !== "active" || !linked.current) return { ...identified, status: linked.status === "recovered" ? "recovered" : "claimed",
      resolutionHash: linked.resolutionHash, claimable: "0", remaining: "0" };
    const progress = teamVestingProgress(linked.datum, linked.current, chain.now)[0];
    return { ...identified, currentRef: linked.current.input.txHash + "#" + linked.current.input.outputIndex, remaining: progress.remaining.toString(), claimable: progress.claimable.toString(),
      status: chain.now < plan.startsAt ? "not-started" : chain.now >= plan.endsAt ? "fully-vested" : "vesting" };
  } catch { return empty; }
}

export async function readLaunch(chain: Chain, id: string, project: PublicProject | null | undefined = projectForLaunch(id)): Promise<Launch> {
  const sale = saleAt(chain, id);
  let current: Awaited<ReturnType<ProtectedSale["readState"]>>;
  try {
    current = await sale.readState();
  } catch {
    throw new HttpError(404, "No authenticated sale state is indexed for this launch");
  }
  const { state, utxo } = current;
  const { terms } = state;
  const asset = Buffer.from(terms.tokenNameHex, "hex").toString("utf8").replace(/[\u0000-\u001f]/g, "");
  const closesAt = Number(terms.closesAt);
  const opensAt = Number(terms.opensAt);
  const txHash = utxo.input.txHash;
  const claims: PassportClaim[] = [
    { label: "Fixed supply", value: `${formatUnits(terms.supply)} units`, status: "verified", detail: "Authenticated sale marker and its one-shot native-asset policy.", txHash: project?.mintTx ?? txHash },
    { label: "Price and cap", value: `${formatAda(terms.lotLovelace)} per lot`, status: "verified", detail: `${formatUnits(terms.capLots)} lots maximum. The price is immutable.`, txHash },
    { label: "Protected settlement", value: "Conditional escrow", status: "verified", detail: "Buyer receipts resolve against the authenticated sale outcome. Failed sales refund independently.", txHash },
    { label: "Team vesting", value: "Evidence unavailable", status: "unknown", detail: "A verified lock and matching schedule are required." },
    { label: "Liquidity", value: "Unknown", status: "unknown", detail: "This sale does not prove liquidity or a liquidity lock." },
  ];
  if (project) {
    claims.push({ label: "Project profile", value: project.metadata.name, status: "declared", detail: "Provided by the signed project owner." });
  }
  if (project?.vestingTx) {
    try {
      const vesting = await publishedVesting(chain, project, sale.policyId + terms.tokenNameHex);
      if (vesting) {
        const remaining = vesting.current ? teamVestingProgress(vesting.datum, vesting.current, chain.now)[0]?.remaining : undefined;
        claims[3] = { label: "Team vesting", value: remaining === undefined ? "Initial lock verified" : `${formatUnits(remaining)} units locked`, status: "verified", detail: `Initial lock used the pinned ContractsLibrary validator. Locker recovery opens ${new Date(vesting.datum.recoveryTime).toISOString()}. ${remaining === undefined ? "Current remaining balance could not be attributed to one output." : "Remaining tokens are read from the current vesting output."}`, txHash: project.vestingTx };
      }
    } catch (error) {
      claims[3] = { label: "Team vesting", value: "Verification unavailable", status: error instanceof HttpError && error.status === 409 ? "contradicted" : "stale", detail: "The observed vesting evidence could not be matched to the declared schedule." };
    }
  }

  return {
    id, network: chain.name, name: project?.metadata.name ?? (asset || "Cardano launch"),
    symbol: project?.metadata.symbol ?? (asset.slice(0, 12).toUpperCase() || "TOKEN"),
    website: project?.metadata.website, x: project?.metadata.x,
    description: project?.metadata.description ?? "An on-chain NEXUM protected sale discovered by its launch ID.",
    policyId: sale.policyId, assetNameHex: terms.tokenNameHex, address: sale.address, founder: terms.founder,
    treasury: serializeAddressObj(terms.treasury, 0), supply: terms.supply.toString(), lotTokens: terms.lotTokens.toString(),
    lotLovelace: terms.lotLovelace.toString(), minLots: terms.minLots.toString(), capLots: terms.capLots.toString(),
    raisedLots: state.raised.toString(), outstanding: state.outstanding.toString(), inventory: state.inventory.toString(),
    positionDeposit: terms.positionDeposit.toString(), opensAt, closesAt,
    status: statusAt(state.outcome, opensAt, closesAt, chain.now, state.raised === terms.capLots),
    observedAt: chain.now, stateTx: txHash, claims,
  };
}
