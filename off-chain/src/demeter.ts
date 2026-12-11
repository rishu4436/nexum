import { BlockfrostProvider, type UTxO } from "@meshsdk/core";

type Network = "preprod" | "preview" | "mainnet";
type MeshOutput = {
  tx_hash: string;
  output_index: number;
  address: string;
  amount: UTxO["output"]["amount"];
  data_hash?: string | null;
  inline_datum?: string | null;
  reference_script_hash?: string | null;
};

// Mesh 2.0.1 has no public header or transport configuration for a custom host.
// This bridge is pinned to Mesh and tested against an HTTP server in CI.
type MeshTransport = {
  _axiosInstance: {
    get<T>(path: string): Promise<{ data: T }>;
    defaults: { timeout: number; maxRedirects: number };
    interceptors: {
      request: { use: (callback: (request: { url?: string; headers: { set(name: string, value: string): void } }) => unknown) => void };
      response: { use: (success: (response: unknown) => unknown, failure: (error: unknown) => never) => void };
    };
  };
  toUTxO(output: MeshOutput, hash: string): Promise<UTxO>;
};

const demeterEndpoint = (network: Network) => `https://cardano-${network}.blockfrost-m1.dmtr.host/api/v0`;
export const validDemeterKey = (key: string) => /^[A-Za-z0-9_-]{8,128}$/.test(key);

export class DemeterProvider extends BlockfrostProvider {
  readonly #mesh: MeshTransport;

  constructor(network: Network, key: string, endpoint = demeterEndpoint(network)) {
    super(endpoint);
    if (!validDemeterKey(key)) throw new Error("A Demeter port key is required");
    this.#mesh = this as unknown as MeshTransport;
    const client = this.#mesh._axiosInstance;
    client.defaults.timeout = 10_000;
    client.defaults.maxRedirects = 0;
    let cooldownUntil = 0;
    let cooldown = 15_000;

    client.interceptors.request.use((request) => {
      if (Date.now() < cooldownUntil) throw { status: 429, message: "Demeter request limit reached" };
      if (!request.url || /^(?:[\w+.-]+:|[\\/]{2})/.test(request.url)) throw { status: 400, message: "Invalid Demeter API path" };
      request.headers.set("dmtr-api-key", key);
      return request;
    });

    client.interceptors.response.use((response) => {
      if (Date.now() >= cooldownUntil) cooldown = 15_000;
      return response;
    }, (error) => {
      const failure = error as { status?: number; response?: { status: number; data: unknown } };
      const status = failure?.response?.status ?? failure?.status;
      if (status === 429 && failure.response) {
        cooldownUntil = Date.now() + cooldown;
        cooldown = Math.min(cooldown * 2, 60_000);
      }
      const data = failure?.response?.data;
      const code = (data as { status_code?: unknown } | null)?.status_code;
      const status_code = typeof code === "number" ? code : undefined;
      const detail = JSON.stringify(data)?.replaceAll(key, "[redacted]");
      // Keep complete diagnostic text for recovery, without headers or request metadata.
      throw { status, status_code, response: { status, data: detail }, message: "Demeter request failed" };
    });
  }

  override async get<T = any>(path: string): Promise<T> {
    return (await this.#mesh._axiosInstance.get<T>(path)).data;
  }

  override async fetchAddressUTxOs(address: string, unit?: string): Promise<UTxO[]> {
    const path = `addresses/${encodeURIComponent(address)}/utxos${unit === undefined ? "" : "/" + encodeURIComponent(unit)}`;
    const outputs: UTxO[] = [];
    for (let page = 1; ; page++) {
      const rows = await this.get<MeshOutput[]>(`${path}?count=100&page=${page}`);
      outputs.push(...await Promise.all(rows.map((row) => this.#mesh.toUTxO(row, row.tx_hash))));
      if (rows.length < 100) return outputs;
    }
  }
}
