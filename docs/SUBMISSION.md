# Submission

Everything under the line is ready to paste, and true on 28 December 2026. If the repository, the site, the extension or
mainnet goes live before submitting, change "What isn't finished" and "Links" here and in the README together.

---

## Name

Commend

## One line

Tip the people behind open source, on Stellar, with a comment on GitHub.

## Description

Reviews, triage, documentation and small fixes keep open source running, and almost none of it is paid. Saying thank you with
money means leaving GitHub, asking how someone can be paid, and hoping their country is supported.

With Commend, a maintainer comments `/tip @alice 5 USDC for the review` on an issue or a pull request. Commend checks that Alice
contributed to that thread, pays her from the maintainer's own Stellar wallet, and replies with a receipt anyone can check.
If Alice has no wallet yet, a smart contract holds the tip for her GitHub account until she adds one, even one with no XLM.

The maintainer signs once to open a Tab: a budget with an expiry and optional caps per tip and per day. The contract enforces
it, not our server. Limits can be changed or revoked at any time, and only with the maintainer's wallet.

## Who it is for

- Maintainers who want to thank people for issues, code, reviews and helpful comments without leaving GitHub, and never overspend.
- Contributors who want to receive dollars without a US bank account, or without a wallet to begin with.
- Anyone who wants to tip once from a phone by QR code, without signing up or showing a name.

## What is new

- **Verified work.** The receiver must have contributed to the thread: opened it, written its code, reviewed it or commented.
- **The Tab.** One signature sets limits that the contract enforces, and our server can't exceed them.
- **Tips before wallets.** The contract holds a tip against a GitHub ID. Commend pays to set up a new wallet when it is claimed.
- **Team split.** `/tip team 30 USDC` shares one tip among a pull request's author and reviewers, all or nothing.

## Try it

You need Docker. No accounts, keys or `.env` file.

```sh
git clone https://github.com/Xoulomon/commend.git
cd commend
docker compose up --build
```

Open <http://localhost:3000>, choose Practice, and post `/tip @tunde 5 XLM`. The demo deploys its own contract, and every
payment is a real testnet transaction. Only GitHub is simulated.

## Proof, on Stellar testnet

Contract: `CBA4SPLRH3JUMQAXHS65GS24UOVBPOW6ZRKMD4MFA4E3STR55XICM45J`
https://stellar.expert/explorer/testnet/contract/CBA4SPLRH3JUMQAXHS65GS24UOVBPOW6ZRKMD4MFA4E3STR55XICM45J

- Open a Tab in XLM with one signature: https://stellar.expert/explorer/testnet/tx/4b31586447359d2016a5962422d26bc8465c593aa9a3955e69d639779af92371
- Tip 5 XLM from the Tab, paid at once: https://stellar.expert/explorer/testnet/tx/8d4ff1abc2d89be889d17cc5f3299e36217444c71e242e607e8560cbfc22c3be
- Tip 1 USDC (Circle's testnet USDC): https://stellar.expert/explorer/testnet/tx/ecdfc6ad967fabf5498c3118bf7fb43a15ec4050dc56009a45b36be89995494e
- Split 10 XLM between three people: https://stellar.expert/explorer/testnet/tx/f2b9fcb40c7057cbddad16cb5da54c640747dfffaca15fb466ddd3e1d39780f5
- Hold a tip for someone without a wallet: https://stellar.expert/explorer/testnet/tx/36bde366ce11ff709edd8d6aa81ca048e168bc6833343683225970c190050b76
- Claim held tips after linking a wallet: https://stellar.expert/explorer/testnet/tx/94af7cad968fdce1b81fc800ba41ed81f1ab3db657293d6a837194d2c6ab6bc8
- Raise the per-tip cap: https://stellar.expert/explorer/testnet/tx/8b60c23e93257fd7ffc717831b0dc87f0a4b3b8c1c2b6c1bdc780610c8130922
- A tip over the cap, refused on the ledger: https://stellar.expert/explorer/testnet/tx/ffc3061e0653d33e76c459d02fa4407f1e3dd023f3740ca1a796ae6c63fc53fc
- Close the Tab: https://stellar.expert/explorer/testnet/tx/182b2ad37d658506b2f38642e6bde00b8cf0b267ccdd576568450819111da80a
- A tip after closing, refused on the ledger: https://stellar.expert/explorer/testnet/tx/c4a23ef77716e7fd80f6078625a2003a859a592be679a4e76d52242e5ab11b0c
- Refund an unclaimed tip (60-second test build): https://stellar.expert/explorer/testnet/tx/ef76158b3c1a8f704f74433534601c95ac5f05870d7c5c5aade7beaca9476e62

Real `/tip` comments on a public pull request, with the bot's reply: https://github.com/Stellar-Shelter/StellarShelter/pull/1

A worker was killed at each step of a payment and restarted. Each tip was paid exactly once. The hashes are in `docs/PROOF.md`.

## What isn't finished

- Nothing is on mainnet. The contract and a deploy script are ready, and the site shows mainnet as switched off.
- Team tips are unproven on real GitHub. Tips to one person were held, claimed and paid straight away on a public pull
  request, on testnet. A team of two or more has only been paid in the simulated thread.
- The site is live on testnet only. The browser extension is released, but has not sent a tip on real GitHub yet: it was tested in Chrome and Firefox against a stand-in server.
- Real wallets are barely tested. One was linked on the site and received a claim. Opening a Tab and paying a QR tip were
  only done with test signers and SDK keys.
- The contract is unaudited.

## Links

- Code: https://github.com/Xoulomon/commend
- Security and trust: https://github.com/Xoulomon/commend/blob/main/docs/SECURITY.md
- Every transaction: https://github.com/Xoulomon/commend/blob/main/docs/PROOF.md
- Browser extension: https://web-production-bac01006.up.railway.app/extension
- Extension release: https://github.com/Xoulomon/commend/releases/tag/extension-v1.0.0
- Live site, on Stellar testnet: https://web-production-bac01006.up.railway.app
