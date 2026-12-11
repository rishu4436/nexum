import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { setTimeout as wait } from "node:timers/promises";

export async function verifyAcceptanceCrash({ origin, indexerUrl, provider, request, fund, confirm }) {
  const appUrl = new URL(origin);
  const upstream = new URL(indexerUrl);
  assert.match(upstream.hostname, /^(localhost|127\.0\.0\.1)$/);
  const data = mkdtempSync(join(tmpdir(), "nexum-acceptance-crash-"));
  const accepted = Promise.withResolvers();
  let targetHash;
  let submissions = 0;
  let submitStatus;
  const proxy = createServer(async (incoming, outgoing) => {
    try {
      const url = new URL(incoming.url, upstream);
      assert.equal(url.origin, upstream.origin);
      const body = [];
      for await (const chunk of incoming) body.push(chunk);
      const reply = await fetch(url, {
        method: incoming.method,
        headers: incoming.headers["content-type"] ? { "Content-Type": incoming.headers["content-type"] } : {},
        body: body.length ? Buffer.concat(body) : undefined,
        signal: AbortSignal.timeout(15_000),
      });
      const bytes = Buffer.from(await reply.arrayBuffer());
      if (incoming.method === "POST" && url.pathname.endsWith("/tx/submit")) {
        submissions++;
        submitStatus = reply.status;
        const raw = bytes.toString().trim();
        const hash = /^"[0-9a-f]{64}"$/.test(raw) ? JSON.parse(raw) : raw;
        if (reply.ok && hash === targetHash) {
          accepted.resolve(targetHash);
          return; // The provider accepted it. Hold the reply so Next cannot persist completion.
        }
      }
      outgoing.writeHead(reply.status, { "Content-Type": reply.headers.get("content-type") || "application/json" });
      outgoing.end(bytes);
    } catch {
      outgoing.writeHead(503).end();
    }
  });
  proxy.listen(0, "127.0.0.1");
  await once(proxy, "listening");
  const endpoint = new URL(upstream.pathname, "http://127.0.0.1:" + proxy.address().port);
  let app;
  let exited;
  async function startApp() {
    app = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "--hostname", appUrl.hostname, "--port", appUrl.port], {
      env: { ...process.env, CARDANO_NETWORK: "yaci", CARDANO_PROVIDER: "yaci", YACI_INDEXER_URL: endpoint.href,
        NEXUM_APP_ORIGIN: origin, NEXUM_DATA_DIR: data },
      stdio: ["ignore", "ignore", "inherit"],
    });
    exited = once(app, "exit");
    const end = Date.now() + 45_000;
    while (Date.now() < end) {
      assert.equal(app.exitCode, null, "Production app exited before readiness");
      const result = await request("ready").catch(() => null);
      if (result?.json.network === "yaci") return;
      await wait(300);
    }
    throw new Error("Production app was not ready for acceptance crash test");
  }

  function observation(hash) {
    const db = new DatabaseSync(join(data, "nexum.sqlite"), { readOnly: true });
    try {
      const row = db.prepare("SELECT phase, signed IS NOT NULL AS has_signed FROM transactions WHERE txhash = ?").get(hash);
      return { phase: row.phase, hasSignedBytes: Boolean(row.has_signed) };
    } finally {
      db.close();
    }
  }

  try {
    await startApp();
    const founder = await fund();
    const { json: challenge } = await request("auth/challenge", { address: founder.address, network: "yaci" });
    const { cookie } = await request("auth/verify", { id: challenge.id, ...await founder.wallet.signData(challenge.message, founder.address) });
    const now = Number((await provider.get("blocks/latest")).time) * 1000;
    const { json: project } = await request("studio/projects", {
      metadata: { name: "Crash acceptance fixture", symbol: "CRASH", description: "Production recovery of an accepted initialization." },
      terms: { name: "CRASH", supply: "1000", lotTokens: "10", lotLovelace: "2000000", minLots: "2", capLots: "10",
        opensAt: now - 1000, closesAt: now + 600_000, treasury: founder.address },
    }, cookie, 201);
    const { json: review } = await request("transactions/review", { action: "initialize", projectId: project.id,
      wallet: { address: founder.address, network: "yaci", utxos: await founder.getUtxos() } }, cookie);
    targetHash = review.hash;
    const witnesses = await founder.wallet.signTx(review.cbor, true, false);
    const result = request("transactions/submit", { id: review.id, witnesses }, cookie).then(() => "completed", () => "lost");
    const acceptance = await Promise.race([accepted.promise, result, wait(20_000, "timeout", { ref: false })]);
    assert.equal(acceptance, review.hash, "Yaci must accept the submitted bytes while the app still waits for the reply (proxy submissions " +
      submissions + ", upstream HTTP " + (submitStatus ?? "unavailable") + ")");
    assert.deepEqual(observation(review.hash), { phase: "submitting", hasSignedBytes: true });
    assert.ok(app.kill("SIGKILL"));
    assert.deepEqual(await exited, [null, "SIGKILL"]);
    assert.equal(await result, "lost");
    assert.deepEqual(observation(review.hash), { phase: "submitting", hasSignedBytes: true });

    await startApp();
    const confirmation = await confirm(review.hash);
    assert.equal(confirmation.hash, review.hash);
    assert.equal(submissions, 1, "Recovery must observe the original hash without resubmitting it");
    assert.equal(observation(review.hash).phase, "confirmed");
    await request("studio/" + project.id + "/publish", {}, cookie);
    const { json: launch } = await request("launches/" + confirmation.saleId);
    assert.equal(launch.id, confirmation.saleId);
    if (process.env.NEXUM_CRASH_EVIDENCE) writeFileSync(process.env.NEXUM_CRASH_EVIDENCE,
      JSON.stringify({ transaction: review.hash, launchId: launch.id, outputIndex: confirmation.outputIndex, submissions }, null, 2));
    console.log("Recovered an accepted Yaci initialization after SIGKILL before completion write:", review.hash);
  } finally {
    if (app?.exitCode === null && app.signalCode === null) app.kill("SIGTERM");
    if (exited) await exited.catch(() => {});
    proxy.closeAllConnections();
    await new Promise((resolve) => proxy.close(resolve));
  }
}
