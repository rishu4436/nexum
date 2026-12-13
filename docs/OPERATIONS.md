# Development and operations

[Run NEXUM on Preprod](../README.md#run-nexum) · [Local simulator and browser checks](APP.md) · [Deployment and recovery](PREPROD.md)

## Embed a token swap on your website

Existing projects and new launches can put an ADA/token swap directly on a token site. Open the [Mainnet widget builder](https://nexumoncardona.vercel.app/widgets) or [Preprod widget builder](https://nexumoncardona-demo.vercel.app/widgets), enter the full Cardano asset ID, choose an accent color and copy the iframe. The selected network needs a supported Minswap V2 ADA pool for executable quotes.

Visitors choose buy or sell, enter an amount and read the minimum output inside the project page. A first-party NEXUM window refreshes the quote and handles wallet approval and signed-order recovery. The embed displays public order status and a receipt link. The project page stays open throughout. Studio’s protected-sale widget remains available separately for contributions to a launch.

## Trading fees and rewards

Mainnet Trade and the swap widget compare eligible [automatic routes](MAINNET-ROUTING.md). Direct swaps keep first-party order verification. External winners require a fresh review on the provider site. Open [Booster](BOOSTER-CAMPAIGNS.md) at `/boosters` for sponsored two-phase purchase campaigns, or `/boosters/preview` for a wallet-free simulation.

Verified direct swaps on the public networks accrue a 0.1% platform fee on verified fills. Open **Rewards** to review fees and settle from 2 ADA on Mainnet or 2 test ADA on Preprod. NEXUM Points track lifetime qualified referrals for the platform TGE. Alpha Points track 15 UTC days of verified token purchases for future project sales and airdrops. The first $2 of daily USD-equivalent volume earns one Alpha Point, and each doubling earns one more. The local simulator uses virtual wallets, fees and practice balances. Read the [fee and points rules](SWAP-FEES-AND-POINTS.md) for examples and settlement details.

## Wallet and creator tools

The hosted Demo uses Cardano Preprod for wallet testing and the launch workspace. Live uses Cardano Mainnet for markets and supported swaps. Open **Connect wallet** and choose Google through NuFi or a detected CIP-30 wallet such as Eternl or Lace. On Preprod, open the connected wallet to see tokens, activity, protected positions and the receive QR. Previously connected addresses are view-only in this tab. Switch wallets to change the signer. Disconnect clears the list. The local simulator also supports a virtual wallet.

1. In **Studio → Campaigns**, select a published project and create a channel. Direct traffic also works without a campaign.
2. In **Distribution**, choose a banner, accent, widget theme and number of lots. Preview a Magic Link or an inline, popup or floating widget. Publish before copying the snippet or downloading the QR. A Magic Link opens a specific checkout. It contains no sign-in credential and grants no wallet access.
3. For hosted Preprod embeds, save the exact HTTPS origin of your website. The public Preprod frontend reads its framing permission from the configured API. Local installations can use `NEXUM_EMBED_ORIGINS`. Only the preview is frameable. Both checkout and Passport open on NEXUM. Regenerate the snippet when changing button settings or default lots.
4. **Analytics** counts a visit once per tab, launch and campaign. Browser-reported visits and quote requests are estimates. Receipt counts, unique buyers and gross principal come from confirmed NEXUM contributions. Principal includes escrow and can later be refunded. It is not treasury income.

In the local simulator, use a sample launch. A shared Demo URL carries the simulation, sale, campaign, lot count and accent. Uploaded Demo banners, campaign names and activity stay in browser storage. Reset Demo clears them. Demo previews may be embedded on HTTPS sites.

## Token artwork

The Preprod workspace looks up the complete asset ID in the [Cardano token registry](https://preprod.tokens.cardano.org/) and then checks Cardano metadata through Demeter. The app normalizes supported images to WebP. A generic symbol means no usable image was retrieved. A logo alone never proves asset identity. Check the policy ID and asset name before signing.

Studio accepts PNG, JPEG or WebP up to 2 MB. Saving a Preprod draft requires a verified founder wallet. The app stores a content reference in the project description and serves the logo publicly. This does not register artwork on chain or in external registries. Local images live under `.nexum/logos` or the configured data directory. Hosted artwork uses a private Vercel Blob store with server-only `BLOB_READ_WRITE_TOKEN`. The local simulator keeps image drafts in the current tab.

Bundled marks come from [Cardano via Cryptocurrency Icons](https://github.com/spothq/cryptocurrency-icons/blob/master/128/color/ada.png) and [Minswap](https://minswap.org/icons/apple-touch-icon.png). The MIN mark applies only to the configured Preprod asset ID.

## Architecture

```
nexum/
├── Justfile                    # Task orchestration
├── AGENTS.md                   # Guidance for AI coding agents (CLAUDE.md imports it)
├── on-chain/                   # Aiken
├── off-chain/                  # MeshJS (TypeScript)
├── devnet/                     # Yaci DevKit (TypeScript)
├── blueprint/                  # CIP-57 Plutus blueprint (generated by just build-on-chain)
├── spec/                       # Protocol specification (plain Markdown)
├── frontend/                   # Next.js App, Studio, API and widget SDK
├── examples/widget-host/       # Separate-origin SDK example
└── README.md
```

## Quick Start

```bash
just build    # Build all components (on-chain first, so the blueprint exists)
just test     # Build the blueprint, then run every component's tests in order
just clean    # Remove build artifacts
```

## Development

`build`, `test`, and `clean` run from the top level. Some components also expose a long-running `dev` — a watch mode, a local devnet, or a REPL. Not every component has one (it's optional), so check with `just -f <dir>/Justfile --list` and run it directly, e.g. `just -f <dir>/Justfile dev`.

When a component provisions a local devnet, its `dev` writes the connection details into the root `.env`. The off-chain CLI follows `INDEXER_URL` from that file and falls back to Demeter's Blockfrost-compatible API with `DEMETER_API_KEY` when the local indexer is absent. Store the key in the CLI's ignored `off-chain/.env.local`. For the browser app, configure the separate ignored `frontend/.env.local` with `CARDANO_NETWORK=preprod`, `CARDANO_PROVIDER=demeter`, and the key from a Cardano Preprod port as `DEMETER_API_KEY`. See [Preprod setup and verification](PREPROD.md).

## On-chain: Aiken

The `on-chain/` directory contains the smart contract logic written in Aiken.

```bash
just build-on-chain
just test-on-chain
```

## Off-chain: MeshJS

The `off-chain/` directory contains the transaction building and submission logic written in TypeScript.

```bash
just build-off-chain
just test-off-chain
```

## contracts-library (beta)

The gift card is gated by a **Settings** instance from IOG's [contracts-library](https://github.com/input-output-hk/contracts-library): while its `pause_protocol` flag is `true`, no gift card can be redeemed. The Settings validator ships precompiled in `@contracts-library/meshjs`, so it isn't in `blueprint/plutus.json`. Drive it from the off-chain component, launching Settings before creating any gift card:

```bash
just -f off-chain/Justfile settings-init          # launch Settings (unpaused); saves settings.json
just -f off-chain/Justfile create <name> <lovelace>
just -f off-chain/Justfile pause                  # redeeming now fails
just -f off-chain/Justfile unpause
just -f off-chain/Justfile redeem <create-tx-hash>
```

The library is pre-release and not audited: its behavior and script hashes may change between v0.x versions.

## Devnet: Yaci DevKit

The `devnet/` directory runs a local throwaway chain via Yaci DevKit. `just test-integration` spins it up, runs an integration smoke test, and tears it down; `just -f devnet/Justfile dev` starts a persistent devnet that off-chain components connect to automatically (via `.env`).

```bash
just test-integration
```

## Networks

For a local Preprod run, use the [frontend setup](../README.md#run-nexum). The frontend reads its provider and network from its own environment. Public Demo runs on Preprod. Live uses separate Mainnet credentials for markets and supported swaps. See the [Preprod checklist](PREPROD.md).

The standalone scaffold CLI reads the root [connection settings](../.env). Its default network is Preview. The Yaci devnet publishes local connection settings there when started.

### Token discovery and Preprod exchange

Explore shows a sample of recent authenticated Minswap V2 pools. Its price is ADA per raw token unit except MIN, which uses six decimals. The expanded chart groups verified exact-input fills and skips intervals without observations. The change figure covers the displayed sample. Founder links are self-declared. Always compare the full asset ID.

Trade uses a direct tADA pair and requires the user to review the transaction in a Preprod wallet. A confirmed placement and an executed payout are separate events. Portfolio reopens signed orders on the same browser. Do not clear storage while tracking. A provider timeout is inconclusive. Only the same sealed order can be retried before its ledger expiry. The local simulator uses virtual balances.

The hosted exchange uses dedicated same-origin `/exchange/*` routes. Set `CARDANO_NETWORK=preprod`, `CARDANO_PROVIDER=demeter`, server-only `DEMETER_API_KEY`, and a stable, independent 32-byte random hex `NEXUM_SWAP_SEAL` on the Preprod deployment. Preserve this secret across deployments or existing encrypted browser receipts will be unreadable. Give Mainnet independent credentials and recovery settings. The protected launch routes retain their existing API process and durable database.

### Public markets and charts

The [Live market directory](https://nexumoncardona.vercel.app/) runs with
`NEXUM_PUBLIC_NETWORK=mainnet`. It reads Cardano pool OHLCV from GeckoTerminal, or CoinGecko Onchain Pro when
`COINGECKO_PRO_API_KEY` is set server-side. Prices and volume are USD for the selected pool.
Live supports direct Minswap V2 Mainnet ADA pairs. Set server-only `DEMETER_MAINNET_API_KEY` and the public `NEXUM_MAINNET_FEE_ADDRESS` on the Live project to enable reviews. Set `NEXUM_NUFI_MAINNET=true` for the production NuFi Google wallet. Without the swap configuration, market discovery remains available. The [Preprod Demo](https://nexumoncardona-demo.vercel.app/trade)
uses `NEXUM_HOST_MODE=demo`, `NEXUM_PUBLIC_NETWORK=preprod`, `CARDANO_NETWORK=preprod`
and the existing Preprod exchange configuration. Set its own origin, encrypted review key and private ledger store.
With a detached discovery catalog the persistent creator service must reconnect before protected-sale writes resume.
Local development can leave the public network setting blank for Preprod, Yaci and the simulator.

Preprod price and tADA volume use single-order exact-input executions in the latest 24 LP transactions.
The indexer must show the authenticated pool transition, order amount and direction, and applied order redeemer.
Candles can be sparse. Mainnet and Preprod use TradingView Lightweight Charts with per-pair data.
