import { createServer, type IncomingMessage } from "node:http";
import { once } from "node:events";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DemeterProvider } from "nexum-off-chain/demeter";

const key = "fixture-demeter-port";
const hash = "a".repeat(64);
const spent = "b".repeat(64);
const datum = "c".repeat(64);
const address = "fixture-address";
const output = { tx_hash: hash, output_index: 0, address, amount: [{ unit: "lovelace", quantity: "8000000" }], inline_datum: "d87980", data_hash: datum };
const requests: string[] = [];

async function requestBody(request: IncomingMessage) {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk);
  return Buffer.concat(chunks);
}

const server = createServer(async (request, response) => {
  const path = request.url?.replace(/^\/api\/v0\//, "") ?? "";
  requests.push(path);
  function json(value: unknown, status = 200) {
    response.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(value));
  }
  if (request.headers["dmtr-api-key"] !== key) return response.writeHead(401).end();
  if (path === "genesis") return json({ network_magic: 1 });
  if (path === "blocks/latest") return json({ hash, time: 1796981451, slot: 141298251 });
  if (path === "epochs/latest/parameters") return json({ min_fee_a: 44, max_tx_size: 16384, epoch: 330, cost_models_raw: { PlutusV1: [1], PlutusV2: [2], PlutusV3: [3] } });
  if (path === `addresses/${address}/utxos?count=100&page=1`) return json([output]);
  if (path === `scripts/datum/${datum}/cbor`) return json({ cbor: output.inline_datum });
  if (path === `addresses/${address}/transactions`) return json([{ tx_hash: spent }]);
  if (path === `txs/${hash}/utxos`) return json({ hash, outputs: [{ ...output, consumed_by_tx: spent }] });
  if (path === `txs/${spent}/utxos`) return json({ hash: spent, inputs: [output], outputs: [] });
  if (path === `txs/${hash}`) return json({ hash, slot: 141298251, valid_contract: true });
  if (path === "utils/txs/evaluate/utxos" && request.method === "POST") {
    const bytes = await requestBody(request);
    if (JSON.parse(bytes.toString()).cbor !== "84cafe") return json({ status_code: 400 }, 400);
    return json({ result: { EvaluationResult: { "spend:0": { memory: 10, steps: 20 } } } });
  }
  if (path === "tx/submit" && request.method === "POST") {
    const bytes = await requestBody(request);
    if (request.headers["content-type"] !== "application/cbor" || bytes.toString("hex") !== "84cafe") return json({ status_code: 400 }, 400);
    return json(hash);
  }
  if (path.includes("throttled")) return response.writeHead(429).end();
  if (path === "contradiction") return json({ status_code: 503, message: `FeeTooSmall ${"x".repeat(5000)} ${key} BadInputsUTxO` }, 400);
  return response.writeHead(404).end();
});

let endpoint: string;

beforeAll(async () => {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const socket = server.address();
  if (!socket || typeof socket === "string") throw new Error("HTTP fixture failed to start");
  endpoint = `http://127.0.0.1:${socket.port}/api/v0`;
});
afterAll(() => new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));

describe("Demeter's Blockfrost-compatible Preprod port", () => {
  it("authenticates requests and reads current chain data, outputs, datum and spend history", async () => {
    const demeter = new DemeterProvider("preprod", key, endpoint);
    expect(await demeter.get("genesis")).toEqual({ network_magic: 1 });
    expect(await demeter.get("blocks/latest")).toMatchObject({ hash, slot: 141298251 });
    expect(await demeter.fetchProtocolParameters()).toMatchObject({ minFeeA: 44, maxTxSize: 16384 });
    expect(await demeter.fetchCostModels()).toEqual([[1], [2], [3]]);
    const [utxo] = await demeter.fetchAddressUTxOs(address);
    expect(utxo).toMatchObject({ input: { txHash: hash, outputIndex: 0 }, output: { plutusData: output.inline_datum, dataHash: datum } });
    expect(await demeter.get(`scripts/datum/${datum}/cbor`)).toEqual({ cbor: utxo.output.plutusData });
    expect(await demeter.get(`addresses/${address}/transactions`)).toEqual([{ tx_hash: spent }]);
    expect(await demeter.get(`txs/${hash}/utxos`)).toMatchObject({ outputs: [{ consumed_by_tx: spent }] });
    expect(await demeter.get(`txs/${spent}/utxos`)).toMatchObject({ inputs: [{ tx_hash: hash, output_index: 0 }] });
  });

  it("evaluates, sends binary CBOR once and observes the original hash and output separately", async () => {
    const demeter = new DemeterProvider("preprod", key, endpoint);
    expect(await demeter.evaluateTx("84cafe")).toEqual([{ tag: "SPEND", index: 0, budget: { mem: 10, steps: 20 } }]);
    expect(await demeter.submitTx("84cafe")).toBe(hash);
    expect(requests.filter((path) => path === "tx/submit")).toHaveLength(1);
    expect(await demeter.get(`txs/${hash}`)).toMatchObject({ hash, valid_contract: true });
    expect(await demeter.fetchUTxOs(hash)).toMatchObject([{ input: { txHash: hash, outputIndex: 0 } }]);
  });

  it("preserves empty response statuses, backs off after throttling and redacts the key from long mixed errors", async () => {
    const demeter = new DemeterProvider("preprod", key, endpoint);
    const misconfigured = new DemeterProvider("preprod", "incorrect-port-key", endpoint);
    await expect(misconfigured.get("genesis")).rejects.toMatchObject({ status: 401 });
    await expect(demeter.get(`txs/${datum}`)).rejects.toMatchObject({ status: 404 });
    const error = await demeter.get("contradiction").catch((failure: unknown) => failure);
    expect(error).toMatchObject({ status: 400, status_code: 503 });
    expect(JSON.stringify(error)).toContain("BadInputsUTxO");
    expect(JSON.stringify(error)).not.toContain(key);
    await expect(demeter.fetchAddressUTxOs("throttled")).rejects.toMatchObject({ status: 429 });
    const count = requests.length;
    await expect(demeter.get("genesis")).rejects.toMatchObject({ status: 429 });
    expect(requests).toHaveLength(count);
  });
});
