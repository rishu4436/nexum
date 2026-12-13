import { expect, test } from "@playwright/test";

test("Mainnet shares Explore and Trade, keeps its feed, wallet and Studio on the correct network",async({page})=>{
  const poolId="ab".repeat(32),asset="cd".repeat(28)+"4e4558";
  const apiCalls:string[]=[];
  page.on("request",r=>{if(new URL(r.url()).pathname.startsWith("/api/"))apiCalls.push(r.url());});
  await page.route("**/exchange/health",r=>r.fulfill({json:{network:"mainnet",providerConfigured:true,readOnly:false}}));
  await page.route("**/exchange/decimals?*",r=>r.fulfill({json:{network:"mainnet",decimals:{[asset]:6}}}));
  await page.route("**/exchange/routes",r=>r.fulfill({json:{request:r.request().postDataJSON(),routes:[],unavailable:[],expiresAt:Date.now()+30000}}));
  await page.route("**/market-feed",r=>r.fulfill({json:[{id:poolId,swapAsset:asset,name:"NEX / ADA",dex:"Minswap",price:"0.14",volume:"1200",liquidity:"34000"}]}));
  await page.route("**/market-feed?*",r=>r.fulfill({json:[]}));
  await page.route("**/exchange/pool?*",r=>r.fulfill({json:{asset,ref:"ab".repeat(32)+"#0",ada:"100000000",min:"50000000",feeA:30,feeB:30,observedAt:Date.now()}}));
  await page.goto("/");
  await expect(page.getByRole("heading",{level:1})).toHaveText("Explore Cardano launches");
  await expect(page.getByRole("navigation",{name:"App navigation"})).toBeVisible();
  await page.getByRole("link",{name:/NEX \/ ADA/}).first().click();
  await expect(page.getByRole("heading",{name:"Swap your assets"})).toBeVisible();
  await expect(page.getByLabel("Swap progress")).toBeVisible();
  await page.getByRole("button",{name:"Connect wallet to swap"}).click();
  await expect(page.getByRole("dialog")).toContainText("Cardano Mainnet");
  await expect(page.getByRole("dialog")).not.toContainText("Cardano Preprod");
  await page.getByRole("button",{name:"Close",exact:true}).click();
  for(const [path,title] of [["/portfolio","Portfolio"],["/rewards","Rewards"],["/studio","Creator Studio"]]){
    await page.goto(path);
    await expect(page.getByRole("heading",{level:1})).toHaveText(title);
  }
  await expect(page.getByRole("link",{name:"Open Preprod Studio"})).toHaveAttribute("href","https://demo.example/studio");
  expect(apiCalls).toEqual([]);
});
