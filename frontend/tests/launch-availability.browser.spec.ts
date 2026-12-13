import { expect, test } from "@playwright/test";

test("a creator can reopen a virtual launch and refresh an expired contribution quote", async ({ page }) => {
  const posts: string[] = [];
  page.on("request", request => { if (request.method() === "POST" && /\/(api|artwork)\//.test(request.url())) posts.push(request.url()); });
  await page.clock.install();
  await page.goto("/studio/new?demo=1");
  await page.getByLabel("Project name").fill("Garden");
  await page.getByLabel("Ticker").fill("GRDN");
  await page.getByLabel("Project description").fill("Simulated garden tools");
  const next = page.getByRole("button", {name:"Continue",exact:true});
  await next.click();
  await page.getByLabel("On-chain token name").fill("Garden");
  await next.click();
  await next.click();
  await next.click();
  await page.getByRole("button", {name:"Finish simulation"}).click();
  await page.getByRole("link", {name:"Open simulated launch"}).click();
  await expect(page).toHaveURL(/\/launches\/demo-project-[0-9a-f]{32}/);
  await page.reload();
  await expect(page.getByRole("heading", {name:"Garden",exact:true})).toBeVisible();
  await page.getByLabel("Whole lots").fill("3");
  await page.getByRole("button", {name:"Get contribution quote"}).click();
  await expect(page.getByRole("button", {name:"Simulate contribution"})).toBeVisible();
  await page.clock.fastForward(61_000);
  await expect(page.getByText(/This quote expired/)).toBeVisible();
  await expect(page.getByRole("button", {name:"Simulate contribution"})).toHaveCount(0);
  await page.getByRole("button", {name:"Refresh quote"}).click();
  await expect(page.getByLabel("Whole lots")).toHaveValue("3");
  await page.getByRole("button", {name:"Simulate contribution"}).click();
  await expect(page.getByRole("link", {name:"View positions"})).toBeVisible();
  await page.goto("/studio/distribution?demo=1");
  await expect(page.getByLabel("Sample launch")).toHaveValue(/^demo-project-/);
  await expect(page.frameLocator('iframe[title="Demo widget"]').getByRole("heading",{name:"Garden"})).toBeVisible();
  expect(posts).toEqual([]);
});

test("an offline launch API leaves public checkout readable without requesting wallet actions", async ({ page }) => {
  const id = "preprod-v2-" + "ab".repeat(32) + "-0";
  const sale = {
    id,network:"preprod",name:"Garden",symbol:"GRDN",description:"Public profile",status:"open",
    policyId:"",address:"",founder:"",treasury:"",assetNameHex:"",supply:"100",lotTokens:"1",lotLovelace:"2000000",
    minLots:"10",capLots:"100",raisedLots:"2",outstanding:"0",inventory:"100",positionDeposit:"3000000",
    opensAt:Date.now()-10000,closesAt:Date.now()+3600000,observedAt:Date.now(),stateTx:null,claims:[],
  };
  const forbidden: string[] = [];
  await page.route("**/api/**", async route => {
    const path = new URL(route.request().url()).pathname;
    if (/^\/api\/(auth|visits|studio|transactions|wallet|positions|rewards)(\/|$)/.test(path)) forbidden.push(path);
    const json = path === "/api/health" ? {network:"preprod",providerConfigured:true,transactionsEnabled:false} :
      path === "/api/launches" ? {network:"preprod",availability:"available",launches:[sale]} :
      path === "/api/launches/" + id ? sale :
      path === "/api/quotes" ? {saleId:id,network:"preprod",lots:"1",principal:"2000000",deposit:"3000000",allocation:"1",expiresAt:Date.now()+60000} : {};
    await route.fulfill({json});
  });
  await page.goto("/studio");
  await expect(page.getByText(/The launch service is offline/)).toBeVisible();
  await expect(page.getByRole("button",{name:"Verify wallet"})).toHaveCount(0);
  await page.goto("/buy/" + id);
  await expect(page.getByRole("heading",{name:"Launch Passport"})).toBeVisible();
  await page.getByRole("button",{name:"Get contribution quote"}).click();
  await expect(page.getByText(/Quote ready/)).toBeVisible();
  await expect(page.getByRole("button",{name:"Review transaction"})).toHaveCount(0);
  await page.goto("/positions");
  await expect(page.getByText(/The launch service is offline/)).toBeVisible();
  expect(forbidden).toEqual([]);
});
