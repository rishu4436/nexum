import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { pubKeyAddress, resolveTxHash, serializeAddressObj, TxBuilder, validity, type TxWallet, type UTxO } from "@meshsdk/core";
import { Address, AssetId, Ed25519PrivateKey, ExUnits, HexBlob, PaymentAddress, PlutusData, Redeemer,
  Redeemers, RedeemerTag, signData, Transaction, TransactionBody, TransactionId, TransactionWitnessSet,
  TxCBOR, VkeyWitness, vkeyWitnessSetFor } from "@meshsdk/core-cst";
import { DAY_MS, FEE_TREASURY } from "../alpha";
import { schedule, type Review } from "../booster";
import { MIN, type SwapReview } from "../swap";
import { reconcile, registerOrder } from "./alpha-ledger";
import { directory, getCampaign } from "./booster-store";
import { challenge, describe, joinCampaign, syncCampaign } from "./booster-tasks";
import { buildBooster, createRules, observe, proposal, submitBooster } from "./booster-vault";
import { getChain, type Chain } from "./chain";
import { AUTH, lpUnit, orderParts, POOL } from "./minswap";

vi.mock("server-only", () => ({}));
vi.mock("./reference-price", async importOriginal => ({
  ...await importOriginal<typeof import("./reference-price")>(),
  hourlyRate: async () => "1000000", // $1 per ADA for every historical candle in this fixture.
}));

function actor(seed: number) {
  const key = Ed25519PrivateKey.fromNormalBytes(new Uint8Array(32).fill(seed));
  const id = key.toPublic().hash().hex();
  return { key, id, address: serializeAddressObj(pubKeyAddress(id), 0) };
}
type Actor = ReturnType<typeof actor>;
const outputs = (cbor: string) => Transaction.fromCbor(TxCBOR(cbor)).body().outputs().map(o => o.toCore());

// The only live reads are Preprod identity, clock and protocol parameters. Never
// give a builder, signer, or submission path access to the live provider.
it.skipIf(process.env.NEXUM_CHECK_POOL !== "1")("funds a Booster, verifies three wallets' purchases, pays a winner and refunds the sponsor", async () => {
  process.loadEnvFile(".env.local");
  vi.stubEnv("NEXUM_DATA_DIR", mkdtempSync(join(tmpdir(), "nexum-booster-journey-")));
  vi.stubEnv("VERCEL", "");
  vi.stubEnv("BLOB_READ_WRITE_TOKEN", "");
  vi.stubEnv("NEXUM_BOOSTER_SEED", "46".repeat(32));
  vi.stubEnv("NEXUM_SWAP_SEAL", "27".repeat(32));
  vi.stubEnv("CARDANO_NETWORK", "preprod");
  vi.stubEnv("NEXUM_PUBLIC_NETWORK", "preprod");
  try {
    const live = await getChain();
    expect(live.name).toBe("preprod");
    const params = await live.provider.fetchProtocolParameters(Number.NaN);
    const index = new Map<string, unknown>();
    const placements = new Map<string, UTxO[]>();
    const broadcast = vi.fn(async (signed: string) => resolveTxHash(signed));
    const lookup = vi.fn(async (path: string) => {
      if (!index.has(path)) throw Object.assign(new Error("Unindexed synthetic transaction"), { status: 404 });
      return index.get(path);
    });
    const chain: Chain = { ...live, provider: {
      fetchProtocolParameters: async () => params, get: lookup, submitTx: broadcast,
      fetchUTxOs: async (hash: string) => placements.get(hash) ?? [],
    } as unknown as Chain["provider"] };
    vi.spyOn(Date, "now").mockImplementation(() => chain.now);
    function advance(now: number) {
      chain.slot += (now - chain.now) / 1000;
      chain.now = now;
    }
    function confirm(hash: string, confirmations = 3) {
      index.set("txs/" + hash, { hash, valid_contract: true, block: hash, block_time: chain.now / 1000 });
      index.set("blocks/" + hash, { hash, confirmations });
    }

    const sponsor = actor(11), both = actor(12), missed = actor(13), returned = actor(14);
    const members = [both, missed, returned];
    let sequence = 0;
    const inputHash = () => (++sequence).toString(16).padStart(64, "0");
    const amount = (unit: string, quantity: string) => ({ unit, quantity });
    function wallet(user: Actor, rewards = false): TxWallet {
      const input = { txHash: inputHash(), outputIndex: 0 };
      const assets = [amount("lovelace", "200000000")];
      if (rewards) assets.push(amount(MIN, "100000001"));
      return { getChangeAddress: async () => user.address, getNetworkId: async () => 0,
        getUtxos: async () => [{ input, output: { address: user.address, amount: assets } }] };
    }

    // Register actual OrderV2 bytes. Simulate only the indexer's order, batch
    // and block records, leaving the fill, redeemer and price checks in place.
    async function purchase(user: Actor, refund = false) {
      const poolHash = inputHash();
      const swap: SwapReview = { asset: MIN, from: "tADA", amount: "3000000", slippage: 50, expiry: chain.now + 1200000,
        expected: "2900000", minimum: "2885500", feeVersion: 1, pool: poolHash + "#1" };
      const { parts, selection } = orderParts(user.address, swap);
      const builder = new TxBuilder({ network: chain.network, provider: chain.provider });
      const ledgerEnd = chain.slot + 360;
      const placed = await builder.build([...parts, validity({ invalidHereafter: ledgerEnd })], { payer: wallet(user) });
      const decoded = await builder.fromCbor(placed.tx, { knownUtxos: placed.inputs });
      const row = decoded.outputs.find(o => o.address === selection.address)!;
      if (row.datum?.type !== "inline") throw new Error("Missing order datum");
      const hash = placed.txHash, position = row.outputIndex;
      const output = { index: position, address: row.address, lovelace: String(row.value.lovelace), datum: row.datum.data.content };
      await registerOrder({ network: "preprod", action: "swap", hash, cbor: placed.tx, owner: user.address,
        expires: swap.expiry, ledgerStart: null, ledgerEnd, evidence: { swap, output } });
      const orderAmount = [amount("lovelace", output.lovelace)];
      placements.set(hash, [{ input: { txHash: hash, outputIndex: position },
        output: { address: row.address, amount: orderAmount, plutusData: output.datum } }]);
      const order = { tx_hash: hash, output_index: position, address: row.address, amount: orderAmount };
      const pool = (ada: string, tokens: string) => ({ tx_hash: poolHash, address: POOL, output_index: 1,
        amount: [amount("lovelace", ada), amount(AUTH, "1"), amount(lpUnit(MIN), "1000"), amount(MIN, tokens)] });
      const payout = { address: user.address, output_index: 0, amount: refund ? [amount("lovelace", "5000000")] :
        [amount("lovelace", "2000000"), amount(MIN, swap.expected)] };
      const inputs = refund ? [order] : [order, pool("500000000", "500000000")];
      const paid = refund ? [payout] : [payout, pool("503000000", "497100000")];
      const body = TransactionBody.fromCore({
        inputs: inputs.map(i => ({ txId: TransactionId(i.tx_hash), index: i.output_index })), fee: 2000000n,
        outputs: paid.map(o => ({ address: PaymentAddress(o.address), value: {
          coins: BigInt(o.amount[0].quantity),
          assets: new Map(o.amount.slice(1).map(a => [AssetId(a.unit), BigInt(a.quantity)])),
        } })),
      });
      const witnesses = new TransactionWitnessSet();
      const spendIndex = inputs.map(i => i.tx_hash).sort().indexOf(hash);
      const apply = new Redeemer(RedeemerTag.Spend, BigInt(spendIndex), PlutusData.fromCbor(HexBlob("d87980")), new ExUnits(1n, 1n));
      witnesses.setRedeemers(Redeemers.fromCore([apply.toCore()]));
      const tx = new Transaction(body, witnesses), batch = tx.getId();
      index.set("txs/" + hash + "/utxos", { hash, outputs: [{ ...order, consumed_by_tx: batch }] });
      index.set("txs/" + batch + "/utxos", { hash: batch, inputs, outputs: paid });
      index.set("txs/" + batch + "/cbor", { cbor: tx.toCbor() });
      confirm(hash);
      confirm(batch);
      return { order: hash, batch, time: chain.now };
    }

    const start = (Math.ceil(chain.now / 60000) + 30) * 60000;
    const rules = createRules(chain, sponsor.address, proposal.parse({
      title: "Two phase verification", asset: MIN, decimals: 6, start, alpha: 1,
      days: 1, buys: 1, dollars: 2, days2: 2, buys2: 2, dollars2: 3, separateDays2: true,
      budgets: ["40000001", "60000000"],
    }));
    const { split, end, unlock, expiry } = schedule(rules);
    const read = () => getCampaign("preprod", rules.id);
    async function sign(review: Review, user: Actor) {
      const witness = new VkeyWitness(user.key.toPublic().hex(), user.key.sign(HexBlob(review.hash)).hex());
      await submitBooster(chain, review.receipt, vkeyWitnessSetFor(review.cbor, [witness]));
      expect(resolveTxHash(broadcast.mock.calls.at(-1)![0])).toBe(review.hash);
    }
    const funding = await buildBooster(chain, wallet(sponsor, true), sponsor.address, "fund", rules);
    expect(rules.fee).toBe("100000000");
    expect(outputs(funding.cbor).filter(o => o.address === FEE_TREASURY).map(o => o.value.coins)).toEqual([100000000n]);
    const escrow = outputs(funding.cbor).find(o => o.address === rules.vault)!;
    expect(escrow.value.coins).toBe(3000000n);
    expect(escrow.value.assets?.get(AssetId(MIN))).toBe(100000001n);
    await sign(funding, sponsor);
    confirm(funding.hash, 2);
    expect((await observe(chain, await read())).funding).toBeUndefined();
    expect(await directory("preprod")).toHaveLength(0);
    confirm(funding.hash);
    expect((await observe(chain, await read())).funding).toBe(funding.hash);
    expect((await directory("preprod")).map(c => c.rules.id)).toEqual([rules.id]);

    advance(start - 60000);
    for (const user of members) await purchase(user);
    advance(start);
    const origin = "https://booster.example";
    for (const user of members) {
      const current = await read();
      const ticket = challenge(current, chain, user.address, origin);
      const signature = signData(ticket.message, { key: user.key, address: Address.fromBech32(user.address) });
      const enrolled = await joinCampaign(current, chain, origin, { receipt: ticket.receipt, ...signature });
      expect(enrolled.members[user.id]).toMatchObject({ alpha: 1, joined: start, proofs: [[], []] });
    }

    advance(start + 60000);
    const first = await purchase(both);
    const partial = await purchase(missed);
    const back = await purchase(returned, true);
    for (const user of members) await syncCampaign(await read(), chain, user.address);
    const ledger = await reconcile(chain, returned.address);
    expect(ledger.closed[back.order]).toBe(true);
    expect(ledger.fills[back.order]).toBeUndefined();
    expect(describe(await read(), chain).counts).toEqual([2, 0]);

    advance(split + 60000);
    const second = await purchase(both);
    await purchase(returned);
    advance(split + DAY_MS + 60000);
    const third = await purchase(both);
    await purchase(returned);
    advance(end);
    expect((await syncCampaign(await read(), chain)).finalized).toBeUndefined();
    advance(unlock);
    lookup.mockClear();
    const final = await syncCampaign(await read(), chain);
    expect(describe(final, chain)).toMatchObject({ joined: 3, checked: 3, counts: [2, 1], finalized: unlock });
    for (const proof of [first, partial, second, third]) expect(lookup).toHaveBeenCalledWith("blocks/" + proof.batch);
    expect(final.members[both.id].proofs).toEqual([[first], [second, third]]);
    expect(final.members[missed.id].proofs).toEqual([[partial], []]);
    expect(final.members[returned.id].proofs).toEqual([[], []]);
    expect(members.map(user => describe(final, chain, user.address).award)).toEqual(["80000000", "20000000", "0"]);
    await expect(buildBooster(chain, wallet(returned), returned.address, "claim", rules, final)).rejects.toThrow(/entitlement/);

    const claim = await buildBooster(chain, wallet(both), both.address, "claim", rules, final);
    expect(claim.amount).toBe("80000000");
    const payout = outputs(claim.cbor).find(o => o.address === both.address && o.value.assets?.has(AssetId(MIN)));
    expect(payout?.value.assets?.get(AssetId(MIN))).toBe(80000000n);
    await sign(claim, both);
    confirm(claim.hash);
    const claimed = await observe(chain, await read());
    expect(claimed.members[both.id].paid).toBe(claim.hash);
    expect(claimed.remaining).toBe("20000001");
    await expect(buildBooster(chain, wallet(both), both.address, "claim", rules, claimed)).rejects.toThrow();
    await expect(buildBooster(chain, wallet(sponsor), sponsor.address, "recover", rules, claimed)).rejects.toThrow();

    advance(expiry + 1000);
    await expect(buildBooster(chain, wallet(missed), missed.address, "claim", rules, claimed)).rejects.toThrow();
    vi.stubEnv("NEXUM_BOOSTER_SEED", undefined);
    const refund = await buildBooster(chain, wallet(sponsor), sponsor.address, "recover", rules, claimed);
    const remainder = outputs(refund.cbor).find(o => o.address === sponsor.address && o.value.assets?.has(AssetId(MIN)))!;
    expect(remainder.value.coins).toBe(3000000n);
    expect(remainder.value.assets?.get(AssetId(MIN))).toBe(20000001n);
    await sign(refund, sponsor);
    confirm(refund.hash);
    expect(await observe(chain, await read())).toMatchObject({ recovered: refund.hash, remaining: "0" });
    expect(broadcast).toHaveBeenCalledTimes(3);
    const signed = broadcast.mock.calls.map(([cbor]) => Transaction.fromCbor(TxCBOR(cbor)));
    expect(signed.map(tx => tx.witnessSet().vkeys()?.toCore().length)).toEqual([1, 2, 1]);
    const treasury = signed.flatMap(tx => outputs(tx.toCbor())).filter(o => o.address === FEE_TREASURY);
    expect(treasury.map(o => o.value.coins)).toEqual([100000000n]);
  } finally {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  }
}, 90000);
