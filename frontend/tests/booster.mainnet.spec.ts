import {expect,test} from "@playwright/test";

test("Mainnet Booster keeps the launch API separate and blocks unapproved funding",async({page,request})=>{
  const response=await request.get("/boost-api");
  expect(response.ok()).toBeTruthy();
  expect(await response.json()).toMatchObject({network:"mainnet",enabled:false,fee:"100000000"});
  await page.route("**/exchange/health",r=>r.fulfill({json:{network:"mainnet",providerConfigured:true,readOnly:false}}));
  await page.goto("/boosters");
  await page.getByRole("link",{name:"Create campaign"}).click();
  await expect(page.getByText("100 ADA",{exact:true})).toBeVisible();
  await expect(page.getByText("3 ADA",{exact:true})).toBeVisible();
  await expect(page.getByText(/NEXUM takes 0% of the reward pool/)).toBeVisible();
  await expect(page.getByText(/Funding is closed/)).toBeVisible();
  await page.getByRole("link",{name:"Preview a sample campaign"}).click();
  await expect(page.getByRole("button",{name:"Join campaign"})).toBeVisible();
  await page.getByRole("button",{name:"Customize practice"}).click();
  await page.getByLabel("Campaign name").fill("Daily challenge");
  await page.getByLabel("Phase 1 days").fill("4");
  await page.getByLabel("Phase 1 purchases").fill("2");
  await page.getByLabel("Phase 1 separate UTC days").check();
  await page.getByRole("button",{name:"Start practice campaign"}).click();
  await expect(page.locator(".boost-task").first()).toContainText("4 days");
  await expect(page.locator(".boost-task").first()).toContainText("on separate UTC days");
  await page.goto("/rewards");
  await expect(page.getByText("Mainnet referral campaign",{exact:true})).toBeVisible();
  await expect(page.getByText("Preprod referral campaign",{exact:true})).toHaveCount(0);
  await page.getByRole("link",{name:"Open Booster"}).click();
  await expect(page.getByRole("heading",{level:1})).toHaveText("Booster");
});
