# Putting the site online

Three always-on services from one image: the website, the worker and Postgres. Written for Railway, whose Hobby plan
costs $5 a month including $5 of usage. Not run yet.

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
