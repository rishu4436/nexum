import "server-only";
import {useHostedStudio} from "./studio-snapshot";
import { NextResponse, type NextRequest } from "next/server";
import { hostSettings, mainnetMarketsHost } from "../host";
import { creatorUnavailable, publishedCatalog } from "./discovery";
import { HttpError } from "./request-body";

// Hosted frontends must never fall through to a new local project database.
export function needsLaunchBackend() {
  if(useHostedStudio())return false;
  const host = hostSettings();
  return host.mode === "live" && !mainnetMarketsHost() &&
    Boolean(host.preprodDemo || process.env.NEXUM_DISCOVERY_CATALOG || process.env.NEXUM_LIVE_API_ORIGIN?.trim() || process.env.VERCEL === "1");
}

function backendOrigin(request: NextRequest) {
  const value = process.env.NEXUM_LIVE_API_ORIGIN?.trim();
  if (!value || request.headers.has("x-nexum-launch-probe")) return;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password || url.pathname !== "/" || url.search || url.hash ||
        url.origin === request.nextUrl.origin || !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(url.hostname) ||
        /\.(localhost|local|internal|private|lan)$/.test(url.hostname)) return;
    return url.origin;
  } catch { return; }
}

let cached: { key: string; until: number; result: Promise<boolean> } | undefined;

function matchesDirectory(directory: unknown, catalog: ReturnType<typeof publishedCatalog>) {
  if (!directory || typeof directory !== "object" || !("network" in directory) || directory.network !== "preprod" ||
      !("launches" in directory) || !Array.isArray(directory.launches)) return false;
  const ids = new Set(directory.launches.filter(item => item?.network === "preprod").map(item => item.id));
  return catalog.every(project => ids.has(project.launchId));
}

async function checkBackend(origin: string) {
  const signal = AbortSignal.timeout(3500);
  async function check(path: string) {
    const response = await fetch(origin + "/api/" + path, {
      cache: "no-store", redirect: "error", signal, headers: { "x-nexum-launch-probe": "1" },
    });
    if (!response.ok || !response.headers.get("content-type")?.includes("application/json")) throw creatorUnavailable();
    return response.json();
  }
  try {
    const catalog = process.env.NEXUM_DISCOVERY_CATALOG ? publishedCatalog() : undefined;
    if (catalog && !catalog.length) return false;
    const health = await check("health");
    if (health?.ok !== true || health.network !== "preprod" || health.providerConfigured !== true ||
        health.transactionsEnabled !== true || health.readOnly === true) return false;
    const [ready, directory] = await Promise.all([check("ready"), catalog && check("launches")]);
    if (ready?.ok !== true || ready.network !== "preprod") return false;
    return !catalog || matchesDirectory(directory, catalog);
  } catch { return false; }
}

export async function verifiedLaunchBackend(request: NextRequest) {
  if (!needsLaunchBackend() || hostSettings().readOnly || (process.env.CARDANO_NETWORK || "preprod") !== "preprod") return;
  const origin = backendOrigin(request);
  if (!origin) return;
  const key = origin + "/" + (process.env.NEXUM_DISCOVERY_CATALOG ?? "");
  if (cached?.key !== key || cached.until <= Date.now()) {
    cached = { key, until: Date.now() + 15_000, result: checkBackend(origin) };
  }
  return await cached.result ? origin : undefined;
}

// Forward only a validated route and the launch session. Never follow redirects or retry a signed request.
export async function forwardLaunch(request: NextRequest, origin: string, path: string[], input?: unknown) {
  const [route, action] = path;
  if (!path.length || path.length > 3 || !path.every(part => /^[a-zA-Z0-9_-]+$/.test(part)) ||
      !["launches","quotes","branding","positions","transactions","wallet","rewards","auth","studio","visits","assistant"].includes(route)) {
    throw new HttpError(404, "Unknown launch route");
  }
  if (route === "transactions" && action === "review" && input && typeof input === "object" && "action" in input && input.action === "swap") {
    throw new HttpError(409, "Review swaps in Trade to see the current platform fee.");
  }
  const headers = new Headers();
  const session = request.cookies.get("nexum-session")?.value;
  if (session && /^[0-9a-f]{64}$/.test(session) && ["auth","studio","transactions"].includes(route)) {
    headers.set("cookie", "nexum-session=" + session);
  }
  if (request.method === "POST") {
    headers.set("origin", request.headers.get("origin")!);
    headers.set("content-type", "application/json");
  }
  try {
    const result = await fetch(origin + "/api/" + path.join("/") + request.nextUrl.search, {
      method: request.method, redirect: "error", headers, body: JSON.stringify(input), cache: "no-store", signal: AbortSignal.timeout(25_000),
    });
    if (result.status >= 500 || (result.status >= 300 && result.status < 400) || !result.headers.get("content-type")?.includes("application/json")) throw creatorUnavailable();
    const payload = await result.json();
    if (route === "launches" && !action && process.env.NEXUM_DISCOVERY_CATALOG && !matchesDirectory(payload, publishedCatalog())) throw creatorUnavailable();
    const response = NextResponse.json(payload, { status: result.status, headers: { "Cache-Control": "no-store" } });
    if (route === "auth" && result.ok && request.method === "POST") {
      if (action === "verify") {
        const token = /^nexum-session=([a-f0-9]{64})(?:;|$)/.exec(result.headers.get("set-cookie") ?? "")?.[1];
        if (!token) throw creatorUnavailable();
        response.cookies.set("nexum-session", token, { httpOnly: true, sameSite: "lax", secure: true, path: "/", maxAge: 7200 });
      } else if (action === "disconnect") response.cookies.delete("nexum-session");
    }
    return response;
  } catch {
    cached = undefined;
    throw creatorUnavailable();
  }
}
