import { expect, test, type BrowserContext } from "@playwright/test";
import { normalizePaymentAddress } from "../src/lib/wallet";

const asset = "cd".repeat(28) + "4e4558";
const url = "/trade?asset=" + asset;

async function fixtures(context: BrowserContext) {
  await context.route("**/exchange/health", r => r.fulfill({ json: { network: "mainnet", providerConfigured: true, readOnly: false } }));
  await context.route("**/market-feed*", r => r.fulfill({ json: [] }));
  await context.route("**/exchange/decimals?*", r => r.fulfill({ json: { network: "mainnet", decimals: { [asset]: 6 } } }));
  await context.route("**/exchange/pool?*", r => r.fulfill({ json: { asset, ref: "ab".repeat(32) + "#0",
    ada: "100000000", min: "50000000", feeA: 30, feeB: 30, observedAt: Date.now() } }));
  const state = { quotes: 0, expired: false };
  await context.route("**/exchange/routes", r => {
    const request = r.request().postDataJSON();
    state.quotes++;
    const expected = state.quotes === 1 ? "3000000" : "3200000";
    return r.fulfill({ json: {
      request, unavailable: [], expiresAt: Date.now() + (state.expired ? -5000 : 30000),
      routes: [{ provider: "Minswap", expected, minimum: String(Number(expected) * 0.995),
        fees: "2000000", deposit: "2000000", impact: 0.1,
        paths: [{ input: request.amount, venues: ["MinswapV2"] }] }],
    } });
  });
  return state;
}

test("Auto rechecks a winning estimate, refuses stale handoffs and preserves direct review", async ({page, context}) => {
  const state = await fixtures(context);
  await page.goto(url);
  const review = page.getByRole("button", { name: "Review Minswap route" });
  await expect(review).toBeEnabled();
  await expect(page.locator(".swap-field output")).toHaveText("3");
  await review.click();
  const dialog = page.getByRole("dialog", { name: "Review Minswap route" });
  await expect(dialog).toContainText("3.2");
  await expect(dialog).toContainText("External trades earn no NEXUM points or Booster credit");
  const link = dialog.getByRole("link", { name: "Continue to Minswap" });
  await expect(link).toHaveAttribute("href", /^https:\/\/minswap\.org\/swap\?/);
  await expect(link).toHaveAttribute("rel", "noopener noreferrer");
  expect(state.quotes).toBe(2);
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  state.expired = true;
  await review.click();
  await expect(page.getByText("Cannot refresh this route.", {exact:false})).toBeVisible();
  await expect(dialog).toHaveCount(0);
  await page.getByRole("button", { name: "Direct", exact: true }).click();
  await expect(page.getByRole("button", { name: "Connect wallet to swap" })).toBeEnabled();
  await expect(review).toHaveCount(0);
});

test("Creator links preserve Auto, exclude external quotes and support removal without changing the pair",async({page,context})=>{
  await fixtures(context);
  const creator=normalizePaymentAddress("61"+"12".repeat(28),"mainnet").address;
  await page.goto(url+"&creator="+creator);
  await expect(page.getByRole("button",{name:"Review Minswap route"})).toBeEnabled();
  await expect(page.getByText(creator,{exact:true})).toBeVisible();
  await expect(page.getByText(/External swaps and self-referrals are excluded/)).toBeVisible();
  await page.getByRole("button",{name:"Direct",exact:true}).click();
  await expect(page.getByText(creator,{exact:true})).toBeVisible();
  await page.getByRole("button",{name:"Remove creator"}).click();
  await expect(page).toHaveURL(url);
  await expect(page.getByText(creator,{exact:true})).toHaveCount(0);
  await page.goto(url+"&creator=invalid");
  await expect(page.getByText(/Creator credit is off/)).toBeVisible();
  await page.getByRole("button",{name:"Remove creator"}).click();
  await expect(page).toHaveURL(url);
});

test("Booster opens on Direct and only requests external quotes when the user opts in", async ({page,context}) => {
  const state = await fixtures(context);
  await page.goto(url + "&booster=sample");
  await expect(page.getByRole("button", {name:"Direct", exact:true})).toHaveAttribute("aria-pressed","true");
  await expect(page.getByRole("button", {name:"Connect wallet to swap"})).toBeEnabled();
  expect(state.quotes).toBe(0);
  await page.getByRole("button", {name:"Auto", exact:true}).click();
  await expect(page.getByRole("button", {name:"Review Minswap route"})).toBeEnabled();
});

test("widget forwards exact atomic input and pins Direct in first-party review", async ({page,context}) => {
  const state = await fixtures(context);
  await page.goto("/widget/swap?asset=" + asset);
  await expect(page.getByText("Minswap · External", {exact:true})).toBeVisible();
  await page.getByRole("button", {name:"Direct", exact:true}).click();
  await page.getByLabel("Pay ADA").fill("5.000001");
  const opening = page.waitForEvent("popup");
  await page.getByRole("button", {name:"Review swap", exact:true}).click();
  const popup = await opening;
  await expect(popup.getByRole("button", {name:"Direct", exact:true})).toHaveAttribute("aria-pressed","true");
  await expect(popup.getByLabel("Pay ADA")).toHaveValue("5.000001");
  expect(new URL(popup.url()).searchParams.get("atomic")).toBe("5000001");
  expect(state.quotes).toBe(1);
});
