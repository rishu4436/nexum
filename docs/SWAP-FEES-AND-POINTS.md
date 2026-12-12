# NEXUM swap fees and points

## What the reference program measures

Binance Alpha combines daily balance tiers and purchase-volume tiers. Its published balance tiers award one through four points from USD 100, 1,000, 10,000 and 100,000 in eligible assets. Purchase-volume points begin at USD 2 and increase by one at each doubling. Trades are valued at execution and attributed to the UTC snapshot date. Sells do not earn volume points. Binance also describes a daily minimum balance eligibility condition. [Official rules](https://www.binance.com/en/support/faq/detail/12e7f2e555704f9c8e852d1c1afb032a)

The rolling balance covers 15 days. Campaigns can set qualification thresholds, token eligibility periods and temporary multipliers. Users can opt into events that consume points. Account controls, eligible trading venues, listed payment assets and wallet restrictions help Binance determine which activity qualifies. These rules depend on infrastructure and identity signals specific to that venue. [Program guide](https://www.binance.com/en/learn/how-to-earn-and-use-binance-alpha-points)

## Rules deployed on Cardano Preprod

| Rule | NEXUM implementation and reason |
| --- | --- |
| Unit of account | tADA from the actual order or payout. Preprod assets have no reliable USD valuation. |
| Account | Preprod payment key. The order requires that key to sign. Addresses using the same payment key share one statement. |
| Eligible market | Only the exact Preprod MIN policy and asset name against ADA. Tick symbols cannot qualify a new pool. Demo uses its own ARC market. |
| Eligible volume | Add verified ADA spent on buys and subtract ADA received on same-day sells of the eligible token. Floor each UTC day's net at zero. This reduces points from round trips. |
| Points | 2, 4, 8, 16, …, 1,024 net tADA earn 1 through 10 points. Aggregate before applying the tier. Splitting one buy into many orders gives the same score. |
| Clock | Use the execution block timestamp. Show the current UTC day plus the previous 14 dates. Today's points may change as more sells settle. |
| Evidence | Register only a wallet-signed NEXUM order under the published fee terms. Require the exact order output, consuming transaction, Minswap apply-order redeemer, authentic pool transition and qualifying receiver payout. Wait for at least three block confirmations before posting. Deduplicate by placement hash. |
| Member benefits | This release provides a non-transferable activity score. No balance points, tokens, redemptions, multipliers or claimable monetary rewards. Campaign contribution points retain their existing rules. |

For example, two purchases of 5 and 3 tADA earn three points together. Selling 4 tADA worth of that token on the same UTC day reduces net volume to 4 tADA and the day earns two points. Multiple payment keys can belong to one person. This design measures account activity and supplies no proof of unique human participation. A future reward-bearing campaign would need its own allocation rules, abuse review and atomic redemption accounting.

## Fee collection

All supported direct NEXUM swaps under the new terms accrue **10 basis points** on completion. For ADA-to-token, use the executed order's ADA input. For token-to-ADA, use actual ADA delivered excluding the returned deposit. Divide integer lovelace by 1,000 and round down. Pending, cancelled and returned orders incur zero. Historical orders retain their original terms. Pool fees, batcher fees, network costs and refundable deposits are independent.

A 100 tADA buy accrues 0.1 tADA. A token sale returning 80 tADA accrues 0.08 tADA. The trader receives the original Minswap payout. Fees accumulate on the wallet statement. Once the balance reaches 2 tADA the next order review requires settlement. The 2 tADA is a collection threshold. Smaller balances are neither rounded up nor automatically withdrawn. A trader who does not return can leave fees outstanding. Report external revenue only after the treasury payment confirms. A payment from the treasury to its own address is an internal transfer.

The Rewards page builds a separate payment containing the exact accrued amount to the public Preprod treasury plus wallet change. The wallet reviews and signs the payment. The customer pays the separate network fee. Signed bytes and a validity bound are durably reserved before submission. Conflicting or outdated payments are rejected, and an uncertain payment can retry only its original bytes. A temporary provider 404 cannot release the reservation. Transactions use wallet approvals and the selected Cardano network. [Cardano transaction fees](https://developers.cardano.org/docs/learn/core-concepts/fees/)

## Storage and operations

Live uses private Vercel Blob with per-account conditional writes. Local Preprod uses SQLite when Blob credentials are absent. Reconciliation runs on account reads and before new order reviews, with bounded batches of pending orders. Once an account is revisited, its stored signed-order evidence can recover fills even if the originating browser no longer has the receipt. The public response exposes aggregate points and fees, the number of pending orders and the current payment hash. Signed bytes remain private. Demo uses virtual balances and browser storage.

The treasury is bound to the Preprod policy version in `frontend/src/lib/alpha.ts`. A mainnet launch or treasury rotation requires an explicit policy version and treatment of existing balances. Demo and Preprod points carry no mainnet entitlement.
