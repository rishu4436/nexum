import { expect, test } from "@playwright/test";

test("public Explore and isolated buyer refund journey", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const health = await page.request.get("/api/health");
  expect(health.ok()).toBeTruthy();
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Explore Cardano launches" })).toBeVisible();
  await page.getByRole("button", { name: "Try demo", exact: true }).click();
  await expect(page.getByText("Demo mode", { exact: true })).toBeVisible();
  await page.getByRole("article").filter({ hasText: "Arcline Protocol" }).getByRole("link", { name: "View launch" }).click();
  await expect(page.getByRole("heading", { name: "Launch Passport" })).toBeVisible();
  await page.getByLabel("Whole lots").fill("2");
  await page.getByRole("button", { name: "Get contribution quote" }).click();
  await expect(page.getByText("100 ARC")).toBeVisible();
  await page.getByRole("button", { name: "Simulate contribution" }).click();
  await page.getByRole("link", { name: "View positions" }).click();
  await page.getByRole("button", { name: "Simulate failed-sale refund" }).click();
  await expect(page.getByText("refunded", { exact: true })).toBeVisible();
  await expect(page.getByRole("cell", { name: "2,500 ADA", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Exit demo" }).click();
  await expect(page.getByRole("heading", { name: "Connect to see your positions" })).toBeVisible();
  expect(errors).toEqual([]);
});

for (const width of [320, 375, 390]) test("mobile navigation, source boundaries, and wallet availability at " + width, async ({ page }) => {
  await page.setViewportSize({ width, height: 812 });
  await page.goto("/");
  await expect(page.getByRole("navigation", { name: "Mobile navigation" })).toBeVisible();
  await page.getByRole("navigation", { name: "Mobile navigation" }).getByRole("link", { name: "Trade" }).click();
  await expect(page.getByRole("heading", { name: "Trade", exact: true })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  await page.getByRole("button", { name: "Connect wallet", exact:true }).click();
  await expect(page.getByRole("dialog", { name: "Connect Cardano wallet" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  await expect(page.getByRole("button", { name: "Continue with Google" })).toBeVisible();
  await expect(page.getByText("No CIP-30 extension detected in this browser.")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test.describe("mobile Studio", () => {
  test.use({ isMobile: true, hasTouch: true, viewport: { width: 390, height: 844 } });

  test("keeps the wallet chooser inside the visible viewport", async ({ page }) => {
    await page.goto("/studio");
    await page.evaluate(() => document.fonts.ready);
    await page.getByRole("banner").getByRole("button", { name: "Connect wallet", exact:true }).click();
    const dialog = page.getByRole("dialog", { name: "Connect Cardano wallet" });
    const google = dialog.getByRole("button", { name: "Continue with Google" });
    await expect(google).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  });
});

test("external widget renders and opens first-party checkout", async ({ page, context }) => {
  await page.goto(process.env.NEXUM_WIDGET_TEST_ORIGIN || "http://localhost:4174");
  const frame = page.frameLocator('iframe[title="NEXUM protected sale checkout preview"]');
  await expect(frame.getByRole("heading", { name: "Arcline Protocol" })).toBeVisible();
  await frame.getByLabel("Whole lots").fill("3");
  await expect(frame.getByText("150 ARC")).toBeVisible();
  const popupPromise = context.waitForEvent("page");
  await frame.getByRole("link", { name: "Review on NEXUM" }).click();
  const popup = await popupPromise;
  await expect(popup).toHaveURL(/\/buy\/demo-arc\?/);
  expect(Object.fromEntries(new URL(popup.url()).searchParams)).toMatchObject({ lots: "3", network: "demo", demo: "1" });
  await expect(popup.getByLabel("Whole lots")).toHaveValue("3");
});

test("directory preserves selections and updates the quote on quantity changes", async ({page})=>{
  await page.goto("/?demo=1");
  const search=page.getByLabel("Search launches");
  await page.getByRole("button",{name:"Save Arcline Protocol"}).click();
  await page.getByRole("button",{name:"Saved",exact:true}).click();
  await expect(page.locator(".sale-row:not(.labels)")).toHaveCount(1);
  await search.fill("ARC");
  await search.press("ArrowDown");
  await search.press("Enter");
  await page.getByLabel("Add one lot").click();
  await expect(page.getByText("100 ARC",{exact:true})).toBeVisible();
  await expect(page.getByText("23 ADA",{exact:true})).toHaveCount(2);
  await page.goBack();
  await expect(search).toHaveValue("ARC");
  await expect(page.getByRole("button",{name:"Saved",exact:true})).toHaveAttribute("aria-pressed","true");
  await page.getByRole("button",{name:"Filters"}).click();
  await page.getByLabel("From (ADA per lot)").fill("10");
  await page.getByLabel("To (ADA per lot)").fill("5");
  await expect(page.getByRole("button",{name:"Apply filters"})).toBeDisabled();
});

test("demo creator can preview a supply split and a widget without authentication",async({page})=>{
  await page.goto("/studio/new?demo=1");
  await page.getByLabel("Project name").fill("Garden");
  await page.getByLabel("Ticker").fill("GRDN");
  await page.getByLabel("Project description").fill("Community garden tools");
  await page.getByRole("button",{name:"Continue"}).click();
  await page.getByLabel("On-chain token name").fill("Garden");
  await expect(page.getByText("90,000",{exact:true})).toHaveCount(2);
  await page.getByRole("link",{name:"Distribution",exact:true}).click();
  await expect(page.frameLocator('iframe[title="Demo widget"]').getByLabel("Whole lots")).toBeVisible();
  await expect(page.getByRole("button",{name:"Connect wallet"})).toHaveCount(0);
});

test("the mobile quote action never covers the lot selector",async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await page.goto("/launches/demo-arc?demo=1");
  const input=page.getByLabel("Whole lots");
  await input.fill("2");
  const field=await input.boundingBox();
  const action=await page.getByRole("button",{name:"Get contribution quote"}).boundingBox();
  expect(action!.y).toBeGreaterThan(field!.y+field!.height);
});
