# Commend

Tip the people behind a pull request, on Stellar.

A maintainer comments `/tip @alice 5 USDC` on GitHub. Commend checks that Alice contributed to that
thread, then pays her on Stellar from the maintainer's own wallet, inside limits a contract enforces.

**Status:** the contract and the worker behind it work on testnet, with transactions listed in
[docs/PROOF.md](docs/PROOF.md). The GitHub bot is built and tested against a simulated GitHub. The website
runs in the demo, with live leaderboards, and a tip can also be paid by QR code from a Stellar wallet. [PRD.md](PRD.md) is the
full plan, [requirements.json](requirements.json) shows what is proven.

## How to run

You need Docker. No accounts, keys or `.env` file.

```sh
docker compose up --build
```

In about a minute, once the image is built, it creates testnet accounts, deploys its own contract and sends
four sample tips. The worker prints the contract ID and a link to each transaction. Only GitHub is simulated.

<http://localhost:3000> shows the progress of the setup, and <http://localhost:3000/healthz> the state of the
database, the worker and each network. `docker compose down -v` deletes the accounts and starts afresh.

## The browser extension

It puts a **Tip** button beside the people on a GitHub pull request or issue, for Chrome, Brave, Edge and Firefox.
It only posts the `/tip` comment as you; it can't sign with your wallet or change your limits. It needs real GitHub,
so it works with the live site and not with the demo. The site's `/extension` page has the install steps.

![The panel beside a pull request](docs/screens/extension-panel-clay.png)

To load your own build, run `EXTENSION_APP_URL=https://your-site pnpm --filter extension build` and load
`apps/extension/.output/chrome-mv3` or `firefox-mv3`.

## Development

You need Node 22.18 or later, pnpm, Docker, Rust with the `wasm32v1-none` target,
and [Stellar CLI](https://github.com/stellar/stellar-cli/releases) 30.

```sh
pnpm install
pnpm check         # format, lint, types
pnpm test          # starts its own throwaway Postgres in Docker
pnpm test:crash    # kills a worker at each step of a payment, on testnet; about 90 seconds
pnpm test:deposits # pays a QR tip in every way while the worker is off, on testnet; about 90 seconds
pnpm --filter web build && pnpm --filter web test:e2e   # browser tests on testnet; about 4 minutes, needs Chrome
pnpm --filter extension test:browsers   # the extension in real Chrome and Firefox, against a stand-in server; about 45 seconds
pnpm test:boards   # times the leaderboards with 50,000 tips in a temporary database; about 30 seconds
pnpm recount       # deletes the indexed events, reads them again and compares the totals and every board with them
cargo test --manifest-path contracts/tipjar/Cargo.toml
scripts/ci.sh      # everything CI runs
node scripts/deploy.ts   # build, deploy to testnet, set limits, read them back
node --env-file=.env apps/worker/trustlines.ts testnet   # what the deposit account still needs for QR tips
```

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

Install the App on a repository, open a Tab, and comment `/tip @name 1 XLM` on a pull request.
