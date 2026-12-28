# Security

Only the contract exists so far, on testnet. It is **unaudited**. The website, bot and worker can't move money yet.

## What the contract enforces

- A Tab spends only for the GitHub ID its owner signed, within its budget, optional caps and expiry.
- Raising, lowering, removing or revoking a limit needs the owner's wallet.
- Tips and refunds go only to the linked wallet and the recorded refund address. No caller can name another one.
- A tip ID works once, even after a claim or refund.
- A pause stops new tips and new Tabs. It can't stop a claim, a refund or closing a Tab.
- There is no upgrade function, and no way for the admin to withdraw held tips directly.

## What you must trust

- **The operator key** can send a Tab tip to the wrong person inside the Tab's limits. It can also link a wrong wallet to a GitHub ID that has none, and so claim the tips held for it.
- **The admin key** can pause new tips, change token limits, and appoint an operator with the powers above.
- **Token issuers** may freeze or claw back their coin, including held tips. Escrow is counted separately for each token.

You can always revoke a Tab without Commend, by setting the token's approval for the contract to 0 with any Stellar tool.

## Not in the contract

If a payer's own balance is too low, or the approval was revoked elsewhere, the token refuses the transfer and the whole tip fails.

[PRD.md, section 12](../PRD.md#12-security-privacy-and-trust) has the trust model for the finished product.
