import "server-only";

import { Transaction, TxCBOR } from "@meshsdk/core-cst";
import { TxBuilder, type UTxO } from "@meshsdk/core";
import type { Chain } from "./chain";
import { intentByHash } from "./db";

type OutRef = UTxO["input"];
type TransactionIO = {
  inputs?: { tx_hash: string; output_index: number; collateral?: boolean; reference?: boolean }[];
  outputs?: { output_index: number; consumed_by_tx?: string | null; spent_by_tx?: string | null; consuming_tx_hash?: string | null }[];
};

const txId = /^[0-9a-f]{64}$/;
const sameRef = (a: OutRef, b: OutRef) => a.txHash === b.txHash && a.outputIndex === b.outputIndex;

export function spendLookup(chain: Chain, address: string, unit: string) {
  let outputs: Promise<UTxO[]> | undefined;
  let history: Promise<string[]> | undefined;
  const transactions = new Map<string, Promise<TransactionIO>>();
  return {
    outputs: () => outputs ??= chain.provider.fetchAddressUTxOs(address, unit),
    history: () => history ??= recentTransactions(chain, address, unit),
    transaction(hash: string) {
      const lookup = transactions.get(hash) ?? chain.provider.get("txs/" + hash + "/utxos") as Promise<TransactionIO>;
      transactions.set(hash, lookup);
      return lookup;
    },
  };
}

export async function indexedSpend(chain: Chain, output: UTxO, unit: string, reads = spendLookup(chain, output.output.address, unit)) {
  const { provider } = chain;
  const { txHash, outputIndex } = output.input;
  const [original, current] = await Promise.all([
    reads.transaction(txHash),
    reads.outputs(),
  ]);
  const row = original?.outputs?.find((item) => Number(item.output_index) === outputIndex);
  if (!row) return { state: "unavailable" as const };
  const reference = row.consumed_by_tx ?? row.spent_by_tx ?? row.consuming_tx_hash;
  const available = current.find((candidate) => sameRef(candidate.input, output.input));
  if (available) return reference ? { state: "unavailable" as const } : { state: "unspent" as const, output: available };
  const candidates = reference && txId.test(reference) ? [reference] :
    await reads.history();
  for (let offset = 0; offset < candidates.length; offset += 6) {
    const matches = await Promise.allSettled(candidates.slice(offset, offset + 6).map(async (hash) => {
      const transaction = await reads.transaction(hash);
      return transaction.inputs?.some((input) => !input.collateral && !input.reference &&
        input.tx_hash === txHash && Number(input.output_index) === outputIndex) ? hash : undefined;
    }));
    for (const match of matches) {
      if (match.status !== "fulfilled" || !match.value) continue;
      const detail = await provider.get("txs/" + match.value);
      if (detail?.hash === match.value && detail.valid_contract !== false) return { state: "spent" as const, hash: match.value };
    }
  }
  return { state: "unavailable" as const };
}

export async function recentTransactions(chain: Chain, address: string, unit: string) {
  const paths = ["assets/" + unit + "/transactions", "addresses/" + address + "/transactions"];
  const reads = await Promise.allSettled(paths.map((path) => chain.provider.get(path + "?count=30&page=1&order=desc")));
  return [...new Set(reads.flatMap((read) => {
    if (read.status !== "fulfilled" || !Array.isArray(read.value)) return [];
    return read.value.slice(0, 30).map((row: { tx_hash?: string; hash?: string } | string) => typeof row === "string" ? row : row.tx_hash ?? row.hash ?? "")
      .filter((value: string) => txId.test(value));
  }))];
}

export async function spendRedeemer(chain: Chain, hash: string, consumed: OutRef) {
  const intent = intentByHash(hash);
  let cbor = intent?.network === chain.name ? intent.cbor : undefined;
  if (!cbor) {
    const response = await chain.provider.get("txs/" + hash + "/cbor").catch(() => null);
    cbor = typeof response === "string" ? response : response?.cbor;
  }
  if (!cbor) return;
  const body = Transaction.fromCbor(TxCBOR(cbor));
  if (body.getId() !== hash || !body.isValid()) return;
  const inputs = [...body.body().inputs().toCore()].sort((a, b) => a.txId.localeCompare(b.txId) || a.index - b.index);
  const index = inputs.findIndex((input) => input.txId === consumed.txHash && input.index === consumed.outputIndex);
  if (index < 0) return;
  const spend = body.witnessSet().redeemers()?.values().find((redeemer) => redeemer.tag() === 0 && Number(redeemer.index()) === index);
  const constructor = spend?.data().asConstrPlutusData()?.getAlternative();
  const start = body.body().validityStartInterval();
  if (constructor === undefined || start === undefined) return;
  const clock = new TxBuilder({ network: chain.network, provider: chain.provider });
  return { constructor: Number(constructor), validFrom: clock.timeAt(start) };
}
