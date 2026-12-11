export interface BrowserWallet {
  getNetworkId: () => Promise<number>;
  getChangeAddress: () => Promise<string>;
  getUtxos: () => Promise<string[] | null | undefined>;
  signData: (address: string, payload: string) => Promise<{ key: string; signature: string }>;
  signTx: (cbor: string, partialSign: boolean) => Promise<string>;
}

interface WalletEntry { name?: string; enable: () => Promise<BrowserWallet> }

export function installedWallets() {
  return typeof window === "undefined" ? {} : (window as unknown as { cardano?: Record<string, WalletEntry | undefined> }).cardano ?? {};
}

export interface WalletSession { label: string; address: string; addressHex: string; api: BrowserWallet }

export async function holdBrowserNetwork(wallet: BrowserWallet) {
  if (await wallet.getNetworkId() !== 0) throw new Error("Switch your wallet to the selected Cardano test network");
}

export function textHex(text: string) {
  return Array.from(new TextEncoder().encode(text), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function walletMessage(error: unknown) {
  if (error instanceof Error) return error.message;
  if (error && typeof error === "object" && "info" in error && typeof error.info === "string") return error.info.slice(0, 200);
  return "The wallet did not complete the request";
}
