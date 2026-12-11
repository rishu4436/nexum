import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { setTimeout as wait } from "node:timers/promises";
import { MeshWallet, YaciProvider } from "@meshsdk/core";
import { ProtectedSale, readTeamVesting, resolveYaciNetwork, TeamVesting } from "nexum-off-chain";

const origin = new URL(process.env.NEXUM_BROWSER_ORIGIN || "http://localhost:3000").origin;
assert.match(origin, /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/, "The live fixture is for a loopback Yaci instance");
const indexerUrl = process.env.YACI_INDEXER_URL || "http://localhost:8080/api/v1/";
const adminUrl = process.env.YACI_ADMIN_URL || "http://localhost:10000";
const provider = new YaciProvider(indexerUrl, adminUrl);

async function request(path, body, cookie = "", expectStatus) {
  const headers = { ...(cookie && { Cookie: cookie }) };
  if (body !== undefined) Object.assign(headers, { Origin: origin, "Content-Type": "application/json" });
  const response = await fetch(`${origin}/api/${path}`, { method: body === undefined ? "GET" : "POST", headers, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(70_000) });
  const json = await response.json();
  if (expectStatus) assert.equal(response.status, expectStatus, JSON.stringify(json));
  else assert.ok(response.ok, `${path}${body?.action ? " (" + body.action + ")" : ""}: ${response.status} ${json.error || JSON.stringify(json)}`);
  return { json, cookie: response.headers.get("set-cookie")?.split(";")[0] ?? "" };
}

async function fund() {
  const words = MeshWallet.brew();
  const wallet = new MeshWallet({ networkId: 0, fetcher: provider, submitter: provider, key: { type: "mnemonic", words: Array.isArray(words) ? words : String(words).split(" ") } });
  await wallet.init();
  const address = await wallet.getChangeAddress();
  for (const ada of ["10", "200", "200"]) await provider.addressTopup(address, ada);
  return { wallet, address, getUtxos: async () => {
    const indexer = new YaciProvider(indexerUrl, adminUrl);
    const snapshot = new MeshWallet({ networkId: 0, fetcher: indexer, key: { type: "mnemonic", words: Array.isArray(words) ? words : String(words).split(" ") } });
    return snapshot.getUtxosHex();
  } };
}

async function confirm(hash) {
  const deadline = Date.now() + 90_000;
  while (Date.now() < deadline) {
    const { json } = await request(`transactions/${hash}`);
    if (json.status === "confirmed") return json;
    assert.ok(!["rejected", "expired"].includes(json.status), `Indexed evidence failed for ${hash}`);
    await wait(1800);
  }
  throw new Error(`Transaction ${hash} was not confirmed in time`);
}

async function execute(payer, input, cookie = "", { skipConfirmation = false, full = false, invalidFirst = false } = {}) {
  const { json: review } = await request("transactions/review", { ...input, wallet: { address: payer.address, network: "yaci", utxos: await payer.getUtxos() } }, cookie);
  assert.ok(review.outputs.length > 0, "Review must expose exact transaction outputs");
  assert.ok(review.ledgerExpiresAt >= review.expiresAt, "Ledger bounds and review lifetime must both be available");
  if (invalidFirst) await request("transactions/submit", { id: review.id, witnesses: "a0" }, cookie, 400);
  const witnesses = await payer.wallet.signTx(review.cbor, true, full);
  const { json: submitted } = await request("transactions/submit", { id: review.id, witnesses }, cookie, 202);
  assert.equal(submitted.hash, review.hash);
  return skipConfirmation ? { hash: review.hash } : confirm(review.hash);
}

const { json: health } = await request("health");
assert.deepEqual(health, { ok: true, network: "yaci", providerConfigured: true });
if (process.argv.includes("--after-restart")) {
  const { buyer, settlement, externalRefund, launchId } = JSON.parse(readFileSync(process.env.NEXUM_LIVE_FIXTURE, "utf8"));
  const { json: wallet } = await request("wallet/" + buyer);
  assert.ok(wallet.positions.some((position) => position.status === "claimed" && position.txHash === settlement));
  assert.ok(wallet.positions.some((position) => position.status === "refunded" && position.txHash === externalRefund));
  const { json: launch } = await request("launches/" + launchId);
  assert.equal(launch.id, launchId);
  console.log("Production restart preserved both position outcomes and the published live fixture.");
  process.exit(0);
}
await request("studio", undefined, "", 401);
const founder = await fund();
const buyer = await fund();
const beneficiary = await fund();
const resolver = await fund();
const { json: challenge } = await request("auth/challenge", { address: founder.address, network: "yaci" });
const signature = await founder.wallet.signData(challenge.message, founder.address);
const { cookie } = await request("auth/verify", { id: challenge.id, ...signature });
assert.ok(cookie.startsWith("nexum-session="));
await request("auth/verify", { id: challenge.id, ...signature }, "", 401);

const now = Number((await provider.get("blocks/latest")).time) * 1000;
const closes = now + 150_000;
const terms = { name: "NEX", supply: "1000", lotTokens: "25", lotLovelace: "2000000", minLots: "3", capLots: "10", opensAt: now - 1000, closesAt: closes, treasury: founder.address };
const vesting = { beneficiary: beneficiary.address, units: "100", startsAt: now - 1000, endsAt: now + 105_000, recoveryAt: now + 130_000 };

async function initialize(name, withVesting, fixedTerms = terms) {
  const { json: project } = await request("studio/projects", { metadata: { name, symbol: "NEX", description: "An isolated Yaci API verification fixture." }, terms: fixedTerms, ...(withVesting && { vesting }) }, cookie, 201);
  const mint = await execute(founder, { action: "initialize", projectId: project.id }, cookie);
  let locked;
  if (withVesting) locked = await execute(founder, { action: "vesting-lock", projectId: project.id }, cookie);
  await request(`studio/${project.id}/publish`, {}, cookie);
  return { project, mint, locked };
}

const success = await initialize("Yaci Success", true);
const failure = await initialize("Yaci Refund", true);
const { json: campaign } = await request(`studio/${success.project.id}/campaigns`, { name: "Yaci widget", channel: "web", starts: now - 1000, ends: closes, points: 7 }, cookie, 201);

async function contribute(sale, lots, campaignCode, options) {
  const { json: quote } = await request(`quotes?sale=${sale}&lots=${lots}`);
  return execute(buyer, { action: "contribute", saleId: sale, lots, stateTx: quote.stateTx, ...(campaignCode && { campaign: campaignCode }) }, "", options);
}

const contribution = await contribute(success.mint.saleId, "3", campaign.id);
const lowContribution = await contribute(failure.mint.saleId, "1", undefined, { skipConfirmation: true, full: true });
const { json: passport } = await request(`launches/${success.mint.saleId}/passport`);
assert.ok(passport.claims.some((claim) => claim.label === "Team vesting" && claim.status === "verified"));
assert.equal((await request(`rewards/${buyer.address}`)).json.credits[0].points, 7);

let low;
for (let attempt = 0; attempt < 25 && !low; attempt++) {
  low = (await request("wallet/" + buyer.address)).json.positions.find((row) => row.contributionHash === lowContribution.hash && row.observation === "verified");
  if (!low) await wait(1300);
}
assert.ok(low, "Portfolio should reconcile a contribution even when its browser never requested confirmation");

async function sendExternal(wallet, plan, label) {
  try {
    const submitted = await provider.submitTx(await wallet.signTx(plan.tx));
    assert.equal(submitted, plan.txHash);
  } catch (error) {
    throw new Error("Yaci " + label + " submission failed" + (error?.status ? " (HTTP " + error.status + ")" : ""));
  }
}

const chain = await resolveYaciNetwork(provider);
const [, , failureAnchor, failureIndex] = failure.mint.saleId.split("-");
const externalSale = new ProtectedSale({ version: 2, anchor: { txHash: failureAnchor, outputIndex: Number(failureIndex) },
  wallet: resolver.wallet, network: chain, provider });
const outsideContribution = await externalSale.contribute(1n);
await sendExternal(resolver.wallet, outsideContribution.tx, "external contribution");
for (let i = 0; i < 25; i++) {
  if ((await provider.get("txs/" + outsideContribution.tx.txHash).catch(() => null))?.hash === outsideContribution.tx.txHash) break;
  await wait(1250);
}
const beforeLookup = (await request("wallet/" + resolver.address)).json.positions;
assert.ok(!beforeLookup.some((row) => row.receipt === outsideContribution.receipt));
const outside = await request("positions/" + outsideContribution.receipt + "?sale=" + failure.mint.saleId + "&tx=" + outsideContribution.tx.txHash);
assert.equal(outside.json.receipt, outsideContribution.receipt);
assert.equal(outside.json.status, "locked");

const locker = new TeamVesting(chain, provider);
const original = (await provider.fetchUTxOs(success.locked.hash)).find((utxo) => utxo.input.outputIndex === success.locked.outputIndex);
const identical = await locker.lock(readTeamVesting(original), founder.wallet);
await sendExternal(founder.wallet, identical, "independent vesting lock");

const firstView = (await request("wallet/" + beneficiary.address)).json.vesting.find((row) => row.launchId === success.mint.saleId);
assert.equal(firstView.currentRef, success.locked.hash + "#" + success.locked.outputIndex, "A separate same-datum lock cannot replace the recorded original");
await request("transactions/review", { action: "vesting-claim", saleId: success.mint.saleId, vestingRef: identical.txHash + "#0",
  wallet: { address: beneficiary.address, network: "yaci", utxos: await beneficiary.getUtxos() } }, "", 409);
const partial = await execute(beneficiary, { action: "vesting-claim", saleId: success.mint.saleId, vestingRef: firstView.currentRef });
const progressed = (await request("wallet/" + beneficiary.address)).json.vesting.find((row) => row.launchId === success.mint.saleId);
assert.notEqual(progressed.currentRef, firstView.currentRef);
assert.ok(BigInt(progressed.remaining) > 0n && BigInt(progressed.remaining) < 100n);

const closeDeadline = Date.now() + 190_000;
while (Number((await provider.get("blocks/latest")).time) * 1000 < closes) {
  assert.ok(Date.now() < closeDeadline, "Yaci did not advance to the close");
  await wait(1500);
}
const claimVesting = await execute(beneficiary, { action: "vesting-claim", saleId: success.mint.saleId });
const recoverVesting = await execute(founder, { action: "vesting-recover", saleId: failure.mint.saleId });
await execute(buyer, { action: "finalize", saleId: success.mint.saleId });
await execute(buyer, { action: "finalize", saleId: failure.mint.saleId });
const settlement = await execute(resolver, { action: "settle", saleId: success.mint.saleId, receipt: contribution.receipt });
const externalRefund = await externalSale.refund(low.receipt);
await sendExternal(resolver.wallet, externalRefund, "external refund");
for (let i = 0; i < 30; i++) {
  const indexed = await provider.get("txs/" + externalRefund.txHash).catch(() => null);
  if (indexed?.hash === externalRefund.txHash) break;
  await wait(1250);
}
const { json: portfolio } = await request(`wallet/${buyer.address}`);
assert.deepEqual(new Set(portfolio.positions.map((position) => position.status)), new Set(["claimed", "refunded"]));
assert.equal(portfolio.positions.find((position) => position.status === "refunded").txHash, externalRefund.txHash);
assert.equal((await request("positions/" + low.receipt + "?sale=" + failure.mint.saleId + "&tx=" + lowContribution.hash)).json.status, "refunded");
assert.deepEqual(new Set((await request("wallet/" + beneficiary.address)).json.vesting.map((row) => row.status)), new Set(["claimed", "recovered"]));

const evidence = { launch: success.mint.saleId, mint: success.mint.hash, lock: success.locked.hash,
  partialVesting: partial.hash, vestingClaim: claimVesting.hash, vestingRecovery: recoverVesting.hash, settlement: settlement.hash,
  externalRefund: externalRefund.txHash, campaign: campaign.id };
if (process.env.NEXUM_LIVE_FIXTURE) {
  const browserNow = Number((await provider.get("blocks/latest")).time) * 1000;
  const browserSale = await initialize("Yaci Browser Launch", false, { ...terms, opensAt: browserNow - 1000, closesAt: browserNow + 720_000 });
  const { json: browserCampaign } = await request("studio/" + browserSale.project.id + "/campaigns", { name: "Browser test widget", channel: "web",
    starts: browserNow - 1000, ends: browserNow + 720_000, points: 7 }, cookie, 201);
  writeFileSync(process.env.NEXUM_LIVE_FIXTURE, JSON.stringify({ ...evidence, launchId: browserSale.mint.saleId, campaign: browserCampaign.id, buyer: buyer.address }, null, 2));
}
console.log(JSON.stringify(evidence, null, 2));
