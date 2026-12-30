# Commend: Product Requirements Document

**Tip the people behind open source, on Stellar.**

- Version 1.0, 28 December 2026
- Target: Stellar Hacks: Full Orbit. Submissions close 29 December 2026, 20:00 UTC (21:00 WAT)
- "Commend" is a working name. It is set in one config constant (`APP_NAME`) so it can change cheaply.

## Contents

1. [Summary](#1-summary)
2. [Users and journeys](#2-users-and-journeys)
3. [Requirements](#3-requirements)
4. [The /tip command and verification](#4-the-tip-command-and-verification)
5. [The tipjar contract](#5-the-tipjar-contract)
6. [Money rules](#6-money-rules)
7. [Tip states and recovery](#7-tip-states-and-recovery)
8. [System design](#8-system-design)
9. [Leaderboards](#9-leaderboards)
10. [Screens and wording](#10-screens-and-wording)
11. [Design system](#11-design-system)
12. [Security, privacy and trust](#12-security-privacy-and-trust)
13. [Quality bar and test plan](#13-quality-bar-and-test-plan)
14. [Demo mode and judging](#14-demo-mode-and-judging)
15. [Schedule and cut list](#15-schedule-and-cut-list)
16. [Facts to confirm](#16-facts-to-confirm)
17. [Sources](#17-sources)

---

## 1. Summary

### Problem

Reviews, triage, documentation and small fixes keep open source running, and almost none of it is paid. Someone who wants to say thank you with money has to leave GitHub, ask how the person can be paid, and hope their country is supported. Bounties must be planned in advance, and sponsorship suits ongoing support better than one good review.

### Product

A maintainer comments `/tip @alice 5 USDC for the review` on an issue or a pull request. Commend:

1. checks on GitHub that Alice really contributed to that thread;
2. moves 5 USDC from the maintainer's own Stellar wallet, inside limits the maintainer set on-chain;
3. pays Alice at once if she has linked a wallet, or holds the tip in a smart contract until she does;
4. replies in the thread with a receipt anyone can check.

### What is new

| Idea | Why it matters |
| --- | --- |
| **Verified work** | The receiver must have contributed to the thread: opened the issue or pull request, written its code, reviewed it or commented. Most tipping tools pay whoever is named. |
| **The Tab** | One wallet signature sets a budget, caps and an expiry **enforced by the contract**. It replaces Nostr Wallet Connect, and our server can't exceed it. |
| **Tips before wallets** | Someone with no wallet can be tipped. The contract holds the money against their GitHub ID. |
| **Team split** | `/tip team 30 USDC` shares one tip among a pull request's author and reviewers. |

### Goals

- G1. A judge can start the app with one command, with no accounts or secrets, and see real testnet transactions.
- G2. A tipper goes from sign-in to first tip in under three minutes.
- G3. A receiver with no wallet balance can claim without buying XLM first.
- G4. No tip is ever paid twice, including after a crash.
- G5. Testnet and mainnet both work, and can't be confused.
- G6. A tipper with the browser extension can tip from an issue or a pull request in two clicks, without typing a command.

### Non-goals

In-app wallet with recovery phrases, passkey smart wallets, email notifications, cash-out to bank accounts, bounties, recurring sponsorship, GitLab, and any token or points scheme. Do not build these.

### How this maps to the judging

| Criterion | Points | What earns it |
| --- | --- | --- |
| Working product | 30 | One-command demo, live testnet site, on-chain proof for every claim |
| Innovation | 25 | On-chain Tab, verified work, escrow by GitHub ID, team split |
| Market fit | 25 | Lives inside GitHub, stablecoins, works in countries bank payouts miss |
| Code quality | 20 | Small contract, strong tests, one clear path for money, honest docs |

---

## 2. Users and journeys

| Person | Wants |
| --- | --- |
| **Mina, maintainer** | To thank reviewers without leaving GitHub, and never overspend |
| **Tunde, contributor in Lagos** | To receive dollars for his work without a US bank account |
| **Sam, a grateful user** | To tip once from a phone, without signing up or showing a name |
| **Jo, hackathon judge** | To run it, check the claims and move on in ten minutes |

### Journey A: Mina tips from a comment

1. Mina signs in with GitHub and connects a Stellar wallet.
2. She opens a Tab: 100 USDC budget, 10 per tip, 30 per day, 30 days. She signs once.
3. She installs the GitHub App on a repository.
4. On a pull request she comments `/tip @tunde 5 USDC for the careful review`.
5. The bot reacts with 👀, checks the review, pays, reacts with 🚀 and posts a receipt.

### Journey B: Tunde has no wallet yet

1. The bot's reply says 5 USDC is waiting for @tunde, with a claim link.
2. Tunde opens it, signs in with GitHub and connects a new wallet with a zero balance.
3. Commend sponsors the account and the USDC trustline. Tunde signs.
4. Tunde signs once more to link the wallet to his GitHub ID. Commend pays the network fee.
5. Every waiting tip is paid. Later tips arrive immediately.

### Journey C: Sam tips by QR code, name hidden

1. Sam opens `/testnet/tip?thread=<GitHub URL>`, picks a contributor and enters 5 XLM.
2. Sam chooses **Pay by QR**, leaves the name hidden, and adds a refund address or skips it.
3. A phone wallet scans the code and pays. The page updates without a refresh.
4. The receipt says "Anonymous".

### Journey D: Mina changes her mind

1. In **Settings → Sending limits** Mina lowers the daily cap to 10 USDC and signs.
2. The next tip that would pass 10 for the day fails with a clear bot reply.
3. She presses **Revoke** and signs. Nothing more can leave her wallet.

### Journey E: Mina tips with the browser extension

1. Mina installs the extension from the GitHub release and connects it once.
2. On an issue or a pull request, a **Tip** button sits beside each contributor's name.
3. She clicks it. A panel shows @tunde, his payment status and what she has left today.
4. She picks 5 USDC and sends. The extension posts the `/tip` comment as her.
5. From there it is Journey A: same checks, same contract, same receipt.

### Journey F: Jo judges the project

1. Jo clones the repo and runs `docker compose up`.
2. The app creates testnet accounts, deploys its own contract and prints a local URL.
3. Jo opens the practice thread, types `/tip @tunde 5 XLM`, and follows the receipt to a public explorer.

---

## 3. Requirements

**P0** must ship. **P1** ships only when every P0 is done. Each requirement belongs to one build phase.

### Foundation

| ID | Pri | Phase | Requirement | Accepted when |
| --- | --- | --- | --- | --- |
| OPS-1 | P0 | 0 | Repository layout from section 8 builds from a clean clone | `pnpm install && pnpm check && pnpm test` passes |
| OPS-2 | P0 | 0 | CI runs lint, type checks, app tests and contract tests | A pushed branch shows a passing run, or the same script passes locally if nothing is pushed yet |
| OPS-3 | P0 | 0 | One network config module holds passphrase, URLs, contract ID, tokens and explorer for each network | No other file contains a passphrase, issuer or contract ID |
| OPS-4 | P0 | 0 | `/healthz` reports database, worker heartbeat and each network's RPC | Stopping the worker turns its check red within 60 seconds |

### Contract

| ID | Pri | Phase | Requirement | Accepted when |
| --- | --- | --- | --- | --- |
| CON-1 | P0 | 1 | Open a Tab with budget, optional caps and expiry in one signature | Allowance and Tab entry exist after one transaction |
| CON-2 | P0 | 1 | Raise, lower or remove limits | The next tip obeys the new values |
| CON-3 | P0 | 1 | Close a Tab | Allowance is 0, and a later Tab tip fails |
| CON-4 | P0 | 1 | Per-tip cap, daily cap, remaining budget and expiry are enforced on-chain | A test for each limit at, below and above the boundary |
| CON-5 | P0 | 1 | Tip directly from a wallet or the deposit account | `tip` settles, and the same payer and nonce are rejected |
| CON-6 | P0 | 1 | Tip one or more receivers from a Tab, all or nothing | If one of three legs is invalid, no money moves |
| CON-7 | P0 | 1 | Link a wallet to a GitHub ID with both operator and wallet authorisation | Either signature alone fails |
| CON-8 | P0 | 1 | Change a linked wallet with the old wallet, or after a 48-hour delay | The old wallet can cancel; payouts are frozen while pending |
| CON-9 | P0 | 1 | Claim held tips to the linked wallet only | A stranger can trigger it but can't redirect it |
| CON-10 | P0 | 1 | Refund after 30 days to the recorded refund address only | Early refund fails; a tip without a refund address stays claimable |
| CON-11 | P0 | 1 | Pause stops new tips and Tab opening, never exits | Claim, refund and close Tab work while paused |
| CON-12 | P0 | 1 | Only listed tokens, each with a tip maximum and escrow cap | A lookalike token is rejected |
| CON-13 | P0 | 1 | Tip IDs can never be reused | A repeat fails after payment, claim and refund |
| CON-14 | P0 | 1 | Escrow accounting always balances | A randomised test holds the invariants in section 5 |
| CON-15 | P0 | 1 | Events and read functions cover every state change | An indexer can rebuild all tips from events |

### Core and worker

| ID | Pri | Phase | Requirement | Accepted when |
| --- | --- | --- | --- | --- |
| CORE-1 | P0 | 2 | Parse `/tip` exactly as in section 4 | Every example in section 4 is a test |
| CORE-2 | P0 | 2 | All money is integer base units | No floating-point type is used for an amount |
| CORE-3 | P0 | 2 | Check contributions as in section 4 | Tests cover each accepted and rejected case |
| CORE-4 | P0 | 2 | Tip states change only through one transition function | An illegal transition throws and changes nothing |
| CORE-5 | P0 | 2 | Every submission is recorded before it is sent | The row with hash and envelope exists before the network call |
| CORE-6 | P0 | 2 | A restarted worker finishes or safely retries in-flight tips | Killing it at each step in section 7 gives exactly one payment |
| CORE-7 | P0 | 2 | Index contract events and reconcile with the database | Deleting indexed rows and re-running restores the same totals |
| CORE-8 | P0 | 2 | Record a USD value at the time of each tip, for display only | A missing or stale price never blocks a tip |
| CORE-9 | P0 | 2 | Refund expired tips automatically | An expired held tip with a refund address is refunded without a person |
| DEMO-1 | P0 | 2 | Demo bootstrap creates and funds testnet accounts and deploys a contract | It works on a machine with only Docker and internet |

### GitHub bot

| ID | Pri | Phase | Requirement | Accepted when |
| --- | --- | --- | --- | --- |
| GH-1 | P0 | 3 | Accept only correctly signed webhooks, once each | A bad signature gets 401; a redelivery does nothing new |
| GH-2 | P0 | 3 | Process `/tip` in new issue and pull request comments | A real comment pays on testnet |
| GH-3 | P0 | 3 | Keep one status comment per thread, and react to each command | Three tips in a thread leave one bot comment |
| GH-4 | P0 | 3 | Guide a tipper who has no Tab | The tip waits 24 hours and continues once a Tab opens |
| GH-5 | P0 | 3 | Team split | `/tip team 10 USDC` pays all eligible people or nobody |
| GH-6 | P0 | 3 | Track installations and each repository's network and default currency | New repositories start on testnet with XLM |
| GH-7 | P1 | 3 | `on-merge` tips | Paid on merge, cancelled if closed unmerged |
| GH-8 | P1 | 3 | Merge rewards from `.github/commend.yml` | A merge triggers a tip from the configured maintainer's Tab |

### Web app

| ID | Pri | Phase | Requirement | Accepted when |
| --- | --- | --- | --- | --- |
| WEB-1 | P0 | 4 | Sign in and out with GitHub | The session survives a reload and ends on sign-out |
| WEB-2 | P0 | 4 | Connect a Stellar wallet through Stellar Wallets Kit | Works with at least one browser wallet and one mobile wallet |
| WEB-3 | P0 | 4 | Open a Tab | One signature, then the limits card shows on-chain values |
| WEB-4 | P0 | 4 | **Raise, lower or remove sending limits in Settings** | Each change needs the wallet and shows before and after values |
| WEB-5 | P0 | 4 | **Revoke sending in Settings** | Allowance reads 0 on-chain and the card says so |
| WEB-6 | P0 | 4 | Link a receiving wallet | A wallet with no XLM can link with sponsored fees |
| WEB-7 | P0 | 4 | Claim every waiting tip | One action pays all held tips, across currencies |
| WEB-8 | P0 | 4 | Public receipt for every tip, checked against the contract | The page shows the live contract status and a transaction link |
| WEB-9 | P0 | 4 | Network switch | Changes URL, data, contract and ground colour together |
| WEB-10 | P0 | 4 | Block signing with a wallet on the wrong network | A clear message appears before any signature request |
| WEB-11 | P0 | 4 | Tip from the web with a connected wallet | One signature, no Tab needed |
| WEB-12 | P0 | 4 | Repository settings for people with admin rights | Mainnet needs an explicit confirmation |
| WEB-13 | P0 | 4 | Account page with data deletion | Personal data goes; tip records are anonymised |
| WEB-14 | P0 | 4 | Every screen has designed loading, empty, error and success states | Each state in section 10 has a screenshot |
| DEMO-2 | P0 | 4 | Practice thread that uses the real command, contract and receipt path | A typed `/tip` makes a real testnet transaction |

### QR and hidden tips

| ID | Pri | Phase | Requirement | Accepted when |
| --- | --- | --- | --- | --- |
| QR-1 | P0 | 5 | Create a tip request with a SEP-7 QR code, address, memo and amount | A phone wallet fills in every field, or each can be copied |
| QR-2 | P0 | 5 | Detect the deposit and forward it to the contract | The page changes from waiting to paid by itself |
| QR-3 | P0 | 5 | Handle wrong amounts, missing memos and late payments | Each case in section 6 has a test |
| QR-4 | P0 | 5 | Hide the tipper's name | No page, API response or bot reply reveals the account |
| QR-5 | P0 | 5 | Optional refund address with a plain warning | Skipping it shows what happens to an unclaimed tip |
| QR-6 | P1 | 5 | Deposit straight to a muxed contract address | Ships only if a real wallet is shown to support it |

### Leaderboards

| ID | Pri | Phase | Requirement | Accepted when |
| --- | --- | --- | --- | --- |
| LB-1 | P0 | 6 | Boards for repositories, receivers and tippers | Totals equal a recount from contract events |
| LB-2 | P0 | 6 | Filters for period, currency, owner and search | Filters are in the URL and can be shared |
| LB-3 | P0 | 6 | Sort by distinct tippers, value, count or latest | Order is stable, with ties broken as in section 9 |
| LB-4 | P0 | 6 | **My repos** | Shows only repositories the signed-in user can administer |
| LB-5 | P0 | 6 | Hidden tips never appear against a tipper, and private repositories never appear | Checked at the API, not only the page |
| LB-6 | P0 | 6 | Repository and person pages | Show totals, recent tips and a tip button |
| LB-7 | P0 | 6 | README badge as SVG | Renders in a GitHub README and links to the repository page |
| LB-8 | P0 | 6 | The board updates live when a tip lands | The changed digits flip without a reload |

### Browser extension

| ID | Pri | Phase | Requirement | Accepted when |
| --- | --- | --- | --- | --- |
| EXT-1 | P0 | 7 | Tip buttons on GitHub pull requests and issues: one beside the title for the author, one beside each commenter and reviewer, but not beside events such as a merge | They appear once each, survive in-page navigation, and never appear for the viewer or bots |
| EXT-2 | P0 | 7 | Connect the extension from a page on Commend | One approval stores a token that expires after 7 days |
| EXT-3 | P0 | 7 | Tip panel with amount, currency, note, receiver status and remaining limits | Values match the contract for that repository's network |
| EXT-4 | P0 | 7 | Send posts a `/tip` comment as the user | The comment creates one tip through the normal webhook path |
| EXT-5 | P0 | 7 | Toolbar popup | Shows the account, tips on the current thread, links to limits, and disconnects |
| EXT-6 | P0 | 7 | The extension can never move money or change limits | Its token is refused by every endpoint except its own |
| EXT-7 | P0 | 7 | Clear network and real-money labels | The panel uses the repository's ground colour and names the network |
| EXT-8 | P0 | 7 | Chrome and Firefox builds from one codebase | Both load, and a tip has been sent from each |
| EXT-9 | P0 | 7 | Install page at `/extension` | A person who has never loaded an extension by hand can follow it |
| EXT-10 | P0 | 7 | Release workflow that attaches both zips and checksums to a GitHub release | The files from the release install and connect to the live site |
| EXT-11 | P1 | 7 | "Tip the team" and "When merged" choices | Shown only when GH-5 and GH-7 work |

### Mainnet and release

| ID | Pri | Phase | Requirement | Accepted when |
| --- | --- | --- | --- | --- |
| MN-1 | P0 | 8 | Deploy to mainnet with the caps in section 6 | On-chain configuration matches the table |
| MN-2 | P0 | 8 | Prove each money path once on mainnet with small amounts | Tab tip, claim, limit change and revoke have recorded hashes |
| MN-3 | P0 | 8 | Keep networks isolated | A test shows no query or key crosses networks |
| MN-4 | P1 | 8 | USDT0 on mainnet | One real tip and claim succeed |
| REL-1 | P0 | 9 | README with a "How to run" section | A clean clone works using only those instructions |
| REL-2 | P0 | 9 | `docs/SECURITY.md` states trust, limits and what is simulated | It matches section 12 |
| REL-3 | P0 | 7 | Public deployment that does not sleep | A webhook succeeds after an hour idle |
| REL-4 | P0 | 9 | Final requirement and design review | Every P0 has evidence in `requirements.json` |
| REL-5 | P0 | 9 | DoraHacks submission text with contract IDs and hashes | Ready to paste, with every claim checkable |

---

## 4. The /tip command and verification

### Grammar

```
/tip <target> <amount> [currency] [on-merge] [for <note>]

target    = "@" github-login | "team"
amount    = digits, optionally "." and 1 to 7 decimals
currency  = XLM | USDC | EURC | USDT0        (any letter case)
note      = the rest of the line, up to 120 characters
```

- The command must start a line. Leading spaces are allowed.
- With no currency, the repository's default is used.
- Up to three commands per comment, one per line.
- Ignored: code blocks, inline code, quoted text, edited comments, and comments from bots.
- `on-merge` is P1. Until it ships, reply that it isn't supported yet.

| Input | Result |
| --- | --- |
| `/tip @alice 5 USDC` | 5 USDC to alice |
| `/tip @alice 5` | 5 of the repository's default currency |
| `/tip @alice 0.5 xlm for the docs fix` | 0.5 XLM with the note "the docs fix" |
| `/TIP @Alice 5 usdc` | Valid; logins are not case-sensitive |
| `/tip team 30 USDC` | 30 USDC split across the pull request team |
| `thanks! /tip @alice 5` | Ignored: not at the start of a line |
| `> /tip @alice 5` | Ignored: quoted |
| `/tip alice 5` | Error: needs `@` |
| `/tip @alice` | Error: needs an amount |
| `/tip @alice -5`, `/tip @alice 1e3`, `/tip @alice 1,000` | Error: plain positive number needed |
| `/tip @alice 0.00000001 XLM` | Error: at most 7 decimals |
| `/tip @alice 5 DOGE` | Error: lists supported currencies |
| `/tip @alice @bob 5` | Error: one person per command, or use `team` |

### Who can be tipped

All of these must hold:

1. The account exists, is a person rather than a bot, and is at least 30 days old.
2. It is not the tipper. Compare numeric GitHub IDs, because logins can change.
3. It contributed to this thread:
   - pull request: author, commit author or co-author linked to a GitHub account, submitted a review, or commented;
   - issue: author or commented.

The matching reason is stored and shown on the receipt, for example "Reviewed #42".

### Team split

- Pull requests only.
- Members are the author plus everyone who submitted a review. Exclude the tipper, bots and accounts under 30 days old.
- Order: author first, then reviewers by their first review. Maximum 10 people; with more, reply asking for individual tips.
- Each share is the total divided by the number of people, rounded down to a base unit. Leftover units go to the first person.
- Every share must meet the currency's minimum.
- All shares settle in one contract call, so either everyone is paid or nobody is.
- The per-tip cap applies to the **total**, so splitting can't bypass it.

Example: 10 USDC among three people is 3.3333334, 3.3333333 and 3.3333333.

### Rate limits

Per tipper: 20 commands per hour, and 5 tips to one person per thread per day. Guest requests: 10 per hour per IP address.

---

## 5. The tipjar contract

One Rust contract on `soroban-sdk` 30, deployed separately to each network. It has no upgrade function, so the code a user approves can't change. If a serious bug appears: pause, let people claim or refund, and deploy a new contract.

### Roles

| Role | Held by | Can do |
| --- | --- | --- |
| Admin | Offline key | Pause, list tokens, set caps, replace operator or admin |
| Operator | Worker key, one per network | Send Tab tips, co-sign wallet links |
| Deposit account | Worker key, one per network | An ordinary payer for QR tips; has no special contract rights |

### Storage

| Key | Kind | Value |
| --- | --- | --- |
| `Config` | instance | admin, operator, paused |
| `Token(address)` | persistent | enabled, min_tip, max_tip, escrow_cap, escrowed |
| `Tab(owner, token)` | persistent | github_id, remaining, per_tip_cap (optional), daily_cap (optional), day, day_spent, live_until_ledger |
| `Wallet(github_id)` | persistent | address |
| `Relink(github_id)` | persistent | new address, ready_at |
| `Tip(id)` | persistent | receiver, token, amount, refund_to (optional), created_at, expires_at, status |

`status` is `Held`, `Paid` or `Refunded`. Tip entries are never deleted, because they are what blocks reuse of an ID.

### Functions

| Function | Authorised by | Behaviour |
| --- | --- | --- |
| `__constructor(admin, operator)` | deployer | Sets roles |
| `open_tab(owner, github_id, token, budget, per_tip_cap, daily_cap, live_until_ledger)` | owner | Calls the token's `approve` for this contract, then stores the Tab. Fails if an unexpired Tab exists |
| `set_limits(owner, token, budget, per_tip_cap, daily_cap, live_until_ledger)` | owner | Overwrites approval and limits. `budget` is what may be spent **from now on**. `day_spent` is kept. Fails if the Tab has expired |
| `close_tab(owner, token)` | owner | Sets approval to 0 and removes the Tab. Works while paused |
| `tip(payer, nonce, receiver, token, amount, refund_to)` | payer | ID is `sha256("wallet" ‖ payer ‖ nonce)`, with the payer as an XDR `ScVal`. Pulls the money, then settles. Returns the ID |
| `tip_from_tab(owner, github_id, token, legs)` | operator | `legs` is 1 to 10 of `(tip_id, receiver, amount)`. Checks everything, moves the total once, settles each leg |
| `link_wallet(github_id, wallet)` | operator and wallet | First link only |
| `change_wallet(github_id, new_wallet)` | current wallet and new wallet | Immediate. Drops a pending relink |
| `request_relink(github_id, new_wallet)` | operator and new wallet | Starts a 48-hour wait and freezes payouts to that GitHub ID |
| `cancel_relink(github_id)` | current wallet | Cancels the change |
| `finish_relink(github_id)` | anyone, after the wait | Applies the change |
| `claim(tip_ids)` | anyone | Up to 20 held tips; each goes to its receiver's linked wallet. If one can't be paid, none are |
| `refund(tip_id)` | anyone, after expiry | Pays `refund_to`; fails if there is none |
| `set_token`, `set_paused`, `set_operator`, `set_admin` | admin | Configuration |
| `get_tab`, `get_tip`, `get_wallet`, `get_relink`, `get_token`, `get_config` | nobody | Read only |

### Settling a tip

1. Money first moves from the payer to the contract.
2. If the receiver has a linked wallet and no relink is pending, the contract tries to transfer it on with the non-panicking `try_transfer`.
3. If that succeeds, status is `Paid`.
4. If there is no wallet, or the transfer fails (for example no USDC trustline), status is `Held`, `escrowed` rises, and the escrow cap is checked.

A linked wallet that can't accept a currency therefore never causes a tip to be lost.

### Tab checks, in order

Not paused; token enabled; Tab exists; `github_id` matches; not expired; 1 to 10 legs; every amount at least `min_tip`; no repeated ID; total within `max_tip`, `per_tip_cap`, `daily_cap - day_spent` and `remaining`. A new UTC day resets `day_spent`.

**Why the Tab stores a GitHub ID:** without it, a database error or attack could attach one person's wallet to another person's comments. Here, the wallet owner signs which GitHub account may spend.

### Invariants to test

- For each token, `escrowed` equals the sum of its `Held` tips.
- For each token, the contract's balance is at least `escrowed`. (An issuer clawback can break this; see section 6.)
- A tip leaves `Held` at most once.
- No sequence of calls lets a Tab spend more than its budget between two owner signatures.
- `claim` and `refund` never pay an address supplied by the caller.

### Errors

Use one numbered `contracterror` enum. The app maps each to the wording in section 10: `Paused`, `TokenNotAllowed`, `AmountInvalid`, `AboveMaxTip`, `TabMissing`, `TabExists`, `TabExpired`, `WrongSender`, `AbovePerTipCap`, `AboveDailyCap`, `AboveBudget`, `DuplicateTip`, `TooManyLegs`, `EscrowFull`, `WalletMissing`, `WalletExists`, `RelinkPending`, `RelinkNotReady`, `NotHeld`, `NotExpired`, `NoRefundAddress`.

### Events

`tab_set`, `tab_closed`, `tip_sent` (id, payer, receiver, token, amount, status), `tip_claimed`, `tip_refunded`, `wallet_linked`, `relink_requested`, `relink_cancelled`, `config_changed`, `token_set`. `tip_sent` also carries the refund address, creation time and expiry, so all tips can be rebuilt from events. `wallet_linked` also means that no relink is pending.

### Nested calls

The owner's signature covers the arguments of the nested token `approve`, and a transaction lands some ledgers after it is signed. So no nested argument may depend on the current ledger. `close_tab` approves 0 until ledger 0, which tokens allow for a zero amount.

### Several Tabs for one person

Anyone can open a Tab that names someone else's GitHub ID. So the worker first tries Tabs from wallets known to be the tipper's (linked, or signed for on the site), and passes over one that is closed, expired or empty. A limit on the tipper's own Tab always ends the search.

### Storage lifetime

Extend persistent entries whenever they are touched. A weekly job extends every `Held` tip and linked wallet. It also renews the contract and its code 45 days before their rent runs out, because from 30 days on the contract would bill that to whoever calls it next: about 24 XLM on mainnet. Tip expiry uses the ledger timestamp. Tab expiry uses a ledger number, because token approvals do; the app converts the chosen date using recent ledger speed and labels it "about". The network's maximum entry lifetime was 3,110,400 ledgers (about 180 days) when read on 3 December 2026, so the app offers 7, 30 or 90 days.

---

## 6. Money rules

### Currencies

All amounts have 7 decimals and are stored as integer base units.

| Currency | Network | Issuer | Priority |
| --- | --- | --- | --- |
| XLM | both | native | P0 |
| USDC | testnet | `GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5` | P0 |
| USDC | mainnet | `GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN` | P0 |
| EURC | testnet | `GB3Q6QDZYTHWT7E5PVS3W7FUT5GVAFC5KSZFFLPU25GO7VTC3NM2ZTVO` | P0 |
| EURC | mainnet | `GDHU6WRG4IEQXM5NZ4BMPKOXHW76MZM4Y2IEMFDVXBSDP6SJY4ITNPP2` | P0 |
| USDT0 | mainnet | `GATISXX6BZ6NC7IKQBY37CJD4SOZL3CYZJWXEDG6JVIY4WBS6KXJHN6Q` | P1 |

Confirm each issuer against its source in section 17, and derive the token contract ID from the asset with the Stellar CLI. PYUSD is excluded until its issuer is confirmed. USDT0 is neither listed in the contract nor offered by the app until MN-4 is done. Its issuer can claw back balances; its escrow is separate per token, and the token page says so.

### Limits

| | XLM | USDC, EURC, USDT0 |
| --- | --- | --- |
| Minimum tip or team share | 0.1 | 0.01 |
| Mainnet maximum tip | 100 | 25 |
| Mainnet escrow cap | 1,000 | 250 |
| Testnet maximum tip | 1,000 | 1,000 |
| Testnet escrow cap | 100,000 | 100,000 |
| Suggested Tab | 200 total, 20 per tip, 60 per day | 100 total, 10 per tip, 30 per day |

Mainnet caps are low because the contract is unaudited.

### Sending limits

- **Budget** is always required. It is the ceiling when other caps are off.
- **Per-tip cap** and **daily cap** can each be changed or switched off.
- Raising, lowering, removing or revoking always needs the wallet's signature. A stolen GitHub session can't do it.
- The daily cap resets at 00:00 UTC.
- A new budget replaces what was left. If a tip lands just before the change, it counts against the old budget, not the new one.
- A Tab does not lock money. If the wallet's balance is too low, the tip fails with a clear message.
- Revoking works without Commend: the owner can set the token approval to 0 with any Stellar tool. The help text gives the exact call.
- Revoking does not pull back tips already sent or held.

### Escrow

- Held tips expire after 30 days. A tip can still be claimed after that until it is refunded.
- Tab and wallet tips record the payer as the refund address.
- QR tips record the address the guest typed, or none. **Never infer it from the payment:** the sender may be an exchange, and money returned there without a memo could be lost.
- A tip with no refund address has no automatic end. It stays claimable.

### QR deposits

1. Commend verifies the receiver and creates a request with a random 12-digit memo ID. It shows for 60 minutes.
2. The QR code holds a SEP-7 `web+stellar:pay` link with destination, amount, asset code, issuer, `memo`, `memo_type=MEMO_ID`, and the passphrase on testnet.
3. The worker watches the deposit account, matches the memo, and calls `tip` with a nonce that only the deposit account's secret can derive from the payment's operation ID.

**Address code.** Some wallets can't read a payment link. Varial's phone app, for one, scans only addresses. So the page can also show a plain code with an `M…` address, which holds the deposit account and the memo together. The payer types the amount.

**What counts as the memo:** all twelve digits, as an ID, as text (which is what several wallets send when someone types a memo) or inside an `M…` address. Contract calls can't carry a memo, so there the address is the only way. If a payment has two that disagree, it is unmatched.

**What counts as a payment:** ordinary and path payments, contract transfers and account merges.

**While we hold the money a tip can't fail.** If the contract refuses it, for example because it is paused, the tip stays `submitting`, the page says so, and we keep trying.

For the seconds between steps 2 and 3, Commend's deposit account holds the money. An unmatched payment stays there until a person deals with it. The page and `docs/SECURITY.md` say so.

| Case | Handling |
| --- | --- |
| Amount differs but is within limits | Tip the amount actually received |
| Below minimum or above maximum | Record as unmatched; show a reference to quote to support |
| Missing or unknown memo | Record as unmatched. Never guess the receiver |
| Wrong currency | Ignored if not listed; otherwise recorded as unmatched |
| Paid after 60 minutes | Still honoured if the memo matches |
| Paid twice with one memo | Two tips, because each payment has its own operation ID |
| The contract won't take it | Keep trying; never `failed` |

**Cut: paying the contract directly (QR-6).** Protocol 30 lets a transfer target a muxed contract address (`W…`), which would remove the holding step. Tried on testnet on 28 December 2026: the money arrives, but the ID appears only in the token's event, which a contract can't read. The tipjar doesn't notice the payment and has no way to release it. It would need a new contract that believes the operator about whose money arrived.

### Hidden names

- Available for QR and web-wallet tips. Not for `/tip` comments, because GitHub shows who wrote them.
- Store no tipper account ID for a hidden tip, even if the person is signed in. What isn't stored can't leak.
- Show "Anonymous" everywhere, including to the receiver. Someone who isn't signed in has no name to show, so it starts out hidden.
- Once a QR payment arrives, the memo and the operation ID leave the page and the API, because either would lead to the wallet that paid.
- Always show: "Your name is hidden. Stellar is a public ledger, so your wallet address may still be traced."
- With a hidden name, the QR code is chosen first, because a connected wallet's address stands beside its tip on the ledger. Say so to anyone who picks the wallet, and say that a refund address is public too.
- `docs/SECURITY.md` has a table of what is public. Keep it complete.
- Never use "untraceable", "private payment" or "fully anonymous".

### Fees and account setup

- Commend charges no fee.
- The operator pays for Tab tips, claims, refunds and QR tips.
- **New wallets:** the operator sponsors the account and trustline reserves in one transaction signed by both sides. It then wraps the receiver's `link_wallet` transaction in a fee-bump. The user needs only ordinary transaction signing, which every supported wallet has, and no XLM.
- Sponsor only people with a waiting tip, once per GitHub account per network, within a daily limit set in the environment.

---

## 7. Tip states and recovery

```
comment:  received → verifying → submitting → held → paid
                         │            │         └──→ refunded
                         │            ├──→ paid
                         │            └──→ failed
                         ├──→ awaiting_tab ──→ submitting | cancelled
                         ├──→ awaiting_merge → submitting | cancelled   (P1)
                         └──→ rejected

wallet:   verifying → awaiting_signature → submitting | cancelled
QR:       verifying → awaiting_deposit   → submitting | cancelled
```

- `paid`, `refunded`, `failed`, `rejected` and `cancelled` are final, with one exception: a late QR deposit moves `cancelled` to `submitting`.
- Only `transition(from, to)` in `packages/core` may change a state. It writes the tip and a `tip_events` row in one database transaction.
- A team tip is one parent command with one tip row per person. All rows share a submission.

### IDs

- Comment tips: `sha256("comment" ‖ network ‖ comment_id ‖ command_index ‖ receiver_id)`.
- QR nonce: `hmac(key, network ‖ operation_id)`, where the key comes from the deposit account's secret. A plain hash of the same data, used until 30 December 2026, let anyone match a tip to the wallet that paid. A payment sent under such an ID keeps it.
- Numbers in both are 8 bytes, big-endian. Joined as text, comment 1 with command 23 and comment 12 with command 3 would share an ID.
- Web wallet nonce: 32 random bytes created with the request.

### Sending exactly once

1. Take the per-network lock. One worker submits per account, so sequence numbers never clash.
2. Build, simulate and sign the transaction with a 60-second time limit.
3. Save hash, envelope and expiry in `submissions`. Commit.
4. Send, then poll for the result.
5. Record the result, transition the tip and queue the reply.

On restart, for every unfinished submission:

| Finding | Action |
| --- | --- |
| `get_tip(id)` exists on-chain | It happened. Record the result |
| Not on-chain, transaction not yet expired | Send the **same** envelope again |
| Not on-chain, latest ledger is past the time limit | Build a new one with the same tip ID |

Time limits are set and judged by ledger time, not this machine's clock. The unfinished submissions are settled before any new transaction is built, because they hold the next sequence number.

The contract rejects a repeated tip ID, so even a mistake here can't pay twice.

A contract call whose fee would pass 5 XLM is neither signed nor offered for signing. An ordinary one costs under 1 XLM.

### Failures

- **Temporary** (network, busy RPC): retry with backoff, up to five times.
- **Permanent** (contract error, low balance): move to `failed` at once and explain. A token's error arrives with its own number, and those overlap ours, so the simulation's error event decides which contract refused.
- A transaction that fails on the ledger is built again. If a limit was the cause, the new simulation says which.
- After the fifth try a tip fails only if no transaction for it can still land.
- Never report `paid` or `held` before the ledger confirms it.

---

## 8. System design

### Stack

| Part | Choice | Reason |
| --- | --- | --- |
| Contract | Rust, `soroban-sdk` 30.0.0 | Matches Protocol 30 on both networks |
| Web and API | SvelteKit, Svelte 5, TypeScript strict, Node 22.18+ | One deployable app. Node runs our TypeScript directly from 22.18, so only the pages need a build |
| Worker | Node process in the same image | Shares code; no extra service |
| Database | Postgres 16, Drizzle | Also acts as the job queue with `FOR UPDATE SKIP LOCKED` |
| Stellar | `@stellar/stellar-sdk` 17.4.0 | Handles Protocol 30 |
| Wallets | `@creit.tech/stellar-wallets-kit` 2.8.0 | Many wallets, one interface. V3 (`@stellar-wallets-kit/kit`) was still in beta on 28 December 2026; never install both |
| GitHub | Octokit, GitHub App | Signed webhooks and narrow permissions |
| Extension | WXT, Manifest V3, Svelte 5 | One codebase for Chrome and Firefox |
| Tests | Vitest, Playwright, axe, `cargo test` | |
| Styling | Hand-written CSS with custom properties | The design is specific; a utility kit would pull it towards defaults |

### Layout

```
commend/
├── contracts/tipjar/        contract and tests
├── apps/web/                pages, API, webhook
├── apps/worker/             jobs, deposit watcher, indexer, demo bootstrap, recount
├── apps/extension/          browser extension for Chrome and Firefox
├── packages/core/           parser, verifier, states, money, stellar, db, networks
├── packages/fixtures/       fake GitHub client for demo mode and tests
├── scripts/                 deploy, CI
├── docs/SECURITY.md
├── compose.yaml   Dockerfile   .env.example
├── README.md   PRD.md
└── requirements.json
```

### Tables

Every table marked **N** has a non-null `network` column (`testnet` or `mainnet`) that is part of its unique keys. Amounts are `numeric(39,0)`.

| Table | Main columns |
| --- | --- |
| `users` | id, github_id (unique), login, avatar_url, github_created_at, github_token_encrypted, github_refresh_token_encrypted, github_token_expires_at, deleted_at |
| `sessions` | token_hash, user_id, kind (`web` or `extension`), expires_at |
| `extension_posts` | user_id, request_id (together unique), comment_url. Written before posting, so one press of Send can't post two comments |
| `installations` | github_installation_id, account_login, suspended_at |
| `repos` | github_repo_id (unique), installation_id, owner, name, is_private, network, default_currency |
| `webhook_deliveries` | delivery_id (primary key), event, payload (emptied once processed), processed_at |
| `tabs` **N** | github_id (from the contract; that person may not have signed in yet), owner_address, currency, remaining, per_tip_cap, daily_cap, live_until_ledger, closed_at. A copy of on-chain state |
| `wallet_links` **N** | github_id, address, relink_address, relink_ready_at |
| `commands` **N** | source (`comment`, `web`, `qr`), comment_id, command_index, repo_id, thread_number, target and tipper_user_id (comments only), currency, total (null if the command couldn't be read), note, error_code (when no tip could be created) |
| `tips` **N** | id, chain_tip_id (unique per network), command_id, tipper_user_id (null if hidden), hidden, receiver_github_id, amount, usd_cents (nullable), reason, state, error_code, error_limit and error_left (the cap that stopped it, for the reply), expires_at |
| `tip_events` | tip_id, from_state, to_state, detail, at |
| `submissions` **N** | kind, tx_hash (unique), envelope, valid_until, status (`prepared` until a wallet has signed it), signer and github_id (wallet transactions only), ledger |
| `deposit_requests` **N** | tip_id, memo (unique per network), expected_amount, refund_address, shown_until |
| `deposits` **N** | operation_id (unique per network with the currency, because one contract call can deliver several), memo, currency, amount, matched_tip_id. Not who paid: the operation leads to that on the ledger, and what isn't stored can't leak |
| `chain_events` **N** | event_id (unique per network), ledger, type, data |
| `cursors` **N** | stream name, position |
| `thread_comments` | repo_id, thread_number, github_comment_id |
| `sponsorships` **N** | github_id, address, reserve, tx_hash |
| `jobs` | kind, key (unique, so work is queued once), payload, run_at, attempts, locked_until, last_error |
| `worker_heartbeats` | worker (primary key), at. Read by `/healthz` |

### API

Pages and endpoints carry the network in the path: `/testnet/…` and `/mainnet/…`. Errors return `{ code, message }`. Amounts are decimal strings, never JSON numbers.

| Method and path | Access | Purpose |
| --- | --- | --- |
| `GET /auth/github`, `GET /auth/github/callback`, `POST /auth/logout` | public | Sign-in |
| `POST /webhooks/github` | signature | Store, acknowledge with 202, process later |
| `GET /api/me`, `DELETE /api/me` | signed in | Profile and deletion |
| `GET /api/[network]/tabs` | signed in | Limits, read from the contract |
| `POST /api/[network]/tabs/prepare` | signed in | Unsigned transaction to open, change or close |
| `POST /api/[network]/wallet/prepare` | signed in | Sponsorship, link or relink transaction |
| `POST /api/[network]/transactions` | signed in, or guest wallet tip | Submit a signed transaction that this server prepared |
| `POST /api/[network]/claims` | signed in | Queue claims for the user's own tips |
| `GET /api/[network]/thread?url=` | public | Eligible people on a public thread |
| `POST /api/[network]/tips` | public | Create a wallet or QR tip |
| `GET /api/[network]/tips/[id]` | public | Receipt data |
| `GET /api/[network]/tips/[id]/stream` | public | Live status |
| `GET /api/[network]/leaderboard/[board]` | public; `mine` needs sign-in | Rankings |
| `GET /api/[network]/live` | public | Server-sent events for new tips |
| `PATCH /api/repos/[id]` | repository admin | Network and default currency |
| `POST /api/extension/token` | signed in on the web | Issue a 7-day extension token, shown once |
| `DELETE /api/extension/token` | extension token | Disconnect and revoke |
| `GET /api/extension/thread?repo=&number=&receiver=` | extension token | Network, currencies, receiver status, limits left |
| `POST /api/extension/tips` | extension token | Post a `/tip` comment as the user |
| `GET /badge/[network]/[owner]/[repo].svg` | public | README badge |
| `GET /healthz` | public | Health |

`POST /transactions` accepts only an envelope whose hash matches one the server prepared. Otherwise it would be an open relay spending our fees. The operator pays the fee for at most 10 wallet changes a day per person, counted again when a signed one arrives. It never signs an authorisation that came from a browser. Once a transaction may have been sent, no answer says that it wasn't.

### Jobs

`process_webhook`, `verify_command`, `submit_tip`, `resume_submissions`, `watch_deposits`, `index_events`, `reconcile`, `price_tip`, `expire_waiting`, `refund_expired`, `claim_tips`, `extend_storage`, `update_thread_comment`.

The indexer uses an event only to learn what changed, then reads the current value from the ledger. Replaying old events is therefore harmless.

### GitHub App

- Comments posted by the extension use the user's own GitHub App token, so GitHub shows the user as the author. Decide whether a comment is from a bot by its **author's account type**, not by whether an app sent it, or these tips would be ignored.
- Permissions: Metadata read, Issues read and write, Pull requests read and write. Add Contents read only if GH-8 ships.
- Events: issue comment, pull request, repository. Installation events arrive by default. The repository event says when a repository is renamed or becomes private; without it a private name could stay on public pages.
- After an uninstall those events stop, so public pages show only repositories that are public **and** still have an installation that isn't suspended. When a suspension ends, Commend asks GitHub about each repository before showing it again.
- Keep a manifest at `deploy/github-app.json`. `scripts/create-github-app.ts` creates the App from it and saves the keys in `.env`.

### Environment

| Variable | Notes |
| --- | --- |
| `APP_URL`, `DATABASE_URL`, `SESSION_SECRET` | Required |
| `DEMO` | `1` turns on demo mode. Startup fails if any mainnet key is also set |
| `DEMO_DIR` | Where demo mode keeps its accounts. Default `.demo` |
| `GITHUB_APP_ID`, `GITHUB_APP_SLUG`, `GITHUB_PRIVATE_KEY`, `GITHUB_WEBHOOK_SECRET`, `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` | Not needed in demo mode |
| `TESTNET_RPC_URL`, `TESTNET_HORIZON_URL`, `TESTNET_CONTRACT_ID`, `TESTNET_OPERATOR_SECRET`, `TESTNET_DEPOSIT_SECRET` | |
| `MAINNET_…` | Same five names. Mainnet is off, and its switch disabled, until all are set. Startup fails if a key or contract ID is used twice |
| `ADDRESS_HEADER` | The header in which the host puts a visitor's address, for the guest limit in section 4 |
| `TOKEN_ENCRYPTION_KEY` | 32 random bytes; encrypts stored GitHub tokens. Demo mode generates one |
| `EXTENSION_APP_URL` | Build time only: the site a release build talks to |
| `SPONSOR_DAILY_LIMIT_XLM` | Default 15 |
| `PUBLIC_WALLETCONNECT_PROJECT_ID` | Without it, WalletConnect is hidden |

The admin secret is never given to the app.

### Browser extension

**Parts**

| Part | Job |
| --- | --- |
| GitHub content script | Finds author names, adds buttons, opens the panel |
| Connect content script | Runs only on Commend's connect page and passes the token across |
| Background worker | The only part that holds the token and calls the API |
| Popup | Account, current thread, disconnect |

**Rules**

- It only posts a comment. The signed webhook for that comment creates the tip, so there is no second way to pay.
- The server builds the `/tip` line, then reads it back with the normal parser. If the result differs from the request, it refuses. A note therefore can't smuggle in a second command.
- The network comes from the repository's settings on the server. The extension can't choose it, but says which one it showed. If the repository has switched since, nothing is posted.
- Permissions: `storage`, `github.com` and Commend's own address. Nothing else, and no remote code.
- The token is kept in the browser's session storage, so closing the browser disconnects it. It is stored only as a hash on our side.
- The background worker accepts a token only from Commend's connect page.
- The server doesn't check which extension is calling: Firefox gives each installation a random address, and nothing but the token opens these endpoints. No browser sends it by itself, unlike a cookie.
- If the answer to Send is lost, the panel doesn't know whether the comment was posted. It says so and asks again with the same request ID, which never posts twice.
- The panel lives in a closed shadow root, so GitHub's page can't restyle or read it.
- GitHub is a single-page app: rescan on navigation and page changes, at most once per frame, and mark handled names.
- Everything that depends on GitHub's markup stays in one file. If nothing matches, no buttons appear and the page is untouched. The popup still works, because it reads the thread from the address and lets the person type a name.

**Release**

- Tag `extension-v1.0.0`. A GitHub Actions workflow builds `commend-extension-1.0.0-chrome.zip`, `commend-extension-1.0.0-firefox.zip` and `SHA256SUMS`, and attaches them to a GitHub release.
- The build points at the live site through `EXTENSION_APP_URL`. The workflow fails if it is missing or is a local address.
- Release notes contain install steps, what it can and can't do, and the test repository link.
- It is not in the browser stores yet, and the page says so.

---

## 9. Leaderboards

### Boards

| Board | Ranks | Row links to |
| --- | --- | --- |
| Repositories | Tips made in each public repository | Repository page |
| Received | People by tips received | Person page |
| Given | People by tips sent, hidden tips excluded | Person page |
| My repos | Public repositories the signed-in user can administer, including those with no tips | Repository settings |

The home page opens on Received, because Commend is about people. A private repository, or one that Commend was removed from, appears on no board and has no page or badge, for its administrators too. Its settings stay in reach.

### What counts

- States `held` and `paid`, on the selected network, in public repositories.
- `refunded` tips are removed.
- Only tips Commend verified. Someone calling the contract directly does not appear.

### Columns and sorts

| Column | Definition |
| --- | --- |
| Tippers (default) | Distinct signed-in tippers who gave at least $0.05 in total. On the Given board this is distinct **people tipped**, with the same minimum for each |
| Value | Sum of USD value at the time of each tip. If one currency is selected, the sum in that currency |
| Tips | Number of tips |
| Latest | Time of the newest tip |

Ties are broken by value, then count, then name, then GitHub ID. Ranks are worked out before the text search, so a search never changes anyone's rank. Hidden tips add to value and count, not to tippers. Someone who deleted their account has no line, but the tips still count for the repository.

**Why distinct tippers comes first:** one person can move money between two of their own accounts all day. Finding many separate accounts over 30 days old is harder. It is not impossible, and the page says "Rankings can be gamed. We count distinct tippers to make it harder."

### Filters

Period (7 days, 30 days, all time; default 30 days), currency, repository owner, and text search. All live in the URL, for example `/mainnet?board=received&period=7d&currency=USDC`.

### Prices

Read XLM and EUR prices from an on-chain oracle listed in Stellar's docs. Treat a price older than one hour as missing and retry for about seven minutes. After that the value stays empty, because a later price would not be the one "at the time of the tip". The board says how many tips have no value, but only once the retries are over. Count USDC and USDT0 as one dollar for display. Label values "at the time of the tip".

---

## 10. Screens and wording

Write plainly. Buttons say what happens. No puns about space, stars or lumens.

### Shared frame

- **Top strip:** name, board, "Tip someone", Settings or "Sign in with GitHub", and the network switch.
- **Network switch:** two labelled positions, **Testnet: play money** and **Mainnet: real money**. Switching to mainnet for the first time asks: "Tips on mainnet use real money. Switch to mainnet?"
- If mainnet isn't configured, its side is disabled and says "Mainnet: not available yet".
- The current network's name also appears on every amount entry, confirmation and receipt.
- **New tabs:** a link inside a page that starts a task ("Tip someone", "Add a wallet to claim it") or leaves the site opens a new tab. The top strip, settings tabs, board filters, tips and sign-in stay in the same tab. GitHub decides how links in its comments open.

### Home: the scoreboard (`/[network]`)

The leaderboard **is** the home page. The first screen has one line of explanation, the board and its filters.

- Line: "Tip the people behind open source. For an issue, a pull request, a review or a helpful comment: write `/tip @name 5 USDC` in the thread and Commend pays them on Stellar."
- Board: the four figures in fixed columns, named once above them on wide screens and beside each figure on phones. The filters are outlined, so that the leader is the brightest thing on it. Up to 10 rows, then "Show more", 10 at a time up to 100.
- Beside it on wide screens, below it on phones: the five latest tips as slips.
- Below: one annotated pull request thread showing command, bot reply and receipt, using real tip data when available, with one button, "Add Commend to a repository".

| State | Wording |
| --- | --- |
| Loading | The board's frame with blank digit tiles, no shimmer |
| Empty | "No tips in the last 30 days. Try a longer period, or send the first one." |
| Error | "The board didn't load. Your tips aren't affected." with "Try again" |

### Repository and person pages (`/[network]/r/[owner]/[repo]`, `/[network]/u/[login]`)

Name, the four figures as large digits, tips as slips, and "Tip someone here" or "Tip @login". The repository page includes the badge with "Copy Markdown". A private repository, an unknown name and a person with nothing public to show all return the same 404, so the answer gives nothing away.

### Tip someone (`/[network]/tip`)

One page, four short steps that stay visible as they are completed:

1. **Which thread?** Paste a GitHub issue or pull request link.
2. **Who?** Eligible people, each with a reason: "Opened", "Reviewed", "Wrote commits", "Commented".
3. **How much?** Amount, currency, optional note, and "Hide my name".
4. **How will you pay?** "Connected wallet" or "QR code".

QR view: large code, then address, memo and amount, each with Copy, and a live status line: "Waiting for your payment" → "Payment seen, sending it on" → "Paid to @tunde" or "Held for @tunde".

- Memo warning: "Include the memo. Without it we can't tell who the tip is for."
- Refund field: "Where should we return this if @tunde never claims it?" Help: "Use your own wallet, not an exchange address. If you skip this, the tip stays available to them with no refund."

| Error | Wording |
| --- | --- |
| Private or unknown thread, or a repository without Commend | "We can't see that thread. It may be private, or the link may be wrong, or Commend isn't on that repository yet." |
| Nobody eligible | "No one on this thread can be tipped yet. Bots and accounts under 30 days old don't count." |

### Receipt (`/[network]/tip/[id]`)

A single slip, as wide as the board: amount, from, to, reason, note, thread, time and status. Below it, "Checked against the contract just now", contract ID, tip ID and explorer link.

- If the contract disagrees with our database, show the contract's answer and "Our records are catching up."
- Held tips say "Waiting for @tunde to add a wallet", with a claim button for that person.

### Settings: Sending limits (`/[network]/settings/sending`)

One panel per currency.

```
USDC                                         Open until about 27 Jan
Left to spend     82.50 of 100.00
Per tip           10.00
Per day           30.00        12.50 used today, resets 00:00 UTC

[ Change limits ]   [ Revoke ]
```

- **Change limits** opens an inline form with each value, and a switch for each optional cap labelled "No per-tip cap" and "No daily cap".
- Before signing, show old and new values side by side. Button: "Sign new limits".
- If a cap is off: "The total budget is now your only limit."
- **Revoke** asks: "Stop Commend from sending USDC? Tips you've already sent, or that are waiting to be claimed, won't come back." Buttons: "Revoke USDC" and "Keep it".
- After revoking: "Revoked. Commend can't move USDC from this wallet."
- Closed or expired: "No open Tab for USDC" with "Open a Tab".
- First visit: "A Tab lets Commend send tips from your wallet, up to limits you choose. Your money stays in your wallet until a tip goes out."
- If the wallet declines: "Nothing changed. You cancelled in your wallet."

### Settings: Receiving (`/[network]/settings/receiving`)

- No wallet: waiting tips listed first, then "Connect a wallet to receive them".
- New wallet: "This wallet is new, so we'll set it up for free. You'll sign twice."
- Linked: the address, accepted currencies, and "Add EURC" where a trustline is missing.
- Change wallet: "Sign with your old wallet to switch now. If you've lost it, switching takes 48 hours and payments pause until then."
- Success: "Linked. 3 tips are on their way to your wallet."

### Extension: buttons, panel and popup

- **Button on GitHub:** reads "Tip", or "Tip author" beside the title. It follows GitHub's own button size and theme so it doesn't disturb the page. No icon or emoji.
- **Panel:** a slip at the top right, with a strip in the repository's ground colour reading "Testnet: play money" or "Mainnet: real money".

| Panel part | Content |
| --- | --- |
| Who | Avatar, @name, `owner/repo#42` |
| Status | "Paid straight away", "Held until they add a wallet", "Held until their wallet accepts USDC" or "Held until they finish changing wallets" |
| Amount | 2, 5, 10 or your own for stablecoins; 5, 10, 25 or your own for XLM |
| Currency | The repository's default first, then others with an open Tab |
| Note | Optional, "Public. Up to 120 characters" |
| Limits | "27.50 USDC left today, 10 per tip", or "left in your Tab" when that is the smaller |
| Button | "Send 5 USDC", or on mainnet "Send 5 USDC of real money" |

| State | Wording |
| --- | --- |
| Not connected | "Connect the extension to your Commend account first." Button: "Connect" |
| Sent | "Posted. Commend will check @tunde's work, then reply in the thread." Link: "See the comment" |
| No Tab | "Open a Tab to send this. You can post it now and we'll keep it for 24 hours." |
| Over a limit | "That's over your limit of 10 USDC per tip." Link: "Change limits" |
| App missing | "Commend isn't on this repository yet." Link: "Add it" |
| Tab closed | "Your XLM Tab is closed, so this can't be sent." Link: "Open a Tab" |
| Offline | "Couldn't reach Commend. Nothing was posted." Button: "Try again" |
| Answer lost | "We lost the connection, so we don't know if it was posted. Checking again won't post it twice." Button: "Check again" |
| Sign-in expired | "Sign in to Commend again to keep tipping." |

- **Popup:** the same form for the open thread, "Tip someone else", "Sending limits" and "Disconnect". Away from a thread: "Open a pull request or issue on GitHub, then press Tip beside someone's name."

### Connect the extension (`/extension/connect`)

"The extension will be able to post tips and read your limits as @mina for 7 days. It can't sign with your wallet or change your limits." Button: "Connect extension". Then: "Connected. Go back to GitHub and press Tip."

If it isn't found: "We can't find the extension. Install it, then check again."

### Install the extension (`/extension`)

Two sets of numbered steps with a download button each. Chrome, Brave and Edge: download, unzip, open the extensions page, turn on Developer mode, press "Load unpacked", choose the folder. Firefox: open `about:debugging#/runtime/this-firefox`, press "Load Temporary Add-on", choose the zip. Say that Firefox removes it on restart, that Chrome needs the folder kept, and show the file checksums.

Until a release is published, the page says "The extension isn't available yet." and leaves the steps out, and the account page says the same.

### Settings: Repositories and Account

- **Repositories:** network, default currency and badge for each. Choosing mainnet asks: "Tips in owner/repo will use real money from now on."
- **Account:** connected extensions with "Disconnect all", sign out, and "Delete my account". If Tabs are open: "Revoke your Tabs first. Deleting your account doesn't cancel them."

### Security (`/security`)

`docs/SECURITY.md` from the repository, set on the ground with one section for each heading, so the two can't differ.

### Practice thread (`/testnet/practice`)

A pull request thread drawn in Commend's own style, not a copy of GitHub's interface. Banner: "This thread is made up. The Stellar testnet payments are real." The visitor types a command as a sample maintainer, or as the sample person they signed in as, and sees reactions, reply and receipt. The comment box comes first, with the reply and receipt beside it and the newest comment under it, so the command and its result share a screen. It exists only in demo mode.

### Bot wording

One comment per thread, updated in place.

| Event | Text |
| --- | --- |
| Paid | `@mina tipped @tunde 5 USDC for "the careful review". Paid. [Receipt]` |
| Held | `@mina tipped @tunde 5 USDC. @tunde, it's waiting for you: [claim it] before 27 Jan.` |
| Team | `@mina split 10 USDC: @tunde 3.3333334, @ada 3.3333333, @kofi 3.3333333. [Receipts]`. Anyone without a wallet is told, before the link: `@ada, @kofi, it's waiting for you: [claim it] before 27 Jan.` |
| Refunded | `@mina tipped @tunde 5 USDC. It wasn't claimed in time, so the money went back to @mina. [Receipt]` |
| Testnet | Every line ends with `(testnet, no real value)` |
| No Tab | `@mina, open a Tab to send this tip: [set limits]. We'll keep it for 24 hours.` |
| Not a contributor | `@bob hasn't contributed to this thread, so the tip wasn't sent.` |
| Per-tip cap | `That's over your limit of 10 USDC per tip. [Change limits]` |
| Daily cap | `That would pass your daily limit of 30 USDC. You have 2.50 left today. [Change limits]` |
| Budget used | `Your Tab has 1.20 USDC left. [Change limits]` |
| Revoked or expired | `Your USDC Tab is closed. [Open a Tab]` |
| Network switched since the comment | `This repository switched between testnet and mainnet after you wrote that, so nothing was sent. Please comment again.` |
| Low balance | `Your wallet doesn't hold enough USDC for this tip.` |
| Bad command | `I couldn't read that. Try: /tip @name 5 USDC for the review` |
| Network trouble | `Stellar isn't responding. We'll keep trying; you won't be charged twice.` |

- The comment is written afresh from the database each time and shows the thread's 30 latest commands, one line each.
- A line that doesn't begin with the tipper's name gets it in front, because several people share the comment: `@mina: That's over your limit of 10 USDC per tip.`
- Every other refusal also gets one plain sentence. They are in `packages/core/replies.ts`.
- Limit details appear only as needed, with the values at the moment of the refusal.
- Reactions on the command: 👀 when it is read, then 🚀 when it is paid or held, or 😕 when it is refused.

Before posting, escape notes and remove `@mentions` and links from them, so nobody can use the bot to notify strangers. For the same reason a refusal never mentions the person who wasn't tipped: their name is shown but not linked.

---

## 11. Design system

### Idea

**A scoreboard on Stellar's colours.** The ground says which network you're on before you read a word: lilac for testnet, teal for mainnet. The interface is built from three things only: the ground, the board and the slip.

- **Ground:** flat colour to the edges of the screen, with black lines that align to the layout grid. Lines divide sections; there are no card borders.
- **Board:** a black panel of digit tiles. Used for rankings and key figures only.
- **Slip:** a white receipt with one torn edge. Used for tips and receipts only.

### Colour

The palette is Stellar's own: black, yellow, lilac, teal, navy and sand.

| Token | Mainnet | Testnet | Use |
| --- | --- | --- | --- |
| `--ground` | `#00A7B5` teal | `#B7ACE8` lilac | Page ground |

| Token | Value | Use |
| --- | --- | --- |
| `--black`, `--board` | `#0F0F0F` | Top strip, footer, scoreboard panel |
| `--tile` | `#2A2A2E` | Digit tiles |
| `--line` | `#0F0F0F`, white inside `.dark` | Lines and text on the ground |
| `--ball` | `#FDDA24` | Primary button, focus ring on black, changed digits, blanks to fill in |
| `--slip` | `#FFFFFF` | Slip paper |
| `--ink` | `#0F0F0F` | Text on slips and on `--ball` |
| `--ink-soft` | `#57564F` | Secondary text on slips |
| `--fault` | see `tokens.css` | Errors, always with words |

There is one theme. A dark and light mode would weaken the signal of the ground.

Colour is never the only cue: the network name is always written out, and testnet's ground has a fine line texture drawn in CSS, like the paper of a banknote.

### Welcome page

`/` tells one story in eight chapters, on one 3D set that changes as you scroll: Tunde reviews a stranger's code at midnight, gets a thumbs-up for it, a bounty board shows why it couldn't have paid, Mina writes `/tip`, the limit holds, the tip waits for a wallet, and thousands of desks light up.

- Tunde and Mina are made up, and the page says so. It ends with real tips from testnet.
- Nothing on the page sends anything, and it says that too.
- Everything the set does has a button in the text. The set itself is hidden from screen readers.
- The words don't need the set: without WebGL, or before it loads, the page still reads from top to bottom.
- three.js loads on this page only.

### Type

| Role | Font | Notes |
| --- | --- | --- |
| Digits, headings | **Sofia Sans Extra Condensed**, 700 to 800 | Tabular figures; tall like a departures board |
| Text, controls | **Sofia Sans**, 400 to 600 | Same family, so the page holds together |
| Addresses, hashes, commands | **Martian Mono**, 400 | Small amounts only |

- Self-host the fonts. Sizes: 14, 16, 20, 28, 44, 72 px; board digits reach 72 on wide screens and 34 on phones.
- Sentence case everywhere. No letter-spaced capitals.

### Layout

- 12 columns, maximum width 1280 px, on a visible grid. The first screen's vertical centre line divides board from slips, about 8 to 4.
- Corners: 0 on ground and slips, 3 px on tiles, 6 px on controls. Radio buttons are round, so a single choice doesn't look like a checkbox.
- Shadows: only under slips, one short hard shadow.
- Phones (from 360 px): the board keeps rank, name and the sorted figure; other columns fold into a line beneath.
- Numbers are right-aligned and never wrap.

### Motion

One signature moment: when a tip lands, its slip slides in and only the changed digits flip, top half over bottom, 320 ms each, 40 ms apart. Network switching wipes the ground colour across in 400 ms. Slips lean towards a mouse and buttons lift; the welcome page's set moves with the scroll. Nothing else moves by itself. With reduced motion, digits change at once and briefly show the `--ball` underline.

### Components

Digit tile, board row, slip, rule, button (primary, plain, danger), field, switch, network switch, dialog, status line, copy button, avatar, tip line. Build only these. Every control has hover, focus, pressed, disabled and busy states.

### Keep out

- Gradient backgrounds, glass or blur effects, glowing orbs.
- A centred headline with two buttons; three equal boxes with icons; bento grids; logo walls.
- Emoji as icons, and stock icon sets sprinkled beside headings. GitHub reactions are the only emoji.
- Rounded cards with thin grey borders; pill badges; coloured stripes on card edges.
- Inter, Roboto, Space Grotesk or system fonts as the visible typeface.
- Invented users, quotes, totals or "trusted by" claims. An empty board shows as empty.
- Copy such as "seamless", "empower", "revolutionise", "the future of", and headings that ask a question or end in a slogan.
- Rockets, planets and starfields. Stellar's colours carry the link.

### Test of the design

Cover the logo. Someone should still be able to say: scoreboard, real or play money, who got tipped, how much. If a screen could belong to any crypto dashboard, redesign it.

---

## 12. Security, privacy and trust

### What users must trust

State these in `docs/SECURITY.md` and link to it from the Tab screen.

| Party | If it misbehaves | Limit on the damage |
| --- | --- | --- |
| Commend's operator key | Could send a Tab tip to the wrong person, or link a wrong wallet to a GitHub ID that has none **and claim the tips held for it** | On-chain caps, budget and expiry; the owner can revoke; existing links need 48 hours to change; the escrow cap limits what is held |
| Commend's deposit key | Could take a QR payment during the seconds it is held, or one that is unmatched or that the contract won't take yet | Mainnet maximum; web-wallet tips avoid it |
| Admin key | Could pause new tips, raise caps, or appoint a dishonest operator with the powers above | Kept offline; has no direct way to withdraw escrow; can't stop claims, refunds or revoking |
| GitHub | Wrong identity or contribution data | Same caps |
| Stablecoin issuers | Can freeze or claw back their coin, depending on its settings | Escrow is separate per currency |
| The contract | May have bugs; it is **unaudited** | Low mainnet caps |

### Threats and controls

| Threat | Control |
| --- | --- |
| Forged webhook | HMAC check on the raw body, constant-time comparison |
| Repeated webhook or crash | Unique delivery ID, deterministic tip ID, contract rejection |
| Pretending to own another wallet | Tab stores the GitHub ID signed by the wallet owner |
| Stolen GitHub account | Spending stays inside caps; limits need the wallet; wallet change is delayed |
| Using our server as a free relay | Only prepared transactions are accepted |
| Stolen extension token | It can only post `/tip` comments, stays inside the on-chain caps, expires in 7 days and can be revoked |
| Stolen GitHub tokens from our database | Encrypted with a key kept outside the database, limited to the App's permissions, removed on sign-out everywhere or deletion |
| A web page imitating the extension | Messages are checked for origin and sender; the panel can't be read by the page |
| Draining sponsorship | One per person, waiting tip required, daily limit |
| Draining the operator with many tiny tips | Limits in section 4; the operator holds little; `/healthz` turns red below 5 XLM |
| Filling the escrow cap to block others' held tips | Costs the attacker the whole cap for 30 days; the admin can raise it |
| Malicious notes or logins | Escaping in HTML, Markdown and SVG; mentions removed |
| Server fetching attacker URLs | Thread links are parsed to owner, repo and number; never fetched as given |
| Leaking private repositories | Excluded in the query layer, with a test |
| Secret exposure | Secrets only in the environment; redacted logs; `.env` ignored by Git |
| Signing for the wrong network | Passphrase check before every signature |

Also: HttpOnly, Secure, SameSite=Lax session cookies; origin checks on writes; a strict Content-Security-Policy; dependency lockfiles.

### Privacy

- Store only GitHub ID, login, avatar, wallet addresses, tip records and, for posting comments from the extension, an encrypted GitHub token.
- The extension reads only the open thread's address and author names on GitHub pages. It sends the thread and chosen name to Commend only when someone opens the panel or popup.
- No email and no analytics.
- Hidden tips store no tipper ID. Don't log account or IP address beside them.
- Deleting an account removes the profile, GitHub tokens, extension access and sessions and shows "Deleted user" on past tips. On-chain records can't be deleted, and the page says so.

---

## 13. Quality bar and test plan

### Targets

- Accessibility: WCAG 2.1 AA; full keyboard use; visible focus; live status announced to screen readers; no information by colour alone.
- Performance: the home page shows its board within 2.5 seconds on a mid-range phone over 4G. Wallet code loads only when needed.
- Works at 360, 768 and 1280 px with no sideways scrolling, in current Chrome, Firefox and Safari.

### Tests

| Level | Covers |
| --- | --- |
| Contract | Every function's success, wrong caller and each error; boundary values for caps; a randomised sequence test for the invariants |
| Unit | Parser table, money maths, team rounding, state transitions, error wording |
| Integration | Real Postgres; fake GitHub; duplicate webhooks; private repository exclusion; network isolation |
| Crash | Stop the worker after each step of "Sending exactly once", then restart |
| Browser | Journeys A to D with a test signer; accessibility checks on every page |
| Extension | Page-scan tests on saved GitHub pages (pull request, issue, bot, own comment, unknown layout); token refused elsewhere; command read-back; panel states in both browsers |
| Live testnet | The list below, with hashes saved to `docs/PROOF.md` |

### Live checklist, on testnet with two GitHub accounts

1. Open a Tab in XLM, then in USDC.
2. Tip by comment to someone with a linked wallet.
3. Tip someone without one, then claim with a brand-new wallet.
4. Team split between at least two people.
5. Exceed the per-tip cap, then the daily cap.
6. Raise a cap, lower it, remove it. Tip after each to prove the new limit.
7. Revoke, then confirm the next tip fails.
8. QR tip from a phone, with the name hidden.
9. QR tip with the wrong amount, and one with no memo.
10. Refund, using a test deployment with a short expiry. The expiry is a compile-time constant; the `short-expiry` build feature makes it 60 seconds and marks the build in its metadata.
11. Switch networks with a wallet on the other network.
12. Tip from the extension in Chrome and in Firefox, installed from the zips. Confirm one comment and one tip each.
13. Disconnect the extension and confirm its old token is refused.

Testnet USDC may be available from Circle's faucet; confirm that it supports Stellar. Otherwise use the testnet exchange.

---

## 14. Demo mode and judging

Judges clone, build and run each project, and what they can't confirm counts as not done. Demo mode exists for them.

### `docker compose up`

1. Starts Postgres and the app with `DEMO=1`. No `.env` is needed.
2. Runs migrations.
3. Creates admin, operator, deposit and sample user accounts, funded by the testnet faucet.
4. Deploys the bundled contract file to testnet as a **new** contract.
5. Creates a labelled test token, `TUSD`, so stablecoin flows work without outside faucets.
6. Opens sample Tabs and sends four real tips: one paid, one held, one in TUSD, one team split.
7. Prints the URL, contract ID and explorer link.

It saves its accounts in a volume, so a restart is quick. If the faucet or RPC fails, it retries, says which step failed, and still serves the site with an explanation.

### What is simulated, stated on the page and in the README

Only GitHub: sample people, a sample pull request and sign-in as a sample person. Each sample person also has a throwaway testnet wallet that the demo server keeps and signs with, so nobody has to install one. It is offered beside the real wallets, only in demo mode. Commands go through the same webhook handler, parser, worker and contract as the live app. All Stellar transactions are real testnet transactions.

### Two-minute path for judges

1. Open the practice thread and type `/tip @tunde 5 XLM`.
2. Open the receipt and follow the explorer link.
3. Lower the per-tip cap in Settings, try a bigger tip, and see it refused by the contract.
4. Revoke, and see the next tip fail.
5. Read `docs/PROOF.md` for real GitHub, phone QR and mainnet evidence.

### Trying the extension

The extension needs real GitHub, so it works with the live site, not the local demo. The README and release notes say this.

1. Download the zip from the GitHub release and load it, following `/extension`.
2. Connect it to the live site and open a testnet Tab.
3. Open the public test repository's sample pull request, which has Commend installed on testnet, and press **Tip**.

For judges without time to install it, include a short screen recording in the release notes and README.

### README outline

What it does, in three sentences; a screenshot; **How to run**; the extension, with its release link; contract IDs and example transactions; how the Tab works; architecture diagram; what is simulated or unfinished; security and trust; tests; licence.

### Submission checklist

- [ ] Public repository, open-source licence, no secrets in history
- [ ] Clean clone starts with one command on another machine or an empty folder
- [ ] Testnet and mainnet contract IDs and hashes in the README
- [ ] Extension release published, downloaded and installed fresh in both browsers
- [ ] Public test repository with Commend installed on testnet and a sample pull request
- [ ] Live site up, and will stay up through judging
- [ ] Unfinished parts listed honestly
- [ ] DoraHacks form complete before 17:00 UTC

---

## 15. Schedule and cut list

| By (UTC) | Gate |
| --- | --- |
| 28 Dec, 12:00 | A real `/tip` comment pays on testnet |
| 28 Dec, 20:00 | Phases 0 to 6 live on testnet |
| 28 Dec, 23:00 | Extension works in Chrome and Firefox |
| 29 Dec, 03:00 | Mainnet proven |
| 29 Dec, 14:00 | Code freeze; only fixes for broken behaviour |
| 29 Dec, 17:00 | Submitted, with three hours to spare |

If time runs short, cut in this order. Update the README and `requirements.json` each time.

1. All P1 items
2. EURC
3. Person pages
4. The 48-hour relink screen (the contract function stays)
5. Repository owner filter
6. Live digit updates (refresh every 15 seconds instead)
7. The extension's Firefox build, then its popup form (keep account and disconnect)

Never cut: exactly-once payment, on-chain caps, changing and revoking limits, claim and refund, network separation, demo mode, or honest documentation. If mainnet is not safe in time, submit on testnet. The rules accept either.

---

## 16. Facts to confirm

These were unconfirmed when this was written. Check each before relying on it and record the answer.

| Question | Fallback |
| --- | --- |
| Is SDF's mainnet Horizon still public for watching payments? | A provider from Stellar's docs |
| Which phone wallets fill in the amount and memo from a SEP-7 code? | Copy buttons; name the tested wallets |
| Does one signature cover both `open_tab` and the nested `approve` in each tested wallet? | Two steps, clearly explained |
| Does a fee-bump work when the inner account holds no XLM? | Sponsor a small starting balance |
| Does the RPC keep events long enough? One source reports 7 days | Index continuously; rebuild from `get_tip` |
| Which on-chain oracle supports XLM and EUR on each network? | Show totals by currency |
| Do any wallets support `W…` addresses? | Drop QR-6 |
| Does GitHub send the normal comment webhook, with the user as author, for comments posted with a user's App token? | Open GitHub with the command copied, for the user to paste |
| Which selectors match GitHub's current pages? | The popup, which doesn't depend on markup |

---

## 17. Sources

- Hackathon: [details](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/detail), [rules](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/rules), [ideas](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/ideas), [resources](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/resources)
- Versions and limits: [software versions](https://developers.stellar.org/docs/networks/software-versions), [resource limits](https://developers.stellar.org/docs/networks/resource-limits-fees)
- Tokens: [token interface](https://developers.stellar.org/docs/tokens/token-interface), [Stellar Asset Contract](https://developers.stellar.org/docs/tokens/stellar-asset-contract)
- Issuers: [USDC](https://developers.circle.com/stablecoins/usdc-contract-addresses), [EURC](https://developers.circle.com/stablecoins/eurc-contract-addresses), [USDT0](https://developers.stellar.org/launch/usdt0)
- Fees and setup: [fee-bumps](https://developers.stellar.org/docs/build/guides/transactions/fee-bump-transactions), [sponsored reserves](https://developers.stellar.org/docs/build/guides/transactions/sponsored-reserves)
- Payment links: [SEP-7](https://github.com/stellar/stellar-protocol/blob/master/ecosystem/sep-0007.md)
- Muxed contracts: [Protocol 30 guide](https://stellar.org/blog/developers/bell-protocol-30-upgrade-guide), [CAP-84](https://github.com/stellar/stellar-protocol/blob/master/core/cap-0084.md)
- Wallets: [Stellar Wallets Kit](https://github.com/Creit-Tech/Stellar-Wallets-Kit)
- Infrastructure: [RPC providers](https://developers.stellar.org/docs/data/apis/rpc/providers), [oracles](https://developers.stellar.org/docs/data/oracles/oracle-providers)
- Extension: [WXT](https://wxt.dev)
- Similar projects: [Tipee](https://github.com/mikemoulder/tipee), [OrbitQuest](https://github.com/LLawliettttt/orbit-quest-stellar), [stellar-bounty-pot](https://github.com/ahmedayman-bounty/stellar-bounty-pot)
