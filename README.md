# NEXUM

**A Cardano token launch with a refund path for every buyer.** Founders publish the terms, lock a team allocation and embed checkout on their own site. Buyers can check the policy, price, target and deadline in a public Launch Passport before signing.

[Open the Genesis Passport](https://nexumoncardona-demo.vercel.app/passport/preprod-v2-6fc04f1095e22d6d0e33e46a4e033b23321672c8731ea88de240bd0f34cb3626-0) · [Try Preprod Studio](https://nexumoncardona-demo.vercel.app/studio) · [Four-minute demo](docs/DEMO.md) · [Business pitch (PDF)](docs/NEXUM-Pitch.pdf)

## What happens to a buyer’s ADA?

Each purchase creates a separate on-chain position. The [Aiken validator](on-chain/validators/protected_sale.ak) checks how that position is spent.

| Outcome | Where the funds go |
| --- | --- |
| The sale succeeds | The buyer receives the purchased tokens and refundable deposit in the same transaction that pays the treasury the agreed principal. |
| The sale misses its target | The buyer can recover the principal and refundable deposit without waiting for the founder or a batch distribution. Network fees still apply. |

The [sale specification](spec/nexum.md) covers issuance, deadlines, receipts and inventory. The contract enforces payouts. It cannot establish founder identity, future liquidity or token value.

## Cardano Preprod deployments

**Genesis (NXG) settled on Preprod.** Of 1,000 NXG minted, 500 went into the sale at 100 NXG per 2 test ADA (tADA). Two buyer addresses held three positions. Across five lots, buyers received 500 NXG and the treasury received 10 tADA.

| Validator | Preprod script address | On-chain evidence |
| --- | --- | --- |
| NEXUM protected sale v2, spending and minting | `addr_test1wrf8gk6s2ymm5sze446r3h3mrqh60zjxl83kltw0x3fyk7gmgx9qk` | [Mint and initialize, output 0](https://preprod.cardanoscan.io/transaction/56109d704b7c6d478ba90fa6e5fc99ed94072046f5692f0b3a949254f21ad00a) held the state NFT and 500 NXG. |
| ContractsLibrary team vesting, spending | `addr_test1wq3dukum8kmu960hemu584wg5mnxwxf3zsege9nkya4ghvg0mmkaq` | [Vesting lock, output 0](https://preprod.cardanoscan.io/transaction/2471bf6c1b3322c9a08535e99af5bfca97e00dc6978f0fb5b4504d281dd3c21c) held 100 NXG with an inline vesting datum. |

**Genesis minting policy ID** `d2745b505137ba4059ad7438de3b182fa78a46f9e36fadcf34524b79`. The same parameterized script validates sale spends and governs the launch assets, including NXG (asset name hex `4e5847`) and the state NFT. The mint consumed anchor `6fc04f1095e22d6d0e33e46a4e033b23321672c8731ea88de240bd0f34cb3626#0`. Each new launch has its own anchor and policy ID.

The vesting validator’s script hash is `22de5b9b3db7c2e9f7cef943d5c8a6e667193114328c9676276a8bb1`. The vesting lock used the same token policy as the sale.

[Finalization](https://preprod.cardanoscan.io/transaction/41b2482484f41261457a9634952dfec81f15e1e51eff2fc3e2288877366f5569) was followed by three separate settlements. Open each transaction to compare its outputs.

| Settlement | Tokens to buyer | Principal to treasury |
| --- | ---: | ---: |
| [Position 1](https://preprod.cardanoscan.io/transaction/369d51b97a02c3071b57f3bc813fcda5ec96424799e6ea98e4207c9588036244) | 200 NXG | 4 tADA |
| [Position 2](https://preprod.cardanoscan.io/transaction/28d82ac2737b2cead4a9c08d190448885020f09989209331bc01543c2731d607) | 100 NXG | 2 tADA |
| [Position 3](https://preprod.cardanoscan.io/transaction/fbfa9e9dbc4ae338534dd878dbe69f6f4cf062c200ac0df0ca8a10863f5d3e41) | 200 NXG | 4 tADA |

The beneficiary [claimed all 100 vested NXG](https://preprod.cardanoscan.io/transaction/3e524ddcec95b9ebb7ffc9a10b30a43bb7a2fd82851b86af78dc5870f82a6485). Genesis is a completed test sale. The independent failed-sale refund was exercised on [local Yaci](docs/STATUS.md#release-checks), separately from these public transactions.

## Run NEXUM

Use Linux or Ubuntu under WSL with Node.js 24, npm, [Aiken 1.1.24](https://github.com/aiken-lang/aiken/releases/tag/v1.1.24) and [just 1.46.0](https://github.com/casey/just/releases/tag/1.46.0). Run commands from the repository root.

1. On a fresh checkout, copy [frontend/.env.example](frontend/.env.example) with `cp frontend/.env.example frontend/.env.local`.
2. Keep `CARDANO_NETWORK=preprod` and `CARDANO_PROVIDER=demeter`. Set `DEMETER_API_KEY` in that file to your own [Demeter](https://console.demeter.run) Cardano Preprod Blockfrost-compatible port key. Keep this file private.
3. Start the Preprod frontend with one command.

```sh
just frontend
```

Open [localhost:3000](http://localhost:3000) to match the configured wallet origin. The recipe builds the blueprint and transaction SDK, installs the locked frontend dependencies and starts Next.js. A fresh local database starts without hosted projects. Use **Try demo** for simulated funds, or connect a funded Preprod wallet and sign the Studio challenge to create a test launch. The hosted Passport above is readable without a wallet. See [Preprod setup](docs/PREPROD.md) for wallet checks and persistent storage.

## Build and test

Install [Yaci DevKit](https://github.com/bloxbean/yaci-devkit) for the local chain. The strict flag makes a missing devnet fail the run.

```sh
npm install -g @bloxbean/yaci-devkit@0.12.0
just build
CARDANO_INIT_REQUIRE_DEVNET=1 just test
```

The [validator tests](on-chain/validators/protected_sale.ak) exercise the sale rules. The [MeshJS integration suite](off-chain/src/protected-sale.integration.test.ts) submits transactions on an ephemeral Yaci chain and checks successful payouts to two buyers and an independent refund. No public funds are required.

For the production build, wallet bridge and Chromium tests, follow the [app guide](docs/APP.md) and run `just verify-app`. See [GitHub Actions](https://github.com/rishu4436/nexum/actions/workflows/check.yml), [verification evidence](docs/STATUS.md) and [security assumptions](docs/SECURITY.md).

## Product scope

| Surface | What works today |
| --- | --- |
| [Preprod app](https://nexumoncardona-demo.vercel.app) | Studio, vesting, Passport, contributions and Portfolio use test assets. Founders distribute checkout through [Magic Links and widgets](docs/WIDGET.md). |
| [Mainnet Trade](https://nexumoncardona.vercel.app/trade) | [Auto routing](docs/MAINNET-ROUTING.md) compares eligible ADA/token quotes after known charges. Direct Minswap V2 orders use NEXUM review. External routes require fresh approval on the provider site. [Build a swap widget](https://nexumoncardona.vercel.app/widgets). |
| [Booster practice](https://nexumoncardona-demo.vercel.app/boosters/preview) | Try two configurable purchase phases, separate-day rules and reward claims without a wallet. [Campaign verification](docs/BOOSTER-CAMPAIGNS.md) checks direct fills by payment key, token and time. Social follows and external handoffs do not qualify. |

**Pricing.** A funded Booster campaign costs the sponsor **100 ADA once** (100 tADA on Preprod), plus a refundable 3 ADA reserve and network fees. The sponsor supplies the reward tokens and NEXUM takes 0% of that pool. Verified direct swaps separately accrue [0.1%](docs/SWAP-FEES-AND-POINTS.md). Protected sales carry no platform success fee.

- [Creator Magic Links](docs/SWAP-FEES-AND-POINTS.md#creator-magic-links) let a creator share a token in Trade and receive 50% of the existing fee on eligible verified Direct swaps when that trader settles. This describes the repository version. Hosted support and funded Mainnet payouts remain unverified.

**Release limits.** Protected launches run on Preprod. Mainnet Booster funding stays closed pending a funded Preprod rehearsal and independent custody review. A platform signing key controls campaign distribution until expiry. The [Booster specification](spec/booster.md) explains recovery and trust assumptions. The protocol and beta ContractsLibrary integration have no independent security audit.

## Team and implementation

Rishabh ([@rishu4436](https://github.com/rishu4436)) is the solo entrant. The [first commit](https://github.com/rishu4436/nexum/commit/d064b70db9bb7e4357d9c148eb2f9c35ebea8cc0) came from [cardano-init](https://github.com/input-output-hk/cardano-init). Its gift card and Settings example remain as a scaffold regression.

NEXUM adds the protected sale, per-buyer settlement and recovery, Passport, Studio, checkout, trading and campaign workflows. It uses [ContractsLibrary](https://github.com/input-output-hk/contracts-library) linear vesting for team allocations. Aiken produces `blueprint/plutus.json`, MeshJS builds transactions from that blueprint, and the Next.js app serves wallet reviews, public evidence and the embed SDK.

[Architecture](docs/ARCHITECTURE.md) · [Development and operations](docs/OPERATIONS.md) · [Third-party sources](docs/THIRD_PARTY.md) · [Version](VERSION) · [Changelog](CHANGELOG.md)
