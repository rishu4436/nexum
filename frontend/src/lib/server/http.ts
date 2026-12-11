import "server-only";

import { NextResponse, type NextRequest } from "next/server";
import { ZodError } from "zod";

import { readSession } from "./db";

export class HttpError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

export function originFor(request: NextRequest) {
  return process.env.NEXUM_APP_ORIGIN?.trim() ? new URL(process.env.NEXUM_APP_ORIGIN).origin : request.nextUrl.origin;
}

export function ensureSameOrigin(request: NextRequest) {
  if (request.headers.get("origin") !== originFor(request)) throw new HttpError(403, "This action must come from the NEXUM application");
}

export function requireSession(request: NextRequest) {
  const session = readSession(request.cookies.get("nexum-session")?.value);
  if (!session) throw new HttpError(401, "Verify wallet ownership in Studio first");
  return session;
}

export async function readInput(request: NextRequest) {
  const limit = 160_000;
  if (Number(request.headers.get("content-length")) > limit) throw new HttpError(413, "Request is too large");
  const reader = request.body?.getReader();
  if (!reader) throw new HttpError(400, "A JSON request is required");
  const chunks: Uint8Array[] = [];
  let length = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.length;
    if (length > limit) {
      await reader.cancel();
      throw new HttpError(413, "Request is too large");
    }
    chunks.push(value);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown;
  } catch {
    throw new HttpError(400, "Invalid JSON request");
  }
}

const buckets = new Map<string, { count: number; expires: number }>();

export function rateLimit(request: NextRequest, category: string, allowance: number, window = 60_000) {
  const source = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  const key = `${category}:${source.slice(0, 80)}`;
  const now = Date.now();
  if (buckets.size > 2048) {
    for (const [entry, value] of buckets) if (value.expires <= now) buckets.delete(entry);
    if (buckets.size > 2048) throw new HttpError(429, "The service is busy. Try again shortly.");
  }
  const bucket = buckets.get(key);
  if (!bucket || now >= bucket.expires) buckets.set(key, { expires: now + window, count: 1 });
  else if (++bucket.count > allowance) throw new HttpError(429, "Too many requests. Try again shortly.");
}

export const json = (value: unknown, status = 200) => NextResponse.json(value, { status, headers: { "Cache-Control": "no-store" } });

export function failure(error: unknown) {
  if (error instanceof HttpError) return json({ error: error.message }, error.status);
  if (error instanceof ZodError) return json({ error: error.issues[0]?.message || "Invalid request" }, 400);
  return json({ error: "The request could not be completed. Refresh the data and try again." }, 500);
}
