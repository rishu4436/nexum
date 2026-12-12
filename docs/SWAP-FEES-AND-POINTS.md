# NEXUM swap fees and points

## What the reference program measures

Binance Alpha combines daily balance tiers and purchase-volume tiers. Its published balance tiers award one through four points from USD 100, 1,000, 10,000 and 100,000 in eligible assets. Purchase-volume points begin at USD 2 and increase by one at each doubling. Trades are valued at execution and attributed to the UTC snapshot date. Sells do not earn volume points. Binance also describes a daily minimum balance eligibility condition. [Official rules](https://www.binance.com/en/support/faq/detail/12e7f2e555704f9c8e852d1c1afb032a)

The rolling balance covers 15 days. Campaigns can set qualification thresholds, token eligibility periods and temporary multipliers. Users can opt into events that consume points. Account controls, eligible trading venues, listed payment assets and wallet restrictions help Binance determine which activity qualifies. These rules depend on infrastructure and identity signals specific to that venue. [Program guide](https://www.binance.com/en/learn/how-to-earn-and-use-binance-alpha-points)

## Rules deployed on Cardano Preprod

### Alpha Points for project token sales and airdrops

The score sums daily tiers over the current UTC date and the previous 14. For every supported NEXUM market, verified ADA-to-token purchases contribute gross USD-equivalent volume. Sells earn zero and leave purchase volume intact. Aggregate purchases before rounding to whole microdollars. A daily total of $2 earns 1 point, $4 earns 2, $8 earns 3, $128 earns 7 and $2,048 earns 11. Every further doubling earns another point. Participating projects set their own eligibility and allocation rules.

The execution block time selects the previous completed UTC hour’s Coinbase Exchange ADA/USD close. Test ADA uses that mainnet reference solely to express test volume. A missing candle leaves the purchase awaiting pricing. Account reconciliation retries and saves the historical rate with the fill. Existing verified purchases within the window use the same rules. [Coinbase candle specification](https://docs.cdp.coinbase.com/api-reference/exchange-api/rest-api/products/get-product-candles)

### NEXUM Points for the platform TGE referral campaign

Share the personal link from Rewards. The first signed NEXUM order of a new Preprod payment credential binds the inviter. The inviter earns one lifetime NEXUM Point after the referred wallet completes a verified token purchase in any supported market. Multiple purchases, alternate addresses with the same payment key, self-referrals and returned orders cannot generate additional credits. An inviter can refresh Rewards to reconcile outstanding referrals independently. A wallet-level count does not establish unique people. Any future distribution will need published eligibility rules.

Fills require an exact order output, the consuming transaction, Minswap apply-order evidence, an authentic pool transition, a qualifying payout and three confirmations. Live credits are recorded once per payment credential using conditional writes. Both scores are separate from founder-defined launch receipt credits. Demo uses a fixed synthetic $1 per virtual ADA and a separate practice wallet opened from the inviter’s link in the same browser. Demo credits stay on that origin.

## Fee collection

All supported direct NEXUM swaps under the new terms accrue **10 basis points** on completion. For ADA-to-token, use the executed order's ADA input. For token-to-ADA, use actual ADA delivered excluding the returned deposit. Divide integer lovelace by 1,000 and round down. Pending, cancelled and returned orders incur zero. Historical orders retain their original terms. Pool fees, batcher fees, network costs and refundable deposits are independent.

A 100 tADA buy accrues 0.1 tADA. A token sale returning 80 tADA accrues 0.08 tADA. The trader receives the original Minswap payout. Fees accumulate on the wallet statement. Once the balance reaches 2 tADA the next order review requires settlement. The 2 tADA is a collection threshold. Smaller balances are neither rounded up nor automatically withdrawn. A trader who does not return can leave fees outstanding. Report external revenue only after the treasury payment confirms. A payment from the treasury to its own address is an internal transfer.

The Rewards page builds a separate payment containing the exact accrued amount to the selected network’s configured fee treasury plus wallet change. The wallet reviews and signs the payment. The customer pays the separate network fee. Signed bytes and a validity bound are durably reserved before submission. Conflicting or outdated payments are rejected, and an uncertain payment can retry only its original bytes. A temporary provider 404 cannot release the reservation. Transactions use wallet approvals and the selected Cardano network. [Cardano transaction fees](https://developers.cardano.org/docs/learn/core-concepts/fees/)

## Storage and operations

Live uses private Vercel Blob with per-account conditional writes. Local Preprod uses SQLite when Blob credentials are absent. Reconciliation runs on account reads and before new order reviews, with bounded batches of pending orders. Once an account is revisited, its stored signed-order evidence can recover fills even if the originating browser no longer has the receipt. The public response exposes aggregate points and fees, the number of pending orders and the current payment hash. Signed bytes remain private. The local simulator uses virtual balances and browser storage. The hosted Demo uses Preprod.

The treasury is bound to the Preprod policy version in `frontend/src/lib/alpha.ts`. A mainnet launch or treasury rotation requires an explicit policy version and treatment of existing balances. Demo and Preprod points carry no mainnet entitlement.
