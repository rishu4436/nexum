# Minswap V2 exchange

The Preprod Demo supports direct exact-input routes between test ADA and native assets, defaulting to the Preprod MIN asset in the [Minswap SDK](https://github.com/minswap/sdk). The local simulator and Yaci do not place public exchange orders. This is a third-party exchange order, independent of the launch validators and escrow guarantees.

- Read the Preprod pool script output holding one MSP authentication token, the LP asset derived from both units using SHA3-256 and the matching ADA/token datum. Require positive backed reserves, static fees and a unique pool. Compute the integer output as floor(input × (10000 − directional fee) × reserveOut / (reserveIn × 10000 + input × (10000 − directional fee))). Round the minimum up after slippage. Check the quote again at review.
- Use the Minswap SDK 0.5.0 OrderV2 exact-in representation, kill on failed minimum, sender signature canceller and sender payment address for both outcomes. The order pays input plus 2 tADA batcher fee and 2 tADA deposit. The network fee is additional. Set a 20 minute order expiry with a maximum 0.5 tADA cancellation tip. Expiry permits cancellation and cannot guarantee a refund time. Bound the placement transaction separately.
- Use the regular CIP-30 review, witness validation, durable submission and reconciliation flow. Confirmation proves only placement. Check the actual spend of that exact order, valid batch transaction, authenticated pool transition and output to the receiver meeting the minimum before reporting a fill. Show the net received amount excluding returned ADA deposit. A missing index, ambiguous payout or failed check is never proof of a fill or a failed transaction.

Settlement uses integer base units. The interface converts Mainnet amounts using verified [Minswap token metadata](https://docs.minswap.org/developer/aggregator-api) for the exact asset ID. Preprod MIN uses six decimals. Other unverified tokens display explicitly labelled raw units and accept integer input only. The selector takes a policy ID followed by a hex asset name. Founders can create a pool on the [Minswap Preprod site](https://testnet-preprod.minswap.org/liquidity/create-pool) with their own available inventory. NEXUM never withdraws locked assets or signs for them. A pool can itself hold another pool’s LP token, so LP presence alone is insufficient.

## Hosted exchange

The exchange uses the verified wallet, output inspection and witness validation shared with the local application. On stateless hosts, the server authenticates and encrypts the review, then seals the signed bytes before submission. The originating browser must durably store the opaque recovery record before sending. It can resubmit only those exact bytes within their original ledger window. Read the original placement output and its spend from Preprod to reconstruct status after reload. A missing index stays uncertain. The encrypted record is local to this browser and does not grant access to any other wallet action. The local simulator never submits an order. The public Preprod Demo supports wallet-signed orders.

## Platform fees and eligible fills

Orders accepting fee version 1 require the owner's payment-key signature. A version 1 fill also requires the apply-order spending redeemer on the exact original output. Once the execution block has at least three confirmations, record the fill timestamp and the amount of ADA paid or received, excluding the deposit. The fee is that amount in lovelace divided by 1,000 with integer truncation. Returned orders, uncertain outcomes and legacy orders do not generate a liability. The Minswap minimum output is preserved.

### Creator attribution

Trade lets a sharer opt into a Creator Magic Link of the form `/trade?asset=<asset-unit>&creator=<payment-address>`. Bind the full public payment address to one exact asset unit (policy ID and hex asset name). A different asset, an invalid or wrong-network address or a creator with the payer's own payment key cannot earn a share. Exclude the treasury as both payer and creator. The trader can remove the creator before signing.

The first registration of a signed order fixes the attribution for that order hash, including the absence of a creator. A retry cannot redirect it. Each later order has its own attribution. The Rewards inviter and referral points are independent.

On Mainnet and Preprod, only eligible verified direct buys and sells accrue creator-linked fees. External handoffs, simulations and Yaci produce no creator payment. A link does not change route ranking, the fee, the minimum output or the swap recipient. Track the full fee once per fill in the payer's ledger for that network, either as an ordinary fee or against the linked creator address.

Limit each payer to four distinct creator addresses with outstanding fees or pending orders at a time. Count each address once across both sets. Reject attribution to a fifth address. The payer can remove that creator or retry when a slot becomes available.

### Settlement

Before another direct order review, require the payer to settle any eligible balance. Apply the threshold of 2,000,000 lovelace (2 ADA or 2 tADA) separately to each creator balance and the ordinary balance. Never combine different payers' balances.

1. If a creator balance reaches the threshold, select the largest eligible balance `C`. Break ties by lexicographically smallest address. Send `floor(C / 2)` lovelace to that creator and `C - floor(C / 2) + ordinary` to the network treasury. Include the entire ordinary balance even if it is below the threshold. Carry all other creator balances forward.
2. Otherwise, if ordinary fees alone reach the threshold, pay them to the treasury and carry all creator balances forward.
3. Otherwise no settlement is due, even if the combined balance reaches the threshold.

The payer reviews and signs a separate transaction containing the exact treasury output, the creator output when applicable, wallet change and the displayed network fee. Enforce a finite validity bound. Persist the signed payment under a compare-and-swap reservation before submission. A temporary 404 cannot clear an in-flight payment. On confirmation, apply each payment hash once to the balances covered by that payment. Creators receive their output directly without a claim. See the [fee examples and attribution rules](../docs/SWAP-FEES-AND-POINTS.md).

The public account response reports the payable amount and creator share without individual creator addresses. The unsigned payment review must show the exact recipient and output amounts. A party with public wallet and UTxO information can request this review. Treat the recipient as public. Only the payer's valid witnesses authorize payment.

## Mainnet direct swaps

Live uses the Minswap V2 Mainnet order validator, authentication token and LP policy published in the [Minswap deployment manifest](https://github.com/minswap/minswap-dex-v2).
Match the selected pool ID to the LP unit derived from the ADA/native-token pair before offering a swap. The quote comes from an authenticated unspent pool on Demeter. CoinGecko supplies market data.
Before building or submitting, verify the provider reports Mainnet genesis magic 764824073 and a current tip. Bind the CIP-30 network ID, payment address and signed order receipt to Mainnet.
The existing exact-input minimum, expiry, escrowed batcher fee, returnable deposit, signed-order recovery and fill verification apply. Fees accrue only on verified fills.
Store exchange history and fee ledgers by network. Require Mainnet payment addresses for Mainnet fee settlement. The published launch contracts and Studio API remain on Preprod.

## Mainnet route selection

Auto compares the direct order with fresh estimates for the same pair, input and whole-route slippage limit. Rank buys by tokens per ADA spent and sales by net ADA after known route fees, excluding network costs and refundable deposits. Retain Direct on equal estimates and minimums, on provider failure and by default for Booster links. An external winner requires a fresh estimate and explicit review at the provider. Only verified direct orders participate in NEXUM receipts, fees, points and Booster checks. See [Mainnet swap routing](../docs/MAINNET-ROUTING.md).
