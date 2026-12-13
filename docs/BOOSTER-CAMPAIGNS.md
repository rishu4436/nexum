# Project Booster campaigns for NEXUM

## Implementation status · 13 December 2026

Open `/boosters` for confirmed campaigns on the current network, `/boosters/new` to fund a campaign and `/boosters/preview` for a wallet-free practice run. Studio and Rewards link to the same workspace. The [settlement specification](../spec/booster.md) defines the trust model and failure states. Practice purchases never reach the exchange ledger. Choose Customize practice in the public preview to try different conditions without a wallet. The public simulation lasts until you leave the preview. The local simulator stores its custom campaign with the virtual wallet.

The sponsor pays **100 ADA once per new funded campaign** on Mainnet or **100 test ADA (tADA)** on Preprod. The sponsor also supplies both token budgets, a refundable 3 ADA reserve and the network fee. NEXUM takes 0% of the reward pool. The existing exchange fee is separate. Campaign fees count as collected only when the funding transaction confirms. Existing campaigns retain their original terms and incur no new campaign fee on claims or recovery. Practice campaigns remain free.

The funding wallet must hold the assets. Being a sponsor does not prove issuer identity. Each phase lasts 1–14 days. Founders can require 0–100 rolling Alpha Points, 1–3 separate direct purchases per phase, and a minimum USD equivalent per purchase. The second phase requires completing the first. Each phase divides its budget evenly among its qualifiers, rounded down in base units. One payment key can join once and claim once. The initial limit is 500 keys per campaign. This measures wallets, with no guarantee of unique people or net holdings.

Use the verified [direct purchase ledger](SWAP-FEES-AND-POINTS.md). Campaign trade links select Direct. A provider handoff does not establish a fill. Enrollment uses a five-minute signed challenge. Verification uses payment credential, exact token and execution time. A 24-hour delay allows pricing and confirmations. Opening the campaign after the delay advances bounded final checks automatically, including absent wallets. The screen needs to remain open or be revisited until the count completes. Pending, returned, unpriced, out-of-window and rolled-back orders cannot earn an award. The claim window closes 30 days after the scheduled unlock. The sponsor recovers unused funds with their own key after the refund slot.

X profiles are optional links only. No incentive is conditioned on any social interaction under the [X developer policy](https://docs.x.com/developer-terms/policy). Telegram, Discord, liquidity provision and staking are outside this release.

Projects can configure the two phases independently. For example, phase one might require two $5 buys on different UTC dates within three days. Phase two might require one $10 purchase within seven days. Each minimum can range from $1 to $10,000 in whole dollars. A separate-day requirement counts at most one eligible purchase per UTC date within that phase. The practice wallet can advance to the next date without waiting.

### Deployment conditions

Booster runs independently of the protected-sale service. It uses the selected exchange network, the existing fee treasury and exchange seal, local SQLite or private Vercel Blob conditional writes. A separate private `NEXUM_BOOSTER_SEED` of 32 random bytes encoded in lowercase hex derives the campaign authorization keys. Store a backup securely for the full life of every vault. Never expose it to the browser or reuse the exchange seal. A missing seed disables publication. Mainnet publication also requires the explicit `NEXUM_BOOSTER_MAINNET` release switch. Keep it off until a funded Preprod exercise and independent custody review are complete. Funding is controlled by a native script and the distribution signer until expiry. The script does not validate awards on-chain.

Before funding, download the recovery record. It includes the native script and expiry slot. The funding ID is saved locally before signing. Reopen that campaign after an interruption to confirm or retry the same signed transaction. The recovery endpoint returns the original script even if the signer is unavailable. Never send assets directly to a vault.

### Evidence and release checks

Run the frontend tests, production build, Playwright local and Mainnet configurations. The optional `NEXUM_CHECK_QUOTES=1` checks real read-only provider quotes. `NEXUM_CHECK_POOL=1` exercises Preprod parameters with synthetic inputs and mocked campaign submission. For a funded rehearsal, use distinct Preprod sponsor and participant payment keys. Verify signed enrollment, wrong networks and tokens, repeat purchases, claim, missed phase, lost-response recovery, residual refund, and a restart using the same private store. Preserve hashes and verify all balances before changing release settings.

## Background research · 12 December 2026

## What Binance actually runs

| Program | Published mechanics | Implication for NEXUM |
| --- | --- | --- |
| Standard Wallet Booster | The FAQ describes one-time Alpha eligibility at enrollment, weekly tasks, project-defined lockups and manual claims. Falling below the threshold later does not remove enrollment. The general FAQ describes entry as free in points. [Wallet Booster FAQ](https://www.binance.com/en-UZ/support/faq/detail/5ee2a485f6434f13b1a3581a2d4d7129) | Snapshot eligibility once. Display the entry cost and unlock schedule before the wallet signs. |
| BAS | The 12-week Booster announced 600 million BAS and a 61-point entry threshold. Week 3 advertised 44 million BAS. The accompanying paid Pre-TGE used a proportional subscription allocation. [BAS announcement](https://www.binance.com/en/support/announcement/detail/e00a0b995b064d9e85bd9911987cb510) · [Week 3 announcement](https://www.binance.com/en/square/post/27728756197714) | Let founders budget individual phases. A headline pool alone tells a participant little about the reward for this week. |
| GRVT CreatorPad | July 2026 rules charged two Alpha Points for entry. A 250,000 GRVT pool covered the top 300 creators who also completed wallet verification within a separate window. The leaderboard had a two-day reporting delay. [GRVT campaign terms](https://www.binance.com/en/square/post/343125484327505) | Campaign-specific terms can differ from the general FAQ. Explicitly show observation cutoff, verification deadline and when results become final. |
| OpenLedger | Binance announced 25 million OPEN over the campaign. The first phase specified an eight-hour claim window at TGE. [OpenLedger announcement](https://www.binance.com/en/square/post/28919815836610) | Put unlock time, deadline and unclaimed-token treatment in the terms before anyone joins. |
| Unitas Booster Earn | The December 2026 promotion specifies at least 100 USDT in a particular pool, with 100,000 USD worth of UP advertised for the campaign. The product documentation describes deposits and withdrawals. [Season 4 announcement](https://www.binance.com/en/square/post/397388688013550) · [Unitas guide](https://www.binance.com/en/support/faq/detail/c81f5377b46a40d2965a3bbe789ca44d) | A deposit campaign requires evidence of the asset, position, holding period and withdrawal. A swap fill alone cannot verify it. |

Published campaigns demonstrate several allocation methods. The sources establish advertised terms, not realized payouts, unique-human counts, customer retention, or profitability. Binance’s BAS materials establish a proportional rule for the subscription sale. They do not establish that rule for all Booster tasks.

## Proposed first campaign

Start with a founder who wants to know whether new buyers return to their token. Use one project token, two seven-day phases, one entry threshold and an equal allocation per qualifying wallet within each phase. Keep NEXUM referral points reserved for the platform’s own TGE. Alpha Points continue to accrue from gross purchase volume under the platform-wide rules. The campaign payout is a quantity of the founder’s token.

| Step | Proposed pilot rules |
| --- | --- |
| Discover | Anyone can open a public page showing project, verified policy ID and asset name, funded budget, remaining time, Alpha requirement, eligible activity, and claim terms. |
| Join | Snapshot at least 5 Alpha Points from the current 15-day window at enrollment. The wallet signs a short-lived challenge binding the campaign, payment credential, network and immutable rules version. Debit zero points. Later expiry of Alpha Points leaves the enrollment valid. |
| Week 1 | After enrollment, complete one verified NEXUM buy of the exact project token totaling at least $2 equivalent in a single fill. Use the existing execution-hour reference. Pending orders remain visible until verified. |
| Week 2 | A Week 1 qualifier returns and completes a second eligible purchase during Week 2. Show both windows in UTC and local time. |
| Allocate | A sample 10,000-token budget assigns 4,000 to Week 1 and 6,000 to Week 2. If 200 wallets qualify in Week 1 and 60 return in Week 2, each earns 20 and 100 tokens respectively for the phases completed. Display estimates until evidence is finalized. |
| Claim | Let the founder publish an exact unlock date and a 30-day claim window for the pilot. Users see the quantity, recipient, network fee and transaction hash. A delayed index or rejected signature leaves the entitlement recoverable. |

All numbers in this pilot are design choices. The daily Alpha formula stays uncapped. The fixed project-token budget bounds the founder’s liability. For each phase, divide the budget in base units by its final qualified-wallet count and round down. Publish who receives the remainder, unused budgets when zero wallets qualify, and unclaimed tokens after expiry.

## Implementation sequence

1. **Discovery and Studio.** Add a public Booster list and campaign detail page. Studio accepts the exact asset, phase budgets, UTC boundaries, Alpha threshold, task, and claim terms. Verify founder control and reward funding before a campaign can open. Freeze material terms at publication and display a versioned rules hash.
2. **Enrollment and task evidence.** Reuse confirmed swap fills, block timestamps, immutable historical USD prices, wallet ownership checks and the 15-day Alpha calculation. Store a single enrollment and score snapshot per campaign and wallet. Gate each purchase on the correct project asset and execution time after enrollment. Key evidence by network, campaign, phase, wallet and order. Reconcile delayed observations by execution time and publish a deadline for resolving disputed or missing evidence.
3. **Awards and claims.** Compute fixed entitlements once after a reconciliation window. Display earned, locked, claimable, submitted and confirmed states with original transaction references. Design a separately funded reward escrow and single-use claims before enabling payouts. Protected-sale inventory, buyer principal and refund reserves must continue satisfying their existing payout invariants.
4. **Demo and Preprod.** Use synthetic funds and a simulated clock in Demo to exercise both weeks. In Preprod verify two distinct funded wallets, a real signed join, a confirmed eligible buy, a missed phase, a separate reward claim, a rejected signature, and recovery after a provider timeout. Publish the app commit, phase rules and transaction references before a real reward launch.

## Pilot economics and acceptance

Measure eligible users, joined wallets, wallets with a verified first purchase, repeat buyers in Week 2, qualified claims, and fees actually collected. In the example, 60 returning wallets out of 200 Week 1 qualifiers gives 30% retention. Compare that with the same metric for an earlier comparable cohort. Report wallet counts as wallets. Multiple credentials can belong to one person.

At NEXUM’s 0.1% rate, $10,000 equivalent in eligible filled volume accrues $10 equivalent in platform fees. Preprod uses test assets. Founder-supplied project tokens fund the reward budget. Assess reward cost per returning buyer alongside collected fees before setting any founder campaign price.

Regression gates include exact UTC boundaries, buying immediately before joining, pending reference prices, post-enrollment point expiry, duplicate and returned orders, a wrong asset with the same ticker, repeated wallet addresses with one payment credential, zero qualifiers, precision remainders, exhausted funding, concurrent claims and application restart after submission. Keep enrollment and reward claims independently idempotent. High-volume swaps can continue earning Alpha while each campaign task has a single completion per eligible wallet.
