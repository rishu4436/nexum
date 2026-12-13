# NEXUM changelog

## Unreleased

- Restored hosted Preprod Studio with conditional updates to private storage and a signed session check.
- Added automatic Mainnet quote comparison and retained direct order review and tracking.
- Added two-phase Booster campaigns, configurable purchase amounts, counts, durations and separate UTC dates. Set the fixed sponsor fee to 100 ADA per funded campaign with no cut of the reward pool. Mainnet funding remains disabled.
- Published Genesis settlement and vesting receipts, a four-minute demo and the [business pitch](docs/NEXUM-Pitch.pdf).

- Restored the shared Explore, Trade, Portfolio, Rewards and Studio layout on Mainnet. Mainnet discovery uses CoinGecko pools, and order review uses Mainnet liquidity. Protected launches remain on Preprod.

- Added a public pair-specific swap widget, a live embed builder, and an approval window that reports order status back to the project site.

- Live shows Cardano Mainnet pools with pair-specific TradingView candles and USD volume from CoinGecko/GeckoTerminal. Mainnet wallet connectivity and direct Minswap V2 reviews use separate provider and fee settings.
- The public Demo can run the wallet-connected Preprod workspace independently of the local simulator.
- Preprod charts aggregate verified single exact-input Minswap executions. Liquidity deposits, ambiguous batches and empty intervals do not produce candles.
- Added a public pair-specific swap widget, a live embed builder, and an approval window that reports order status back to the project site.

- Accrue a 0.1% Preprod platform fee on verified Minswap fills. Add a wallet-approved settlement statement, fee disclosures at quote and review, and recovery of ambiguous treasury payments.
- Separate lifetime NEXUM referral points from rolling 15-day Alpha Points. Price confirmed purchases in USD equivalents and award one Alpha Point per doubling starting at $2 without a daily cap. Add isolated referral practice in Demo. See [fee and points rules](docs/SWAP-FEES-AND-POINTS.md).

- Pin the Vercel configuration helper to patched Zod 4.6.7 in the frontend dependency tree.
- Add embedded wallet controls for NuFi and connected Cardano wallets, including balances, positions, activity, receive QR and signer switching. Give Demo its own virtual wallet panel.
- Add branded Magic Links, QR export, banner uploads, campaign-specific checkout pages and inline, popup and floating widgets with Studio previews.
- Add creator analytics for visits, quotes, confirmed receipts, unique wallets and principal. Preserve Demo contributions across fresh tabs and reloads.

- Show Cardano registry and on-chain logos by exact Preprod asset ID across discovery, Trade, receipts, launches, checkout and Portfolio. Add founder logo uploads and isolated Demo previews to Studio.
- Keep the ADA/USD reference chart on the Cardano asset page. Trade shows only the selected pool’s price history with consistent UTC timestamps and Explore no longer repeats the ADA market summary.

- Add a searchable Preprod pool directory, favorites, token identity, founder-supplied website and X account, reserve charts, balance shortcuts and in-place swap confirmation. Preserve signed order recovery on the originating browser with encrypted records, including after reload. Add an isolated virtual exchange to Demo.

- Add Live Preprod Minswap V2 exact-input swaps in Trade, with a tADA/MIN default, native asset lookup, pool creation on Minswap, separate placement and payout tracking, and shared CIP-30 review. The opt-in Preprod check validates unsigned orders and an existing on-chain payout. A fresh Eternl-signed fill remains to be recorded.

- Redesign Explore, launch filtering, Passport, contribution review, wallet onboarding, Portfolio, Trade, Rewards and Studio for desktop and mobile. Add a capacity meter, explicit success and refund amounts, transaction lookup, and saved launch filters.
- Add a browser-only Studio simulation, supply preview, session drafts, and widget sizing and theme previews. Keep public Demo and Preprod data separate.

- Preload NuFi when the Preprod wallet chooser opens and show the Google approval steps while the widget starts. Keep the Studio wallet chooser within the mobile viewport and place the progress notice behind the NuFi widget.

- Use Demeter by TxPipe for public Cardano Preprod. Keep the port key server-side, verify chain identity and protocol parameters, and retain signed transactions through throttling and delayed indexing.

- Allow extension wallets to connect and display their receive address on the read-only Live site while Preprod transaction access is pending.
- Separate hosted Demo and Live sites. Demo stays in simulation, and the Live preview ignores Demo state and disables signing until Preprod setup is ready.
- Preserve signed submission evidence through contradictory provider errors, delayed transaction outputs, and restarts after provider acceptance. Recover finite ledger bounds from verified legacy transaction bytes.
- Keep unresolved positions visible ahead of resolved history and retain the last Portfolio view during a failed request. Verify seventeen consecutive partial vesting claims.
- Bound and cancel NuFi startup, discard late connection responses, and preserve Live context in fresh widget Checkout and Passport tabs.
- Verify a full legacy v1 contribution and resolution lifecycle and exercise a production crash between provider acceptance and the local completion write.
- Integrated NuFiConnect Google onboarding for explicitly enabled Preprod deployments and moved extension wallets onto the same CIP-30 review and signing flow.
- Added a durable submission record with signed-byte retry, ledger slot bounds, restart recovery, and alpha.2 database migration.
- Added beneficiary vesting in Portfolio. Trace the registered original lock through authenticated spends and reconcile buyer receipts independently of the resolver.
- Isolate explicit Live checkout and widget links from remembered Demo state. Keep mobile navigation and wallet controls within narrow viewports.
- Keep an open wallet review visible when account validation refreshes launch data, and show transaction confirmation before refreshing the originating action.
- Harden new sale payout addresses in validator v2 and preserve existing IDs with a frozen v1 blueprint.
- Added the production Yaci application gate with sanitized artifacts. Updated Vitest and Vite. The full and production-only audits for both npm packages returned zero findings. Real Preprod wallet verification remains pending.

## 0.1.0-alpha.2 (2026-12-11)

### Added

- Added linear team vesting through the pinned ContractsLibrary lock, claim, and timed recovery builders.
- Added the NEXUM App and Creator Studio with wallet proof, project drafts, protected transaction review, Launch Passport, portfolio, read-only market sources, campaigns, and the isolated demo.
- Added first-party checkout handoff and a cross-origin widget SDK at `/sdk/v1/nexum.js` with an example host.
- Added a GitHub Actions workflow for strict devnet tests, application builds, audits, and browser checks.

### Verified

- The live application fixture submitted and confirmed mint, vesting lock, beneficiary claim, locker recovery, protected sale settlement, and buyer refund on local Yaci. See the [transaction evidence](docs/STATUS.md#alpha2-yaci-evidence).
- The Next.js production build, six frontend unit tests, three browser scenarios, and a separate-origin widget read of a live Yaci launch passed.
- Built the alpha from a clean Ubuntu checkout and passed 28 Aiken checks and 11 MeshJS tests, including both live Yaci integration suites.
- Updated the transitive Undici dependency selected by ConnectRPC. The frontend and off-chain production dependency audits reported zero vulnerabilities with the updated lockfiles.

## 0.1.0-alpha.1 (2026-12-11)

### Added

- Added the [protected sale specification](spec/nexum.md), Aiken validators, and unsigned MeshJS builders for fixed issuance, contribution, finalization, settlement, refund, and inventory recovery.
- Added 21 Aiken checks and a live Yaci test with separate founder and buyer wallets. Two successful claims delivered tokens and paid the treasury atomically. A failed sale refunded a buyer's full principal and deposit without founder approval. See [transaction evidence](docs/STATUS.md#alpha1-yaci-evidence).

### Verified

- Installed Aiken 1.1.24, `just` 1.46.0, Linux Node.js 24.18.0, and Yaci DevKit 0.12.0 in Ubuntu under WSL.
- Verified the untouched `cardano-init` scaffold with `just build`, seven Aiken checks, nine MeshJS unit tests, and the live gift-card and ContractsLibrary Settings suite. The first Yaci startup timed out while downloading binaries. The retry passed.
- The updated project passed `just build`. The strict test run reported 28 Aiken checks and 11 MeshJS tests passing, including both live Yaci suites. Its outer WSL command returned exit 1 after the root recipe printed success. The standalone protected-sale run and the scaffold's separate strict Yaci run both exited zero.

### Fixed

- Run Yaci test files sequentially when they share a faucet. Decode MeshJS's lossless CBOR constructor indexes when reading sale and position datums. Keep shell scripts on LF line endings for WSL.

## 0.1.0-alpha.0 (2026-12-11)

### Added

- Established the first NEXUM version for tracking work against the `cardano-init` scaffold.
- Reviewed all 10 build-package files and recorded the proposed build order, acceptance criteria, and current blockers in the [milestone tracker](docs/STATUS.md).

### Verified

- The repository starts at `d064b70db9bb7e4357d9c148eb2f9c35ebea8cc0`, generated by `cardano-init` 0.6.1. It contains the Aiken, MeshJS, Yaci DevKit, and ContractsLibrary Settings example.
- `cardano-init doctor` detected Node.js 24.18.0 and reported Aiken 1.1.24, `just` 1.37 or later, and Yaci DevKit 0.12 as missing from the checked environment.

### Release status

- Scaffold baseline. The default public testnet is Preview. Build, test, and Preprod transaction evidence are pending. The package's UI reference uses fictional data.
