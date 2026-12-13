# Booster v1

This is a separate sponsored token distribution. It uses Cardano payment keys and native timelocks. No sale, vesting, receipt, Settings or protected principal UTxOs participate. The sponsor is the funding wallet, with no implied endorsement by the token issuer.

## Publication

A sponsor chooses a supported direct ADA pair by full asset ID, a title, an entry threshold in rolling Alpha Points, UTC start, duration, two phase budgets in integer token units, and a minimum purchase value and count per phase. At least one qualifying purchase must be made in each completed phase. Each purchase must independently meet the minimum. The second phase depends on the first. The server binds the network, sponsor, terms, fixed fee, treasury, unique nonce, refund slot and version to the rules digest. The sponsor signs a transaction committing this digest and paying the platform fee once, with no percentage of the token allocation. Tokens and a refundable 3 ADA reserve go to an isolated native script. Other outputs must be sponsor change. No publication or enrollment before three confirmations.

## Enrollment and evidence

Sign a five-minute origin-bound message naming the full payment address, network and rules digest during phase one. One enrollment per payment credential survives key reuse across addresses and later points expiry. Snapshot confirmed Alpha at entry without spending it. Verify stored NEXUM purchases by payment key and network, exact policy and asset name, execution strictly after enrollment, half-open UTC phase and unique order hash. The existing ledger requires valid swap execution, three confirmations and the historical price. Ignore sells, returns, unpriced or pending fills and external links. X links are optional and confer no reward.

The 24 hours after phase two allow delayed reconciliation. Final reconciliation checks all enrolled wallets, including absent participants, and rechecks the winning batches on chain before sealing. Evidence that remains unavailable must not produce an unsupported payment. Awards divide each phase budget equally in base units, rounding down. Zero qualifiers leave the entire budget unused. Claimants receive the sum once. Unallocated dust, missed claims and the ADA reserve go back to the sponsor. No wallet count is a count of people.

## Verification and review

The first final check for each participant after the reconciliation day closes that wallet's evidence window. It excludes orders that remain pending or unpriced. Each participant is checked once in the final pass. A chain provider outage pauses verification. An absent or rolled-back winning batch triggers a search for another eligible fill. Reconciliation proceeds in bounded groups of four while a campaign is open in the app. The pilot permits 500 payment keys. No external scheduling service is required.

The client retains the funding ID before asking the sponsor to sign. The server validates a domain-separated authentication tag over each funding or claim review independently of the exchange seal and rechecks the stored terms, signer, inputs, interval, recipients and output values at submission. A claim reserves the vault before co-signing. If interrupted before both signatures are durable, the reservation still requires expiry and unspent evidence to release. Retry only complete signed bytes.

## Spend authority and recovery

The native script permits a unique NEXUM campaign key before the refund slot or the sponsor payment key from that slot onward. This trusts the NEXUM signer for allocation and custody until expiry. Native script validation alone does not enforce the off-chain allocation. Run with a separate private signing seed and private conditional-write storage. Disable Mainnet funding until independent review and a full Preprod rehearsal. Never derive authority from a browser secret or the exchange seal.

A claimant signs for their enrolled address and provides network fees and the minimum ADA for their own token output. NEXUM co-signs only a verified entitlement, consuming the specific current escrow output and recreating the exact remaining tokens and reserve at the same script. If all tokens are paid, return the reserve to the sponsor immediately. The 30-day window begins after the reconciliation day. From expiry the original sponsor can recover residual assets without a platform signature. The original native script and refund slot remain available for independent recovery. A single pending transaction per campaign is persisted before submission. Retry identical signed bytes during uncertainty. Advance state only after confirmation and release expired reservations only with positive evidence that the input is unspent. A rejected wallet signature does not consume an award.
