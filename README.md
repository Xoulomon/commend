# Commend

Tip the people behind open source, on Stellar.

A maintainer comments `/tip @alice 5 USDC for the review` on GitHub. Commend checks that Alice really contributed to
that thread, by opening the issue or pull request, writing its code, reviewing it or commenting, then pays her from the maintainer's own wallet, inside limits a smart contract enforces. If she has no
wallet yet, the contract holds the tip for her GitHub account until she adds one.

![The welcome page: a desk at midnight, somebody reading code, and the word Commend behind them](docs/screens/welcome-1280.png)

![The leaderboard and the latest tips, on testnet](docs/screens/testnet-home-1280.png)

**Live on Stellar mainnet and testnet:** <https://web-production-bac01006.up.railway.app>

[![Tips on our test repository](https://web-production-bac01006.up.railway.app/badge/testnet/Stellar-Shelter/StellarShelter.svg)](https://web-production-bac01006.up.railway.app/testnet/r/Stellar-Shelter/StellarShelter)

## How to run

You need Docker and an internet connection. No accounts, keys or `.env` file. Ports 3000 and 54329 must be free.

```sh
git clone https://github.com/Xoulomon/commend.git
cd commend
docker compose up --build
```

The first build takes a few minutes. Then the demo creates testnet accounts, deploys its own copy of the contract and
sends four sample tips, which takes about a minute. Open <http://localhost:3000>; it shows the progress.

Two minutes with it:

1. Open **Practice**, and post `/tip @tunde 5 XLM`. The bot replies when the ledger confirms it.
2. Open the receipt and press **See it on Stellar**.
3. Sign in as Mina, the sample maintainer. In **Settings, Sending limits**, connect her sample wallet and lower the
   per-tip cap. Post a bigger tip: it is refused.
4. Press **Revoke**. The next tip is refused too.

<http://localhost:3000/healthz> shows the state of the database, the worker and the network. `docker compose down -v`
deletes the accounts and starts afresh.

**Only GitHub is simulated:** the sample people, their pull request, and signing in as one of them. The demo server also
keeps a throwaway testnet wallet for each of them, so you don't need to install one. Commands take the same path as in the
real app: signed webhook, parser, worker, contract. Every payment is a real testnet transaction.

## What works, and what isn't finished

Works on testnet, with transactions in [docs/PROOF.md](docs/PROOF.md): Tabs and their limits, tips from comments in the
practice thread, team splits, held tips and claims, automatic refunds, tips by QR code, leaderboards, receipts.

Not finished:

- **Mainnet has paid one real tip so far,** [straight to a linked wallet](#the-contract-on-mainnet). Tabs, tips from comments, held tips, claims, refunds
  and QR tips are proven on testnet but have not been tried with real money yet.
- **Team tips are unproven on real GitHub.** Tips to one person were held, claimed and paid straight away on a public pull
  request, on testnet. A team of two or more has only been paid in the simulated thread.
- **The browser extension has not sent a tip on real GitHub yet.** It is [released](https://github.com/Xoulomon/commend/releases/tag/extension-v1.0.0) and tested in Chrome and Firefox against a stand-in
  server. It is not in the browser stores, so you load it by hand.
- **Real wallets are barely tested.** One was linked on the site and received a claim. Opening a Tab and paying a QR tip
  were only done with test signers and SDK keys.
- The contract is **unaudited**.

[requirements.json](requirements.json) lists every requirement with its status and evidence.

## The contract, on testnet

[`CBA4SPLRH3JUMQAXHS65GS24UOVBPOW6ZRKMD4MFA4E3STR55XICM45J`](https://stellar.expert/explorer/testnet/contract/CBA4SPLRH3JUMQAXHS65GS24UOVBPOW6ZRKMD4MFA4E3STR55XICM45J)

| Step                                           | Transaction                                                                                                                  |
| ---------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Open a Tab in XLM with one signature           | [`4b31586447…`](https://stellar.expert/explorer/testnet/tx/4b31586447359d2016a5962422d26bc8465c593aa9a3955e69d639779af92371) |
| Tip 5 XLM from the Tab, paid at once           | [`8d4ff1abc2…`](https://stellar.expert/explorer/testnet/tx/8d4ff1abc2d89be889d17cc5f3299e36217444c71e242e607e8560cbfc22c3be) |
| Tip 1 USDC (Circle's testnet USDC)             | [`ecdfc6ad96…`](https://stellar.expert/explorer/testnet/tx/ecdfc6ad967fabf5498c3118bf7fb43a15ec4050dc56009a45b36be89995494e) |
| Split 10 XLM between three people              | [`f2b9fcb40c…`](https://stellar.expert/explorer/testnet/tx/f2b9fcb40c7057cbddad16cb5da54c640747dfffaca15fb466ddd3e1d39780f5) |
| Hold a tip for someone without a wallet        | [`36bde366ce…`](https://stellar.expert/explorer/testnet/tx/36bde366ce11ff709edd8d6aa81ca048e168bc6833343683225970c190050b76) |
| Claim held tips after linking a wallet         | [`94af7cad96…`](https://stellar.expert/explorer/testnet/tx/94af7cad968fdce1b81fc800ba41ed81f1ab3db657293d6a837194d2c6ab6bc8) |
| Raise the per-tip cap                          | [`8b60c23e93…`](https://stellar.expert/explorer/testnet/tx/8b60c23e93257fd7ffc717831b0dc87f0a4b3b8c1c2b6c1bdc780610c8130922) |
| A tip over the cap, refused on the ledger      | [`ffc3061e06…`](https://stellar.expert/explorer/testnet/tx/ffc3061e0653d33e76c459d02fa4407f1e3dd023f3740ca1a796ae6c63fc53fc) |
| Close the Tab                                  | [`182b2ad37d…`](https://stellar.expert/explorer/testnet/tx/182b2ad37d658506b2f38642e6bde00b8cf0b267ccdd576568450819111da80a) |
| A tip after closing, refused on the ledger     | [`c4a23ef777…`](https://stellar.expert/explorer/testnet/tx/c4a23ef77716e7fd80f6078625a2003a859a592be679a4e76d52242e5ab11b0c) |
| Refund an unclaimed tip (60-second test build) | [`ef76158b3c…`](https://stellar.expert/explorer/testnet/tx/ef76158b3c1a8f704f74433534601c95ac5f05870d7c5c5aade7beaca9476e62) |

There are more in [docs/PROOF.md](docs/PROOF.md), including a worker killed at each step of a payment that still paid once.

## The contract, on mainnet

[`CBITKHSSRPVZQZ4KS2AQQBCLF2YI3RQ7AJJJGGDDKU7GLINA2UVR6OIF`](https://stellar.expert/explorer/public/contract/CBITKHSSRPVZQZ4KS2AQQBCLF2YI3RQ7AJJJGGDDKU7GLINA2UVR6OIF),
since 30 December 2026. It is the same code as on testnet, byte for byte.

| Step                        | Transaction                                                                                                                 |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Deploy                      | [`09e40b4872…`](https://stellar.expert/explorer/public/tx/09e40b4872214bc6fa4731bfa5e1a6e1044b425b09765089ad7463fdf6ee4311) |
| List XLM, at most 100 a tip | [`dbbad9ff33…`](https://stellar.expert/explorer/public/tx/dbbad9ff33f423e60fcb19d3b953dea2bc547e6e56b9b9abfc464de76af4d366) |
| List USDC, at most 25 a tip | [`59076ab40a…`](https://stellar.expert/explorer/public/tx/59076ab40af330f258a29cee6bc4422d7a9c29df6ea0e08f7a88106fd9c3907e) |
| List EURC, at most 25 a tip | [`30180a24ce…`](https://stellar.expert/explorer/public/tx/30180a24ce121671d7bb3ba684bd06926ea47e97be09ec0541ae5c2229b6ddfb) |
| Link a wallet               | [`ffae6b9623…`](https://stellar.expert/explorer/public/tx/ffae6b9623c8afbb3db2ad5e90aee7d7bb9e1a255e0f72182c697c0db576e2fc) |
| Tip 1 XLM, paid at once     | [`28e0413fe0…`](https://stellar.expert/explorer/public/tx/28e0413fe05292587ce4a7d2e234732916c212bae3884e91470bf48b21461bc6) |

## How the Tab works

A Tab is a budget the contract enforces. The maintainer signs once to set a total, an expiry and, if they like, a cap per
tip and per day. The signature approves the contract to move at most that much, and the money stays in their wallet until a
tip goes out.

- Our server can ask the contract to send a tip, but not to go over a limit.
- Changing or revoking a limit needs the maintainer's wallet. A stolen GitHub session can't do it.
- Each tip has an ID that works once, so a crash or a repeated webhook can't pay twice.

## How it fits together

```mermaid
flowchart LR
  G[GitHub comment] -->|signed webhook| W[Website and API]
  X[Browser extension] -->|posts a /tip comment| G
  Q[QR payment] --> D[Deposit account]
  W --> P[(Postgres: tips and job queue)]
  P --> K[Worker]
  D --> K
  K -->|checks the contribution, replies| G
  K -->|tip_from_tab, tip, claim, refund| C[tipjar contract]
  C -->|linked wallet| R[Receiver]
  C -->|events| K
```

| Folder             | What is in it                                                   |
| ------------------ | --------------------------------------------------------------- |
| `contracts/tipjar` | The contract, in Rust, and its tests                            |
| `packages/core`    | Command parser, contribution check, tip states, money, database |
| `apps/worker`      | Sends tips, watches deposits, reads events, runs refunds        |
| `apps/web`         | Website, API and GitHub webhook                                 |
| `apps/extension`   | The browser extension                                           |

Start reading at `contracts/tipjar/src/lib.rs`, then `apps/worker/submitter.ts`, the one path by which the server sends a tip.

## The browser extension

**[Install it](https://web-production-bac01006.up.railway.app/extension)** from the live site, which has the steps, or get the files from the
[GitHub release](https://github.com/Xoulomon/commend/releases/tag/extension-v1.0.0).

It puts a **Tip** button beside the people on a GitHub pull request or issue, in Chrome, Brave, Edge and Firefox. It only
posts the `/tip` comment as you; it can't sign with your wallet or change your limits. It needs real GitHub and a public
site, so it doesn't work with the demo.

![The panel beside a pull request](docs/screens/extension-panel-testnet.png)

`pnpm --filter extension test:browsers` drives the built extension in real Chrome and Firefox, against saved GitHub pages.
To load your own build, run `EXTENSION_APP_URL=https://your-site pnpm --filter extension build` and load
`apps/extension/.output/chrome-mv3` or `firefox-mv3`.

## Security and trust

[docs/SECURITY.md](docs/SECURITY.md) says what the contract enforces, what you have to trust us with, and what could go
wrong. In short: Commend's key can misdirect a tip inside your limits, but can't pass them.

## Development and tests

You need Node 22.18 or later, pnpm, Docker, Rust with the `wasm32v1-none` target,
and [Stellar CLI](https://github.com/stellar/stellar-cli/releases) 30.

```sh
pnpm install
pnpm check         # format, lint, types
pnpm test          # 368 tests; starts its own throwaway Postgres in Docker
pnpm test:crash    # kills a worker at each step of a payment, on testnet; about 90 seconds
pnpm test:deposits # pays a QR tip in every way while the worker is off, on testnet; about 90 seconds
pnpm --filter web build && pnpm --filter web test:e2e   # browser tests on testnet; about 4 minutes, needs Chrome
pnpm --filter extension test:browsers   # the extension in real Chrome and Firefox, against a stand-in server; about 45 seconds
pnpm test:boards   # times the leaderboards with 50,000 tips in a temporary database; about 30 seconds
pnpm recount       # deletes the indexed events, reads them again and compares the totals and every board with them
cargo test --manifest-path contracts/tipjar/Cargo.toml   # 50 tests
scripts/ci.sh      # everything CI runs
node scripts/deploy.ts   # build, deploy to testnet, set limits, read them back
node --env-file=.env apps/worker/trustlines.ts testnet   # what the deposit account still needs for QR tips
```

The browser tests save their pictures in `docs/screens`. Those named `mainnet-*` show the mainnet look on a test server,
with testnet money.

To run the parts by hand, copy `.env.example` to `.env`, then:

```sh
docker compose up -d postgres
pnpm db:migrate
pnpm dev:web       # and, in another terminal: pnpm dev:worker
```

### The GitHub App

GitHub must be able to reach the server, so start a tunnel to port 3000, for example `ngrok http 3000`. Set `APP_URL`
in `.env` to its address and run:

```sh
node scripts/create-github-app.ts   # makes the App from deploy/github-app.json and saves its keys in .env
pnpm build
node --env-file=.env apps/web/build   # and, in another terminal: pnpm dev:worker
```

Install the App on a repository, open a Tab, and comment `/tip @name 1 XLM` on an issue or a pull request.

## Licence

[MIT](LICENSE). The fonts, Sofia Sans and Martian Mono, are under the SIL Open Font License.
