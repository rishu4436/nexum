import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { MeshWallet, YaciProvider } from "@meshsdk/core";
import { Address } from "@meshsdk/core-cst";

test("Yaci test bridge restores through Live widget checkout and preserves account boundaries", async ({ browser, baseURL }) => {
  test.skip(!process.env.NEXUM_LIVE_FIXTURE, "Run just verify-app for the live Yaci fixture");
  test.setTimeout(120_000);
  const appOrigin = new URL(baseURL ?? "http://localhost:3000");
  expect(["localhost", "127.0.0.1"]).toContain(appOrigin.hostname);
  const health = await fetch(new URL("/api/health", appOrigin)).then((response) => response.json());
  expect(health).toMatchObject({ network: "yaci", providerConfigured: true });
  const fixture = JSON.parse(readFileSync(process.env.NEXUM_LIVE_FIXTURE!, "utf8")) as { launchId: string; campaign: string };
  const provider = new YaciProvider(process.env.YACI_INDEXER_URL || "http://localhost:8080/api/v1/", process.env.YACI_ADMIN_URL || "http://localhost:10000");
  const mnemonic = MeshWallet.brew();
  const wallet = new MeshWallet({ networkId: 0, fetcher: provider, submitter: provider, key: { type: "mnemonic", words: Array.isArray(mnemonic) ? mnemonic : mnemonic.split(" ") } });
  await wallet.init();
  const receive = await wallet.getChangeAddress();
  for (const ada of ["10", "50", "50"]) await provider.addressTopup(receive, ada);
  const rawAddress = Address.fromBech32(receive).toBytes();
  const context = await browser.newContext({ viewport: { width: 375, height: 812 } });
  let denyEnable = true;
  let denyMessage = true;
  let denyTransaction = true;
  let changed = false;
  let signatures = 0;
  try {
    await context.exposeBinding("nexumYaciWalletTestBridge", async ({ frame }, action: string, arg?: string) => {
      if (new URL(frame.url()).origin !== appOrigin.origin) throw new Error("Test bridge is restricted to the app origin");
      if (action === "enable") { if (denyEnable) throw new Error("Test wallet connection refused"); return true; }
      if (action === "id") return 0;
      if (action === "address") return changed ? "60" + "25".repeat(28) : rawAddress;
      if (action === "utxos") return wallet.getUtxosHex();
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
    await context.addInitScript((origin) => {
      if (window.origin !== origin) return;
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
    }, appOrigin.origin);
    const page = await context.newPage();
    await page.goto(appOrigin.href);
    await page.getByRole("button", { name: "Connect wallet" }).click();
    await page.getByRole("button", { name: "Local Yaci test bridge" }).click();
    await expect(page.getByRole("alert")).toContainText("connection refused");
    denyEnable = false;
    await page.getByRole("button", { name: "Local Yaci test bridge" }).click();
    await expect(page.getByRole("button", { name: "Connected wallet" })).toBeVisible();

    await page.goto(new URL("/studio", appOrigin).href);
    await page.getByRole("button", { name: "Verify wallet" }).click();
    await expect(page.getByRole("alert")).toContainText("message signature refused");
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
    await expect(frame.getByRole("heading", { name: "Yaci Browser Launch" })).toBeVisible();
    await expect(frame.getByText("Local Yaci", { exact: true })).toBeVisible();
    await frame.getByLabel("Whole lots").fill("2");
    await expect(frame.getByRole("link", { name: "Open checkout in this tab" })).toBeVisible();
    const [checkout] = await Promise.all([context.waitForEvent("page"), frame.getByRole("link", { name: "Review on NEXUM" }).click()]);
    await expect(checkout.getByRole("heading", { name: "Yaci Browser Launch" })).toBeVisible();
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
    await review.getByRole("button", { name: "Open wallet to sign" }).click();
    await expect(review.getByRole("alert")).toContainText(/account changed|active wallet changed/i);
    expect(signatures).toBe(0);
    changed = false;
    await review.getByRole("button", { name: "Close" }).click();
    if (!await checkout.getByRole("button", { name: "Connected wallet" }).isVisible()) {
      await checkout.getByRole("button", { name: "Connect wallet" }).click();
      await checkout.getByRole("button", { name: "Local Yaci test bridge" }).click();
    }
    await checkout.getByRole("button", { name: "Review transaction" }).click();
    await review.getByRole("button", { name: "Open wallet to sign" }).click();
    await expect(review.getByText("confirmed", { exact: true })).toBeVisible({ timeout: 45_000 });
    expect(signatures).toBe(1);
    await checkout.reload();
    await checkout.getByRole("button", { name: "Connected wallet" }).click();
    await checkout.getByRole("button", { name: "Disconnect wallet" }).click();
    await expect(checkout.getByRole("button", { name: "Connect wallet" })).toBeVisible();
  } finally {
    await context.close();
  }
});
