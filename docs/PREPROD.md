# Verify NEXUM on Cardano Preprod

Configure `frontend/.env.local` using [the example](../frontend/.env.example). Set `CARDANO_NETWORK=preprod`, a supported provider and its server-side key. Run `just frontend` from the repository root. Use separate funded Preprod accounts for the founder and buyers, with enough test ADA for fees, deposits and collateral. Approve every transaction in the browser wallet after reviewing it.

Set `NEXUM_NUFI_PREPROD=true` for an authorized Preprod application origin before the Next.js build and at runtime. The pinned NuFi SDK loads `https://wallet-testnet-staging.nu.fi` and requests Google through its CIP-30 provider. NuFi documents localhost support and mainnet domain allowlisting. Confirm hosted Preprod eligibility and any commercial terms with NuFi before a hosted rollout. [Official NuFi integration instructions](https://nufi.gitbook.io/developer-docs/nuficonnect-single-sign-on-sdk-for-cardano-dapps/instructions)

## Wallet evidence

| Wallet or path | Implemented | Evidence required for Preprod approval |
| --- | --- | --- |
| NuFiConnect Google | Official SDK 0.7.1, responsive iframe and application-controlled sign-out | Authorized Google account, working OAuth on the chosen origin, funded embedded wallet, Studio proof and transaction approvals in Chromium. Android Chrome requires a device run. |
| Eternl | Discovered CIP-30 extension, shared adapter | Installed extension set to Preprod, funded wallet, recorded version and user-approved signatures. |
| Lace | Discovered CIP-30 extension, shared adapter | Installed extension set to Preprod, funded wallet, recorded version and user-approved signatures. |
| Other CIP-30 extensions | Generic discovery with required capabilities checked | Individual wallet and browser evidence. |
| Mesh headless wallet and explicit browser test bridge | Local Yaci fixtures | The fixtures exercise application paths on an ephemeral local chain. |

1. Open Studio and sign the one-time login challenge. Draft two fixed-price sales with a short valid window and a reachable target. Add team vesting to one launch.
2. Review, sign and confirm the mint and vesting lock. Publish both launch pages and copy their Passport links.
3. From an external widget host, follow the first-party checkout. Contribute enough to reach the target in one sale. Keep the other below its target.
4. After close, finalize both sales. Claim tokens on the successful sale and refund the failed sale from the buyer's wallet. Verify the exact treasury output in the successful transaction and the full principal and deposit in the refund.
5. Connect the separate beneficiary to Portfolio, find the original lock and confirm the claim. Confirm locker recovery separately as configured. Record the public explorer links, policy IDs, validator addresses, output references, browser and wallet versions, and confirmations against the exact release commit.

Check `/api/health` for the configured network and `/api/ready` for a live provider read. The server verifies the provider genesis and selected wallet inputs on Preprod before preparing a transaction. An empty testnet wallet still needs funding to prove the network. Keep provider keys and wallet recovery phrases outside documentation and Git.

Preprod transactions and browser-wallet evidence are pending. See [local Yaci evidence](STATUS.md).
