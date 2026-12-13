# Verify NEXUM on Cardano Preprod

In the [Demeter console](https://console.demeter.run), create a Cardano **Preprod** Blockfrost-compatible port and copy the port's API key. Put the settings below in the ignored `frontend/.env.local` using [the environment example](../frontend/.env.example).

```dotenv
CARDANO_NETWORK=preprod
CARDANO_PROVIDER=demeter
DEMETER_API_KEY=
```

Paste the port key after the equals sign. The server uses the Demeter Preprod endpoint with its authentication header. A persistent Preprod server needs durable storage for `NEXUM_DATA_DIR`. The hosted Studio below uses a private snapshot. [Demeter API documentation](https://demeter.run/docs/blockfrost)

When the Preprod frontend is hosted separately, set `NEXUM_LIVE_API_ORIGIN` on the frontend server to the original HTTPS backend origin and set `NEXUM_APP_ORIGIN` on the backend to the canonical public frontend origin. The browser keeps the same-origin API and session cookie. Give the backend persistent storage before enabling transactions.

Run `just frontend` from the repository root. Use separate funded Preprod founder, buyer, beneficiary and resolver accounts, with enough test ADA for fees, deposits and collateral. Review each transaction in the selected browser wallet before approving it.

Set `NEXUM_NUFI_PREPROD=true` for an authorized Preprod application origin before the Next.js build and at runtime. The pinned NuFi SDK loads `https://wallet-testnet-staging.nu.fi` and requests Google through its CIP-30 provider. NuFi documents localhost support and mainnet domain allowlisting. Confirm hosted Preprod eligibility and any commercial terms with NuFi before a hosted rollout. [Official NuFi integration instructions](https://nufi.gitbook.io/developer-docs/nuficonnect-single-sign-on-sdk-for-cardano-dapps/instructions)

## Verified Preprod launch

The [Genesis deployment record](../README.md#cardano-preprod-deployments) links the mint, lock, successful finalization, three buyer settlements and full vesting claim. The failed-sale refund has [local Yaci evidence](STATUS.md#release-checks). A public failed-sale refund, wallet-by-wallet sign-off and a funded Booster rehearsal remain separate checks.

## Wallet evidence

Choose **Continue with Google**, then wait for the NuFi panel. Select **Allow** inside NuFi to open Google account selection. On desktop the panel opens in the lower-left corner. On narrow screens it can take over the viewport.

| Wallet or path | Implemented | Evidence required for Preprod approval |
| --- | --- | --- |
| NuFiConnect Google | Official SDK 0.7.1, responsive iframe and application-controlled sign-out | Authorized Google account, working OAuth on the chosen origin, funded embedded wallet, Studio proof and transaction approvals in Chromium. Android Chrome requires a device run. |
| Eternl | Discovered CIP-30 extension, shared adapter | Installed extension set to Preprod, funded wallet, recorded version and user-approved signatures. |
| Lace | Discovered CIP-30 extension, shared adapter | Installed extension set to Preprod, funded wallet, recorded version and user-approved signatures. |
| Other CIP-30 extensions | Generic discovery with required capabilities checked | Individual wallet and browser evidence. |
| Mesh headless wallet and explicit browser test bridge | Local Yaci fixtures | The fixtures exercise application paths on an ephemeral local chain. |

1. Open Studio and sign the one-time login challenge. Draft two fixed-price sales with a short valid window and a reachable target. Add team vesting to one launch.
2. Review, sign and confirm the mint and vesting lock. Publish both launch pages and copy their Passport links.
3. From an external widget host, follow the first-party checkout. Contribute enough to reach the target in one sale. Keep the other below its target.
4. After close, finalize both sales. Claim tokens on the successful sale and refund the failed sale from the buyer's wallet. Verify the exact treasury output in the successful transaction and the full principal and deposit in the refund.
5. Connect the separate beneficiary to Portfolio, find the original lock and confirm the claim. Confirm locker recovery separately as configured. Record the public explorer links, policy IDs, validator addresses, output references, browser and wallet versions, and confirmations against the exact release commit.

## Provider and recovery evidence

1. Check `/api/health` for Preprod configuration and `/api/ready` for network magic 1, a recent indexed block and usable protocol parameters through the server adapter.
2. Confirm address UTxOs, transaction output references, inline datum and datum CBOR by hash. For a spent output, verify the original output's spending hash and match the spending transaction's input to that exact output reference.
3. Build a protected contribution or vesting claim to exercise transaction evaluation. A successful signing review needs execution budgets. Record the original hash, review and approve it in the wallet, then verify the provider acknowledged the same hash and the index lists the expected output and a valid transaction.
4. Keep a signed intent pending while a transaction or its outputs are temporarily missing. The ledger validity bound limits re-broadcast of the stored bytes. Once the bound closes, keep polling the original hash. A public index 404 alone cannot expire signed work.

Demeter can return empty 401 and 429 responses. The server backs off after throttling. Evaluation uses ten requests of the port allowance. Address and epoch data can lag around 20 seconds. Transaction, script and asset reads may be cached for several minutes. Confirm related indexes agree before treating an output as spent. [Demeter quotas and caching](https://demeter.run/docs/blockfrost#rate-limits)

Authorized Preprod reads verified network magic 1, the current chain tip, protocol parameters and Plutus cost models. Public transaction `790af2a49203104cdfd4dc8cf26c17ba96bd6f23931e78f0b8799dd1749539d5` demonstrated populated live UTxO reads, inline datum and CBOR retrieval, and a spending input matching `7dd2a81333a4399771348266650607daa28cee873be4d55f9668e9df2dfc64ed#1` in address history. Record NEXUM-signed Preprod transactions separately from these provider checks and the [local Yaci evidence](STATUS.md).

Koios can be evaluated later as an independent Preprod read source. Reconcile conflicting results before using either provider to release a signed intent. The current app uses Demeter for public reads and submission. [Cardano Koios documentation](https://developers.cardano.org/docs/get-started/koios/)

### Hosted Studio on Preprod

The demo uses `NEXUM_STUDIO_STORAGE=private-blob` with the demo project's private store. Both network settings must select Preprod. Use one active writer for the launch database. Keep the prior service offline while this copy is active. To switch back, migrate the latest data before routing requests.

The one-time import in `frontend/scripts/restore-preprod.mjs` checks the expected store, copies the original SQLite database, removes sessions, challenges and the separate exchange ledger, then verifies the compressed snapshot on readback. It requires `NEXUM_EXPECT_STORE` and an explicit `--initialize` for the first upload. Never overwrite a live database with a historical copy.

Each request uses a temporary local copy of the private snapshot. Writes require a matching storage version. A conflict requires refreshing, and a signed transaction reservation is persisted before submission. A missing snapshot never creates an empty launch database. This setup is intended for low-volume Preprod use.

Run `node frontend/scripts/check-hosted-studio.mjs` from the repository root after a demo release. It checks the original Genesis mint and Passport, signs a challenge with a disposable empty payment key, verifies the Studio session and signs out. No funds are involved.

### Keeping public discovery online while the creator API is offline

The opt-in `src/lib/server/launch-restore.test.ts` reads only published rows from the original Preprod database in `NEXUM_DATA_DIR`. Run it with `NEXUM_CHECK_CATALOG=1` from the frontend. It recreates those public profiles in temporary storage, verifies the authenticated launch and Passport against Preprod, and checks that an anonymous Studio request returns HTTP 401. It does not restore a public connection or migrate sessions. Check the backend's `NEXUM_APP_ORIGIN` against the Preprod frontend origin before use. A Mainnet frontend hostname there will cause the Preprod wallet challenge to fail.

Keep `NEXUM_DISCOVERY_CATALOG` on the Preprod Demo frontend as a nonempty JSON array of published Preprod project profiles. Each entry contains the launch ID, public founder address, published metadata, mint transaction, and optional published vesting terms and output reference. While the original API is offline, the frontend uses this list and checks sale and vesting state against Demeter. Studio, wallet history and sale transactions return HTTP 503. The independent exchange and referral ledger continue serving Preprod.

The frontend probes the configured HTTPS backend without forwarding cookies or following redirects. Its Preprod health must explicitly report a configured provider and enabled transactions, its readiness check must pass, and its public directory must contain every catalog launch ID. The result is cached for 15 seconds per server process. The next request after the cache expires can reconnect to the original service. The frontend never creates a replacement launch database on Vercel or retries a forwarded transaction automatically.

Keep the fallback catalog in place during recovery. Verify ownership of the configured origin and its original persistent data before making the service reachable. Matching public IDs helps detect a missing database and cannot establish ownership of a hostname. Check the catalog, Passport, authenticated Studio routing and a known project before promotion. Set `NEXUM_READ_ONLY=true` to explicitly disable writes for maintenance.
