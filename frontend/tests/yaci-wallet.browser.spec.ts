import { readFileSync } from "node:fs";
import { expect, test, type Browser, type BrowserContext } from "@playwright/test";
import { MeshWallet, YaciProvider } from "@meshsdk/core";
import { Address } from "@meshsdk/core-cst";

async function fundWallet(provider: YaciProvider, amount = "50") {
  const mnemonic = MeshWallet.brew();
  const wallet = new MeshWallet({ networkId: 0, fetcher: provider, submitter: provider, key: { type: "mnemonic", words: Array.isArray(mnemonic) ? mnemonic : mnemonic.split(" ") } });
  await wallet.init();
  const address = await wallet.getChangeAddress();
  for (const ada of ["10", amount, amount]) await provider.addressTopup(address, ada);
  const getUtxos = async () => {
    const fetcher = new YaciProvider(process.env.YACI_INDEXER_URL || "http://localhost:8080/api/v1/", process.env.YACI_ADMIN_URL || "http://localhost:10000");
    const snapshot = new MeshWallet({ networkId: 0, fetcher, key: { type: "mnemonic", words: Array.isArray(mnemonic) ? mnemonic : mnemonic.split(" ") } });
    return snapshot.getUtxosHex();
  };
  return { wallet, address, getUtxos };
}

async function installBridge(context: BrowserContext, origin: string, dispatch: (action: string, arg?: string) => Promise<unknown>) {
  await context.exposeBinding("nexumYaciWalletTestBridge", async ({ frame }, action: string, arg?: string) => {
    if (new URL(frame.url()).origin !== origin) throw new Error("Test bridge is restricted to the app origin");
    return dispatch(action, arg);
  });
  await context.addInitScript((allowedOrigin) => {
    if (window.origin !== allowedOrigin) return;
    const injected = window as unknown as { cardano: unknown; nexumYaciWalletTestBridge: (action: string, value?: string) => Promise<unknown> };
    const invoke = injected.nexumYaciWalletTestBridge;
    injected.cardano = { localYaciBridge: {
      name: "Local Yaci test bridge", apiVersion: "test-only",
      isEnabled: async () => localStorage.getItem("local-wallet-authorized") === "yes",
      enable: async () => {
        await invoke("enable");
        localStorage.setItem("local-wallet-authorized", "yes");
        return { getNetworkId: () => invoke("id"), getChangeAddress: () => invoke("address"), getUtxos: () => invoke("utxos"),
          signData: (_address: string, hex: string) => invoke("data", hex), signTx: (cbor: string) => invoke("tx", cbor) };
      },
    } };
  }, origin);
}

async function registerBeneficiaryLock(browser: Browser, origin: string, provider: YaciProvider, beneficiary: string) {
  const { wallet, address, getUtxos } = await fundWallet(provider, "100");
  const context = await browser.newContext();
  let signatures = 0;
  try {
    await installBridge(context, origin, async (action, arg) => {
      if (action === "enable") return true;
      if (action === "id") return 0;
      if (action === "address") return Address.fromBech32(address).toBytes();
      if (action === "utxos") return getUtxos();
      if (action === "data") return wallet.signData(Buffer.from(arg!, "hex").toString("utf8"), address);
      if (action === "tx") { signatures++; return wallet.signTx(arg!, true, false); }
      throw new Error("Unknown test bridge operation");
    });
    const founder = await context.newPage();
    await founder.goto(origin + "/studio");
    await founder.getByRole("main").getByRole("button", { name: "Connect wallet" }).click();
    await founder.getByRole("dialog").getByRole("button", { name: "Local Yaci test bridge" }).click();
    await founder.getByRole("button", { name: "Verify wallet" }).click();
    await expect(founder.getByRole("heading", { name: "Studio overview" })).toBeVisible();
    const now = Number((await provider.get("blocks/latest")).time) * 1000;
    const draft = await context.request.post(origin + "/api/studio/projects", { headers: { Origin: origin }, data: {
      metadata: { name: "Independent beneficiary fixture", symbol: "NEX", description: "Separate founder and beneficiary on the local Yaci chain." },
      terms: { name: "NEX", supply: "1000", lotTokens: "10", lotLovelace: "2000000", minLots: "2", capLots: "10", opensAt: now - 1000,
        closesAt: now + 720_000, treasury: address },
      vesting: { beneficiary, units: "100", startsAt: now - 120_000, endsAt: now - 1000, recoveryAt: now + 600_000 },
    } });
    expect(draft.status()).toBe(201);
    const { id } = await draft.json();
    await founder.goto(origin + "/studio/projects/" + id);
    for (const [reviewLabel, title] of [
      ["Review initialization", "Mint fixed supply and initialize sale"],
      ["Review lock", "Lock the team allocation"],
    ]) {
      await founder.getByRole("button", { name: reviewLabel }).click();
      const dialog = founder.getByRole("dialog", { name: title });
      await dialog.getByRole("button", { name: "Open wallet to sign" }).click();
      await expect(dialog.getByText("confirmed", { exact: true })).toBeVisible({ timeout: 45_000 });
      await dialog.getByRole("button", { name: "Close" }).click();
    }
    await founder.getByRole("button", { name: "Publish launch" }).click();
    await expect(founder.getByRole("link", { name: "Open public launch" })).toBeVisible();
    expect(signatures).toBe(2);
  } finally {
    await context.close();
  }
}

test("Yaci test bridge restores through Live widget checkout and preserves account boundaries", async ({ browser, baseURL }) => {
  test.skip(!process.env.NEXUM_LIVE_FIXTURE, "Run just verify-app for the live Yaci fixture");
  test.setTimeout(260_000);
  const appOrigin = new URL(baseURL ?? "http://localhost:3000");
  expect(["localhost", "127.0.0.1"]).toContain(appOrigin.hostname);
  const health = await fetch(new URL("/api/health", appOrigin)).then((response) => response.json());
  expect(health).toMatchObject({ network: "yaci", providerConfigured: true });
  const fixture = JSON.parse(readFileSync(process.env.NEXUM_LIVE_FIXTURE!, "utf8")) as { launchId: string; campaign: string };
  const provider = new YaciProvider(process.env.YACI_INDEXER_URL || "http://localhost:8080/api/v1/", process.env.YACI_ADMIN_URL || "http://localhost:10000");
  const { wallet, address: receive, getUtxos } = await fundWallet(provider);
  const rawAddress = Address.fromBech32(receive).toBytes();
  const context = await browser.newContext({ viewport: { width: 375, height: 812 } });
  let denyEnable = true;
  let denyMessage = true;
  let denyTransaction = true;
  let changed = false;
  let signatures = 0;
  try {
    await installBridge(context, appOrigin.origin, async (action, arg) => {
      if (action === "enable") { if (denyEnable) throw new Error("Test wallet connection refused"); return true; }
      if (action === "id") return 0;
      if (action === "address") return changed ? "60" + "25".repeat(28) : rawAddress;
      if (action === "utxos") return getUtxos();
      if (action === "data") {
        if (denyMessage) throw new Error("Test message signature refused");
        return wallet.signData(Buffer.from(arg!, "hex").toString("utf8"), receive);
      }
      if (action === "tx") {
        if (denyTransaction) throw new Error("Test transaction signature refused");
        signatures++;
        return wallet.signTx(arg!, true, false);
      }
      throw new Error("Unknown test bridge operation");
    });
    const page = await context.newPage();
    const healthGate = Promise.withResolvers<void>();
    await page.route("**/api/health", async (route) => {
      await healthGate.promise;
      await route.continue();
    }, { times: 1 });
    await page.goto(appOrigin.href);
    await page.getByRole("button", { name: "Connect wallet" }).click();
    const connectDialog = page.getByRole("dialog", { name: "Connect Cardano wallet" });
    const externalWallet = connectDialog.getByRole("button", { name: "Local Yaci test bridge" });
    try {
      await expect(connectDialog.getByRole("status")).toContainText("Identifying the NEXUM network");
      await expect(externalWallet).toBeDisabled();
    } finally {
      healthGate.resolve();
    }
    await externalWallet.click();
    await expect(connectDialog.getByRole("alert")).toContainText("connection refused");
    denyEnable = false;
    await externalWallet.click();
    await expect(page.getByRole("button", { name: "Connected wallet" })).toBeVisible();

    await page.goto(new URL("/studio", appOrigin).href);
    await page.getByRole("button", { name: "Verify wallet" }).click();
    await expect(page.locator("main").getByRole("alert")).toContainText("message signature refused");
    denyMessage = false;
    await page.getByRole("button", { name: "Verify wallet" }).click();
    await expect(page.getByRole("heading", { name: "Studio overview" })).toBeVisible();

    await page.goto(new URL("/?demo=1", appOrigin).href);
    await expect(page.getByText("Demo mode", { exact: true })).toBeVisible();
    await page.goto(process.env.NEXUM_WIDGET_TEST_ORIGIN ?? "http://localhost:4174");
    await page.getByRole("textbox", { name: "Public launch ID" }).fill(fixture.launchId);
    await page.getByRole("textbox", { name: "Campaign ID (optional)" }).fill(fixture.campaign);
    await page.getByRole("button", { name: "Update widget" }).click();
    const frame = page.frameLocator('iframe[title="NEXUM protected sale checkout preview"]');
    await expect(frame.getByRole("heading", { name: "Yaci Browser Launch" })).toBeVisible({ timeout: 30_000 });
    await expect(frame.getByText("Local Yaci", { exact: true })).toBeVisible();
    const [passport] = await Promise.all([context.waitForEvent("page"), frame.getByRole("link", { name: "Launch Passport" }).click()]);
    await expect(passport.getByRole("heading", { name: "Yaci Browser Launch Passport" })).toBeVisible({ timeout: 30_000 });
    await expect(passport.getByText("Demo mode", { exact: true })).toHaveCount(0);
    await expect(passport.getByRole("banner").getByRole("button", { name: "Connected wallet" })).toBeVisible();
    await passport.close();
    const [directCheckout] = await Promise.all([context.waitForEvent("page"), page.getByRole("link", { name: "Open checkout on NEXUM" }).click()]);
    await expect(directCheckout.getByRole("heading", { name: "Yaci Browser Launch" })).toBeVisible({ timeout: 30_000 });
    await expect(directCheckout.getByText("Demo mode", { exact: true })).toHaveCount(0);
    expect(new URL(directCheckout.url()).searchParams.get("campaign")).toBe(fixture.campaign);
    await directCheckout.close();
    await frame.getByLabel("Whole lots").fill("2");
    await expect(frame.getByRole("link", { name: "Open checkout in this tab" })).toBeVisible();
    const [checkout] = await Promise.all([context.waitForEvent("page"), frame.getByRole("link", { name: "Review on NEXUM" }).click()]);
    await expect(checkout.getByRole("heading", { name: "Yaci Browser Launch" })).toBeVisible({ timeout: 30_000 });
    expect(Object.fromEntries(new URL(checkout.url()).searchParams)).toMatchObject({ lots: "2", network: "yaci", campaign: fixture.campaign });
    await expect(checkout.getByText("Demo mode", { exact: true })).toHaveCount(0);
    await expect(checkout.getByRole("button", { name: "Connected wallet" })).toBeVisible();
    await expect(checkout.getByLabel("Whole lots")).toHaveValue("2");

    await checkout.getByRole("button", { name: "Get contribution quote" }).click();
    await checkout.getByRole("button", { name: "Review transaction" }).click();
    const review = checkout.getByRole("dialog", { name: "Lock contribution in escrow" });
    await expect(review.getByText("Exact transaction outputs")).toBeVisible();
    await checkout.evaluate(() => document.fonts.ready);
    expect(await checkout.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
    await review.getByRole("button", { name: "Open wallet to sign" }).click();
    await expect(review.getByRole("alert")).toContainText("transaction signature refused");
    denyTransaction = false;
    changed = true;
    const signButton = review.getByRole("button", { name: "Open wallet to sign" });
    await signButton.dispatchEvent("click");
    await expect(review.getByRole("alert")).toContainText(/account changed|active wallet changed/i);
    expect(signatures).toBe(0);
    changed = false;
    await review.getByRole("button", { name: "Close" }).click();
    await expect(review).toHaveCount(0);
    if (!await checkout.getByRole("button", { name: "Connected wallet" }).isVisible()) {
      await checkout.getByRole("button", { name: "Connect wallet" }).click();
      await checkout.getByRole("button", { name: "Local Yaci test bridge" }).click();
    }
    await checkout.getByRole("button", { name: "Review transaction" }).click();
    const submitGate = Promise.withResolvers<void>();
    await checkout.route("**/api/transactions/submit", async (route) => {
      await submitGate.promise;
      await route.continue();
    }, { times: 1 });
    try {
      await review.getByRole("button", { name: "Open wallet to sign" }).click();
      await expect(review.getByRole("status")).toHaveText("Sending signed transaction…");
    } finally {
      submitGate.resolve();
    }
    await expect(review.getByText("confirmed", { exact: true })).toBeVisible({ timeout: 45_000 });
    expect(signatures).toBe(1);
    await registerBeneficiaryLock(browser, appOrigin.origin, provider, receive);
    await checkout.goto(new URL("/portfolio", appOrigin).href);
    await expect(checkout.getByText("Demo mode", { exact: true })).toHaveCount(0);
    const beneficiary = checkout.locator("article").filter({ hasText: "Independent beneficiary fixture" });
    await expect(beneficiary.getByText("Claimable now")).toBeVisible();
    await beneficiary.getByRole("button", { name: "Claim vested units" }).click();
    const claim = checkout.getByRole("dialog", { name: "Claim vested units" });
    await expect(claim.getByText("Exact transaction outputs")).toBeVisible();
    expect(await checkout.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
    await claim.getByRole("button", { name: "Open wallet to sign" }).click();
    await expect(claim.getByText("confirmed", { exact: true })).toBeVisible({ timeout: 45_000 });
    expect(signatures).toBe(2);
    await claim.getByRole("button", { name: "Close" }).click();
    await expect(beneficiary.getByText("claimed", { exact: true })).toBeVisible();
    const walletRead = "**/api/wallet/" + receive;
    let failPortfolio = true;
    await checkout.route(walletRead, (route) => failPortfolio
      ? route.fulfill({ status: 503, json: { error: "Controlled Portfolio request outage" } })
      : route.continue());
    const refreshPortfolio = checkout.getByRole("button", { name: "Refresh chain data" });
    await checkout.getByRole("button", { name: "Refresh portfolio" }).click();
    await expect(checkout.getByRole("main").getByRole("alert")).toContainText("Controlled Portfolio request outage");
    await expect(beneficiary.getByText("claimed", { exact: true })).toBeVisible();
    failPortfolio = false;
    await refreshPortfolio.click();
    await expect(beneficiary.getByText("claimed", { exact: true })).toBeVisible();
    await expect(checkout.getByText("Controlled Portfolio request outage")).toHaveCount(0);
    await checkout.unroute(walletRead);
    await checkout.reload();
    await checkout.getByRole("button", { name: "Connected wallet" }).click();
    await checkout.getByRole("button", { name: "Disconnect wallet" }).click();
    await expect(checkout.getByRole("banner").getByRole("button", { name: "Connect wallet" })).toBeVisible();
    await expect(checkout.getByRole("heading", { name: "Connect to see your positions" })).toBeVisible();
    await checkout.goto(new URL("/buy/" + fixture.launchId + "?network=preprod", appOrigin).href);
    await expect(checkout.getByRole("heading", { name: "Network mismatch" })).toBeVisible();
  } finally {
    await context.close();
  }
});
