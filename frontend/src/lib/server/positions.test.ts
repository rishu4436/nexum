import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("./chain", () => ({}));
vi.mock("./transactions", () => ({}));

import { acquireSubmission, finishSubmission, saveIntent, savePositionSnapshot } from "./db";
import { walletPositions } from "./positions";

it("retains a verified buyer outcome during provider unavailability", async () => {
  process.env.NEXUM_DATA_DIR = mkdtempSync(join(tmpdir(), "nexum-position-"));
  const original = { launchId: "sale", receipt: "receipt", buyer: "buyer", lots: "3", principal: "6000000",
    status: "claimed" as const, observation: "verified" as const, observedAt: 20, txHash: "resolution", contributionHash: "contribution" };
  savePositionSnapshot("yaci", original);
  expect(await walletPositions(null, "yaci", "buyer")).toEqual([{ ...original, observation: "unavailable" }]);
  expect(await walletPositions(null, "preprod", "buyer")).toEqual([]);
});

it("returns a new contribution ahead of 30 resolved positions", async () => {
  const buyer = "frequent-buyer";
  for (let index = 0; index < 30; index++) {
    savePositionSnapshot("yaci", { launchId: "sale", receipt: "old-" + index, buyer, lots: "1", principal: "2000000",
      status: "claimed", observation: "verified", txHash: "old-resolution-" + index });
  }
  const id = saveIntent({ hash: "new-contribution", network: "yaci", owner: buyer, action: "contribute", cbor: "a0",
    expires: Date.now() + 10_000, ledgerStart: 1, ledgerEnd: 100,
    evidence: { saleId: "sale", receipt: "new", lots: "2", principal: "4000000" } })!;
  const submission = acquireSubmission(id, "84cafe")!;
  finishSubmission(id, submission.lease, "submitted");
  const positions = await walletPositions(null, "yaci", buyer);
  expect(positions).toHaveLength(30);
  expect(positions[0]).toMatchObject({ receipt: "new", status: "pending", contributionHash: "new-contribution" });
  expect(positions.filter(({ status }) => status === "claimed")).toHaveLength(29);
});
