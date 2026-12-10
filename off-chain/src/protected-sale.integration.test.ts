import { MeshWallet, stringToHex, YaciProvider, type BuiltTx } from "@meshsdk/core";
import { describe, expect, it } from "vitest";

import { hasBundledBlueprint } from "./contract.js";
import { resolveNetwork, waitForTx, waitUntil } from "./node.js";
import { ProtectedSale, type ProtectedSaleTerms } from "./protected-sale.js";
import { chainTime } from "./settings.js";

const indexerUrl = process.env.INDEXER_URL?.trim() ?? "";
const adminUrl = process.env.YACI_ADMIN_URL?.trim() || "http://localhost:10000";

function isLocal(url: string): boolean {
  const parsed = new URL(url);
  return parsed.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(parsed.hostname);
}

describe.skipIf(indexerUrl === "")("Protected sale on a real Yaci devnet", () => {
  it("settles two buyers on success and refunds an independent buyer on failure", async () => {
    expect(isLocal(indexerUrl) && isLocal(adminUrl), "use loopback Yaci endpoints").toBe(true);
    expect(hasBundledBlueprint(), "build the Aiken blueprint before running the devnet suite").toBe(true);
    const provider = new YaciProvider(indexerUrl, adminUrl);
    const network = await resolveNetwork({
      network: "preview", networkId: 0,
      provider: { kind: "yaci", url: indexerUrl, adminUrl }, mnemonic: [],
    }, provider);

    async function fundedWallet() {
      const brewed = MeshWallet.brew();
      const words = Array.isArray(brewed) ? brewed : String(brewed).split(" ");
      const wallet = new MeshWallet({ networkId: 0, fetcher: provider, submitter: provider, key: { type: "mnemonic", words } });
      await wallet.init();
      const address = await wallet.getChangeAddress();
      await provider.addressTopup(address, "10");
      await provider.addressTopup(address, "200");
      return { address, wallet };
    }

    async function submit(tx: BuiltTx, address?: string) {
      await tx.sign();
      await tx.submit();
      await waitForTx(provider, tx.txHash, address);
      return tx.txHash;
    }

    const founder = await fundedWallet();
    const first = await fundedWallet();
    const second = await fundedWallet();
    const opensAt = await chainTime(provider);
    const closesAt = opensAt + 120_000;
    const terms: ProtectedSaleTerms = {
      treasury: founder.address, tokenName: "NXM", supply: 70n, lotTokens: 10n,
      lotLovelace: 2_000_000n, minLots: 3n, capLots: 5n,
      opensAt: BigInt(opensAt), closesAt: BigInt(closesAt),
      stateDeposit: 4_000_000n, positionDeposit: 3_000_000n,
    };

    async function launch() {
      const utxos = await provider.fetchAddressUTxOs(founder.address);
      const seed = utxos.find((u) => u.output.amount.length === 1 && BigInt(u.output.amount[0]!.quantity) > 10_000_000n);
      if (!seed) throw new Error("Founder lacks a fee-funded seed input");
      const forWallet = (wallet: MeshWallet) => new ProtectedSale({ anchor: seed.input, wallet, network, provider });
      const sale = forWallet(founder.wallet);
      const tx = await sale.initialize(terms);
      await submit(tx, sale.address);
      return { sale, first: forWallet(first.wallet), second: forWallet(second.wallet), mint: tx.txHash };
    }

    const success = await launch();
    const failure = await launch();
    const firstContribution = await success.first.contribute(2n);
    await submit(firstContribution.tx, success.sale.address);
    const secondContribution = await success.second.contribute(1n);
    await submit(secondContribution.tx, success.sale.address);
    const failedContribution = await failure.second.contribute(1n);
    await submit(failedContribution.tx, failure.sale.address);
    await expect(success.first.finalize()).rejects.toThrow("has not reached its close");
    await expect(failure.second.refund(failedContribution.receipt)).rejects.toThrow("Only a failed sale");

    await waitUntil(provider, closesAt);
    const successFinalized = await submit(await success.first.finalize(), success.sale.address);
    const failureFinalized = await submit(await failure.first.finalize(), failure.sale.address);
    expect((await success.sale.readState()).state).toMatchObject({ outcome: "successful", raised: 3n, outstanding: 3n });
    expect((await failure.sale.readState()).state).toMatchObject({ outcome: "failed", raised: 1n, outstanding: 0n });

    await submit(await success.sale.recoverInventory(), success.sale.address);
    await submit(await failure.sale.recoverInventory(), failure.sale.address);
    expect((await success.sale.readState()).state.inventory).toBe(3n);
    expect((await failure.sale.readState()).state.inventory).toBe(0n);

    const tokenUnit = success.sale.policyId + stringToHex(terms.tokenName);
    const firstClaim = await submit(await success.first.settle(firstContribution.receipt), success.sale.address);
    const secondClaim = await submit(await success.second.settle(secondContribution.receipt), success.sale.address);
    for (const [hash, buyer, units, principal] of [
      [firstClaim, first.address, "20", "4000000"],
      [secondClaim, second.address, "10", "2000000"],
    ]) {
      const outputs = await provider.fetchUTxOs(hash!);
      expect(outputs.some((u) => u.output.address === buyer && u.output.plutusData &&
        u.output.amount.some((a) => a.unit === tokenUnit && a.quantity === units) &&
        u.output.amount.some((a) => a.unit === "lovelace" && BigInt(a.quantity) >= terms.positionDeposit))).toBe(true);
      expect(outputs.some((u) => u.output.address === founder.address && u.output.plutusData &&
        u.output.amount.length === 1 && u.output.amount[0]?.quantity === principal)).toBe(true);
    }
    expect((await success.sale.readState()).state).toMatchObject({ inventory: 0n, outstanding: 0n });
    await expect(success.first.readPosition(firstContribution.receipt)).rejects.toThrow("found 0");

    const refund = await submit(await failure.second.refund(failedContribution.receipt), second.address);
    const refundOutputs = await provider.fetchUTxOs(refund);
    expect(refundOutputs.some((u) => u.output.address === second.address && u.output.plutusData &&
      u.output.amount.length === 1 && u.output.amount[0]?.unit === "lovelace" &&
      u.output.amount[0]?.quantity === "5000000")).toBe(true);
    expect(refundOutputs.some((u) => u.output.address === founder.address)).toBe(false);
    await expect(failure.second.readPosition(failedContribution.receipt)).rejects.toThrow("found 0");
    expect((await failure.sale.readState()).state.outcome).toBe("failed");

    console.info("Yaci protected sale evidence", {
      successMint: success.mint, failureMint: failure.mint, successFinalized, failureFinalized,
      firstClaim, secondClaim, refund,
    });
  }, 600_000);
});
