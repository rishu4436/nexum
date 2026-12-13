# NEXUM in four minutes

**Opening question** — What happens to a buyer’s ADA if a token launch misses its target?

A founder can publish a sale on their own site. Each buyer gets a separate position. If the launch fails, the buyer can reclaim their principal and refundable deposit. On success, the treasury receives that buyer’s principal in the transaction that delivers their tokens.

Before presenting, open the [local simulator](http://localhost:3000), [example project site](http://localhost:4174), [Genesis Passport](https://nexumoncardona-demo.vercel.app/passport/preprod-v2-6fc04f1095e22d6d0e33e46a4e033b23321672c8731ea88de240bd0f34cb3626-0) and [Booster preview](https://nexumoncardona-demo.vercel.app/boosters/preview). The [app guide](APP.md) covers both local tabs. This walkthrough needs no wallet signature.

## 0:00–0:55 · Show the refund first

In the local simulator, select **Try demo**, then **Arcline Protocol**. Point to the target and deadline. Quote two lots for 100 ARC, select **Simulate contribution**, then **View positions** and **Simulate failed-sale refund**. Show the refunded position and restored 2,500 virtual ADA balance.

The buyer can recover their own position without waiting for the founder to distribute refunds. The screen uses simulated funds. The [local Yaci test record](STATUS.md#release-checks) separately documents an executed refund.

## 0:55–2:05 · Follow a successful sale on Cardano Preprod

Open the Genesis Passport. Check the supply, price, cap and settlement rules. Open the [sale finalization](https://preprod.cardanoscan.io/transaction/41b2482484f41261457a9634952dfec81f15e1e51eff2fc3e2288877366f5569), then the first settlement. Point out the buyer’s NXG and returned deposit alongside the treasury’s principal.

| Preprod settlement | Buyer receives | Treasury receives |
| --- | ---: | ---: |
| [First position](https://preprod.cardanoscan.io/transaction/369d51b97a02c3071b57f3bc813fcda5ec96424799e6ea98e4207c9588036244) | 200 NXG | 4 tADA |
| [Second position](https://preprod.cardanoscan.io/transaction/28d82ac2737b2cead4a9c08d190448885020f09989209331bc01543c2731d607) | 100 NXG | 2 tADA |
| [Third position](https://preprod.cardanoscan.io/transaction/fbfa9e9dbc4ae338534dd878dbe69f6f4cf062c200ac0df0ca8a10863f5d3e41) | 200 NXG | 4 tADA |
| **Total** | **500 NXG** | **10 tADA** |

Those three test positions used two buyer addresses. The separate [100 NXG team lock](https://preprod.cardanoscan.io/transaction/2471bf6c1b3322c9a08535e99af5bfca97e00dc6978f0fb5b4504d281dd3c21c) was [claimed in full](https://preprod.cardanoscan.io/transaction/3e524ddcec95b9ebb7ffc9a10b30a43bb7a2fd82851b86af78dc5870f82a6485).

## 2:05–2:45 · Put checkout on the founder’s site

On the local example project site, enter three lots. Show the 150 ARC quote and select **Review on NEXUM**. The new tab preserves the quantity. A founder can distribute the [widget](WIDGET.md) while buyers review terms and approve live transactions on NEXUM.

## 2:45–3:30 · Show what brings buyers back

In **Booster preview**, join, simulate a purchase, advance to phase two, buy again and advance to claims. Claim the practice reward. **Customize practice** lets founders change each phase’s duration, purchase count, minimum spend and separate-day rule.

[Mainnet Trade](https://nexumoncardona.vercel.app/trade) compares routes. Only verified direct purchases qualify for Booster. A repeat purchase during rewards measures participation. The next pilot should measure whether those wallets return after incentives end.

## 3:30–4:00 · Explain the business and limits

Open the [ten-slide business pitch](NEXUM-Pitch.pdf) for the fee and break-even assumptions.

Protected sales carry no platform success fee. Booster’s planned price is **100 ADA per funded campaign**. NEXUM takes 0% of the reward pool. A separate 3 ADA reserve is refundable. Verified direct swaps accrue **0.1%**. One sponsor fee equals the accrual on 100,000 ADA of direct fills. Count only confirmed fee payments as receipts.

Protected launches remain on Preprod. [Booster](BOOSTER-CAMPAIGNS.md) is a pilot with a platform-controlled distribution signer. Mainnet campaign funding remains closed pending a funded Preprod rehearsal and independent custody review.
