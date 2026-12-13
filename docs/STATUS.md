# NEXUM version and milestone status

Current version is listed in [VERSION](../VERSION). See [CHANGELOG.md](../CHANGELOG.md) for completed changes and the milestones below for remaining release work.

## Release checks

The application revision [2d074f3](https://github.com/rishu4436/nexum/commit/2d074f318b9f5933e4927125f4aa2693b79dc93d) was checked on 13 December 2026. The [workflow](../.github/workflows/check.yml) runs additional production and browser checks on pushes to main. [See run results](https://github.com/rishu4436/nexum/actions/workflows/check.yml).

| Scope | Observed result |
| --- | --- |
| Clean source archive on Ubuntu under WSL | `just build` and `CARDANO_INIT_REQUIRE_DEVNET=1 just test` passed with just 1.46.0, Aiken 1.1.24 and Node.js 24.18.0. All 30 Aiken checks and 12 off-chain tests passed, including both Yaci integration suites. |
| Local settlement and recovery | Two successful claims and an independent failed-sale refund executed on Yaci. See [the test](../off-chain/src/protected-sale.integration.test.ts) and [selected test output](evidence/yaci-2026-12-13.txt). These transaction IDs exist only on the ephemeral chain. |
| Preprod app | `just frontend` started against an external Demeter key. Health, chain readiness and Studio responded. The [hosted Studio check](../frontend/scripts/check-hosted-studio.mjs) used a disposable key to sign a challenge, open a session and log out without spending funds. |
| Public Preprod receipts | [Genesis](../README.md#cardano-preprod-deployments) includes issuance, the 100 NXG lock, successful finalization, all three settlements and the completed vesting claim. Failed-sale refund evidence is local. |
| Mainnet | [Routing](MAINNET-ROUTING.md) compares known costs on eligible routes. Live quote checks exercise the providers without signing orders. The Mainnet Playwright configuration checks the workspace and network separation. |
| Booster | [Practice and verification tests](BOOSTER-CAMPAIGNS.md) include configurable purchase phases. The Preprod parameter test uses synthetic inputs and simulated submission. Mainnet funding remains disabled pending a funded rehearsal and independent custody review. |

See the [wallet matrix](PREPROD.md#wallet-evidence) for remaining browser-specific checks. The [pitch](NEXUM-Pitch.pdf) uses illustrative economics. Technical checks cannot verify individual registration or delivery of the final form.

## Alpha.3 engineering checks

| Area | Implementation and tests |
| --- | --- |
| Wallet integration | [One CIP-30 adapter](../frontend/src/lib/wallet.ts) handles NuFi Google and extension discovery. App, Studio, Portfolio and checkout use the same wallet session and transaction routes. See the [wallet compatibility matrix](PREPROD.md#wallet-evidence). |
| Recovery and migration | [SQLite lease and migration](../frontend/src/lib/server/db.ts), [submission reconciliation](../frontend/src/lib/server/transactions.ts) and [controlled-provider regressions](../frontend/src/lib/server/recovery.test.ts). |
| Vesting and Portfolio | [Spend lineage](../frontend/src/lib/server/chain-evidence.ts), [distinct-lock and rollback regression](../frontend/src/lib/server/vesting.test.ts), [receipt snapshots and payouts](../frontend/src/lib/server/positions.ts), and [beneficiary actions](../frontend/src/components/consumer.tsx). |
| On-chain payout validation | A malformed treasury credential failed a focused regression at the reviewed baseline. New sales use the hardening in [v2](../on-chain/validators/protected_sale.ak). Existing IDs keep their policy and address through the [frozen v1 artifact](../blueprint/legacy/README.md). |
| Mobile, embed and Demo/Live | [Public and mobile browser journeys](../frontend/tests/app.browser.spec.ts) and the [local CIP-30 bridge journey](../frontend/tests/yaci-wallet.browser.spec.ts). |
| CI and audit | [Integration workflow](../.github/workflows/check.yml) exercises the production app on a connected Yaci chain and reports full and production-only npm audits. |

Alpha.3 stays pending until funded Preprod wallets produce public transaction evidence under NuFi Google and the extension verification targets. Host-origin approval, provider access, interactive user signing, wallet versions and device coverage belong in the [Preprod record](PREPROD.md).

### Alpha.3 local Yaci evidence

On December 11, 2026 IST, the application fixture at `d0721785c4b9faec7c26b738f0820cd156a74314` confirmed these transactions on an ephemeral Yaci chain. It used separate founder, buyer, beneficiary, and resolver accounts, verified campaign credit, and recovered a receipt created outside NEXUM.

The successful sale used policy `5ffdbedbce6455d8c1fa6032f0b9bda62d64f409fc63599bdd17d02e`, asset name hex `4e4558`, and script address `addr_test1wp0lm0kmeej9tkxplfsr9u9ehknz6e85p87xxkvmm5taqts8dmyxm`.

| Action | Transaction or output reference |
| --- | --- |
| Initialize v2 sale | `f6f4818260b0cd1923436a3ceb61c6e6dcbf27043bbb55f4dd7f0ee415c16df7#0` |
| Initial ContractsLibrary lock | `20824ae529b30f535e735904aed322825ee1e0a4bf94230386b54cc9f97b3274#0` |
| Partial beneficiary claim | `560bc165b23d396149cf536212b57987ab3d2b8743e2e1e048494854b6a1a363` |
| Final beneficiary claim | `6bfc0cbe957e562f408d40c85043354da58bce989e6e4f8a6d64a6203cb4bcfb` |
| Locker recovery on separate allocation | `ce2b4db1eeebb3b34087cada405416df72f894d1ab04fbf88e817d22ff9d3ee8` |
| Third-party settlement | `965ac7006abf96a46202a6242fa0f5f31475a09b69b9467f78e31a0569274839` |
| Third-party refund submitted outside NEXUM | `769880ce03a6846b5b2216a386ff6a96b2c253dafa5ccf8f0a46111ecc789fa8` |

## Alpha.2 Yaci evidence

The live application test ran with separate founder, buyer and beneficiary wallets against the local ephemeral Yaci chain on December 11, 2026 IST. It rejected replay of the Studio login challenge, attributed a confirmed contribution to a campaign, and reconciled claimed and refunded positions.

The application fixture also passed after the dependency audit fix at `602b7b54e1d6928487a8ac3e1b75c40a0b632474`. Its confirmed settlement was `2ee1dc6474abbc8e1a6bad9923204869539ac1084856104fbeb5884d7f754567`, and its buyer refund was `fd664045f5d6b6e55fc0833c116b33ae523a003e865cbf1c3ddd4b50f88f26c6`.

| Action | Transaction hash |
| --- | --- |
| Mint and initialize sale | `1990c217227821eee2df28ec8b1e390813557e1d1d93f9af9755b23766b185a8` |
| Team vesting lock | `c13823b17c23c4bc2fffaf206fc50d23e3955094f9aa1f64b65ece0f3231103e` |
| Beneficiary vesting claim | `5465a483d354943e9589859e7e8e736bc1692ec0833577563d81c3630c49a242` |
| Locker recovery after recovery time | `180268a5344ee521e5df0c0192dd6e7cff95e27ccc30764866814ceb950bdd8c` |
| Successful claim and treasury settlement | `81d0780ff64df240776cd1cb29ea93f9b044fa727c317a7d7aad0a48c96f5d18` |
| Failed sale refund | `a6bc4c59b45b423e827ebdfdcaefca1806e859781ea0b4add620ce236f7a84d1` |

## Alpha.1 Yaci evidence

These transactions were confirmed on the local ephemeral Yaci chain on December 11, 2026 IST. The test checked the token outputs, exact treasury payments, full refund, receipt consumption, and remaining inventory.

| Outcome | Observed result | Transaction hash |
| --- | --- | --- |
| Successful sale, buyer 1 | 20 token units plus the deposit returned. Treasury received 4 ADA in the same transaction. | `4569b1c6297b15e61da6d0498a7a7a65db9f13964b47fd56554311f2175ea6cc` |
| Successful sale, buyer 2 | 10 token units plus the deposit returned. Treasury received 2 ADA in the same transaction. | `1e43235a68f61598f0210f72e997e7c13dcac2479543a2f3bd6b896c62a978dc` |
| Failed sale, independent refund | Buyer received 5 ADA, comprising 2 ADA principal and 3 ADA deposit. | `ec67c7ee39c5e21d301b1f5f0d339242d933a3b0a6e50ec93be1ff83454e2d6b` |

## Version milestones

| Target | Milestone | Evidence required before the version is marked complete |
| --- | --- | --- |
| `0.1.0-alpha.1` | Protected sale foundation | Complete. Verified fixed issuance, cap, deadlines, successful settlement, independent refund, and inventory recovery. |
| `0.1.0-alpha.2` | Vesting and full launch integration | Complete on Yaci. Verified ContractsLibrary lock, claim and recovery alongside the App, Studio and protected sale. |
| `0.1.0-alpha.3` | Preprod App and Studio | Record confirmed Preprod mint, lock, contribution, settlement, and refund evidence. Verify a browser wallet journey and a single documented frontend command with an external provider key. Show launch terms, Passport evidence, and buyer position status. |
| `0.1.0-alpha.4` | Preprod distribution | Verify an external host and Magic Link through wallet checkout on Preprod. Match campaign attribution to confirmed receipts. |
| `0.1.0-rc.1` | Hackathon release candidate | Verify the mandatory gates against a clean checkout. Record build and test results, real devnet execution, Preprod addresses and policy IDs, frontend setup, security findings, and the pitch. Confirm registration and record the exact submission SHA. |
| Later | Expansion | Validate funded campaign rewards and retention, then review the distribution signer and Mainnet readiness. |

For each completed milestone, record the date, version, exact commit, test command and result, and network. Link confirmed transactions and their relevant outputs for on-chain claims. Label demonstrations and read-only integrations explicitly. Leave incomplete work in the proposed milestone and record its blocker.
