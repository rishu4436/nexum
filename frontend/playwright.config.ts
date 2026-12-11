import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests",
  testMatch: "**/*.browser.spec.ts",
  timeout: 35_000,
  fullyParallel: false,
  outputDir: ".nexum/browser-results",
  use: {
    baseURL: process.env.NEXUM_BROWSER_ORIGIN || "http://localhost:3000",
    launchOptions: process.env.NEXUM_CHROMIUM ? { executablePath: process.env.NEXUM_CHROMIUM } : {},
  },
});
