# Security

The contract is **unaudited**. It runs on testnet, where money has no value, and since 30 December 2026 also on mainnet, where money is
real. Mainnet is open to everyone. One tip has been paid there so far; Tabs, held tips, claims, refunds and QR tips have only been proven on testnet.

## What is simulated

Only GitHub, and only in the demo: the sample people, their pull request, and signing in as one of them. The demo server also
keeps a throwaway testnet wallet for each of them and signs with it. A real deployment never holds a wallet's key. Every
payment in the demo is a real testnet transaction.

## What the contract enforces

- A Tab spends only for the GitHub ID its owner signed, within its budget, optional caps and expiry.
- Raising, lowering, removing or revoking a limit needs the owner's wallet.
- Tips and refunds go only to the linked wallet and the recorded refund address. No caller can name another one.
- A tip ID works once, even after a claim or refund.
- A pause stops new tips and new Tabs. It can't stop a claim, a refund or closing a Tab.
- There is no upgrade function, and no way for the admin to withdraw held tips directly.

## What you must trust

- **The operator key** can send a Tab tip to the wrong person inside the Tab's limits. It can also link a wrong wallet to a GitHub ID that has none, and so claim the tips held for it.
- **The deposit key** holds each QR payment for the seconds before it goes to the contract. Whoever has the key could take it. A payment that matches no request, or that the contract won't take yet, stays in that account longer. Paying from a connected wallet avoids this.
- **The admin key** can pause new tips, change token limits, and appoint an operator with the powers above.
- **GitHub** tells us who wrote a comment and who contributed. If it is wrong, or your account there is stolen, tips can go out
  inside your Tab's limits. Raising a limit still needs your wallet.
- **Token issuers** may freeze or claw back their coin, including held tips. Escrow is counted separately for each token.

Two more things follow from the design, and neither lets anyone take money:

- Someone who locks up tips worth the whole escrow cap for 30 days stops other tips in that currency from being held. Tips to linked wallets still go through, and the admin can raise the cap.
- Circle can freeze the contract's USDC or EURC. Then tips, claims and refunds in that currency fail as a whole and change nothing, until it is unfrozen.

On mainnet, a tip is at most 100 XLM, 25 USDC or 25 EURC, and the contract holds at most 1,000 XLM, 250 USDC and 250 EURC in unclaimed tips. These
limits are low because the contract is unaudited.

You can always revoke a Tab without Commend, by setting the token's approval for the contract to 0 with any Stellar tool.

## What is public

Stellar is a public ledger. "Hide my name" keeps your GitHub name off a tip. It doesn't make the payment invisible.

| What                                                  | Who can see it                                                                                                                |
| ----------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| A tip's amount, currency, receiver and time           | Everyone, on Stellar                                                                                                          |
| Its note, thread and reason                           | Everyone who can open the tip's page. They aren't on Stellar                                                                  |
| Your GitHub name, when it is hidden                   | Nobody. We don't store it with the tip                                                                                        |
| Your wallet's address, paying from a connected wallet | Everyone, on Stellar, beside the tip                                                                                          |
| Your wallet's address, paying by QR code              | Everyone sees that it paid Commend. Which tip that was isn't published, but the same amount at the same time can give it away |
| The memo of a QR payment                              | Everyone, on Stellar. Whoever saw the code before you paid can use it to find your payment                                    |
| A refund address you typed                            | Everyone, on Stellar, beside the tip                                                                                          |
| Your sending limits                                   | Everyone, on Stellar                                                                                                          |

- **Commend can match** a QR payment to its tip, and has to: that is how the money reaches the right person.
- **Older QR tips can be matched by anyone.** Until 30 December 2026 the ID of a QR tip was made from public data alone, so it leads to the wallet that paid. The ledger can't be changed. Newer IDs need a secret that only our server has.

## What the website does

- It prepares every transaction a wallet signs, and accepts back only those, with that wallet's signature, within five minutes.
- It checks the wallet's network before asking for a signature. Some wallets can't say which network they are on; then the page asks you to look, and a signature for another network is refused.
- Commend pays the fees for linking a wallet, at most 10 times a day for each person, and sets up a new wallet once, only when a tip is waiting for it.
- A tip with a hidden name is stored without its sender.
- Someone who isn't signed in can ask for 10 tips an hour from one address. The address is kept in memory for that hour, and never stored or logged.
- Testnet and mainnet never share a key or a contract. The server refuses to start if they do.
- Private repositories and hidden tippers are left out by the one query behind every board, page, badge and live update. An unknown name and a private one get the same answer.
- A QR payment counts only if its memo matches a request. We never guess, and never use the paying address for a refund: it could belong to an exchange.
- Sessions are stored as keyed hashes, and GitHub tokens encrypted. Requests that change something must come from the site itself.
- Deleting an account removes the name, picture, tokens, notes and sessions. What is on Stellar can't be deleted.

## What the browser extension does

- It only posts a `/tip` comment as you. The comment then goes through the same checks as one you typed, inside the limits in the contract.
- Its token opens four addresses, all its own, and every other one refuses it. It lasts 7 days at most, ends when the browser closes or you press Disconnect, and only its hash is stored here.
- Whoever stole that token could post tips as you, inside your Tab's limits, until you press "Disconnect all" in Settings.
- GitHub's page can't read the panel or press its buttons. Text from the page is never treated as HTML.
- It asks the browser for storage, `github.com` and Commend's own address. It tells Commend which thread is open only when you open the panel or the popup.
- The server writes the command and reads it back with the bot's own parser. If they differ, nothing is posted.

## What the bot does

- A webhook counts only if its signature matches the body as it arrived. A repeated one does nothing new.
- Its content is deleted once processed, because it can quote a private repository.
- Edited comments and comments by bots are ignored.
- Notes are stripped of mentions and links and escaped. Someone who wasn't tipped is named but not notified.

## Not in the contract

If a payer's own balance is too low, or the approval was revoked elsewhere, the token refuses the transfer and the whole tip fails.

[PRD.md, section 12](../PRD.md#12-security-privacy-and-trust) has the full list of threats and what answers each.
