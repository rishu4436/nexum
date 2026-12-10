import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Both integration suites fund wallets from the same Yaci faucet UTxO.
    fileParallelism: !process.env.INDEXER_URL,
  },
});
