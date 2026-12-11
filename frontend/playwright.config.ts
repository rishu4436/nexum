import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests",
  testMatch: "**/*.browser.spec.ts",
  timeout: 65_000,
  expect: { timeout: 12_000 },
  fullyParallel: false,
  workers: 1,
  outputDir: ".nexum/browser-results",
  use: {
    baseURL: process.env.NEXUM_BROWSER_ORIGIN || "http://localhost:3000",
    screenshot: "only-on-failure",
    launchOptions: process.env.NEXUM_CHROMIUM ? { executablePath: process.env.NEXUM_CHROMIUM } : {},
  },
});
