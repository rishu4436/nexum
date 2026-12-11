# Verify NEXUM on Cardano Preprod

Configure `frontend/.env.local` using [the example](../frontend/.env.example). Set `CARDANO_NETWORK=preprod`, a supported provider and its server-side key. Run `just frontend` from the repository root. Use separate funded Preprod accounts for the founder and buyers, with enough test ADA for fees, deposits and collateral. Approve every transaction in the browser wallet after reviewing it.

1. Open Studio and sign the one-time login challenge. Draft two fixed-price sales with a short valid window and a reachable target. Add team vesting to one launch.
2. Review, sign and confirm the mint and vesting lock. Publish both launch pages and copy their Passport links.
3. From an external widget host, follow the first-party checkout. Contribute enough to reach the target in one sale. Keep the other below its target.
4. After close, finalize both sales. Claim tokens on the successful sale and refund the failed sale from the buyer's wallet. Verify the exact treasury output in the successful transaction and the full principal and deposit in the refund.
5. Confirm beneficiary claim and locker recovery separately as configured. Record the public explorer links, policy IDs, validator addresses, output references, and confirmations against the exact release commit.

Check `/api/health` for the configured network. A configured key still needs a successful provider read and a valid wallet transaction to pass verification. Keep provider keys and wallet recovery phrases outside documentation and Git.

Preprod transactions and browser-wallet evidence are pending. See [local Yaci evidence](STATUS.md).
