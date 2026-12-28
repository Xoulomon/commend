/**
 * Lets the deposit account receive every currency on a network, which QR tips need. Each trustline
 * locks 0.5 XLM of the account's own balance.
 *
 *   node --env-file=.env apps/worker/trustlines.ts testnet          shows what is missing
 *   node --env-file=.env apps/worker/trustlines.ts testnet --send   adds it
 */
import { Keypair, TransactionBuilder } from '@stellar/stellar-sdk';
import { openChains } from '@commend/core/chain';
import { explorerUrl, loadNetworks } from '@commend/core/networks';

const [name, send] = process.argv.slice(2);
const chain = openChains(loadNetworks(process.env), process.env).find(
  ({ network }) => network.name === name,
);
if (!chain?.depositAddress) throw new Error(`No contract, operator or deposit account for ${name}`);
const { network, depositAddress } = chain;
const key = Keypair.fromSecret(process.env[`${network.name.toUpperCase()}_DEPOSIT_SECRET`]!);

const holdings = await chain.getHoldings(depositAddress);
if (!holdings) throw new Error(`${depositAddress} has no account yet. Send it some XLM first`);
for (const currency of network.currencies) {
  if (holdings.get(currency.code)) {
    console.log(`${currency.code}: ready`);
  } else if (send !== '--send') {
    console.log(`${currency.code}: missing`);
  } else {
    const { envelope, txHash } = await chain.prepareTrustline(depositAddress, currency);
    const transaction = TransactionBuilder.fromXdr(envelope, network.passphrase);
    transaction.sign(key);
    const { status, reason } = await chain.send(transaction.toXdr());
    if (status === 'ERROR') throw new Error(`${currency.code}: ${reason}`);
    let result = await chain.getTransaction(txHash);
    for (let look = 0; result.status === 'NOT_FOUND' && look < 60; look++) {
      await chain.pause();
      result = await chain.getTransaction(txHash);
    }
    console.log(`${currency.code}: ${result.status} ${explorerUrl(network.name, 'tx', txHash)}`);
  }
}
