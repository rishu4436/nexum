import { Address } from "@meshsdk/core-cst";
import { mConStr0, serializeData, type UTxO } from "@meshsdk/core";
import { teamVestingAddress } from "nexum-off-chain";
import { expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("./chain-evidence", async (importOriginal) => ({
  ...await importOriginal<typeof import("./chain-evidence")>(),
  spendRedeemer: vi.fn(),
}));

import { publishedVesting, type Chain } from "./chain";
import { spendRedeemer } from "./chain-evidence";
import type { Project } from "./db";

const hash = (byte: string) => byte.repeat(32);
const locker = "ab".repeat(28);
const beneficiary = "cd".repeat(28);
const paymentAddress = (key: string) => Address.fromBytes("60" + key).toBech32();
const policy = "ef".repeat(28);
const token = "4e4558";
const unit = policy + token;
const datum = serializeData(mConStr0([mConStr0([beneficiary]), mConStr0([locker]), [mConStr0([policy, token, 100])], 1000, 2000, 3000]));

function lock(txHash: string, outputIndex: number): UTxO {
  return { input: { txHash, outputIndex }, output: { address: teamVestingAddress(), plutusData: datum,
    amount: [{ unit: "lovelace", quantity: "3000000" }, { unit, quantity: "100" }] } };
}

function project({ input }: UTxO): Project {
  const owner = paymentAddress(locker);
  return { id: input.txHash, owner, network: "preprod", metadata: { name: "NEX", symbol: "NEX", description: "Vesting fixture" },
    terms: { name: "NEX", supply: "1000", lotTokens: "10", lotLovelace: "2000000", minLots: "2", capLots: "10", opensAt: 1000, closesAt: 2000, treasury: owner },
    vesting: { beneficiary: paymentAddress(beneficiary), units: "100", startsAt: 1000, endsAt: 2000, recoveryAt: 3000 },
    launchId: null, mintTx: null, vestingTx: input.txHash, vestingIndex: input.outputIndex, published: true };
}

it("keeps identical locks distinct and reobserves the original after a rollback", async () => {
  const first = lock(hash("11"), 0);
  const second = lock(hash("22"), 1);
  const recovery = hash("33");
  let view: "initial" | "recovered" | "offline" = "initial";
  vi.mocked(spendRedeemer).mockResolvedValue({ constructor: 1, validFrom: 3001 });
  const provider = {
    fetchUTxOs: async (id: string) => id === first.input.txHash ? [first] : [second],
    fetchAddressUTxOs: async () => {
      if (view === "offline") throw new Error("The indexer is unavailable");
      return view === "recovered" ? [second] : [second, first];
    },
    get: async (path: string) => {
      const [, id, endpoint] = path.split("/");
      if (!endpoint) return { hash: id, valid_contract: true };
      if (id === recovery) return { inputs: [{ tx_hash: first.input.txHash, output_index: 0 }] };
      return { outputs: id === first.input.txHash
        ? [{ output_index: 0, consumed_by_tx: view === "recovered" ? recovery : null }]
        : [{ output_index: 1 }] };
    },
  } as unknown as Chain["provider"];
  const chain: Chain = { name: "preprod", provider, network: "preprod", slot: 0, now: 3500 };

  expect(await publishedVesting(chain, project(first), unit)).toMatchObject({ status: "active", current: first });
  expect(await publishedVesting(chain, project(second), unit)).toMatchObject({ status: "active", current: second });
  view = "recovered";
  expect(await publishedVesting(chain, project(first), unit)).toMatchObject({ status: "recovered", original: first, resolutionHash: recovery });
  expect(await publishedVesting(chain, project(second), unit)).toMatchObject({ status: "active", current: second });
  view = "offline";
  expect(await publishedVesting(chain, project(first), unit)).toMatchObject({ status: "unavailable", original: first, current: undefined });
  view = "initial";
  expect(await publishedVesting(chain, project(first), unit)).toMatchObject({ status: "active", current: first, resolutionHash: undefined });
});

it("follows 17 authenticated partial claims through the history fallback before the final claim", async () => {
  const outputs = Array.from({ length: 18 }, (_, hop) => {
    const output = lock(hash(hop.toString(16).padStart(2, "0")), 0);
    output.output.amount[1].quantity = String(100 - hop);
    return output;
  });
  const [original] = outputs;
  const current = outputs[17];
  const finalClaim = hash("ee");
  const refs = outputs.map(({ input }) => input.txHash);
  let finalized = false;
  vi.mocked(spendRedeemer).mockImplementation(async (_, hash) => ({
    constructor: 0, validFrom: hash === finalClaim ? 2000 : 1000 + 10 * refs.indexOf(hash),
  }));
  const listOutputs = vi.fn(async () => finalized ? [] : [current]);
  const provider = {
    fetchUTxOs: async (id: string) => outputs.filter(({ input }) => input.txHash === id),
    fetchAddressUTxOs: listOutputs,
    get: async (path: string) => {
      if (!path.startsWith("txs/")) return (finalized ? [finalClaim, ...refs] : refs).map((tx_hash) => ({ tx_hash }));
      const [, id, endpoint] = path.split("/");
      if (!endpoint) return { hash: id, valid_contract: true };
      const previous = id === finalClaim ? current : outputs[refs.indexOf(id) - 1];
      return { outputs: id === finalClaim ? [] : [{ output_index: 0 }],
        inputs: previous ? [{ tx_hash: previous.input.txHash, output_index: 0 }] : [] };
    },
  } as unknown as Chain["provider"];
  const chain: Chain = { name: "preprod", network: "preprod", provider, slot: 0, now: 1800 };
  expect(await publishedVesting(chain, project(original), unit)).toMatchObject({ status: "active", current });
  expect(listOutputs).toHaveBeenCalledTimes(1);
  finalized = true;
  expect(await publishedVesting(chain, project(original), unit)).toMatchObject({ status: "claimed", resolutionHash: finalClaim });
  expect(listOutputs).toHaveBeenCalledTimes(2);
});
