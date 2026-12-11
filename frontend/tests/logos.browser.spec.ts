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
  await page.goto("/trade");
  await expect(page.locator(".asset-rail img")).toHaveAttribute("src","/tokens/min.png");
  await expect(page.locator(".swap-coin img")).toHaveCount(2);
  await expect(page.getByText("ADA/USD price history")).toHaveCount(0);
  await expect(page.getByText("Mainnet reference market")).toHaveCount(0);
});
