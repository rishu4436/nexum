import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { buildEd25519PrivateKeyFromSecretKey, HexBlob, Transaction, TxCBOR, VkeyWitness, vkeyWitnessSetFor } from "@meshsdk/core-cst";
import { beforeEach, describe, expect, it, vi } from "vitest";

const chain = vi.hoisted(() => ({
  name: "yaci", slot: 200, provider: { get: vi.fn(), fetchUTxOs: vi.fn(), submitTx: vi.fn() },
}));
vi.mock("server-only", () => ({}));
vi.mock("./chain", () => ({ getChain: async () => chain }));

import { acquireSubmission, finishSubmission, intentById, migrateTransactions, pendingProjectIntents, saveIntent } from "./db";
import { bodyRejected, confirmTransaction, retryTransaction, submitTransaction } from "./transactions";
import type { Chain } from "./chain";

process.env.NEXUM_DATA_DIR = mkdtempSync(join(tmpdir(), "nexum-recovery-"));
const chainContext = chain as unknown as Chain;
const legacyCbor = "84a50081825820" + "aa".repeat(32) + "0001800200031901900801a0f5f6";
let next = 0;
const hashFor = () => (++next).toString(16).padStart(64, "0");

function prepared(expires = Date.now() + 10_000, ledgerEnd: number | null = 400, projectId = hashFor()) {
  const hash = hashFor();
  const id = saveIntent({ hash, network: chainContext.name, owner: "owner", action: "initialize", cbor: "a0", expires, ledgerStart: 1, ledgerEnd,
    evidence: { projectId, output: { address: "target", index: 0, lovelace: "8" } } })!;
  return intentById(id)!;
}

function pending(ledgerEnd: number | null = 400) {
  const review = prepared(Date.now() + 10_000, ledgerEnd);
  const lease = acquireSubmission(review.id, "84cafe")!;
  finishSubmission(review.id, lease.lease, "uncertain");
  return intentById(review.id)!;
}

function index(hash: string) {
  chain.provider.get.mockResolvedValue({ hash, slot: 201, valid_contract: true });
  chain.provider.fetchUTxOs.mockResolvedValue([{ input: { outputIndex: 0 }, output: { address: "target", amount: [{ unit: "lovelace", quantity: "8" }] } }]);
}

beforeEach(() => {
  chain.name = "yaci";
  chain.slot = 200;
  chain.provider.get.mockReset().mockRejectedValue({ status_code: 404 });
  chain.provider.fetchUTxOs.mockReset();
  chain.provider.submitTx.mockReset();
});

describe("submissions with SQLite and a controlled provider", () => {
  it("reconciles acceptance after the HTTP response was lost", async () => {
    const intent = pending();
    index(intent.hash);
    expect(await retryTransaction(intent)).toMatchObject({ status: "confirmed", observation: "indexed" });
    expect(chain.provider.submitTx).not.toHaveBeenCalled();
  });

  it("retries the identical signed bytes and the stable hash after an unaccepted timeout", async () => {
    const intent = pending();
    chain.provider.submitTx.mockRejectedValueOnce(new Error("Timeout")).mockResolvedValueOnce(intent.hash);
    expect(await retryTransaction(intent)).toMatchObject({ hash: intent.hash, status: "uncertain" });
    expect(await retryTransaction(intentById(intent.id)!)).toMatchObject({ hash: intent.hash, status: "submitted" });
    expect(chain.provider.submitTx.mock.calls).toEqual([["84cafe"], ["84cafe"]]);
  });

  it("recognizes a definitive first-submit rejection while a retry error cannot erase uncertain delivery", async () => {
    const intent = pending();
    const error = { status: 400, message: "MissingVKeyWitnesses" };
    expect(bodyRejected(error)).toBe(true);
    chain.provider.submitTx.mockRejectedValue(error);
    expect(await retryTransaction(intent)).toMatchObject({ status: "uncertain" });
    expect(intentById(intent.id)?.signed).toBe("84cafe");
    expect(pendingProjectIntents(intent.evidence.projectId!, "initialize")).toHaveLength(1);
  });

  it("releases the project after a clean first-submit rejection and original hash lookup", async () => {
    const txHash = Transaction.fromCbor(TxCBOR(legacyCbor)).getId();
    const projectId = hashFor();
    const id = saveIntent({ hash: txHash, network: "yaci", owner: "owner", action: "initialize", cbor: legacyCbor,
      evidence: { projectId }, expires: Date.now() + 10_000, ledgerStart: 1, ledgerEnd: 400 })!;
    const key = buildEd25519PrivateKeyFromSecretKey("01".repeat(32));
    const witnesses = vkeyWitnessSetFor(legacyCbor, [new VkeyWitness(key.toPublic().hex(), key.sign(HexBlob(txHash)).hex())]);
    chain.provider.submitTx.mockRejectedValue({ status: 400, message: "FeeTooSmallUTxO" });
    expect(await submitTransaction({ id, witnesses })).toMatchObject({ status: "rejected" });
    expect(chain.provider.get).toHaveBeenCalledWith("txs/" + txHash);
    expect(pendingProjectIntents(projectId, "initialize")).toHaveLength(0);
  });

  it("preserves long contradictory errors and a hash indexed ahead of its outputs past the ledger margin", async () => {
    const intent = pending();
    const long = { status: 400, response: { status: 400, data: { error: "MissingVKeyWitnesses " + "p".repeat(4500), cause: "BadInputsUTxO" } } };
    expect(bodyRejected(long)).toBe(false);
    expect(bodyRejected({ ...long, response: { ...long.response, status: 503 } })).toBe(false);
    chain.provider.submitTx.mockRejectedValueOnce(long).mockRejectedValueOnce({ status: 422, error: "FeeTooSmall" });
    expect(await retryTransaction(intent)).toMatchObject({ status: "uncertain" });
    expect(await retryTransaction(intent)).toMatchObject({ status: "uncertain" });
    chain.slot = 600;
    chain.provider.get.mockResolvedValue({ hash: intent.hash, valid_contract: true });
    chain.provider.fetchUTxOs.mockRejectedValue({ status_code: 404 });
    expect(await confirmTransaction(chainContext, intent)).toMatchObject({ status: "unknown", observation: "unavailable" });
    chain.provider.get.mockRejectedValue({ status: 503, response: { status: 404 } });
    expect(await confirmTransaction(chainContext, intent)).toMatchObject({ status: "unknown", observation: "unavailable" });
    chain.provider.get.mockRejectedValue({ status_code: 404 });
    expect(await confirmTransaction(chainContext, intent)).toMatchObject({ status: "unknown", observation: "missing", canRetry: false });
    expect(intentById(intent.id)).toMatchObject({ signed: "84cafe", acceptedAt: expect.any(Number) });
    expect(pendingProjectIntents(intent.evidence.projectId!, "initialize")).toHaveLength(1);
    index(intent.hash);
    expect(await retryTransaction(intent)).toMatchObject({ status: "confirmed", observation: "indexed" });
    expect(chain.provider.submitTx).toHaveBeenCalledTimes(2);
  });

  it("retains a possibly accepted hash when a spent input causes cascading validation errors", async () => {
    const intent = pending();
    chain.provider.submitTx.mockRejectedValue({ status: 400, message: "BadInputsUTxO; ValueNotConservedUTxO" });
    expect(await retryTransaction(intent)).toMatchObject({ status: "uncertain" });
    expect(pendingProjectIntents(intent.evidence.projectId!, "initialize")).toHaveLength(1);
  });

  it("keeps signed work locked after application expiry and releases it after verified ledger expiry", async () => {
    const now = Date.now();
    const review = prepared(now + 40);
    const lease = acquireSubmission(review.id, "84cafe", now)!;
    finishSubmission(review.id, lease.lease, "uncertain");
    await new Promise((done) => setTimeout(done, 55));
    const intent = intentById(review.id)!;
    expect(await confirmTransaction(chainContext, intent)).toMatchObject({ status: "uncertain" });
    expect(pendingProjectIntents(intent.evidence.projectId!, "initialize")).toHaveLength(1);
    chain.slot = 425;
    expect(await confirmTransaction(chainContext, intentById(intent.id)!)).toMatchObject({ status: "expired" });
    expect(pendingProjectIntents(intent.evidence.projectId!, "initialize")).toEqual([]);
  });

  it("preserves signed Preprod work when Demeter throttles and returns repeated 404s after ledger expiry", async () => {
    chain.name = "preprod";
    const intent = pending();
    chain.slot = 950;
    chain.provider.get.mockRejectedValueOnce({ status: 429 }).mockRejectedValueOnce({ status: 404 });
    expect(await confirmTransaction(chainContext, intent)).toMatchObject({ status: "uncertain", observation: "unavailable", canRetry: false });
    expect(await retryTransaction(intent)).toMatchObject({ status: "uncertain", observation: "missing", canRetry: false });
    expect(intentById(intent.id)?.signed).toBe("84cafe");
    expect(pendingProjectIntents(intent.evidence.projectId!, "initialize")).toHaveLength(1);
    index(intent.hash);
    expect(await retryTransaction(intent)).toMatchObject({ status: "confirmed", observation: "indexed", canRetry: false });
    chain.provider.get.mockRejectedValueOnce({ status: 404 });
    expect(await confirmTransaction(chainContext, intent)).toMatchObject({ status: "unknown", observation: "unavailable", canRetry: false });
    expect(await confirmTransaction(chainContext, intent)).toMatchObject({ status: "confirmed", observation: "indexed", canRetry: false });
    expect(chain.provider.submitTx).not.toHaveBeenCalled();
  });

  it("uses a fenced lease and the existing SQLite bytes after interruption", async () => {
    const review = prepared();
    const now = Date.now();
    const first = acquireSubmission(review.id, "84cafe", now, 50)!;
    expect(acquireSubmission(review.id, "84bbbb", now + 1)).toBeUndefined();
    const retry = acquireSubmission(review.id, "84bbbb", now + 51)!;
    expect(retry.signed).toBe(first.signed);
    expect(finishSubmission(review.id, first.lease, "submitted")).toBe(false);
    expect(finishSubmission(review.id, retry.lease, "uncertain")).toBe(true);
  });

  it("does not allow concurrent delivery or a second project operation", async () => {
    const intent = pending();
    const duplicate = saveIntent({ ...intent, hash: hashFor() });
    expect(duplicate).toBeUndefined();
    chain.provider.submitTx.mockImplementation(async () => {
      await new Promise((done) => setTimeout(done, 25));
      return intent.hash;
    });
    await Promise.all([retryTransaction(intent), retryTransaction(intent)]);
    expect(chain.provider.submitTx).toHaveBeenCalledTimes(1);
  });

  it("keeps two intentionally equal buyer contributions as distinct operations", () => {
    const review = prepared();
    const first = saveIntent({ ...review, hash: hashFor(), action: "contribute", evidence: { lots: "2", principal: "4000000" } });
    const second = saveIntent({ ...review, hash: hashFor(), action: "contribute", evidence: { lots: "2", principal: "4000000" } });
    expect(first).toBeTruthy();
    expect(second).toBeTruthy();
    expect(first).not.toBe(second);
  });

  it("does not lock a draft when a witness set has no valid witness", async () => {
    const review = prepared();
    await expect(submitTransaction({ id: review.id, witnesses: "a0" })).rejects.toMatchObject({ status: 400 });
    expect(intentById(review.id)).toMatchObject({ status: "prepared", signed: null });
    expect(chain.provider.submitTx).not.toHaveBeenCalled();
  });

  it("retains a rollback and a legacy transaction without manufacturing an expiry", async () => {
    const confirmed = pending();
    index(confirmed.hash);
    await confirmTransaction(chainContext, confirmed);
    chain.provider.get.mockRejectedValue({ status_code: 404 });
    chain.slot = 1000;
    expect(await confirmTransaction(chainContext, intentById(confirmed.id)!)).toMatchObject({ status: "unknown", observation: "rolled-back" });
    expect(pendingProjectIntents(confirmed.evidence.projectId!, "initialize")).toHaveLength(1);
    const legacy = pending(null);
    expect(await confirmTransaction(chainContext, legacy)).toMatchObject({ status: "uncertain" });
  });

  it("distinguishes provider unavailability from rejection or expiry", async () => {
    const intent = pending();
    chain.slot = 1000;
    chain.provider.get.mockRejectedValue({ status: 503 });
    expect(await retryTransaction(intent)).toMatchObject({ status: "uncertain", observation: "unavailable" });
    expect(chain.provider.submitTx).not.toHaveBeenCalled();
  });
});

it("migrates an alpha.2 database in place without losing projects, sessions, credits, or transaction bytes", () => {
  const db = new DatabaseSync(":memory:");
  db.exec(`CREATE TABLE transactions (
      id TEXT PRIMARY KEY, txhash TEXT UNIQUE NOT NULL, network TEXT NOT NULL, owner TEXT NOT NULL, action TEXT NOT NULL, unsigned TEXT NOT NULL,
      evidence TEXT NOT NULL, expires INTEGER NOT NULL, status TEXT NOT NULL CHECK (status IN ('prepared','submitting','submitted','confirmed','failed'))
    );
    INSERT INTO transactions VALUES ('review','hash','yaci','owner','initialize','old-body','{"projectId":"project"}',20,'submitting');
    CREATE TABLE projects (
      id TEXT PRIMARY KEY, owner TEXT NOT NULL, network TEXT NOT NULL, metadata TEXT NOT NULL,
      terms TEXT NOT NULL, vesting TEXT, launch_id TEXT UNIQUE, mint_tx TEXT, vesting_tx TEXT,
      vesting_index INTEGER, published INTEGER NOT NULL DEFAULT 0, updated INTEGER NOT NULL
    );
    INSERT INTO projects(id, owner, network, metadata, terms, updated) VALUES ('project','owner','yaci','{}','{}',1);
    CREATE TABLE sessions (token TEXT PRIMARY KEY, address TEXT NOT NULL, network TEXT NOT NULL, expires INTEGER NOT NULL);
    INSERT INTO sessions VALUES ('session','owner','yaci',101);
    CREATE TABLE campaigns (
      id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id), name TEXT NOT NULL,
      channel TEXT NOT NULL, starts INTEGER NOT NULL, ends INTEGER NOT NULL, points INTEGER NOT NULL
    );
    INSERT INTO campaigns VALUES ('campaign','project','Fixture','web',1,11,7);
    CREATE TABLE credits (
      network TEXT NOT NULL, txhash TEXT NOT NULL, receipt TEXT NOT NULL, campaign TEXT NOT NULL REFERENCES campaigns(id),
      buyer TEXT NOT NULL, principal TEXT NOT NULL, points INTEGER NOT NULL, PRIMARY KEY (network, txhash, receipt)
    );
    INSERT INTO credits VALUES ('yaci','hash','receipt','campaign','buyer','4000000',7);`);
  migrateTransactions(db);
  migrateTransactions(db);
  expect(db.prepare("SELECT phase, ledger_end, unsigned FROM transactions").get()).toMatchObject({
    phase: "uncertain", ledger_end: null, unsigned: "old-body",
  });
  for (const table of ["projects", "sessions", "campaigns", "credits"]) expect(db.prepare("SELECT COUNT(*) AS total FROM " + table).get()).toMatchObject({ total: 1 });
  db.close();
});

it("recovers finite validity slots from legacy reviewed bytes without changing the body", () => {
  const signedShape = legacyCbor;
  const transaction = Transaction.fromCbor(TxCBOR(signedShape));
  const db = new DatabaseSync(":memory:");
  db.exec(`CREATE TABLE transactions (
    id TEXT PRIMARY KEY, txhash TEXT UNIQUE NOT NULL, network TEXT NOT NULL, owner TEXT NOT NULL, action TEXT NOT NULL, unsigned TEXT NOT NULL,
    evidence TEXT NOT NULL, expires INTEGER NOT NULL, status TEXT NOT NULL
  )`);
  db.prepare("INSERT INTO transactions VALUES ('legacy', ?, 'yaci', 'owner', 'initialize', ?, '{}', 20, 'submitting')")
    .run(transaction.getId(), signedShape);
  migrateTransactions(db);
  expect(db.prepare("SELECT ledger_start, ledger_end, unsigned, phase FROM transactions").get()).toMatchObject({
    ledger_start: 1, ledger_end: 400, unsigned: signedShape, phase: "uncertain",
  });
  db.close();
});
