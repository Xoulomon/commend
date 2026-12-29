# Putting the site online

Three always-on services from one image: the website, the worker and Postgres. Written for Railway, whose Hobby plan
costs $5 a month including $5 of usage. Not run yet. Start with testnet only; mainnet comes last.

```sh
railway login
railway init --name commend
railway add --database postgres
railway add --service web
railway add --service worker
railway domain --service web          # prints the address: use it as APP_URL below

# The website brings the database up to date before it starts.
railway environment edit \
  --service-config web deploy.startCommand '/bin/sh -c "node packages/core/migrate.ts && exec node apps/web/build"' \
  --service-config worker deploy.startCommand 'node apps/worker/main.ts'
```

`ADDRESS_HEADER` names the header in which Railway puts the visitor's address. Without it all guests would look like one
and share a single limit of 10 tips an hour.

QR tips need an account of their own to receive payments. Without one the site refuses them. Make it once, put its secret in
`.env` as `TESTNET_DEPOSIT_SECRET`, and let it hold USDC and EURC:

```sh
stellar --config-dir "$PWD/.stellar-keys" keys generate commend-deposit --network testnet --fund
stellar --config-dir "$PWD/.stellar-keys" keys secret commend-deposit   # shows the secret: copy it into .env
node --env-file=.env apps/worker/trustlines.ts testnet --send   # lets it hold the stablecoins
```

Both services get the same variables. Secrets go in through standard input, so none shows up in a process list:

```sh
APP_URL=https://…
for service in web worker; do
  railway variable set --skip-deploys --service $service \
    APP_URL=$APP_URL ORIGIN=$APP_URL ADDRESS_HEADER=x-real-ip 'DATABASE_URL=${{Postgres.DATABASE_URL}}'
  for name in SESSION_SECRET TOKEN_ENCRYPTION_KEY GITHUB_APP_ID GITHUB_APP_SLUG GITHUB_PRIVATE_KEY \
    GITHUB_WEBHOOK_SECRET GITHUB_CLIENT_ID GITHUB_CLIENT_SECRET TESTNET_CONTRACT_ID TESTNET_OPERATOR_SECRET \
    TESTNET_DEPOSIT_SECRET; do
    node --env-file=.env -e 'process.stdout.write(process.env[process.argv[1]])' $name |
      railway variable set --skip-deploys --service $service $name --stdin
  done
done
railway up --service web --detach
railway up --service worker --detach
curl $APP_URL/healthz
```

Then in the GitHub App's settings change the webhook to `APP_URL/webhooks/github` and the callback to
`APP_URL/auth/github/callback`. Only one site can receive the webhooks, so stop the local copy first: two workers must
not share an operator account.

## The browser extension

Each build talks to one site, so the site comes first. Then, with that address:

```sh
EXTENSION_APP_URL=$APP_URL TEST_PULL_URL=https://github.com/OWNER/REPO/pull/N scripts/release-extension.sh
```

It leaves a zip for Chrome, one for Firefox, `SHA256SUMS` and `notes.md` in `apps/extension/.output`. Pushing the tag
`extension-v1.0.0` does the same on GitHub and publishes the release, once the repository variables `EXTENSION_APP_URL` and
`TEST_PULL_URL` are set. Update the site before the extension: an older build can't post tips to a newer site.

## Mainnet

Real money, and the contract is unaudited. Do this only after the site has worked on testnet.

1. Make an admin key on another device, and keep it there. Send it about 3 XLM. Back up `.stellar-keys`: it holds the
   only copy of the other two keys.
2. Send about 50 XLM to `commend-mainnet-operator` and 3 to `commend-mainnet-deposit`. Their addresses:
   `stellar --config-dir "$PWD/.stellar-keys" keys address NAME`.
3. Deploy, let the admin run the commands that it prints, then compare every setting:

   ```sh
   node scripts/deploy.ts --mainnet --admin G…              # shows the cost and sends nothing
   node scripts/deploy.ts --mainnet --admin G… --send
   node scripts/deploy.ts --mainnet --admin G… --check C…
   ```

4. Fill in the five `MAINNET_` variables in `.env`. The site shows mainnet only when all five are set, and refuses a key or
   contract that testnet uses too. Use an RPC provider with an agreement for `MAINNET_RPC_URL`;
   `https://horizon.stellar.org` serves for `MAINNET_HORIZON_URL`.
5. `node --env-file=.env apps/worker/trustlines.ts mainnet --send`, so that QR tips can arrive in USDC and EURC.
6. Set the same five variables on both services, as above, and deploy again. `/healthz` must say that mainnet is ok.
7. In Settings, switch one repository of your own to mainnet. Open a Tab with a small budget, and tip 1 XLM.

To stop everything, the admin calls `set_paused`. Then change "What isn't finished" in the README, `docs/SUBMISSION.md` and
`docs/SECURITY.md` together.
