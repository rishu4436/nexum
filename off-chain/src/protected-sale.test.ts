import { expect, it } from "vitest";
import { bundledBlueprint } from "./blueprint.generated.js";
import type { GiftCardProvider } from "./contract.js";
import { ProtectedSale } from "./protected-sale.js";

it("resolves an unversioned alpha.2 sale to its original policy and address after introducing v2", () => {
  const input = {
    anchor: { txHash: "01".repeat(32), outputIndex: 0 },
    wallet: { getChangeAddress: async () => { throw new Error("Read-only identity check"); } },
    provider: {} as GiftCardProvider,
    network: "preprod" as const,
  };
  const legacy = new ProtectedSale({ ...input, version: 1 });
  expect(legacy.policyId).toBe("faa3894ddf8d0aeac8a217b2bf57219f8f418820493fed1b3631bdf5");
  expect(legacy.address).toBe("addr_test1wra28z2dm7xs46kg5gtm906hyx0c7svgypynlmgmxccmmagvv5yxt");
  if (bundledBlueprint) {
    const next = new ProtectedSale({ ...input, version: 2 });
    expect(next.policyId).not.toBe(legacy.policyId);
    expect(next.address).not.toBe(legacy.address);
  }
});
