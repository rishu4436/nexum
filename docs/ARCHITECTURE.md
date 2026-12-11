# NEXUM architecture

App visitors read launch metadata and authenticated chain state through the Next.js API. Studio adds a signed wallet session for project drafts, publishing, and campaigns. The embed SDK frames a restricted view and sends buyers to App for transaction review. The on-chain protocol is described in [spec/nexum.md](../spec/nexum.md).

SQLite stores metadata, review intents and derived indexes. A provider supplies blocks, protocol parameters, unspent outputs, transaction evaluation, submission and confirmation. The app builds with MeshJS, independently decodes the unsigned CBOR, and requests the user's wallet witness for the reviewed body. A transaction's stored review and its indexed outputs determine the app's confirmation status. Once a receipt exists on chain, a buyer can build the corresponding claim or refund independently using the off-chain library.

| Route | Purpose |
| --- | --- |
| `GET /api/health` | Reports the selected network and whether provider configuration is present. |
| `GET /api/launches`, `/api/launches/:saleId/passport` | Lists published launches and retrieves declared and verified facts. |
| `GET /api/quotes?sale=:saleId&lots=3` | Quotes exact lots, quantities, deposits and state output reference. The review supplies the fee. |
| `POST /api/auth/challenge`, `/api/auth/verify` | Starts and verifies a one-time wallet proof for a Studio session. |
| `POST /api/transactions/review`, `/api/transactions/submit` | Reviews unsigned outputs, then receives the explicit wallet witness. |
| `GET /api/transactions/:hash`, `/api/wallet/:address` | Looks up transaction evidence and observed payment-address positions. |
| `GET /api/market`, `/api/market/candles`, `/api/market/earn` | Reads market information outside the execution network. |

Economic quantities cross the API as integer strings. A launch ID includes the network and anchor output. The demo keeps its transactions and virtual balances in browser-local state.
