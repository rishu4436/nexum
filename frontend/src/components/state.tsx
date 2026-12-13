"use client";

import { usePathname } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { connectSocialWallet, connectWallet, releaseSocialWallet, SOCIAL_WALLET, WALLET_KEY, walletEntry, WalletIdentityError, type WalletSession } from "@/lib/wallet";
import { demoProfileKey, liveInviter } from "@/lib/referral";
import { newDemo, readDemoLaunches, type DemoState } from "@/lib/demo";
import { launchId, type ChainName, type Launch } from "@/lib/domain";
import type { HostSettings } from "@/lib/host";

export async function api<T>(path: string, input?: unknown): Promise<T> {
  const response = await fetch(path.startsWith("exchange/") ? "/" + path : `/api/${path}`, input === undefined ? { cache: "no-store" } : {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input), cache: "no-store",
  });
  const data = await response.json().catch(() => { throw new Error("The network service is unavailable. Please retry shortly."); });
  if (!response.ok) throw new Error(data.error || "The request is unavailable");
  return data as T;
}

export function useData<T>(path: string | null, revision = 0, retention?: "refresh" | "refresh-and-error") {
  const [record, setRecord] = useState<{ path: string | null; revision: number; data: T | null; error: string } | null>(null);
  useEffect(() => {
    let active = true;
    if (path) api<T>(path).then((data) => {
      if (active) setRecord({ path, revision, data, error: "" });
    }, (error: Error) => {
      if (active) setRecord((previous) => ({
        path, revision, error: error.message,
        data: retention === "refresh-and-error" && path === previous?.path ? previous.data : null,
      }));
    });
    return () => { active = false; };
  }, [path, revision, retention]);
  const current = record?.path === path && record.revision === revision ? record : null;
  const previous = retention && record?.path === path ? record.data : null;
  return { data: current ? current.data : previous, error: current?.error ?? "", loading: Boolean(path && !current) };
}

interface Health { readOnly?:boolean; transactionsEnabled?: boolean; treasury?:string|null; network: ChainName; providerConfigured: boolean; nufiEnabled?: boolean }
interface LaunchCatalog { launches: Launch[]; availability: string; network: ChainName }

interface AppState {
  host: HostSettings;
  health: Health | null;
  healthError: string;
  launchesEnabled: boolean;
  launchesChecking: boolean;
  launchesNotice: string;
  network: ChainName;
  demo: DemoState | null;
  setDemo: (demo: DemoState | null) => void;
  demoLoaded: boolean; enterDemo: () => void;
  launches: Launch[];
  availability: string;
  loading: boolean;
  catalogError: string;
  wallet: WalletSession | null;
  walletNotice: string;
  connect: (id: string, signal?: AbortSignal) => Promise<void>;
  accounts: Pick<WalletSession,"address"|"network"|"label"|"id">[];
  disconnect: (switching?:boolean) => Promise<void>;
  refresh: () => void;
  revision: number;
}

const Context = createContext<AppState | null>(null);

const LIVE_TAB_KEY = "nexum.live-tab.v1";

export function AppProvider({ children, host, demoStart }: { children: ReactNode; host: HostSettings; demoStart: number }) {
  const [revision, setRevision] = useState(0);
  const [storedDemo, setDemoState] = useState<DemoState | null>(() => host.mode === "demo" ? newDemo(demoStart) : null);
  const [demoLoaded, setDemoLoaded] = useState(false);
  const [liveTab, setLiveTab] = useState(false);
  const [wallet, setWallet] = useState<WalletSession | null>(null);
  const [accounts,remember]=useState<AppState["accounts"]>([]);
  const [walletNotice, setWalletNotice] = useState("");
  const activeWallet = useRef<WalletSession | null>(null);
  const generation = useRef(0);
  const pathname = usePathname();
  const isolatedEmbed = pathname.startsWith("/embed/") || pathname === "/widget/swap";
  const [, view, id] = pathname.split("/");
  const simulationPreview = host.mode !== "live" && view === "embed" && /^demo-project-[0-9a-f]{32}$/.test(id);
  const liveLaunch = ["buy", "passport", "launches"].includes(view) && launchId.safeParse(id).success;
  const demo = host.mode === "demo" || simulationPreview ? storedDemo : host.mode === "live" || isolatedEmbed || liveLaunch || view === "swap-review" || liveTab ? null : storedDemo;
  const exchangeHost = host.mode === "live" && !host.readOnly;
  const service = useData<Health>(host.mode === "demo" ? null : exchangeHost ? "exchange/health" : "health", exchangeHost ? 0 : revision, "refresh");
  const { data: health, error: healthError } = service;
  // The hosted exchange can be healthy while the durable launch API is offline.
  const launchService = useData<Health>(exchangeHost && !host.mainnet && !demo && !isolatedEmbed ? "health" : null, revision, "refresh");
  const launchHealth = exchangeHost ? launchService : service;
  const catalog = useData<LaunchCatalog>(demo || isolatedEmbed || host.mainnet ? null : "launches", revision, "refresh-and-error");
  const refresh = useCallback(() => setRevision((value) => value + 1), []);

  useEffect(() => {
    if (isolatedEmbed && !simulationPreview) return;
    if (host.mode === "live") { liveInviter(); return; }
    const DEMO_KEY=demoProfileKey();
    try {
      const raw = localStorage.getItem(DEMO_KEY);
      if (!raw && !isolatedEmbed && (host.mode==="demo" || DEMO_KEY.startsWith("nexum.demo.guest."))) {
        const guest=newDemo(Date.now());
        localStorage.setItem(DEMO_KEY,JSON.stringify(guest)); setDemoState(guest);
      } else if (raw) {
        const parsed = JSON.parse(raw) as DemoState;
        if (typeof parsed.startedAt === "number" && /^\d+$/.test(parsed.balance) && Array.isArray(parsed.positions) && parsed.extra && parsed.tokens) setDemoState(parsed);
      }
    } catch { /* A blocked or invalid local profile must not break a public preview. */ } finally { setDemoLoaded(true); }
  }, [host.mode,isolatedEmbed,simulationPreview]);

  useEffect(() => {
    if (isolatedEmbed || host.mode !== "both") return;
    if (liveLaunch) sessionStorage.setItem(LIVE_TAB_KEY, "1");
    setLiveTab(sessionStorage.getItem(LIVE_TAB_KEY) === "1");
  }, [liveLaunch, isolatedEmbed, host.mode]);

  const setDemo = useCallback((value: DemoState | null) => {
    if (host.mode === "live" || (host.mode === "demo" && !value)) return;
    const DEMO_KEY=demoProfileKey();
    if (value) {
      localStorage.setItem(DEMO_KEY, JSON.stringify(value));
      sessionStorage.removeItem(LIVE_TAB_KEY);
      setLiveTab(false);
    }
    else localStorage.removeItem(DEMO_KEY);
    setDemoState(value);
  }, [host.mode]);

  useEffect(()=>{
    if(host.mode==="live"||isolatedEmbed||liveLaunch||!storedDemo)return;
    const DEMO_KEY=demoProfileKey();
    function sync(e:StorageEvent){
      if(e.key!==DEMO_KEY||!e.newValue)return;
      try{const parsed=JSON.parse(e.newValue);if(typeof parsed.startedAt==="number"&&Array.isArray(parsed.positions)&&/^\d+$/.test(parsed.balance)&&parsed.tokens&&parsed.extra)setDemoState(parsed);}catch{}
    }
    window.addEventListener("storage",sync);
    return ()=>window.removeEventListener("storage",sync);
  },[host.mode,isolatedEmbed,liveLaunch,storedDemo]);

  const disconnect = useCallback(async (switching=false) => {
    if(!switching)remember([]);
    generation.current++;
    const previous = activeWallet.current;
    activeWallet.current = null;
    setWallet(null);
    localStorage.removeItem(WALLET_KEY);
    if (!host.readOnly && !host.mainnet) {
      try { await api("auth/disconnect", {}); } catch { /* Local wallet access is released either way. */ }
    }
    if (previous?.id === SOCIAL_WALLET) void releaseSocialWallet().catch(() => {});
    refresh();
  }, [refresh, host.readOnly, host.mainnet]);

  const network = health?.network ?? catalog.data?.network ?? (host.mainnet?"mainnet":"preprod");
  const launchesChecking = !launchHealth.data && launchHealth.loading;
  const launchesEnabled = Boolean(!demo && !host.mainnet && !host.readOnly && launchHealth.data?.providerConfigured &&
    launchHealth.data.network === network && network !== "mainnet" && !launchHealth.data.readOnly &&
    (host.mode === "live" ? launchHealth.data.transactionsEnabled === true : launchHealth.data.transactionsEnabled !== false));
  const launchesNotice = launchesChecking ? "Checking the launch service…" : host.mainnet ? "Protected launches are available on Preprod." :
    "The launch service is offline. You can still browse launches and Passports. Studio, contributions and receipt history are unavailable.";
  const ready = Boolean(health);
  const nufiEnabled = Boolean(health?.nufiEnabled);
  const bindWallet = useCallback(async (id: string, restore: boolean, signal?: AbortSignal) => {
    const ticket = ++generation.current;
    const entry = id === SOCIAL_WALLET ? undefined : await walletEntry(id, network, nufiEnabled, restore, signal);
    const next = id === SOCIAL_WALLET ? await connectSocialWallet(network, nufiEnabled, signal) : entry && await connectWallet(id, network, entry);
    if (!next) return;
    signal?.throwIfAborted();
    if (ticket !== generation.current) return;
    const previous = activeWallet.current;
    if (previous && (previous.address !== next.address || previous.id !== next.id || previous.network !== network)) {
      if (launchesEnabled) await api("auth/disconnect", {});
      if (previous.id === SOCIAL_WALLET && id !== SOCIAL_WALLET) void releaseSocialWallet().catch(() => {});
    }
    signal?.throwIfAborted();
    if (ticket !== generation.current) return;
    async function withActive<T>(action: () => Promise<T>) {
      if (activeWallet.current !== bound) throw new Error("The active wallet changed. Start a new review.");
      try {
        const result = await action();
        if (activeWallet.current !== bound) throw new Error("The active wallet changed. Start a new review.");
        return result;
      } catch (error) {
        if (error instanceof WalletIdentityError && activeWallet.current === bound) {
          await disconnect();
          setWalletNotice(error.message);
        }
        throw error;
      }
    }
    const bound: WalletSession = { ...next,
      validate: () => withActive(next.validate),
      getUtxos: () => withActive(next.getUtxos),
      signData: (message) => withActive(() => next.signData(message)),
      signTx: (cbor) => withActive(() => next.signTx(cbor)),
    };
    activeWallet.current = bound;
    setWallet(bound);
    remember(previous=>[{address:bound.address,id:bound.id,network:bound.network,label:bound.label},...previous.filter(a=>a.network===bound.network&&a.address!==bound.address)].slice(0,8));
    setWalletNotice("");
    localStorage.setItem(WALLET_KEY, id);
    refresh();
  }, [network, nufiEnabled, refresh, disconnect, launchesEnabled]);

  const connect = useCallback(async (id: string, signal?: AbortSignal) => {
    if (host.mode === "demo" || demo) throw new Error("Switch to the Live site to connect a wallet.");
    if (!ready) throw new Error("Wait for NEXUM to identify its network, then reconnect.");
    await bindWallet(id, false, signal);
  }, [bindWallet, ready, host.mode, demo]);

  useEffect(() => {
    if (!ready || demo || isolatedEmbed || host.mode === "demo" || activeWallet.current) return;
    const id = localStorage.getItem(WALLET_KEY);
    if (id === SOCIAL_WALLET) setWalletNotice("Reconnect your NuFi Google wallet to continue in this tab.");
    else if (id) void bindWallet(id, true).then(() => {
      if (!activeWallet.current) setWalletNotice("Reconnect your wallet to continue in this tab.");
    }).catch(() => setWalletNotice("Reconnect your wallet to continue in this tab."));
  }, [bindWallet, ready, isolatedEmbed, demo, host.mode]);

  useEffect(() => {
    if (!wallet || isolatedEmbed || demo) return;
    let checking = false;
    let active = true;
    async function check() {
      if (checking || !wallet || activeWallet.current !== wallet || document.visibilityState !== "visible") return;
      checking = true;
      try {
        if (wallet.network !== network) throw new Error("Network changed");
        await wallet.validate();
      } catch {
        if (active && activeWallet.current === wallet) {
          await disconnect();
          if (active) setWalletNotice("The wallet locked, disconnected, or changed account. Reconnect to continue.");
        }
      } finally { checking = false; }
    }
    const timer = window.setInterval(check, 6000);
    window.addEventListener("focus", check);
    document.addEventListener("visibilitychange", check);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener("focus", check);
      document.removeEventListener("visibilitychange", check);
    };
  }, [wallet, disconnect, network, isolatedEmbed, demo]);

  const value = useMemo<AppState>(() => ({
    host,
    accounts: demo||isolatedEmbed?[]:accounts.filter(a=>a.network===network),
    wallet: demo || isolatedEmbed || wallet?.network !== network ? null : wallet, walletNotice, connect, disconnect, demo, setDemo, demoLoaded, enterDemo: () => setDemo(storedDemo ?? newDemo(Date.now())),
    health, healthError, network, refresh, revision, launchesEnabled, launchesChecking, launchesNotice,
    launches: demo ? readDemoLaunches(demo) : catalog.data?.launches ?? [], availability: catalog.data?.availability ?? "unknown",
    loading: catalog.loading, catalogError: catalog.error,
  }), [host, demoLoaded, storedDemo, accounts, wallet, walletNotice, connect, disconnect, demo, isolatedEmbed, network, setDemo, health, healthError, catalog.data, catalog.loading, catalog.error, refresh, revision, launchesEnabled, launchesChecking, launchesNotice]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useApp() {
  const state = useContext(Context);
  if (!state) throw new Error("Missing NEXUM app context");
  return state;
}
