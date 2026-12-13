# Mainnet swap routing

The Trade screen and swap widget compare exact-input swaps between ADA and one native token. A current, authenticated Minswap V2 pool is required. The comparison is deterministic. A route never signs a transaction or sends a wallet address to a quote service.

## Choosing a route

Auto compares the direct wallet order with eligible external estimates. Direct skips the quote services and retains the NEXUM order review. Links carrying `?booster=<id>` start on Direct. The URL expresses a preference only. Eligibility still requires a verified fill and all campaign checks.

The same-origin `POST /exchange/routes` endpoint accepts the complete hex asset unit, buy or sell side, integer input in base units, 50, 100 or 200 basis points of slippage and the token precision or null. It is restricted to a writable Mainnet host and a Mainnet chain configuration. It rejects extra fields and limits requests. It sends only the necessary pair, amount and routing parameters to the following providers.

| Estimate | Availability | Nonrefundable ADA charges |
| --- | --- | --- |
| Direct Minswap V2 | Verified pool | 2 ADA batcher fee and 0.1% of the ADA side on verified fill, truncated to lovelace |
| [Minswap aggregator](https://docs.minswap.org/developer/aggregator-api) | Integer units including tokens with unknown precision | Total DEX fee and optional aggregator fee |
| [Realtap](https://realtap.app/developers/reference.md#swap) | Known precision matching both assets and index lag up to 180 seconds | Batcher and interface fees |
| [DexHunter](https://dexhunter.gitbook.io/dexhunter-partners/trading/swap) | Known precision, server-only `DEXHUNTER_PARTNER_ID` and an itemized response | Batcher, provider and partner fees |

Amounts, path totals and response fields must match the request where supplied. Each minimum must cover at least `ceil(expected × (10000 − slippageBps) / 10000)` for the entire route. Minswap can apply tolerance per hop, so the adapter retries a too-low minimum once with tighter slippage. The other two adapters request one basis point less tolerance to allow for rounding. An invalid, unavailable or late provider drops out independently. Estimates expire 30 seconds after the request starts. The UI also rejects comparison against a direct pool observation older than 180 seconds. Preprod, local simulation and Demo use their existing paths.

## Comparing known costs

For ADA purchases, compare expected token output divided by ADA input plus nonrefundable ADA charges. For token sales, compare expected ADA output minus those charges. Use integer cross multiplication for ratios. A tied estimate uses the same calculation on the minimum, then keeps the direct order on an exact tie. Reject external sales where the minimum fails to cover the charges.

Pool trading fees already affect output. Returnable deposits affect the wallet balance required but stay out of the score. Network costs, including any separate fee settlement transaction, depend on the final transaction. They are excluded for every route. The ranking is an estimate and does not promise savings or a fill. Recheck the final amount, slippage, fees and asset ID before signing.

## Creator Magic Links

The repository supports `/trade?asset=<full-asset-id>&creator=<payment-address>`. In Trade, a connected wallet can opt in under **Share**. The URL and QR code make the address public. Check the address before signing or choose **Remove creator**. The link applies only while the selected token matches the full asset ID.

Auto still ranks routes by the same costs. An external route can win and earns no creator fee. Only eligible verified Direct buys and sells can share the existing 0.1% fee. When the trader settles, the creator receives half of the eligible balance, rounded down to whole lovelace. The [fee guide](SWAP-FEES-AND-POINTS.md#creator-magic-links) covers thresholds, exclusions and separate referral points. Hosted creator-link support is unverified, and no funded Mainnet creator payout has been tested.

## Review and receipts

Direct keeps the existing wallet review, order submission and fill verification. Reviewing an external winner reruns the comparison. The link appears only if a fresh estimate from the same provider still wins. The provider opens on its own origin and computes its own terms. Pair and amount hints can be ignored by the external site. No external quote, provider transaction or signature enters NEXUM's order builder. External trades have no NEXUM receipt, points or Booster credit.

The embedded widget opens a first-party review window with the exact input in base units and the selected routing preference. Auto compares again there. Only the existing direct order flow sends verified order status back to the widget.

## Local verification

Run `node node_modules/vitest/vitest.mjs run src/lib/server/routes/routes.test.ts --maxWorkers=1` in `frontend` for deterministic adapter, fee, minimum and endpoint tests. The Mainnet Playwright suite includes `tests/routing.mainnet.spec.ts` for refreshed provider review, stale quotes, the Direct override and widget handoff. The tests use local fixtures and require no wallet or partner credentials.
