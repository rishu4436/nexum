"use client";

import { bech32 } from "@scure/base";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

import { holdBrowserNetwork, installedWallets, type BrowserWallet, type WalletSession } from "@/lib/wallet";
import { newDemo, readDemoLaunches, type DemoState } from "@/lib/demo";
import type { ChainName, Launch } from "@/lib/domain";

export async function api<T>(path: string, input?: unknown): Promise<T> {
  const response = await fetch(`/api/${path}`, input === undefined ? { cache: "no-store" } : {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input), cache: "no-store",
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "The request is unavailable");
  return data as T;
}

export function useData<T>(path: string | null, revision = 0) {
  const [record, setRecord] = useState<{ path: string | null; revision: number; data: T | null; error: string } | null>(null);
  useEffect(() => {
    let active = true;
    if (path) api<T>(path).then((data) => {
      if (active) setRecord({ path, revision, data, error: "" });
    }, (error: Error) => {
      if (active) setRecord({ path, revision, data: null, error: error.message });
    });
    return () => { active = false; };
  }, [path, revision]);
  const current = record?.path === path && record.revision === revision ? record : null;
  return { data: current?.data ?? null, error: current?.error ?? "", loading: Boolean(path && !current) };
}

interface Health { network: ChainName; providerConfigured: boolean }
interface LaunchCatalog { launches: Launch[]; availability: string; network: ChainName }

interface AppState {
  health: Health | null;
  network: ChainName;
  demo: DemoState | null;
  setDemo: (demo: DemoState | null) => void;
  enterDemo: () => void;
  launches: Launch[];
  availability: string;
  loading: boolean;
  catalogError: string;
  wallet: WalletSession | null;
  connect: (id: string) => Promise<void>;
  disconnect: () => Promise<void>;
  refresh: () => void;
  revision: number;
}

const Context = createContext<AppState | null>(null);
const DEMO_KEY = "nexum.demo.v1";

function encodeChangeAddress(hex: string) {
  if (!/^(?:[0-9a-f]{2}){29,57}$/i.test(hex)) throw new Error("The wallet returned an unsupported address");
  const bytes = Uint8Array.from(hex.match(/.{2}/g)!, (byte) => Number.parseInt(byte, 16));
  const type = bytes[0] >> 4;
  if ((bytes[0] & 15) !== 0 || ![0, 2, 6].includes(type)) throw new Error("Use a testnet payment address from your wallet");
  return bech32.encode("addr_test", bech32.toWords(bytes), 130);
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [revision, setRevision] = useState(0);
  const [demo, setDemoState] = useState<DemoState | null>(null);
  const [wallet, setWallet] = useState<WalletSession | null>(null);
  const { data: health } = useData<Health>("health", revision);
  const catalog = useData<LaunchCatalog>(demo ? null : "launches", revision);
  const refresh = useCallback(() => setRevision((value) => value + 1), []);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(DEMO_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as DemoState;
        if (typeof parsed.startedAt === "number" && /^\d+$/.test(parsed.balance) && Array.isArray(parsed.positions) && parsed.extra && parsed.tokens) setDemoState(parsed);
      }
    } catch { localStorage.removeItem(DEMO_KEY); }
  }, []);

  const setDemo = useCallback((value: DemoState | null) => {
    setDemoState(value);
    if (value) localStorage.setItem(DEMO_KEY, JSON.stringify(value));
    else localStorage.removeItem(DEMO_KEY);
  }, []);

  const connect = useCallback(async (id: string) => {
    const entry = installedWallets()[id];
    if (!entry || typeof entry.enable !== "function") throw new Error("The wallet extension is unavailable");
    const api: BrowserWallet = await entry.enable();
    await holdBrowserNetwork(api);
    const addressHex = await api.getChangeAddress();
    setWallet({ addressHex, address: encodeChangeAddress(addressHex), label: entry.name || id, api });
  }, []);

  const disconnect = useCallback(async () => {
    setWallet(null);
    try { await api("auth/disconnect", {}); } catch { /* Local wallet access is released either way. */ }
    refresh();
  }, [refresh]);

  const value = useMemo<AppState>(() => ({
    wallet, connect, disconnect, demo, setDemo, enterDemo: () => setDemo(newDemo(Date.now())),
    health, network: health?.network ?? catalog.data?.network ?? "preprod", refresh, revision,
    launches: demo ? readDemoLaunches(demo) : catalog.data?.launches ?? [], availability: catalog.data?.availability ?? "unknown",
    loading: catalog.loading, catalogError: catalog.error,
  }), [wallet, connect, disconnect, demo, setDemo, health, catalog.data, catalog.loading, catalog.error, refresh, revision]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useApp() {
  const state = useContext(Context);
  if (!state) throw new Error("Missing NEXUM app context");
  return state;
}
