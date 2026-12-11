# NEXUM protected sale

Each sale uses a Plutus V3 script as both minting policy and spending validator. Applying a founder's one-shot funding input gives the sale its own policy ID and enterprise script address. The policy issues the fixed native token supply and a singleton state marker in the same transaction. The sale holds exactly its cap in token lots. Any allocation above the cap goes to the immutable treasury address at initialization.

## Terms and assets

- Sale prices are integer lovelace per whole lot, with a 2 ADA minimum so even a one-lot settlement can fund the treasury output under the tested protocol parameters. A lot has a fixed positive number of token units, and the funding target and cap are expressed in lots.
- Terms fix the founder payment key, full treasury address, asset name, total supply, lot price, lot allocation, open and close times in POSIX milliseconds, and ADA deposits for state and position outputs.
- Version 2 checks the stored treasury at initialization and the buyer at contribution. Payouts support enterprise addresses and base addresses with an inline stake key or script hash. Payment keys and inline staking hashes are 28 bytes. Pointer and script-payment addresses are outside this payout format.
- The state marker is `NEXUM_STATE`. The issued asset name is 1–31 bytes and distinct from the marker. Receipt names are 32-byte Blake2b hashes of the serialised state input reference used to create each position. The policy issues the sale asset only at initialization. The position receipt is burned on settlement or refund.
- Script outputs carry exactly the specified ADA and native assets. The state deposit is at least 3 ADA and stays with the permanent state marker. The position deposit is at least 2 ADA, paid on contribution and returned on resolution. Transaction fees and any additional ADA for token output minimums come from the submitting wallet.

## Transitions

| Action | Preconditions | Transaction results |
| --- | --- | --- |
| Initialize | Founder signs, the one-shot input is consumed, and the terms and inventory balance are valid. | Mint the fixed supply and state marker. Create a single open state with zero raised lots and the cap inventory. Pay any founder allocation to the treasury. |
| Contribute | Open, buyer signs, the full finite validity interval is in `[opensAt, closesAt)`, and the new total is at or below the cap. | Replace the state, increasing only raised lots. Mint one receipt and create one position with exact principal, deposit, buyer address, and lot count. |
| Finalize | Open, with a transaction lower validity bound at or after the close. | Record success at or above the target, otherwise failure. Success reserves every sold lot. Failure leaves no token claim reserve. Anyone can finalize. |
| Settle | Successful state and authentic position for the same sale. | Spend both inputs. Burn the receipt, pay the exact token allocation and at least the refundable deposit to the buyer, and pay the exact principal to the treasury. Decrease remaining inventory and outstanding lots by the same amount. Anyone can submit because the outputs are fixed. |
| Refund | An authentic failed state is referenced by a transaction spending an authentic position. | Burn the receipt and return the full principal plus deposit to the buyer. The founder's signature is unnecessary. The state stays available for other refunds. |
| Recover inventory | Founder signs after finalization. | Return all unreserved inventory to the treasury. Keep the outcome and all outstanding successful allocations in the state. |

## Authorization and accounting

The marker and receipts authenticate state and positions. A datum at the script address alone gives no rights. Each issuance or burn validates the entire mint map for this policy. The state validator authorizes a successful settlement only with one authentic position input, and the position validator requires the matching state input and settlement redeemer. Refunds use the unique failed state as a reference and burn a single receipt per sale. Payout datums bind outputs to the sale policy, receipt, and payment purpose, including when the buyer and treasury use the same address.

The sale serializes contributions and successful claims through its singleton state. A stale state input requires a new transaction review. Failed refunds are independent of other refund transactions and unsold inventory recovery. The permanent outcome marker retains its initial ADA deposit. The launch protocol has no administrator seizure or timeout that redirects a buyer's position.

Launch IDs of the form `network-v2-transaction-index` use the current CIP-57 validator. Existing unversioned IDs continue to use the frozen v1 blueprint and original policy and address. The explicit version distinguishes two policies even when derived from the same anchor.

The initial alpha has one price and one outcome per sale. The existing ContractsLibrary Settings example remains in the scaffold. Team vesting, production deployment, and browser wallet integration require separate evidence.
