# NEXUM swap fees and points

## Creator Magic Links

**Release status.** These rules describe the creator-link implementation in this repository. Support on the hosted sites is unverified. No funded Mainnet creator payout has been tested.

1. Connect a wallet in Trade, select a token and open **Share**.
2. Check **Create a Creator Magic Link**. The URL and QR code expose your full payment address and the exact token ID (policy ID plus hex asset name).
3. Check both values, then select **Copy Magic Link** or share the QR code. Anyone can read, edit or forward the URL. The recipient should verify the displayed address before signing and can select **Remove creator**.

A verified Direct buy or sell of that asset on Mainnet or Preprod can earn the creator **50% of the existing 0.1% fee** at settlement. The trader pays the same rate and keeps the same swap output. The creator must have a valid payment address on that network. The trader's own payment key is ineligible, including another address with the same key. The treasury cannot be the payer or creator for a split. Switching tokens, opening a link, requesting a quote or following an [external route](MAINNET-ROUTING.md) earns no creator fee.

The first recorded submission of a signed order fixes the creator, if any, for that order hash. Retrying the same order cannot add or change its recipient. Later orders can use different links. The inviter from a Rewards referral has separate rules and earns points independently. A creator link confers no right to a trader's future fees.

## How a trader settles fees

For each verified Direct fill, divide the ADA amount in lovelace by 1,000 and round down. Use the ADA input on a buy and the actual ADA received excluding the returned deposit on a sell. A 100 ADA buy accrues 0.1 ADA. An 80 ADA sale accrues 0.08 ADA. Pending, cancelled and returned orders incur zero. Historical orders keep their original terms. Pool fees, batcher fees, network costs and refundable deposits are separate.

NEXUM tracks fees for each payer on each network. It adds each fee once to either the ordinary balance or the balance for one creator address. Two traders who each owe 1 ADA for the same creator still have two separate balances. The collection threshold is **2 ADA per balance** (2 tADA on Preprod).

A payer can have up to **four distinct creator addresses** with unpaid fees or pending orders. A fifth address blocks review. Select **Remove creator** to continue without that link, or try again after an earlier balance settles or a pending order closes without a fill.

| What is eligible | What the next settlement pays |
| --- | --- |
| One or more creator balances have reached 2 ADA | Select the largest eligible creator balance. Send half, rounded down to whole lovelace, to that creator. Send the rest, including any odd lovelace, plus all ordinary fees to the treasury. Other creator balances carry forward. |
| Only ordinary fees have reached 2 ADA | Send all ordinary fees to the treasury. Every creator balance carries forward. |
| No individual balance has reached 2 ADA | No payment is due, even if the total exceeds 2 ADA. |

For example, a trader owes 2,000,001 lovelace for one creator, 1,500,000 for another and 400,000 in ordinary fees. The first creator receives 1,000,000 lovelace. The treasury receives 1,400,001. The other 1,500,000 stays on the trader's account.

When fees are due, the trader opens Rewards to check the recipients and amounts, then signs a separate payment before the next Direct order review. Each payment can cover one creator. The wallet also pays the [network fee](https://developers.cardano.org/docs/learn/core-concepts/fees/). The creator receives a separate output automatically when the payment confirms. There is no creator claim or earnings dashboard. A trader who never returns can leave fees unpaid indefinitely. Count only confirmed treasury receipts as platform revenue and exclude transfers from the treasury to itself.

## Points

### Reference program

Binance Alpha combines daily balance tiers and purchase-volume tiers. Its published balance tiers award one through four points from USD 100, 1,000, 10,000 and 100,000 in eligible assets. Purchase-volume points begin at USD 2 and increase by one at each doubling. Trades are valued at execution and attributed to the UTC snapshot date. Sells do not earn volume points. Binance also describes a daily minimum balance eligibility condition. [Official rules](https://www.binance.com/en/support/faq/detail/12e7f2e555704f9c8e852d1c1afb032a)

The rolling balance covers 15 days. Campaigns can set qualification thresholds, token eligibility periods and temporary multipliers. Users can opt into events that consume points. Account controls, eligible trading venues, listed payment assets and wallet restrictions help Binance determine which activity qualifies. These rules depend on infrastructure and identity signals specific to that venue. [Program guide](https://www.binance.com/en/learn/how-to-earn-and-use-binance-alpha-points)

### Preprod Alpha Points for project token sales and airdrops

The score sums daily tiers over the current UTC date and the previous 14. For every supported NEXUM market, verified ADA-to-token purchases contribute gross USD-equivalent volume. Sells earn zero and leave purchase volume intact. Aggregate purchases before rounding to whole microdollars. A daily total of $2 earns 1 point, $4 earns 2, $8 earns 3, $128 earns 7 and $2,048 earns 11. Every further doubling earns another point. Participating projects set their own eligibility and allocation rules.

The execution block time selects the previous completed UTC hour’s Coinbase Exchange ADA/USD close. Test ADA uses that mainnet reference solely to express test volume. A missing candle leaves the purchase awaiting pricing. Account reconciliation retries and saves the historical rate with the fill. Existing verified purchases within the window use the same rules. [Coinbase candle specification](https://docs.cdp.coinbase.com/api-reference/exchange-api/rest-api/products/get-product-candles)

### NEXUM Points for the platform TGE referral campaign

Share the personal link from Rewards. The first signed NEXUM order of a new Preprod payment credential binds the inviter. The inviter earns one lifetime NEXUM Point after the referred wallet completes a verified token purchase in any supported market. Multiple purchases, alternate addresses with the same payment key, self-referrals and returned orders cannot generate additional credits. An inviter can refresh Rewards to reconcile outstanding referrals independently. A wallet-level count does not establish unique people. Any future distribution will need published eligibility rules.

Fills require an exact order output, the consuming transaction, Minswap apply-order evidence, an authentic pool transition, a qualifying payout and three confirmations. Live credits are recorded once per payment credential using conditional writes. Both scores are separate from founder-defined launch receipt credits. Demo uses a fixed synthetic $1 per virtual ADA and a separate practice wallet opened from the inviter’s link in the same browser. Demo credits stay on that origin.

## Storage and operations

The ledger reserves signed bytes and a validity bound before submission. It rejects conflicting or outdated payments. A retry uses the original bytes. A temporary provider 404 cannot release the reservation. Each confirmed payment hash credits the covered balances once. See [the settlement specification](../spec/minswap.md#settlement).

Live uses private Vercel Blob with per-account conditional writes. Local Preprod uses SQLite when Blob credentials are absent. Reconciliation runs on account reads and before new order reviews, with bounded batches of pending orders. Once an account is revisited, its stored signed-order evidence can recover fills even if the originating browser no longer has the receipt. The local simulator uses virtual balances and browser storage. The hosted Demo uses Preprod.

**Account visibility.** The public account response reports the total payable and creator share without individual creator addresses. The recipient is still public. Anyone with the relevant public wallet and UTxO information can request an unsigned payment review showing that address and amount. The payer must sign to authorize payment. The confirmed transaction also shows the recipients on Cardano.

Preprod uses the treasury in `frontend/src/lib/alpha.ts`. Mainnet uses `NEXUM_MAINNET_FEE_ADDRESS`, validated in `frontend/src/lib/server/fee-payment.ts`. A treasury rotation requires a plan for existing balances. Demo and Preprod points carry no Mainnet entitlement.
