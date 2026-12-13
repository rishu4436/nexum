"use client";
import { useEffect, useState } from "react";
import { unitPattern } from "@/lib/swap";
import { knownDecimals, validDecimals } from "@/lib/token-units";
import { api } from "./state";

type Batch = { network: string; decimals: Record<string, number | null> };

export function useTokenPrecisions(assets: string[], network: string) {
  const ids = network === "mainnet" ? [...new Set(assets.filter(id => unitPattern.test(id)))].sort().join(",") : "";
  const [record, setRecord] = useState<{ ids: string; values: Record<string, number> }>();
  useEffect(() => {
    if (!ids) return;
    let active = true;
    const list = ids.split(",");
    async function load() {
      const values: Record<string, number> = {};
      for (let i = 0; i < list.length && active; i += 20) {
        const batch = list.slice(i, i + 20);
        const data = await api<Batch>("exchange/decimals?asset=" + batch.join("&asset=")).catch(() => null);
        if (data?.network !== network) continue;
        for (const id of batch) {
          const value = data.decimals?.[id];
          if (validDecimals(value)) values[id] = value;
        }
      }
      if (active) setRecord({ ids, values });
    }
    void load();
    return () => { active = false; };
  }, [ids, network]);
  const current = ids && record?.ids === ids ? record.values : null;
  const decimals = Object.fromEntries(assets.map(id => [id, knownDecimals(id, network) ?? current?.[id] ?? null]));
  return { decimals, loading: !!ids && !current };
}

export function useTokenDecimals(asset: string | undefined, network: string) {
  const { decimals, loading } = useTokenPrecisions(asset ? [asset] : [], network);
  return { decimals: asset ? decimals[asset] : null, loading };
}
