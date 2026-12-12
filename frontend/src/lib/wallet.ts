import { bech32 } from "@scure/base";
import type { ChainName } from "./domain";

export const NUFI_PREPROD_ORIGIN = "https://wallet-testnet-staging.nu.fi";
export const SOCIAL_WALLET = "nufiSSO";
export const WALLET_KEY = "nexum.wallet.v1";
export const MAX_WALLET_INPUTS = 120;

export class WalletIdentityError extends Error {}

export interface BrowserWallet {
  getNetworkId: () => Promise<number>;
  getChangeAddress: () => Promise<string>;
  getUtxos: () => Promise<string[] | null | undefined>;
  signData: (address: string, payload: string) => Promise<{ key: string; signature: string }>;
  signTx: (cbor: string, partialSign: boolean) => Promise<string>;
}

export interface WalletEntry { name?: string; apiVersion?: string; enable: () => Promise<BrowserWallet>; isEnabled?: () => Promise<boolean> }

export function installedWallets() {
  return typeof window === "undefined" ? {} : (window as unknown as { cardano?: Record<string, WalletEntry | undefined> }).cardano ?? {};
}

export interface WalletSession {
  id: string;
  label: string;
  version?: string;
  network: ChainName;
  address: string;
  addressHex: string;
  capabilities: { signData: boolean; signTx: boolean };
  validate: () => Promise<void>;
  getUtxos: () => Promise<string[]>;
  signData: (message: string) => Promise<{ key: string; signature: string }>;
  signTx: (cbor: string) => Promise<string>;
}

export function discoverWallets(entries = installedWallets()) {
  const preference = (id: string) => id === "eternl" ? 0 : id === "lace" ? 1 : 2;
  return Object.entries(entries).flatMap(([id, entry]) =>
    id !== SOCIAL_WALLET && typeof entry?.enable === "function" ? [{ id, name: entry.name || id }] : [])
    .sort((a, b) => preference(a.id) - preference(b.id) || a.name.localeCompare(b.name));
}

export function normalizePaymentAddress(value: string, network:ChainName="preprod") {
  let bytes: Uint8Array;
  const mainnet=network==="mainnet";
  if (value.startsWith("addr_test1") || value.startsWith("addr1")) bytes = bech32.fromWords(bech32.decode(value as "addr_test1", 130).words);
  else {
    if (!/^(?:[0-9a-f]{2}){29,57}$/i.test(value)) throw new Error("The wallet returned an unsupported payment address");
    bytes = Uint8Array.from(value.match(/.{2}/g)!, (byte) => Number.parseInt(byte, 16));
  }
  const type = bytes[0] >> 4;
  if ((bytes[0] & 15) !== (mainnet?1:0) || !((type === 6 && bytes.length === 29) || ([0, 2].includes(type) && bytes.length === 57))) {
    throw new Error("Use an enterprise or base "+(mainnet?"mainnet":"testnet")+" payment address");
  }
  return { address: bech32.encode(mainnet?"addr":"addr_test", bech32.toWords(bytes), 130), addressHex: Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("") };
}

let socialSdk: typeof import("@nufi/dapp-client-core").default | undefined;
let socialAttempt = 0;

export async function prepareSocialWallet(signal?: AbortSignal,network:ChainName="preprod") {
  if (socialSdk) return socialSdk;
  const [{ default: sdk }, { initNufiDappCardanoSdk }] = await Promise.all([
    import("@nufi/dapp-client-core"), import("@nufi/dapp-client-cardano"),
  ]);
  signal?.throwIfAborted();
  if (!socialSdk) {
    sdk.init(network==="mainnet"?"https://wallet.nu.fi":NUFI_PREPROD_ORIGIN, { responsive: true, zIndex: 100 });
    initNufiDappCardanoSdk(sdk, "sso", { provider: "google" });
    socialSdk = sdk;
  }
  return socialSdk;
}

export async function walletEntry(id: string, network: ChainName, socialEnabled: boolean, restore = false, signal?: AbortSignal) {
  if (id === SOCIAL_WALLET) {
    if (network === "yaci" || !socialEnabled) throw new Error("NuFi Google onboarding is unavailable on this network");
    if (restore) return;
    await prepareSocialWallet(signal,network);
  }
  for (let attempt = 0; attempt < 12; attempt++) {
    signal?.throwIfAborted();
    const entry = installedWallets()[id];
    if (entry && typeof entry.enable === "function") {
      if (restore && (typeof entry.isEnabled !== "function" || !await entry.isEnabled())) return;
      return entry;
    }
    await new Promise((done) => setTimeout(done, 150));
  }
  if (!restore) throw new Error("The wallet provider is unavailable. Unlock it and try again.");
}

export async function connectSocialWallet(network: ChainName, enabled: boolean, cancelled?: AbortSignal) {
  const attempt = ++socialAttempt;
  const timeout = new AbortController();
  const signal = cancelled ? AbortSignal.any([cancelled, timeout.signal]) : timeout.signal;
  signal.throwIfAborted();
  const hideCancelledWidget = () => {
    const sdk = socialSdk;
    if (!sdk) return;
    void Promise.resolve().then(() => sdk.getWidgetApi()).then((widget) => {
      if (signal.aborted && attempt === socialAttempt) widget.hideWidget();
    }).catch(() => {});
  };
  const timer = setTimeout(() => timeout.abort(new Error("NuFi took too long to respond. Try connecting again.")), 60_000);
  const abort = Promise.withResolvers<never>();
  const onAbort = () => {
    abort.reject(signal.reason);
    hideCancelledWidget();
  };
  signal.addEventListener("abort", onAbort, { once: true });
  const opening = (async () => {
    const entry = await walletEntry(SOCIAL_WALLET, network, enabled, false, signal);
    signal.throwIfAborted();
    if (!entry) throw new Error("NuFi wallet is unavailable");
    const connected = await connectWallet(SOCIAL_WALLET, network, entry);
    signal.throwIfAborted();
    return connected;
  })().finally(() => { if (signal.aborted) hideCancelledWidget(); });
  try {
    return await Promise.race([opening, abort.promise]);
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", onAbort);
  }
}

export async function releaseSocialWallet() {
  if (!socialSdk) return;
  const attempt = ++socialAttempt;
  const widget = await socialSdk.getWidgetApi();
  if (attempt !== socialAttempt) return;
  try {
    widget.signOut();
    widget.hideWidget();
  } catch { /* NEXUM session cleanup must finish even if the widget was closed. */ }
}

export async function connectWallet(id: string, network: ChainName, entry: WalletEntry): Promise<WalletSession> {
  const api = await entry.enable();
  if (typeof api.getChangeAddress !== "function" || typeof api.getNetworkId !== "function" || typeof api.getUtxos !== "function") {
    throw new Error("This wallet lacks the required CIP-30 account capabilities");
  }
  await holdBrowserNetwork(api,network);
  const identity = normalizePaymentAddress(await api.getChangeAddress(),network);
  const validate = async () => {
    await holdBrowserNetwork(api,network);
    if (normalizePaymentAddress(await api.getChangeAddress(),network).address !== identity.address) throw new WalletIdentityError("Wallet account changed. Reconnect before continuing.");
  };
  return {
    id, network, ...identity, version: entry.apiVersion, label: id === SOCIAL_WALLET ? "NuFi · Google" : entry.name || id,
    capabilities: { signData: typeof api.signData === "function", signTx: typeof api.signTx === "function" },
    validate,
    getUtxos: async () => {
      await validate();
      if (typeof api.signTx !== "function") throw new Error("This wallet cannot sign CIP-30 transactions");
      const utxos = await api.getUtxos() ?? [];
      if (utxos.length === 0) throw new Error("No spendable wallet outputs were returned. Fund the receive address and verify the wallet network.");
      if (utxos.length > MAX_WALLET_INPUTS) throw new Error("This wallet returned more than 120 inputs. Use a funded account with fewer outputs; no inputs were silently discarded.");
      return utxos.map((entry) => entry.toLowerCase());
    },
    signData: async (message) => {
      await validate();
      if (typeof api.signData !== "function") throw new Error("This wallet does not support CIP-30 message signing for Studio");
      const proof = await api.signData(identity.addressHex, textHex(message));
      await validate();
      return proof;
    },
    signTx: async (cbor) => {
      await validate();
      if (typeof api.signTx !== "function") throw new Error("This wallet cannot sign CIP-30 transactions");
      const signed = await api.signTx(cbor, true);
      await validate();
      return signed.toLowerCase();
    },
  };
}

export async function holdBrowserNetwork(wallet: BrowserWallet, network:ChainName="preprod") {
  if (await wallet.getNetworkId() !== (network==="mainnet"?1:0)) throw new WalletIdentityError(network==="mainnet"?"Switch your wallet to Cardano Mainnet":"Switch your wallet to the selected Cardano test network");
}

export function textHex(text: string) {
  return Array.from(new TextEncoder().encode(text), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function walletMessage(error: unknown) {
  if (error instanceof Error) return error.message;
  if (error && typeof error === "object" && "info" in error && typeof error.info === "string") return error.info.slice(0, 200);
  return "The wallet did not complete the request";
}
