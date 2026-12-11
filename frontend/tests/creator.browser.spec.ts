import {test,expect} from "@playwright/test";

test("a branded Magic Link carries the channel and credits only a simulated contribution",async({page,context})=>{
  const writes:string[]=[];
  context.on("request",req=>{
    if (req.method()==="POST" && /\/(api|exchange|artwork)\//.test(req.url())) writes.push(new URL(req.url()).pathname);
  });
  await page.goto("/studio/campaigns?demo=1");
  await page.getByLabel("Campaign name").fill("Arc bulletin");
  await page.getByLabel("Channel",{exact:true}).fill("Newsletter");
  await page.getByRole("button",{name:"Create campaign"}).click();
  await page.getByRole("link",{name:/Design checkout/}).click();
  const channel=page.getByRole("combobox",{name:"Campaign"});
  await expect(channel).toHaveValue(/^d-/);
  await page.getByLabel("Widget type").selectOption("floating");
  await page.getByLabel("Placement").selectOption("left");
  await page.getByLabel("Button style").selectOption("outline");
  await page.getByLabel("Default lots").fill("2");
  await page.getByRole("button",{name:"Use #ff91bf"}).click();
  await page.getByLabel("Campaign banner file").setInputFiles("public/tokens/min.png");
  await expect(page.getByAltText("Campaign banner")).toBeVisible();
  await page.getByRole("button",{name:"Save design"}).click();
  await expect(page.getByText(/Saved in this browser/)).toBeVisible();
  await expect(page.getByLabel("Embed snippet")).toHaveValue(/mode="floating" corner="left" icon="outline"/);
  await expect(page.locator("#launch-qr")).toBeVisible();
  const checkout=context.waitForEvent("page");
  await page.getByRole("link",{name:"Open checkout"}).click();
  const buyer=await checkout;
  await expect(buyer.getByRole("heading",{name:"Arcline Protocol"})).toHaveCount(1);
  await expect(buyer.getByLabel("Whole lots")).toHaveValue("2");
  expect(Object.fromEntries(new URL(buyer.url()).searchParams)).toMatchObject({network:"demo",demo:"1",campaign:await channel.inputValue(),accent:"#ff91bf"});
  await buyer.reload();
  await buyer.getByRole("button",{name:"Get contribution quote"}).click();
  await buyer.getByRole("button",{name:"Simulate contribution"}).click();
  await expect(buyer.getByRole("link",{name:"View positions"})).toBeVisible();
  await page.goto("/studio/analytics?demo=1");
  const row=page.getByRole("row").filter({hasText:"Arc bulletin"});
  await expect(row.getByRole("cell")).toHaveText([/Newsletter/,"1","1","1","1","20 ADA","0"]);
  await page.getByRole("button",{name:"Demo wallet"}).click();
  const wallet=page.getByRole("dialog");
  await expect(wallet.getByText(/Virtual balance/)).toBeVisible();
  await wallet.getByRole("button",{name:"Positions"}).click();
  await expect(wallet.getByText("20 ADA")).toBeVisible();
  await expect(wallet.getByText("Continue with Google")).toHaveCount(0);
  expect(writes).toEqual([]);
});

test("floating widget carries both handoffs, closes and rejects a mismatched network", async({page})=>{
  await page.goto(process.env.NEXUM_WIDGET_TEST_ORIGIN||"http://localhost:4174");
  const widget=page.locator("nexum-widget");
  await widget.evaluate(element=>{
    for(const [key,value] of Object.entries({mode:"floating",corner:"left",theme:"light",campaign:"spring", "default-amount":"3"})) element.setAttribute(key,value);
  });
  const toggle=page.getByRole("button",{name:"Toggle NEXUM launch"});
  await toggle.click();
  const direct=page.getByRole("link",{name:"Open checkout on NEXUM"});
  await expect(direct).toBeVisible();
  expect(Object.fromEntries(new URL((await direct.getAttribute("href"))!).searchParams)).toMatchObject({network:"demo",lots:"3",campaign:"spring"});
  const frame=page.frameLocator("iframe");
  for(const [name,path] of [["Review on NEXUM","buy"],["Launch Passport","passport"]]){
    const href=await frame.getByRole("link",{name}).getAttribute("href");
    const link=new URL(href!,"https://example.com");
    expect(link.pathname).toEqual("/"+path+"/demo-arc");
    expect(Object.fromEntries(link.searchParams)).toMatchObject({network:"demo",demo:"1",campaign:"spring",lots:"3",theme:"light"});
  }
  await toggle.click();
  await expect(page.getByRole("dialog")).toBeHidden();
  await widget.evaluate(element=>element.setAttribute("network","preprod"));
  await expect(widget).toContainText("check the launch ID and network");
});
