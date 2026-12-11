# Security assumptions

| Boundary | Application behavior |
| --- | --- |
| Sale state and receipts | The Aiken validators bind outcomes and payments to authenticated state and positions. The [protocol specification](../spec/nexum.md) describes value and timing invariants. |
| Wallet identity | Studio verifies an expiring, single-use wallet challenge. Project ownership and the role authorizing each script spend are checked independently. |
| Network | The execution provider must identify the selected test network and resolve the wallet's supplied unspent outputs there. Both public market data and demo state sit outside transaction execution. |
| Review and signing | App displays decoded transaction outputs and fee. It checks indexed outputs before marking the reviewed body confirmed. |
| Cross-origin widget | The app limits frame ancestors to configured origins. The widget opens wallet actions at the app origin. |
| Optional AI | The configured model may classify a question. Published launch facts and limits come from deterministic code. |

ContractsLibrary vesting is a pinned pre-release primitive. Recovery is possible for the locker after the date recorded in the datum. An independent audit, production infrastructure review, and public Preprod verification are still release gates. A confirmation reflects the current provider view and can change after a rollback. The app rechecks indexed confirmation and reward qualification when read.

A review expires on the application clock. The decoded transaction's separate ledger interval controls whether an already signed body may land. Before sending anything to the provider, SQLite stores the validated signed bytes and a lease. Retries reconcile the original hash and reuse those bytes. A finite ledger expiry requires a later observed slot and a provider result showing the transaction missing. Legacy bodies without an indexed upper bound stay uncertain. A rolled-back confirmation also stays uncertain. Project mint and vesting operations keep their uniqueness lock while delivery or confirmation is uncertain.

The vesting lookup starts at the registered lock transaction and output index. Each hop must spend the preceding output, use the pinned claim or cancel redeemer, and have a valid indexed transaction. An ambiguous continuation or missing index evidence is shown as unavailable. Buyer outcomes similarly require a transaction spending the authenticated receipt and showing its defined payout.
