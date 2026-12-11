import { type NextRequest } from "next/server";
import { deserializeAddress } from "@meshsdk/core";
import { checkSignature, Ed25519PublicKey, getPublicKeyFromCoseKey } from "@meshsdk/core-cst";
import { z } from "zod";

import { assetId, chainName, description, hash, launchId, paymentAddress, positive, quoteLaunch, saleTerms, vestingTerms, type Launch } from "@/lib/domain";
import { configuredNetwork, getChain, providerConfigured, readLaunch, saleAt } from "@/lib/server/chain";
import {
  challenge, closeSession, consumeChallenge, createCampaign, createProject, creditsForBuyer, creditsForProject, discardReview,
  editMetadata, intentByHash, openSession, ownedProjects, projectCampaigns, publishProject, publishedProjects,
  readProject, readSession, userIntents,
} from "@/lib/server/db";
import { ensureSameOrigin, failure, HttpError, json, originFor, rateLimit, readInput, requireSession } from "@/lib/server/http";
import { adaCandles, adaMarket, earnings, explainLaunch } from "@/lib/server/intelligence";
import { confirmTransaction, prepareTransaction, reconcileCredits, submissionInput, submitTransaction, transactionInput, walletPositions } from "@/lib/server/transactions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
type Context = { params: Promise<{ path: string[] }> };

export async function GET(request: NextRequest, context: Context) {
  try {
    const [route, id, section] = (await context.params).path;
    const network = configuredNetwork();
    if (route === "health") return json({ ok: true, network, providerConfigured: providerConfigured() });
    if (route === "launches" && !id) {
      const projects = publishedProjects(network);
      if (!providerConfigured()) return json({ network, launches: [], availability: "unconfigured" });
      if (!projects.length) return json({ network, launches: [], availability: "configured" });
      const chain = await getChain();
      const found = await Promise.allSettled(projects.map((project) => readLaunch(chain, project.launchId!, project)));
      const launches = found.flatMap((result) => result.status === "fulfilled" ? [result.value] : []);
      return json({ network, launches, availability: launches.length === projects.length ? "available" : "partial" });
    }
    if (route === "launches" && id) {
      const launch = await readLaunch(await getChain(), launchId.parse(id));
      if (section === "passport") return json({ id: launch.id, network: launch.network, claims: launch.claims, observedAt: launch.observedAt });
      return json(launch);
    }
    if (route === "quotes") {
      const chain = await getChain();
      const launch = await readLaunch(chain, launchId.parse(request.nextUrl.searchParams.get("sale")));
      try { return json(quoteLaunch(launch, positive.parse(request.nextUrl.searchParams.get("lots")), chain.now)); }
      catch (error) { if (error instanceof z.ZodError) throw error; throw new HttpError(409, error instanceof Error ? error.message : "Quote unavailable"); }
    }
    if (route === "positions" && id) {
      const chain = await getChain();
      const saleKey = launchId.parse(request.nextUrl.searchParams.get("sale"));
      const sale = saleAt(chain, saleKey);
      try {
        const [{ state }, { position }] = await Promise.all([sale.readState(), sale.readPosition(hash.parse(id))]);
        return json({ launchId: saleKey, receipt: position.receipt, buyer: position.buyer, lots: position.lots.toString(),
          principal: (position.lots * state.terms.lotLovelace).toString(),
          status: state.outcome === "successful" ? "claimable" : state.outcome === "failed" ? "refundable" : "locked", network: chain.name });
      } catch (error) {
        if (error instanceof z.ZodError) throw error;
        throw new HttpError(404, "No unspent authenticated receipt was found for this sale");
      }
    }
    if (route === "market") {
      if (id === "earn") return json({ pools: await earnings().catch(() => []), mainnet: true });
      if (id === "candles") {
        const range = z.enum(["48h", "30d"]).parse(request.nextUrl.searchParams.get("range") ?? "48h");
        return json({ candles: await adaCandles(range).catch(() => []), range, source: "Kraken ADA/USD", mainnet: true });
      }
      return json({ asset: await adaMarket().catch(() => null), mainnet: true });
    }
    if (route === "assets" && id) {
      const unit = assetId.parse(id);
      const chain = await getChain();
      const asset = await chain.provider.get(`assets/${unit}`).catch(() => null);
      if (!asset || asset.asset !== unit) throw new HttpError(404, "The asset is not indexed on this network");
      return json({ unit, network: chain.name, source: chain.name, quantity: String(asset.quantity), observedAt: chain.now });
    }
    if (route === "transactions" && id) {
      const txHash = hash.parse(id);
      const intent = intentByHash(txHash);
      if (!intent) throw new HttpError(404, "Transaction is not tracked by NEXUM");
      if (!['submitting', 'submitted', 'confirmed'].includes(intent.status)) return json({ hash: txHash, status: intent.status });
      const confirmation = await confirmTransaction(await getChain(), intent);
      return json({ hash: txHash, ...confirmation });
    }
    if (route === "wallet" && id) {
      const address = paymentAddress.parse(id);
      const chain = await getChain();
      const [assets, positions] = await Promise.all([chain.provider.fetchAddressAssets(address), walletPositions(chain, address)]);
      const activity = userIntents(address, network).map(({ hash, action, status }) => ({ hash, action, status }));
      return json({ address, network: chain.name, assets, positions, activity, observedAt: chain.now });
    }
    if (route === "rewards" && id) {
      const found = creditsForBuyer(paymentAddress.parse(id), network);
      return json({ credits: found.length ? await reconcileCredits(await getChain().catch(() => null), found) : [] });
    }
    if (route === "auth" && id === "session") return json({ session: readSession(request.cookies.get("nexum-session")?.value) ?? null });
    if (route === "studio") {
      const user = requireSession(request);
      if (user.network !== network) throw new HttpError(409, "Verify your wallet on the selected network");
      const projects = ownedProjects(user);
      return json({ projects: projects.map((project) => ({ ...project, campaigns: projectCampaigns(project.id), credits: creditsForProject(project.id) })),
        transactions: userIntents(user.address, network).map(({ hash, action, status, evidence }) => ({ hash, action, status, projectId: evidence.projectId })) });
    }
    throw new HttpError(404, "Unknown API route");
  } catch (error) { return failure(error); }
}

const authInput = z.object({ address: paymentAddress, network: chainName });
const signatureInput = z.object({ id: hash, key: z.string().regex(/^(?:[0-9a-f]{2})+$/).max(1024), signature: z.string().regex(/^(?:[0-9a-f]{2})+$/).max(8192) });
const campaignInput = z.object({ name: z.string().trim().min(2).max(70), channel: z.string().trim().min(2).max(40), starts: z.number().int().nonnegative(), ends: z.number().int().positive(), points: z.number().int().min(0).max(1000) }).refine((item) => item.starts < item.ends, "Campaign end must be after its start");

export async function POST(request: NextRequest, context: Context) {
  try {
    ensureSameOrigin(request);
    const [route, id, section] = (await context.params).path;
    const input = await readInput(request);
    if (route === "auth") {
      rateLimit(request, "wallet-auth", 16);
      if (id === "challenge") {
        const { address, network } = authInput.parse(input);
        if (network !== configuredNetwork()) throw new HttpError(409, "Select the configured test network first");
        return json(challenge(address, network, originFor(request)));
      }
      if (id === "verify") {
        const proof = signatureInput.parse(input);
        const entry = consumeChallenge(proof.id);
        if (!entry || entry.network !== configuredNetwork()) throw new HttpError(401, "Wallet challenge expired. Request a new one.");
        let verified = false;
        try {
          const signedKey = Ed25519PublicKey.fromBytes(getPublicKeyFromCoseKey(proof.key)).hash().hex();
          verified = signedKey === deserializeAddress(entry.address).pubKeyHash && await checkSignature(entry.message, { key: proof.key, signature: proof.signature }, entry.address);
        } catch { /* A malformed or mismatched COSE proof does not authenticate. */ }
        if (!verified) throw new HttpError(401, "Wallet did not sign this account's challenge");
        const response = json({ address: entry.address, network: entry.network });
        response.cookies.set("nexum-session", openSession(entry), { httpOnly: true, sameSite: "lax", secure: originFor(request).startsWith("https:"), path: "/", maxAge: 7200 });
        return response;
      }
      if (id === "disconnect") {
        closeSession(request.cookies.get("nexum-session")?.value);
        const response = json({ ok: true });
        response.cookies.delete("nexum-session");
        return response;
      }
    }
    if (route === "transactions") {
      rateLimit(request, "wallet-transactions", 16);
      if (id === "review") return json(await prepareTransaction(transactionInput.parse(input), readSession(request.cookies.get("nexum-session")?.value)));
      if (id === "submit") return json(await submitTransaction(submissionInput.parse(input)), 202);
      if (id === "cancel") { discardReview(z.object({ id: hash }).parse(input).id); return json({ ok: true }); }
    }
    if (route === "studio") {
      const owner = requireSession(request);
      if (owner.network !== configuredNetwork()) throw new HttpError(409, "Verify your wallet on the selected network");
      if (id === "projects") {
        const draft = z.object({ metadata: description, terms: saleTerms, vesting: vestingTerms.optional() }).parse(input);
        if (draft.vesting && (BigInt(draft.vesting.units) > BigInt(draft.terms.supply) - BigInt(draft.terms.capLots) * BigInt(draft.terms.lotTokens) || draft.terms.treasury !== owner.address)) {
          throw new HttpError(400, "Fund team vesting from the founder treasury's allocation outside the sale cap");
        }
        return json(createProject(owner, draft), 201);
      }
      const project = readProject(z.uuid().parse(id));
      if (!project || project.owner !== owner.address || project.network !== owner.network) throw new HttpError(404, "Project was not found for this wallet");
      if (section === "metadata") {
        editMetadata(project.id, description.parse(input));
        return json(readProject(project.id));
      }
      if (section === "publish") {
        if (!project.launchId || !project.mintTx) throw new HttpError(409, "Confirm the sale initialization before publishing");
        const launch = await readLaunch(await getChain(), project.launchId, project);
        if (project.vesting && launch.claims.find((claim) => claim.label === "Team vesting")?.status !== "verified") throw new HttpError(409, "Observe the declared team vesting lock before publishing");
        publishProject(project.id);
        return json(readProject(project.id));
      }
      if (section === "campaigns") {
        if (!project.published) throw new HttpError(409, "Publish the launch before starting a campaign");
        return json(createCampaign(project.id, campaignInput.parse(input)), 201);
      }
    }
    if (route === "assistant") {
      rateLimit(request, "assistant", 12);
      const { text, sale } = z.object({ text: z.string().trim().min(1).max(350), sale: launchId.optional() }).parse(input);
      let launch: Launch | undefined;
      if (sale) launch = await readLaunch(await getChain(), sale);
      return json(await explainLaunch(text, launch));
    }
    throw new HttpError(404, "Unknown API route");
  } catch (error) { return failure(error); }
}
