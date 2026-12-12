export interface HostSettings {
  mode: "both" | "demo" | "live";
  readOnly: boolean;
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
  return {
    mode,
    readOnly: mode === "demo" || process.env.NEXUM_READ_ONLY === "true",
    demoUrl: siteUrl(process.env.NEXUM_DEMO_ORIGIN),
    liveUrl: siteUrl(process.env.NEXUM_LIVE_ORIGIN),
  };
}

export function publicDiscoveryOnly() {
  return process.env.NEXUM_HOST_MODE === "live" && Boolean(process.env.NEXUM_DISCOVERY_CATALOG);
}
