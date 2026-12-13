import {defineConfig} from "@playwright/test";
import shared from "./playwright.config";

const origin="http://localhost:3000";
export default defineConfig({
  ...shared,
  testIgnore:"**/yaci-wallet.browser.spec.ts",
  use:{...shared.use,baseURL:origin},
  webServer:[
    {command:"node node_modules/next/dist/bin/next start --hostname localhost --port 3000",url:origin,
      env:{NEXUM_APP_ORIGIN:origin,NEXUM_HOST_MODE:"both",NEXUM_NUFI_PREPROD:"true",NEXUM_DATA_DIR:".nexum/browser-verification",
        CARDANO_NETWORK:"preprod",NEXUM_PUBLIC_NETWORK:"preprod",NEXUM_LIVE_API_ORIGIN:"",NEXUM_DISCOVERY_CATALOG:""}},
    {command:"node tests/serve-widget.mjs",url:"http://localhost:4174"}
  ],
});
