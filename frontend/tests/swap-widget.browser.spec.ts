import { expect,test } from "@playwright/test";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { MIN } from "../src/lib/swap";

test("a third-party token site can quote in place and open a matching first-party review",async({page,context,baseURL})=>{
  const app=baseURL!;
  const pool={asset:MIN,ref:"ab".repeat(32)+"#0",ada:"100000000",min:"5000000000",feeA:30,feeB:30,observedAt:1700000000000};
  await context.route(/\/(api|exchange)\/health$/,r=>r.fulfill({json:{network:"preprod",providerConfigured:true,readOnly:false}}));
  await context.route("**/exchange/pool?*",r=>r.fulfill({json:pool}));
  const server=createServer((_request,response)=>{
    response.writeHead(200,{"Content-Type":"text/html"});
    response.end('<iframe title="NEXUM token swap" sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox" src="'+app+'/widget/swap?asset='+MIN+'"></iframe>');
  });
  await new Promise<void>(resolve=>server.listen(0,"127.0.0.1",resolve));
  const partner="http://127.0.0.1:"+(server.address() as AddressInfo).port+"/independent-token-site";
  try {
    await page.goto(partner);
    const frame=page.frameLocator("iframe");
    await frame.getByLabel("Pay tADA").fill("7.5");
    await expect(frame.getByText(/Minimum received/)).toBeVisible();
    const popup=context.waitForEvent("page");
    await frame.getByRole("button",{name:"Review swap",exact:true}).click();
    const approval=await popup;
    await expect(approval).toHaveURL(/\/swap-review\?/);
    expect(new URL(approval.url()).origin).toBe(new URL(app).origin);
    await expect(approval.getByLabel("Pay tADA")).toHaveValue("7.5");
    await expect(approval.locator("code.break").first()).toHaveText(MIN);
    await approval.getByRole("button",{name:"Connect to review"}).click();
    await expect(approval.getByRole("dialog")).toBeVisible();
    await expect(page).toHaveURL(partner);
    const nonce=new URL(approval.url()).searchParams.get("channel")!;
    const message={type:"nexum:swap-status",asset:MIN,nonce,hash:"cd".repeat(32),state:"Order placed"};
    await page.evaluate(m=>window.frames[0].postMessage(m,"*"),message);
    await expect(frame.getByRole("heading",{name:"Order placed"})).toHaveCount(0);
    // Exercise the receipt transport separately from signing evidence.
    await approval.evaluate(m=>window.opener.postMessage(m,location.origin),message);
    await expect(frame.getByRole("heading",{name:"Order placed"})).toBeVisible();
  } finally { server.closeAllConnections();server.close(); }
});

test("widget builder emits a pair-specific iframe and requires a valid asset ID",async({page})=>{
  await page.goto("/widgets?asset="+MIN);
  await expect(page.getByLabel("Website embed")).toHaveValue(new RegExp("/widget/swap\\?asset="+MIN));
  await page.getByLabel("Token asset ID").fill("INVALID");
  await expect(page.getByText("Enter a valid Cardano asset ID to preview the widget.")).toBeVisible();
  await expect(page.locator("iframe")).toHaveCount(0);
});
