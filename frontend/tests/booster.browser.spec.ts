import { expect, test } from "@playwright/test";

test("walks through a Booster with no connection, network action or real funds",async({page})=>{
  const writes:string[]=[];
  page.on("request",req=>{if(req.method()==="POST"&&req.url().includes("/boost-api"))writes.push(req.url());});
  await page.setViewportSize({width:375,height:820});
  await page.goto("/boosters");
  await page.getByRole("link",{name:"Try Booster"}).click();
  await page.getByRole("button",{name:"Join campaign"}).click();
  await page.getByRole("button",{name:"Simulate purchase"}).click();
  await expect(page.locator(".boost-number")).toHaveText("4,000 ARC");
  await page.getByRole("button",{name:"Advance to phase 2"}).click();
  await page.getByRole("button",{name:"Simulate purchase"}).click();
  await page.getByRole("button",{name:"Advance to claims"}).click();
  await page.getByRole("button",{name:"Claim reward"}).click();
  await expect(page.getByText("Added to your practice balance")).toBeVisible();
  await expect(page.getByRole("button",{name:"Claim reward"})).toHaveCount(0);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  expect(writes).toEqual([]);
});
test("Preprod shows the one-time test ADA fee and separate reserve",async({page})=>{
  await page.route("**/boost-api",r=>r.fulfill({json:{network:"preprod",campaigns:[],enabled:false,fee:"100000000"}}));
  await page.route(/\/(api|exchange)\/health$/,r=>r.fulfill({json:{network:"preprod",providerConfigured:true,readOnly:false}}));
  await page.goto("/boosters/new");
  await expect(page.getByText("100 tADA",{exact:true})).toBeVisible();
  await expect(page.getByText("3 tADA",{exact:true})).toBeVisible();
  await expect(page.getByText(/NEXUM takes 0% of the reward pool/)).toBeVisible();
});

test("practice founders customize budgets and task count",async({page})=>{
  await page.goto("/boosters/new?demo=1");
  await expect(page.getByLabel("Token asset ID")).toHaveValue("demo-arc");
  await expect(page.getByText("Free practice",{exact:true})).toBeVisible();
  await page.getByLabel("Campaign name").fill("Garden club");
  await page.getByLabel("Phase 1 purchases").fill("2");
  await page.getByLabel("Phase 1 · ARC").fill("125");
  await page.getByLabel("Phase 2 · ARC").fill("250");
  await page.getByRole("button",{name:"Start practice campaign"}).click();
  await expect(page.getByRole("heading",{name:"Garden club"})).toBeVisible();
  await page.getByRole("button",{name:"Join campaign"}).click();
  await page.getByRole("button",{name:"Simulate purchase"}).click();
  await expect(page.getByText("1 / 2 verified")).toBeVisible();
  await page.getByRole("button",{name:"Simulate purchase"}).click();
  await page.getByRole("button",{name:"Advance to phase 2"}).click();
  await page.getByRole("button",{name:"Advance to claims"}).click();
  await expect(page.locator(".boost-number")).toHaveText("125 ARC");
  await page.getByRole("button",{name:"Claim reward"}).click();
  await page.reload();
  await expect(page.getByText("Added to your practice balance")).toBeVisible();
});

test("custom phase dates and USD thresholds apply to practice rewards",async({page})=>{
  await page.goto("/boosters/new?demo=1");
  await page.getByLabel("Campaign name").fill("Weekly challenge");
  await page.getByLabel("Phase 1 days").fill("1");
  await page.getByLabel("Phase 2 days").fill("1");
  await page.getByLabel("Phase 2 purchases").fill("2");
  await page.getByLabel("Phase 2 minimum USD per purchase").fill("9");
  await page.getByLabel("Phase 2 separate UTC days").check();
  await page.getByRole("button",{name:"Start practice campaign"}).click();
  await expect(page.getByText(/Phase 2 needs at least 2 days/)).toBeVisible();
  await page.getByLabel("Phase 2 days").fill("3");
  await page.getByRole("button",{name:"Start practice campaign"}).click();
  await expect(page.locator(".boost-task").last()).toContainText("3 days · 2 purchases of at least $9 each on separate UTC days");
  await page.getByRole("button",{name:"Join campaign"}).click();
  await page.getByRole("button",{name:"Simulate purchase"}).click();
  await page.getByRole("button",{name:"Advance to phase 2"}).click();
  await page.getByRole("button",{name:"Simulate purchase"}).click();
  await expect(page.getByRole("button",{name:"Simulate purchase"})).toHaveCount(0);
  await page.getByRole("button",{name:"Next UTC day"}).click();
  await page.getByRole("button",{name:"Simulate purchase"}).click();
  await expect(page.getByText("2 / 2 verified")).toBeVisible();
  await page.getByRole("button",{name:"Advance to claims"}).click();
  await expect(page.locator(".boost-number")).toHaveText("10,000 ARC");
});
