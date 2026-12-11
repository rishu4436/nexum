import { describe, expect, it, vi } from "vitest";
import { connectSocialWallet, connectWallet, discoverWallets, normalizePaymentAddress, prepareSocialWallet, textHex, walletEntry, type BrowserWallet } from "./wallet";

const { widget, sdkInit } = vi.hoisted(() => ({ widget: { hideWidget: vi.fn() }, sdkInit: vi.fn() }));
vi.mock("@nufi/dapp-client-core", () => ({ default: { init: sdkInit, getWidgetApi: async () => widget } }));
vi.mock("@nufi/dapp-client-cardano", () => ({ initNufiDappCardanoSdk: vi.fn() }));

const enterprise = "60" + "12".repeat(28);
const another = "60" + "34".repeat(28);
const stub = (): BrowserWallet => ({
  getNetworkId: vi.fn(async () => 0),
  getChangeAddress: vi.fn(async () => enterprise),
  getUtxos: vi.fn(async () => ["AA"]),
  signData: vi.fn(async () => ({ key: "aa", signature: "bb" })),
  signTx: vi.fn(async () => "A0"),
});
const entry = (api = stub()) => ({ enable: async () => api, apiVersion: "test bridge" });

describe("shared wallet boundary", () => {
  it("normalizes raw and bech32 payment addresses, including base addresses", () => {
    const base = normalizePaymentAddress("20" + "21".repeat(56));
    expect(normalizePaymentAddress(base.address)).toEqual(base);
    expect(normalizePaymentAddress(normalizePaymentAddress(enterprise).address).addressHex).toBe(enterprise);
    expect(() => normalizePaymentAddress("61" + "12".repeat(28))).toThrow(/testnet/);
  });
  it("prioritizes Eternl and Lace and leaves discovery generic", () => {
    expect(discoverWallets({ vespr: entry(), lace: entry(), eternl: entry(), nufiSSO: entry(), unavailable: undefined })
      .map(({ id }) => id)).toEqual(["eternl", "lace", "vespr"]);
  });
  it("does not initialize NuFi for Yaci", async () => {
    await expect(walletEntry("nufiSSO", "yaci", true)).rejects.toThrow(/unavailable/);
  });
  it("reports denied connection and rejects a mainnet network ID", async () => {
    await expect(connectWallet("denied", "preprod", { enable: async () => { throw new Error("Permission refused"); } })).rejects.toThrow("Permission refused");
    await expect(connectWallet("wrong", "preprod", entry({ ...stub(), getNetworkId: async () => 1 }))).rejects.toThrow(/test network/);
  });
  it("validates the account before and after signing and uses raw CIP-30 payloads", async () => {
    const api = stub();
    const session = await connectWallet("bridge", "yaci", entry(api));
    await expect(session.getUtxos()).resolves.toEqual(["aa"]);
    await session.signData("NEXUM");
    expect(api.signData).toHaveBeenCalledWith(enterprise, textHex("NEXUM"));
    await expect(session.signTx("84aa")).resolves.toBe("a0");
    expect(api.signTx).toHaveBeenCalledWith("84aa", true);
    vi.mocked(api.getChangeAddress).mockResolvedValue(another);
    await expect(session.signTx("different")).rejects.toThrow(/account changed/);
    expect(api.signTx).toHaveBeenCalledTimes(1);
  });
  it("reports signing refusals, missing methods, empty wallets and oversized selections", async () => {
    const api = stub();
    const session = await connectWallet("bridge", "preprod", entry(api));
    vi.mocked(api.signData).mockRejectedValue(new Error("Message signing cancelled"));
    vi.mocked(api.signTx).mockRejectedValue(new Error("Transaction signing cancelled"));
    await expect(session.signData("challenge")).rejects.toThrow(/cancelled/);
    await expect(session.signTx("84aa")).rejects.toThrow(/cancelled/);
    vi.mocked(api.getUtxos).mockResolvedValue([]);
    await expect(session.getUtxos()).rejects.toThrow(/Fund the receive address/);
    vi.mocked(api.getUtxos).mockResolvedValue(Array(121).fill("aa"));
    await expect(session.getUtxos()).rejects.toThrow(/no inputs were silently discarded/);
    const limited = await connectWallet("limited", "preprod", entry({ ...api, signData: undefined as unknown as BrowserWallet["signData"] }));
    expect(limited.capabilities.signData).toBe(false);
    await expect(limited.signData("challenge")).rejects.toThrow(/does not support/);
  });
});

describe("NuFi startup lifecycle", () => {
  it("preloads the SDK once and waits for explicit approval before starting the wallet request", async () => {
    const enable = vi.fn().mockResolvedValue(stub());
    vi.stubGlobal("window", { cardano: { nufiSSO: { enable } } });
    try {
      await Promise.all([prepareSocialWallet(), prepareSocialWallet()]);
      expect(sdkInit).toHaveBeenCalledTimes(1);
      expect(enable).not.toHaveBeenCalled();
      await expect(connectSocialWallet("preprod", true)).resolves.toMatchObject({ id: "nufiSSO" });
      expect(enable).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("times out an unresolved provider, ignores a cancelled late result, and reconnects", async () => {
    vi.useFakeTimers();
    const stalled = Promise.withResolvers<BrowserWallet>();
    const late = Promise.withResolvers<BrowserWallet>();
    const api = stub();
    const started = Promise.withResolvers<void>();
    const enable = vi.fn().mockImplementationOnce(() => stalled.promise).mockImplementationOnce(() => {
      started.resolve();
      return late.promise;
    }).mockResolvedValue(api);
    vi.stubGlobal("window", { cardano: { nufiSSO: { enable } } });
    try {
      const timed = expect(connectSocialWallet("preprod", true)).rejects.toThrow(/too long/);
      await vi.advanceTimersByTimeAsync(60_001);
      await timed;
      const cancel = new AbortController();
      const cancelled = expect(connectSocialWallet("preprod", true, cancel.signal)).rejects.toThrow(/cancelled/);
      await started.promise;
      cancel.abort(new Error("Wallet connection cancelled."));
      await cancelled;
      await expect(connectSocialWallet("preprod", true)).resolves.toMatchObject({ id: "nufiSSO", addressHex: enterprise });
      const hidden = widget.hideWidget.mock.calls.length;
      late.resolve(stub());
      stalled.resolve(stub());
      await vi.advanceTimersByTimeAsync(0);
      expect(widget.hideWidget).toHaveBeenCalledTimes(hidden);
      expect(enable).toHaveBeenCalledTimes(3);
    } finally {
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  });
});
