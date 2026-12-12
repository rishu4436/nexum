export interface HostSettings {
  mode: "both" | "demo" | "live";
  readOnly: boolean;
  preprodDemo?: boolean;
  mainnet?:boolean;
  demoUrl?: string;
  liveUrl?: string;
}

function siteUrl(value?: string) {
  try {
    const url = new URL(value ?? "");
    if (url.protocol === "https:" && !url.username && !url.password) return url.origin;
  } catch { /* A host can operate without a link to the other site. */ }
}

export function hostSettings(): HostSettings {
  const configured = process.env.NEXUM_HOST_MODE;
  const mode = configured === "demo" || configured === "live" ? configured : "both";
  if(mode==="demo" && process.env.NEXUM_PUBLIC_NETWORK==="preprod") return {
    mode:"live",preprodDemo:true,readOnly:process.env.NEXUM_READ_ONLY==="true",liveUrl:siteUrl(process.env.NEXUM_LIVE_ORIGIN),
  };
  return {
    mode,
    ...(mainnetMarketsHost()?{mainnet:true}:{}),
    readOnly: mode === "demo" || process.env.NEXUM_READ_ONLY === "true",
    demoUrl: siteUrl(process.env.NEXUM_DEMO_ORIGIN),
    liveUrl: siteUrl(process.env.NEXUM_LIVE_ORIGIN),
  };
}

export function publicDiscoveryOnly() {
  return (process.env.NEXUM_HOST_MODE === "live" || hostSettings().preprodDemo === true) && Boolean(process.env.NEXUM_DISCOVERY_CATALOG);
}

export function mainnetMarketsHost() {
  return process.env.NEXUM_PUBLIC_NETWORK === "mainnet";
}
