import { type NextRequest } from "next/server";
import {Crypto} from "@meshsdk/core-cst";
import {withStudio} from "@/lib/server/studio-snapshot";
import { deserializeAddress } from "@meshsdk/core";
import { checkSignature, Ed25519PublicKey, getPublicKeyFromCoseKey } from "@meshsdk/core-cst";
import { z } from "zod";

import { assetId, chainName, description, hash, launchId, paymentAddress, positive, quoteLaunch, saleTerms, vestingTerms, type Launch } from "@/lib/domain";
import { campaignBelongs, campaignStats, designFor, noteVisit, projectForLaunch, saveDesign } from "@/lib/server/db";
import { designInput, visitInput, campaignId } from "@/lib/distribution";
import { creatorUnavailable, publicRead, publishedCatalog } from "@/lib/server/discovery";
import { hostSettings } from "@/lib/host";
import { forwardLaunch, needsLaunchBackend, verifiedLaunchBackend } from "@/lib/server/launch-backend";
import { beneficiaryVesting, configuredNetwork, getChain, providerConfigured, readLaunch, saleAt } from "@/lib/server/chain";
import {
  beneficiaryProjects, challenge, closeSession, consumeChallenge, createCampaign, createProject, creditsForBuyer, creditsForProject, discardReview,
  editMetadata, intentByHash, openSession, ownedProjects, projectCampaigns, publishProject, publishedProjects,
  qualifyCampaign, readProject, readSession, userIntents,
} from "@/lib/server/db";
import { ensureSameOrigin, failure, HttpError, json, originFor, rateLimit, readInput, requireSession } from "@/lib/server/http";
import { adaCandles, adaMarket, earnings, explainLaunch } from "@/lib/server/intelligence";
import { confirmTransaction, prepareTransaction, reconcileCredits, retryTransaction, submissionInput, submitTransaction, transactionInput } from "@/lib/server/transactions";
import { recoverPosition, walletPositions } from "@/lib/server/positions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
import { readPool } from "@/lib/server/minswap";

type Context = { params: Promise<{ path: string[] }> };

export async function GET(request: NextRequest, context: Context) {
  const [route]=(await context.params).path;
  if(["assets","market","ready","swaps"].includes(route))return read(request,context);
  try{return await withStudio(()=>read(request,context),()=>read(request,context,true));}catch(error){return failure(error);}
}

async function read(request: NextRequest, context: Context,offline=false) {
  try {
    const { path } = await context.params;
    const [route, id, section] = path;
    const host = hostSettings();
    const network = configuredNetwork();
    if (host.mainnet || network === "mainnet") throw new HttpError(403, "Protected launches use a test network.");
    const detached = offline || needsLaunchBackend();
    if (host.mode === "demo") {
      if (route === "health") return json({ ok: true, network: "demo", providerConfigured: false, transactionsEnabled: false });
      throw new HttpError(403, "The Demo site uses simulated data.");
    }
    if (detached && !["assets","market","swaps","ready"].includes(route)) {
      const backend = await verifiedLaunchBackend(request);
      if (route === "health") return json({ ok: true, network, providerConfigured: Boolean(backend) || providerConfigured(), transactionsEnabled: Boolean(backend) });
      if (backend) {
        try { return await forwardLaunch(request, backend, path); }
        catch (error) { if (!publicRead(route)) throw error; }
      }
      if (!publicRead(route)) throw creatorUnavailable();
    }
    if (route === "health") return json({ ok: true, network, providerConfigured: providerConfigured(),
      ...(host.mode === "live" || network === "preprod" ? { transactionsEnabled: !host.readOnly && providerConfigured() } : {}),
      ...(!host.readOnly && network === "preprod" && providerConfigured() && process.env.NEXUM_NUFI_PREPROD === "true" ? { nufiEnabled: true } : {}) });
    if (route === "swaps" && id === "pool") {
      rateLimit(request, "swap-pool", 30);
      if (network !== "preprod" || host.readOnly) throw new HttpError(409, "Select Live Preprod for swaps.");
      return json(await readPool(await getChain(), request.nextUrl.searchParams.get("asset") ?? undefined));
    }
    if (route === "ready") {
      rateLimit(request, "chain-readiness", 30);
      const chain = await getChain();
      if (chain.name === "preprod") {
        const parameters = await chain.provider.fetchProtocolParameters().catch(() => null);
        if (!parameters || parameters.minFeeA <= 0 || parameters.maxTxSize <= 0) {
          throw new HttpError(503, "Demeter Preprod protocol parameters are unavailable");
        }
      }
      return json({ ok: true, network: chain.name, observedAt: chain.now });
    }
    if (route === "launches" && !id) {
      if (!providerConfigured()) return json({ network, launches: [], availability: "unconfigured" });
      const projects = detached ? publishedCatalog() : publishedProjects(network);
      if (!projects.length) return json({ network, launches: [], availability: "configured" });
      const chain = await getChain();
      const found = await Promise.allSettled(projects.map((project) => readLaunch(chain, project.launchId!, project)));
      const launches = found.flatMap((result) => result.status === "fulfilled" ? [result.value] : []);
      if(detached && !launches.length) throw new HttpError(503,"The chain index could not verify the published launches. Please retry shortly.");
      return json({ network, launches, availability: launches.length === projects.length ? "available" : "partial" });
    }
    if (route === "launches" && id) {
      const saleId=launchId.parse(id);
      const profile=detached ? publishedCatalog().find(row=>row.launchId===saleId) ?? null : undefined;
      const launch = await readLaunch(await getChain(), saleId, profile);
      if (section === "passport") return json({ id: launch.id, network: launch.network, claims: launch.claims, observedAt: launch.observedAt });
      return json(launch);
    }
    if(route==="branding"){
      rateLimit(request,"public-branding",120);
      const project=projectForLaunch(launchId.parse(id));
      const campaign=campaignId(request.nextUrl.searchParams.get("campaign")??"");
      if(!project || project.network!==network || !campaignBelongs(project.id,campaign))throw new HttpError(404,"No published design for this launch.");
      return json({design:designFor(project.id,campaign)});
    }
    if (route === "quotes") {
      const chain = await getChain();
      const saleId=launchId.parse(request.nextUrl.searchParams.get("sale"));
      const launch=await readLaunch(chain,saleId,detached ? publishedCatalog().find(row=>row.launchId===saleId) ?? null : undefined);
      // A fresh quote lasts one minute at most. The indexer's last block can be older than that.
      try { return json(quoteLaunch(launch, positive.parse(request.nextUrl.searchParams.get("lots")), Math.max(chain.now, Date.now()))); }
      catch (error) { if (error instanceof z.ZodError) throw error; throw new HttpError(409, error instanceof Error ? error.message : "Quote unavailable"); }
    }
    if (route === "positions" && id) {
      rateLimit(request, "receipt-reads", 40);
      const chain = await getChain();
      const saleKey = launchId.parse(request.nextUrl.searchParams.get("sale"));
      const creation = hash.optional().parse(request.nextUrl.searchParams.get("tx") ?? undefined);
      return json(await recoverPosition(chain, saleKey, hash.parse(id), creation));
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
      if (intent.network !== network) throw new HttpError(409, "Transaction belongs to a different network");
      const chain = await getChain().catch(() => null);
      if (!chain) return json({ hash: txHash, status: intent.status === "confirmed" ? "unknown" : intent.status, observation: "unavailable",
        observedAt: intent.observedAt, saleId: intent.evidence.saleId, receipt: intent.evidence.receipt });
      return json(await confirmTransaction(chain, intent));
    }
    if (route === "wallet" && id) {
      const address = paymentAddress.parse(id);
      rateLimit(request, "wallet-reads", 40);
      const chain = await getChain().catch(() => null);
      const vestingProjects = beneficiaryProjects(network, address);
      const [assets, positions, vesting] = await Promise.all([
        chain?.provider.fetchAddressAssets(address).catch(() => null) ?? null,
        walletPositions(chain, network, address),
        Promise.all(vestingProjects.map((project) => beneficiaryVesting(chain, project))),
      ]);
      const activity = userIntents(address, network).map(({ hash, action, status }) => ({ hash, action, status }));
      return json({ address, network, assets, positions, vesting: vesting.filter(Boolean), activity, observedAt: chain?.now ?? null,
        availability: assets === null || positions.some((item) => item.observation === "unavailable") ? "unavailable" : "available" });
    }
    if (route === "rewards" && id) {
      const found = creditsForBuyer(paymentAddress.parse(id), network);
      return json({ credits: found.length ? await reconcileCredits(await getChain().catch(() => null), found) : [] });
    }
    if (route === "auth" && id === "session") return json({ session: readSession(request.cookies.get("nexum-session")?.value) ?? null });
    if (route === "studio") {
      const user = requireSession(request);
      if (user.network !== network) throw new HttpError(409, "Verify your wallet on the selected network");
      const pending = userIntents(user.address, network).filter((intent) => ["initialize", "vesting-lock"].includes(intent.action) &&
        ["submitting", "uncertain", "submitted", "unknown"].includes(intent.status)).slice(0, 10);
      const pendingChain = pending.length ? await getChain().catch(() => null) : null;
      if (pendingChain) await Promise.allSettled(pending.map((intent) => confirmTransaction(pendingChain, intent)));
      const projects = ownedProjects(user).map(project => ({ ...project, credits: creditsForProject(project.id) }));
      const chain = !pending.length && projects.some(project => project.credits.length) ? await getChain().catch(() => null) : pendingChain;
      return json({ projects: await Promise.all(projects.map(async project => {
        const { launchId, credits } = project;
        const stats = launchId ? campaignStats(project.id, launchId) : [];
        const outcome = chain && launchId && credits.length
          ? await saleAt(chain, launchId).readState().then(({ state }) => state.outcome).catch(() => "unknown" as const)
          : "unknown";
        return { ...project, campaigns: projectCampaigns(project.id), ...qualifyCampaign(outcome, credits, stats) };
      })),
        transactions: userIntents(user.address, network).map(({ hash, action, status, evidence }) => ({ hash, action, status, projectId: evidence.projectId })) });
    }
    throw new HttpError(404, "Unknown API route");
  } catch (error) { return failure(error); }
}

const authInput = z.object({ address: paymentAddress, network: chainName });
const signatureInput = z.object({ id: hash, key: z.string().regex(/^(?:[0-9a-f]{2})+$/).max(1024), signature: z.string().regex(/^(?:[0-9a-f]{2})+$/).max(8192) });
const campaignInput = z.object({ name: z.string().trim().min(2).max(70), channel: z.string().trim().min(2).max(40), starts: z.number().int().nonnegative(), ends: z.number().int().positive(), points: z.number().int().min(0).max(1000) }).refine((item) => item.starts < item.ends, "Campaign end must be after its start");

export async function POST(request: NextRequest, context: Context) {
  try{
    ensureSameOrigin(request);
    return await withStudio(()=>write(request,context));
  }catch(error){return failure(error);}
}

async function write(request: NextRequest, context: Context) {
  try {
    const host = hostSettings();
    const { path } = await context.params;
    const [route, id, section] = path;
    if (host.mode === "demo") throw new HttpError(403, "The Demo site uses simulated data.");
    if (host.mainnet || configuredNetwork() === "mainnet") throw new HttpError(403, "Protected launches use a test network.");
    const detached = needsLaunchBackend();
    const backend = detached ? await verifiedLaunchBackend(request) : undefined;
    if (detached && !backend) throw creatorUnavailable();
    if (host.readOnly && route !== "assistant") throw new HttpError(503, "Preprod wallet actions are unavailable on this site.");
    ensureSameOrigin(request);
    const input = await readInput(request);
    if (backend) return await forwardLaunch(request, backend, path, input);
    if(route==="visits"){
      rateLimit(request,"campaign-visits",40);
      const project=projectForLaunch(launchId.parse(id));
      const event=visitInput.parse(input);
      if(!project || project.network!==configuredNetwork() || !campaignBelongs(project.id,event.campaign))throw new HttpError(404,"Unknown campaign");
      noteVisit(project.id,event.campaign,event.session,event.event==="quote");
      return json({ok:true});
    }
    if (route === "auth") {
      rateLimit(request, "wallet-auth", 16);
      if (id === "challenge") {
        const { address, network } = authInput.parse(input);
        if (network !== configuredNetwork()) throw new HttpError(409, "Select the configured test network first");
        return json(challenge(address, network, originFor(request)));
      }
      if (id === "verify") {
        await Crypto.ready();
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
      if (id === "retry") {
        const intent = intentByHash(z.object({ hash }).parse(input).hash);
        if (!intent) throw new HttpError(404, "Transaction is not tracked by NEXUM");
        return json(await retryTransaction(intent), 202);
      }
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
      if(section==="design"){
        const {campaign,design}=designInput.parse(input);
        if(!project.published || !project.launchId || !campaignBelongs(project.id,campaign))throw new HttpError(409,"Select a published project and its campaign.");
        if(BigInt(design.lots)>BigInt(project.terms.capLots))throw new HttpError(400,"Default lots exceed sale capacity.");
        saveDesign(project.id,campaign,design);
        return json({design});
      }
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
