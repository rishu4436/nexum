import type { NextConfig } from "next";
import { resolve } from "node:path";

const nufiFrame = process.env.NEXUM_PUBLIC_NETWORK==="mainnet" && process.env.NEXUM_NUFI_MAINNET==="true" ? " https://wallet.nu.fi" : process.env.NEXUM_NUFI_PREPROD === "true" && (process.env.CARDANO_NETWORK || "preprod") === "preprod"
  ? " https://wallet-testnet-staging.nu.fi" : "";

const embedOrigins = new Set((process.env.NEXUM_EMBED_ORIGINS || "http://localhost:4174,http://127.0.0.1:4174").split(",").flatMap((value) => {
  try {
    const url = new URL(value.trim());
    const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    return (url.protocol === "https:" || (url.protocol === "http:" && loopback)) && !url.username && !url.password ? [url.origin] : [];
  } catch { return []; }
}));

// Demo frames only render a simulated quote. All real approvals remain first-party.
if (process.env.NEXUM_HOST_MODE === "demo" && process.env.NEXUM_PUBLIC_NETWORK !== "preprod") embedOrigins.add("https:");

const config: NextConfig = {
  poweredByHeader: false,
  agentRules: false,
  devIndicators: false,
  experimental: { agentUpgrade: false },
  turbopack: { root: resolve(process.cwd(), "..") },
  serverExternalPackages: ["@meshsdk/core", "@meshsdk/core-cst", "nexum-off-chain"],
  outputFileTracingExcludes: { "/*": ["./.nexum/**/*", "./.env.local"] },
  async rewrites() {
    const backend = process.env.NEXUM_LIVE_API_ORIGIN?.trim();
    if (process.env.NEXUM_PUBLIC_NETWORK === "mainnet" || process.env.NEXUM_DISCOVERY_CATALOG || (process.env.NEXUM_HOST_MODE !== "live" && !(process.env.NEXUM_HOST_MODE==="demo" && process.env.NEXUM_PUBLIC_NETWORK==="preprod")) || !backend) return [];
    const url = new URL(backend);
    if (url.protocol !== "https:" || url.username || url.password || url.pathname !== "/" || url.search || url.hash) {
      throw new Error("NEXUM_LIVE_API_ORIGIN must be an HTTPS origin");
    }
    return { beforeFiles: [{ source: "/api/:path*", destination: `${url.origin}/api/:path*` }] };
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
          { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'; frame-src 'self'" + nufiFrame },
        ],
      },
      { source: "/widget/swap", headers: [{ key:"Content-Security-Policy",value:"frame-ancestors 'self' https: http://localhost:* http://127.0.0.1:*; base-uri 'self'; object-src 'none'; frame-src 'none'" }] },
      { source: "/embed/:path*", headers: [{ key: "Content-Security-Policy", value: `frame-ancestors 'self' ${[...embedOrigins].join(" ")}; base-uri 'self'; object-src 'none'` }] },
      { source: "/sdk/v1/nexum.js", headers: [{ key: "Cache-Control", value: "public, max-age=300" }] },
    ];
  },
};

export default config;
