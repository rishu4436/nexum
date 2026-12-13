// Run from the repository root with node frontend/scripts/check-hosted-studio.mjs.
// Only the three Studio authentication calls use POST. The account has no funds.
import { randomBytes } from "node:crypto";
import { ready } from "@cardano-sdk/crypto";
import { deserializeAddress } from "@meshsdk/core";
import { Ed25519PrivateKey, EnterpriseAddress, checkSignature, signData } from "@meshsdk/core-cst";

const origin = "https://nexumoncardona-demo.vercel.app";
const network = "preprod";
// NEXUM Genesis anchor and policy from the Preprod deployment record in README.md.
const launchId = "preprod-v2-6fc04f1095e22d6d0e33e46a4e033b23321672c8731ea88de240bd0f34cb3626-0";
const policyId = "d2745b505137ba4059ad7438de3b182fa78a46f9e36fadcf34524b79";
const authPaths = new Set(["auth/challenge", "auth/verify", "auth/disconnect"]);

class SmokeFailure extends Error {}
function check(condition, description) {
  if (!condition) throw new SmokeFailure(description);
}

async function request(path, { body, cookie, status = 200 } = {}) {
  const post = body !== undefined;
  check(!post || authPaths.has(path), "Unexpected write refused.");
  const headers = { Accept: "application/json" };
  if (cookie) headers.Cookie = cookie;
  if (post) Object.assign(headers, { Origin: origin, "Content-Type": "application/json" });
  try {
    const response = await fetch(`${origin}/api/${path}`, {
      method: post ? "POST" : "GET", headers, body: post ? JSON.stringify(body) : undefined,
      cache: "no-store", redirect: "error", signal: AbortSignal.timeout(35_000),
    });
    check(response.status === status, `${path} returned HTTP ${response.status}, expected ${status}.`);
    check(response.headers.get("content-type")?.includes("application/json"), `${path} did not return JSON.`);
    return { data: await response.json(), headers: response.headers };
  } catch (error) {
    if (error instanceof SmokeFailure) throw error;
    throw new SmokeFailure(`${path} could not be reached or returned invalid JSON.`);
  }
}

async function checkLaunch() {
  const { data: health } = await request("health");
  check(health?.ok === true && health.network === network && health.providerConfigured === true &&
    health.transactionsEnabled === true && health.readOnly !== true, "Writable Preprod launch service unavailable.");
  const { data: directory } = await request("launches");
  check(directory?.network === network && directory.availability === "available" && Array.isArray(directory.launches),
    "Preprod launch directory unavailable or incomplete.");
  const sale = directory.launches.find(item => item?.id === launchId);
  check(sale?.network === network && sale.policyId === policyId && sale.assetNameHex === "4e5847",
    "The NEXUM Genesis launch could not be identified.");
  const { data: passport } = await request(`launches/${launchId}/passport`);
  check(passport?.network === network && passport.id === launchId && Array.isArray(passport.claims) &&
    ["Fixed supply", "Price and cap", "Protected settlement"].every(label =>
      passport.claims.some(claim => claim?.label === label && claim.status === "verified")),
    "The NEXUM Genesis Passport lacks verified sale evidence.");
  console.log("Preprod launch service, NEXUM Genesis and Passport verified.");
}

async function login() {
  await ready();
  const seed = randomBytes(32);
  try {
    const key = Ed25519PrivateKey.fromNormalBytes(seed);
    const hash = key.toPublic().hash().hex();
    const wallet = EnterpriseAddress.fromCredentials(0, { type: 0, hash }).toAddress();
    const address = wallet.toBech32();
    check(address.startsWith("addr_test1") && deserializeAddress(address).pubKeyHash === hash, "Test address mismatch.");
    const { data: challenge } = await request("auth/challenge", { body: { address, network } });
    check(/^[a-f0-9]{64}$/.test(challenge?.id) && Number.isSafeInteger(challenge.expires) &&
      challenge.expires > Date.now() && challenge.expires <= Date.now() + 6 * 60_000, "Invalid or expired Studio challenge.");
    const expected = [
      "NEXUM Studio authentication", `Origin: ${origin}`, `Address: ${address}`, `Network: ${network}`,
      `Nonce: ${challenge.id}`, `Expires: ${new Date(challenge.expires).toISOString()}`,
    ].join("\n");
    check(challenge.message === expected, "Studio challenge did not match this origin, network and disposable account.");
    const proof = signData(expected, { key, address: wallet });
    check(await checkSignature(expected, proof, address), "Local CIP-30 signature verification failed.");
    const result = await request("auth/verify", { body: { id: challenge.id, ...proof } });
    const session = result.headers.getSetCookie().find(value => value.startsWith("nexum-session=")) ?? "";
    const cookie = session.split(";")[0];
    check(/^nexum-session=[0-9a-f]{64}$/.test(cookie), "Studio did not issue a session cookie.");
    return { address, cookie, session, identity: result.data };
  } finally {
    seed.fill(0);
  }
}

async function run() {
  await checkLaunch();
  await request("studio", { status: 401 });
  const { address, cookie, session, identity } = await login();
  try {
    check(/;\s*Secure(?:;|$)/i.test(session) && /;\s*HttpOnly(?:;|$)/i.test(session), "Missing secure session flags.");
    check(identity?.address === address && identity.network === network, "Unexpected verification identity.");
    const { data } = await request("auth/session", { cookie });
    check(data?.session?.network === network && data.session.address === address, "Session identity mismatch.");
    const { data: studio } = await request("studio", { cookie });
    check(Array.isArray(studio?.projects) && !studio.projects.length && Array.isArray(studio.transactions) &&
      !studio.transactions.length, "A new Studio account did not receive an empty workspace.");
  } finally {
    const { data } = await request("auth/disconnect", { cookie, body: {} });
    check(data?.ok === true, "Studio logout failed.");
    // Replay the original cookie to prove server-side invalidation.
    await request("studio", { cookie, status: 401 });
  }
  console.log("Disposable CIP-30 login, Studio read, logout and session invalidation verified.");
}

run().catch(error => {
  console.error(error instanceof SmokeFailure ? error.message : "Studio smoke check failed.");
  process.exitCode = 1;
});
