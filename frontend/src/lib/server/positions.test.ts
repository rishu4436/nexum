import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("./chain", () => ({}));
vi.mock("./transactions", () => ({}));

import { savePositionSnapshot } from "./db";
import { walletPositions } from "./positions";

it("retains a verified buyer outcome during provider unavailability", async () => {
  process.env.NEXUM_DATA_DIR = mkdtempSync(join(tmpdir(), "nexum-position-"));
  const original = { launchId: "sale", receipt: "receipt", buyer: "buyer", lots: "3", principal: "6000000",
    status: "claimed" as const, observation: "verified" as const, observedAt: 20, txHash: "resolution", contributionHash: "contribution" };
  savePositionSnapshot("yaci", original);
  expect(await walletPositions(null, "yaci", "buyer")).toEqual([{ ...original, observation: "unavailable" }]);
  expect(await walletPositions(null, "preprod", "buyer")).toEqual([]);
});
