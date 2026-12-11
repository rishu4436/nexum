import assert from "node:assert/strict";
import { setTimeout as wait } from "node:timers/promises";
import { MeshWallet, YaciProvider } from "@meshsdk/core";

const origin = new URL(process.env.NEXUM_BROWSER_ORIGIN || "http://localhost:3000").origin;
assert.match(origin, /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/, "The live fixture is for a loopback Yaci instance");
const provider = new YaciProvider("http://localhost:8080/api/v1/", "http://localhost:10000");

async function request(path, body, cookie = "", expectStatus) {
  const headers = { ...(cookie && { Cookie: cookie }) };
  if (body !== undefined) Object.assign(headers, { Origin: origin, "Content-Type": "application/json" });
  const response = await fetch(`${origin}/api/${path}`, { method: body === undefined ? "GET" : "POST", headers, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(70_000) });
  const json = await response.json();
  if (expectStatus) assert.equal(response.status, expectStatus, JSON.stringify(json));
  else assert.ok(response.ok, `${path}: ${response.status} ${json.error || JSON.stringify(json)}`);
  return { json, cookie: response.headers.get("set-cookie")?.split(";")[0] ?? "" };
}

async function fund() {
  const words = MeshWallet.brew();
  const wallet = new MeshWallet({ networkId: 0, fetcher: provider, submitter: provider, key: { type: "mnemonic", words: Array.isArray(words) ? words : String(words).split(" ") } });
  await wallet.init();
  const address = await wallet.getChangeAddress();
  for (const ada of ["10", "200", "200"]) await provider.addressTopup(address, ada);
  return { wallet, address, getUtxos: async () => {
    const indexer = new YaciProvider("http://localhost:8080/api/v1/", "http://localhost:10000");
    const snapshot = new MeshWallet({ networkId: 0, fetcher: indexer, key: { type: "mnemonic", words: Array.isArray(words) ? words : String(words).split(" ") } });
    return snapshot.getUtxosHex();
  } };
}

async function confirm(hash) {
  const deadline = Date.now() + 90_000;
  while (Date.now() < deadline) {
    const { json } = await request(`transactions/${hash}`);
    if (json.status === "confirmed") return json;
    assert.notEqual(json.status, "failed", `Indexed evidence failed for ${hash}`);
    await wait(1800);
  }
  throw new Error(`Transaction ${hash} was not confirmed in time`);
}

async function execute(payer, input, cookie = "") {
  const { json: review } = await request("transactions/review", { ...input, wallet: { address: payer.address, network: "yaci", utxos: await payer.getUtxos() } }, cookie);
  assert.ok(review.outputs.length > 0, "Review must expose exact transaction outputs");
  const witnesses = await payer.wallet.signTx(review.cbor, true, false);
  const { json: submitted } = await request("transactions/submit", { id: review.id, witnesses }, cookie, 202);
  assert.equal(submitted.hash, review.hash);
  return confirm(review.hash);
}

const { json: health } = await request("health");
assert.deepEqual(health, { ok: true, network: "yaci", providerConfigured: true });
await request("studio", undefined, "", 401);
const founder = await fund();
const buyer = await fund();
const beneficiary = await fund();
const { json: challenge } = await request("auth/challenge", { address: founder.address, network: "yaci" });
const signature = await founder.wallet.signData(challenge.message, founder.address);
const { cookie } = await request("auth/verify", { id: challenge.id, ...signature });
assert.ok(cookie.startsWith("nexum-session="));
await request("auth/verify", { id: challenge.id, ...signature }, "", 401);

const now = Number((await provider.get("blocks/latest")).time) * 1000;
const closes = now + 110_000;
const terms = { name: "NEX", supply: "1000", lotTokens: "25", lotLovelace: "2000000", minLots: "3", capLots: "10", opensAt: now - 1000, closesAt: closes, treasury: founder.address };
const vesting = { beneficiary: beneficiary.address, units: "100", startsAt: now - 1000, endsAt: now + 45_000, recoveryAt: now + 65_000 };

async function initialize(name, withVesting) {
  const { json: project } = await request("studio/projects", { metadata: { name, symbol: "NEX", description: "An isolated Yaci API verification fixture." }, terms, ...(withVesting && { vesting }) }, cookie, 201);
  const mint = await execute(founder, { action: "initialize", projectId: project.id }, cookie);
  let locked;
  if (withVesting) locked = await execute(founder, { action: "vesting-lock", projectId: project.id }, cookie);
  await request(`studio/${project.id}/publish`, {}, cookie);
  return { project, mint, locked };
}

const success = await initialize("Yaci Success", true);
const failure = await initialize("Yaci Refund", true);
const { json: campaign } = await request(`studio/${success.project.id}/campaigns`, { name: "Yaci widget", channel: "web", starts: now - 1000, ends: closes, points: 7 }, cookie, 201);

async function contribute(sale, lots, campaignCode) {
  const { json: quote } = await request(`quotes?sale=${sale}&lots=${lots}`);
  return execute(buyer, { action: "contribute", saleId: sale, lots, stateTx: quote.stateTx, ...(campaignCode && { campaign: campaignCode }) });
}

const contribution = await contribute(success.mint.saleId, "3", campaign.id);
const lowContribution = await contribute(failure.mint.saleId, "1");
const { json: passport } = await request(`launches/${success.mint.saleId}/passport`);
assert.ok(passport.claims.some((claim) => claim.label === "Team vesting" && claim.status === "verified"));
assert.equal((await request(`rewards/${buyer.address}`)).json.credits[0].points, 7);

while (Number((await provider.get("blocks/latest")).time) * 1000 < closes) await wait(1500);
const claimVesting = await execute(beneficiary, { action: "vesting-claim", saleId: success.mint.saleId });
const recoverVesting = await execute(founder, { action: "vesting-recover", saleId: failure.mint.saleId });
await execute(buyer, { action: "finalize", saleId: success.mint.saleId });
await execute(buyer, { action: "finalize", saleId: failure.mint.saleId });
const settlement = await execute(buyer, { action: "settle", saleId: success.mint.saleId, receipt: contribution.receipt });
const refund = await execute(buyer, { action: "refund", saleId: failure.mint.saleId, receipt: lowContribution.receipt });
const { json: portfolio } = await request(`wallet/${buyer.address}`);
assert.deepEqual(new Set(portfolio.positions.map((position) => position.status)), new Set(["claimed", "refunded"]));
console.log(JSON.stringify({ launch: success.mint.saleId, mint: success.mint.hash, lock: success.locked?.hash, vestingClaim: claimVesting.hash, vestingRecovery: recoverVesting.hash, settlement: settlement.hash, refund: refund.hash, campaign: campaign.id }, null, 2));
