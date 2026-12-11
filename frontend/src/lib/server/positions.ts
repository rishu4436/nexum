import "server-only";

import { serializeAddressObj, type UTxO } from "@meshsdk/core";
import type { ChainName, Position } from "../domain";
import { saleAt, type Chain } from "./chain";
import { indexedSpend, recentTransactions } from "./chain-evidence";
import { buyerPositionSnapshots, contributionIntent, readPositionSnapshot, savePositionSnapshot, userIntents } from "./db";
import { HttpError } from "./http";
import { confirmTransaction } from "./transactions";

function quantity(output: UTxO, unit: string) {
  return BigInt(output.output.amount.find((asset) => asset.unit === unit)?.quantity ?? "0");
}

export async function recoverPosition(chain: Chain, saleId: string, receipt: string, suppliedHash?: string): Promise<Position> {
  const known = readPositionSnapshot(chain.name, saleId, receipt);
  const intent = contributionIntent(chain.name, saleId, receipt);
  const previous = known ?? (intent?.evidence.principal && intent.evidence.lots ? {
    launchId: saleId, receipt, buyer: intent.owner, lots: intent.evidence.lots, principal: intent.evidence.principal,
    contributionHash: intent.hash, txHash: intent.hash, status: "pending" as const,
  } : undefined);
  const sale = saleAt(chain, saleId);
  const unit = sale.policyId + receipt;
  try {
    if (intent && intent.status !== "confirmed") {
      const observed = await confirmTransaction(chain, intent);
      if (["rejected", "expired"].includes(observed.status) && !known && !suppliedHash) throw new HttpError(404, "No confirmed receipt was issued for this contribution");
    }
    let original: UTxO | undefined;
    const creationHash = suppliedHash ?? previous?.contributionHash;
    if (creationHash) {
      const outputs = await chain.provider.fetchUTxOs(creationHash);
      original = outputs.find((item) => item.output.address === sale.address && quantity(item, unit) === 1n);
    }
    if (!original && !suppliedHash) {
      original = await sale.readPosition(receipt).then((result) => result.utxo).catch(() => undefined);
      if (!original && !creationHash) {
        const history = await recentTransactions(chain, sale.address, unit);
        for (let offset = 0; offset < history.length && !original; offset += 6) {
          const batch = await Promise.allSettled(history.slice(offset, offset + 6).map((hash) => chain.provider.fetchUTxOs(hash)));
          original = batch.flatMap((entry) => entry.status === "fulfilled" ? entry.value : [])
            .find((item) => item.output.address === sale.address && quantity(item, unit) === 1n);
        }
      }
    }
    if (!original) {
      if (previous && !suppliedHash) return { ...previous, observation: previous.status === "pending" ? "pending" : "unavailable" };
      throw new HttpError(404, "No authenticated receipt was found. Enter the original contribution transaction hash if it is outside indexed history.");
    }
    const minted = await chain.provider.get("txs/" + original.input.txHash);
    if (minted?.hash !== original.input.txHash || minted.valid_contract === false) throw new HttpError(404, "The original receipt transaction is not valid on this chain");
    const decoded = sale.readPositionOutput(original, receipt);
    const [{ state }, consumption] = await Promise.all([sale.readState(), indexedSpend(chain, original, unit)]);
    const principal = decoded.lots * state.terms.lotLovelace;
    const base: Position = { launchId: saleId, receipt, buyer: decoded.buyer, lots: decoded.lots.toString(), principal: principal.toString(),
      contributionHash: original.input.txHash, txHash: original.input.txHash, status: "locked", observation: "verified", observedAt: Date.now() };
    if (consumption.state === "unspent") {
      const current: Position = { ...base, status: state.outcome === "successful" ? "claimable" : state.outcome === "failed" ? "refundable" : "locked" };
      savePositionSnapshot(chain.name, current);
      return current;
    }
    if (consumption.state === "spent") {
      const outputs = await chain.provider.fetchUTxOs(consumption.hash);
      const deposit = state.terms.positionDeposit;
      const payouts = outputs.filter((out) => out.output.address === decoded.buyer);
      const refund = state.outcome === "failed" && payouts.filter((out) => sale.payoutKind(out, receipt) === "refunded" && quantity(out, "lovelace") === principal + deposit).length === 1;
      const settlement = state.outcome === "successful" &&
        payouts.filter((out) => sale.payoutKind(out, receipt) === "claimed" && quantity(out, "lovelace") >= deposit &&
          quantity(out, sale.policyId + state.terms.tokenNameHex) === decoded.lots * state.terms.lotTokens).length === 1 &&
        outputs.filter((out) => out.output.address === serializeAddressObj(state.terms.treasury, 0) &&
          sale.payoutKind(out, receipt) === "treasury" && quantity(out, "lovelace") === principal).length === 1;
      if (refund || settlement) {
        const resolved: Position = { ...base, txHash: consumption.hash, status: refund ? "refunded" : "claimed" };
        savePositionSnapshot(chain.name, resolved);
        return resolved;
      }
    }
    if (!known) savePositionSnapshot(chain.name, { ...base, observation: "unavailable" });
    return { ...(known ?? base), observation: "unavailable" };
  } catch (error) {
    if (error instanceof HttpError) throw error;
    if (previous) return { ...previous, observation: "unavailable" };
    throw new HttpError(503, "The provider could not verify this receipt. Try again or enter its contribution transaction hash.");
  }
}

export async function walletPositions(chain: Chain | null, network: ChainName, address: string): Promise<Position[]> {
  const records = new Map(buyerPositionSnapshots(network, address).map((position) => [position.launchId + ":" + position.receipt, position]));
  for (const intent of userIntents(address, network)) {
    if (intent.action !== "contribute" || ["rejected", "expired"].includes(intent.status)) continue;
    const { receipt, saleId, lots, principal } = intent.evidence;
    if (!receipt || !saleId || !lots || !principal || records.has(saleId + ":" + receipt)) continue;
    records.set(saleId + ":" + receipt, { launchId: saleId, receipt, buyer: address, lots, principal,
      txHash: intent.hash, contributionHash: intent.hash, status: "pending", observation: "pending" });
  }
  const all = [...records.values()];
  const resolved = (position: Position) => position.status === "claimed" || position.status === "refunded";
  const list = [...all.filter((position) => !resolved(position)), ...all.filter(resolved)].slice(0, 30);
  return Promise.all(list.map(async (known) => {
    if (!chain) return { ...known, observation: "unavailable" };
    const found = await recoverPosition(chain, known.launchId, known.receipt).catch(() => undefined);
    return found?.buyer === address ? found : { ...known, observation: "unavailable" };
  }));
}
