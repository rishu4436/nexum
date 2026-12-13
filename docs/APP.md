# NEXUM application

NEXUM has a public App, an authenticated Creator Studio, and a versioned embed loader. Next.js Route Handlers use the existing Aiken blueprint and MeshJS transaction builders. A local SQLite database stores drafts, campaign attribution, wallet challenge sessions, and transaction review state. Sale terms, outstanding escrow, and valid payout outputs are checked against chain data.

## Run locally

Copy `frontend/.env.example` to `frontend/.env.local` and run `just frontend` from Linux or Ubuntu under WSL. The recipe builds the project blueprint and SDK, installs the locked frontend dependencies, and serves [localhost](http://localhost:3000). Required tools include Aiken 1.1.24, Node.js 22.13 or later, `just`, and npm.

For local execution, start Yaci DevKit 0.12.0 before opening the site. Set `CARDANO_NETWORK=yaci` and `CARDANO_PROVIDER=yaci`. The example points at the loopback indexer and admin service. Use dedicated local test wallets funded by the Yaci faucet. For Preprod, set `CARDANO_NETWORK=preprod` and `CARDANO_PROVIDER=demeter` in `frontend/.env.local`, then assign `DEMETER_API_KEY` the key from your Cardano Preprod Blockfrost-compatible port. See the [Preprod verification guide](PREPROD.md). The wallet must have UTxOs on the same chain. The app checks the provider network and resolves candidate wallet inputs against its unspent outputs before building.

The database defaults to `frontend/.nexum`. For a hosted long-running service, set `NEXUM_DATA_DIR` to a persistent volume and `NEXUM_APP_ORIGIN` to the exact HTTPS app origin. Browser requests never need the provider key. Keep `.env.local`, database files, devnet logs and wallet material local.

See the [architecture and API map](ARCHITECTURE.md), [security assumptions](SECURITY.md), [widget interface](WIDGET.md), and [Preprod verification checklist](PREPROD.md).

Public discovery works without a wallet. From a Live transaction or the wallet dialog, choose a CIP-30 extension or the NuFi Google option when the Preprod instance enables it. The connected dialog shows the receive address and funding guidance. Studio requires a separate one-use wallet signature to prove project ownership. A separate beneficiary uses **Portfolio → Beneficiary vesting** to review and claim from a registered lock.

## Separate hosted sites

Public Demo uses `NEXUM_HOST_MODE=demo` with `NEXUM_PUBLIC_NETWORK=preprod` and `CARDANO_NETWORK=preprod`. Live uses `NEXUM_HOST_MODE=live`, `NEXUM_PUBLIC_NETWORK=mainnet` and `CARDANO_NETWORK=mainnet`. The two deployments have separate credentials, wallets and transaction records. Set `NEXUM_DEMO_ORIGIN` and `NEXUM_LIVE_ORIGIN` to link them.

Local development defaults to `NEXUM_HOST_MODE=both` and offers a browser-only simulator. A demo-only host without a public network also runs the simulator. Finishing a simulated project saves its launch in the current browser profile. Open it to practice contribution, claim and refund flows. Saved simulations and their widget previews require the same browser storage. No wallet signature or real mint occurs.

Hosted protected-launch writes require the Preprod backend with durable storage. The App checks launch availability separately from exchange availability. Public discovery, Passport and quotes can keep working when Studio and receipt history are offline. See [Preprod recovery](PREPROD.md#keeping-public-discovery-online-while-the-creator-api-is-offline).

## Launch workflow

1. Connect a CIP-30 testnet wallet. In Studio, sign its one-time login challenge.
2. Create a draft with a fixed supply and sale cap. When adding team vesting, fund it from the allocation outside the sale cap. The schedule names the beneficiary and the date after which the locker can recover the remainder.
3. Review the mint and initialization transaction. After confirmation, review the vesting lock if the draft includes one. The wrapper uses the pinned `@contracts-library/meshjs` 0.2.0 linear vesting validator and its published lock, claim and recovery transaction builders.
4. Publish a public launch and Passport. Displayed supply, price, and escrow state are read from authenticated script outputs. Profile text is founder-declared.
5. From App or an embed handoff, choose whole lots, request a fresh quote, inspect the transaction outputs and fee, and approve signing in the wallet. The first-party API submits the signed transaction and waits for indexed outputs matching the review.
6. Anyone can finalize after close. Claim or refund via Portfolio, or look up the authenticated receipt directly. A missed funding target returns principal and deposit to the receipt's buyer address. The founder does not authorize a refund.

## Widgets and attribution

Studio generates a Magic Link and the versioned SDK snippet once a launch is published. Set `NEXUM_EMBED_ORIGINS` to allowed host origins. Run `python -m http.server 4174 --bind 127.0.0.1 --directory examples/widget-host` to preview at [localhost:4174](http://localhost:4174). Replace the demo launch ID in the example with a published launch ID for live reads.

```html
<script src="https://your-nexum-origin/sdk/v1/nexum.js" defer></script>
<nexum-widget sale="PUBLIC_LAUNCH_ID" network="preprod" theme="dark"></nexum-widget>
```

Pass `campaign` to attribute a confirmed receipt to an active project campaign. Points have no monetary value. Studio keeps historical receipt counts and principal visible after a failure and shows zero points for failed or unverified outcomes. A counted wallet is an observed payment address. The cross-origin preview displays terms and pricing, then opens a first-party tab for wallet review. Credentials, witnesses and unsigned transaction bytes stay outside the host page.

## Tests and capabilities

Run `just verify-app` on Linux or Ubuntu under WSL with Node.js 24, Aiken 1.1.24, `just`, Yaci DevKit 0.12.0, Python 3, and Playwright Chromium. First install browser dependencies with `npm --prefix frontend ci` and `npm --prefix frontend exec -- playwright install --with-deps chromium`. The gate uses local ports 3000, 4174, 8080 and 10000. The test bridge signs with throwaway Yaci accounts. Browser and API evidence from this gate covers local behavior.

The gate follows 17 partial vesting claims, settles a receipt on a launch initialized with the frozen v1 validator, and checks fresh Live Checkout and Passport tabs from a saved Demo preference. A loopback proxy forwards a signed transaction to Yaci and holds the successful response. The test kills Next.js before it writes completion, restarts it with the existing SQLite data, and confirms the original hash with one total provider submission.

Portfolio discovers contributions recorded by this NEXUM database and explicitly recovered receipts. Use the launch ID, receipt and original contribution transaction hash to recover a position whose creation lies outside the indexer's bounded recent-history query. Provider errors keep the last verified observation visible. The transaction tracker can resend the exact previously approved signed bytes for an uncertain submission.

`just build` compiles Aiken and the off-chain library. `CARDANO_INIT_REQUIRE_DEVNET=1 just test` exercises the protected-sale protocol on Yaci. Run `just test-frontend` from a checkout with frontend dependencies installed. The frontend includes a Playwright suite for desktop, mobile and the cross-origin demo host, plus `node frontend/tests/yaci-live.mjs` for the application API against a separately running Yaci chain and app. The live fixture uses fresh local headless wallets.

CoinPaprika and DefiLlama feed read-only mainnet information. The Passport assistant uses deterministic evidence summaries. When both `AI_GATEWAY_API_KEY` and `NEXUM_AI_MODEL` are configured, the gateway may classify the question topic. The model cannot create or sign transactions. Verified external DEX execution, paid user rewards, and production hosting remain release work.
