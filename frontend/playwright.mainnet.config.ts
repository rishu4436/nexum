import { defineConfig } from "@playwright/test";
import shared from "./playwright.config";

const origin="http://127.0.0.1:3189";
export default defineConfig({
  ...shared,
  testMatch: "**/*.mainnet.spec.ts",
  use: {...shared.use,baseURL:origin},
  webServer: {
    command: "node node_modules/next/dist/bin/next start --hostname 127.0.0.1 --port 3189",
    url: origin,
    env: {NEXUM_HOST_MODE:"live",NEXUM_PUBLIC_NETWORK:"mainnet",CARDANO_NETWORK:"mainnet",
      NEXUM_DEMO_ORIGIN:"https://demo.example",NEXUM_READ_ONLY:"false",NEXUM_BOOSTER_MAINNET:"",
      NEXUM_DATA_DIR:".nexum/mainnet-browser",BLOB_READ_WRITE_TOKEN:""},
  },
});
