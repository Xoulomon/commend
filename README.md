# Commend

Tip the people behind a pull request, on Stellar.

A maintainer comments `/tip @alice 5 USDC` on GitHub. Commend checks that Alice contributed to that
thread, then pays her on Stellar from the maintainer's own wallet, inside limits a contract enforces.

**Status:** the contract works on testnet, with transactions listed in [docs/PROOF.md](docs/PROOF.md). The bot and website don't exist yet. [PRD.md](PRD.md) is the full plan,
[requirements.json](requirements.json) shows what is proven.

## How to run

You need Docker. No accounts, keys or `.env` file.

```sh
docker compose up --build
```

Then open <http://localhost:3000>. <http://localhost:3000/healthz> shows the state of the database, the
worker and each network.

## Development

You need Node 22.18 or later, pnpm, Docker, Rust with the `wasm32v1-none` target,
and [Stellar CLI](https://github.com/stellar/stellar-cli/releases) 30.

```sh
pnpm install
pnpm check         # format, lint, types
pnpm test          # starts its own throwaway Postgres in Docker
cargo test --manifest-path contracts/tipjar/Cargo.toml
scripts/ci.sh      # everything CI runs
node scripts/deploy.ts   # build, deploy to testnet, set limits, read them back
```

To run the parts by hand, copy `.env.example` to `.env`, then:

```sh
docker compose up -d postgres
pnpm db:migrate
pnpm dev:web       # and, in another terminal: pnpm dev:worker
```
