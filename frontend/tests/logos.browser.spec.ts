import { MIN } from "../src/lib/swap";
import { expect,test } from "@playwright/test";
test("Studio keeps Demo images in this tab and rejects files with invalid contents",async({page})=>{
  const uploads:string[]=[];
  page.on("request",r=>{if(r.url().includes("/artwork/upload"))uploads.push(r.url());});
  await page.goto("/studio/new?demo=1");
  const input=page.getByLabel("Token logo file");
  await input.setInputFiles("public/tokens/min.png");
  await expect(page.getByRole("button",{name:"Replace logo"})).toBeVisible();
  await page.reload();
  await expect(page.locator(".logo-upload img")).toHaveAttribute("src",/^data:image\/png;base64,/);
  await page.getByRole("button",{name:"Remove logo"}).click();
  await input.setInputFiles({name:"bad.png",mimeType:"image/png",buffer:Buffer.from("invalid")});
  await expect(page.getByText("The file is not a supported image.")).toBeVisible();
  expect(uploads).toEqual([]);
});
test("Trade displays exact logos and only its selected pool history",async({page})=>{
  const pool={asset:MIN,ref:"ab".repeat(32)+"#0",ada:"100000000",min:"5000000000",feeA:30,feeB:30,observedAt:1700000000000};
  await page.route(/\/(api|exchange)\/health$/,r=>r.fulfill({json:{network:"preprod",providerConfigured:true}}));
  await page.route("**/api/launches",r=>r.fulfill({json:{network:"preprod",availability:"available",launches:[]}}));
  await page.route("**/exchange/markets",r=>r.fulfill({json:[pool]}));
  await page.route("**/exchange/pool?*",r=>r.fulfill({json:pool}));
  await page.route("**/exchange/history?*",r=>{
    expect(new URL(r.request().url()).searchParams.get("asset")).toBe(MIN);
    return r.fulfill({json:[{time:1700000000000,price:0.02,volume:5}]});
  });
  await page.goto("/trade");
  await expect(page.locator(".asset-rail img")).toHaveAttribute("src","/tokens/min.png");
  await expect(page.locator(".swap-coin img").first()).toHaveAttribute("src","/tokens/ada.png");
  await expect(page.locator(".swap-coin img").last()).toHaveAttribute("src","/tokens/min.png");
  await expect(page.getByRole("img",{name:"MIN price candles in ADA"})).toBeVisible();
  await expect(page.getByText("ADA/USD price history")).toHaveCount(0);
  await expect(page.getByText("Mainnet reference market")).toHaveCount(0);
});

test("Demo chart times use the same UTC scale across time zones",async({browser})=>{
  const page=await browser.newPage({timezoneId:"Asia/Kolkata",locale:"en-IN"});
  try{
    const errors:string[]=[];
    page.on("pageerror",error=>errors.push(error.message));
    await page.goto("/trade?demo=1");
    await expect(page.locator(".chart-values").first()).toContainText(/\d{2}:\d{2} UTC/);
    await expect(page.locator(".ohlc").first()).toBeVisible();
    expect(errors).toEqual([]);
  }finally{await page.close();}
});
