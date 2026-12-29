/** A test signer. It answers the messages that the Varial (formerly Freighter) extension answers, so
 * the site runs exactly the code it runs with the real one. */
import { readDemo } from '@commend/core/demo';
import { loadNetworks } from '@commend/core/networks';
import { hash, Keypair, TransactionBuilder } from '@stellar/stellar-sdk';
import { expect, type Locator, type Page } from '@playwright/test';

const { passphrase } = loadNetworks({}).testnet;
export const sampleKey = (login: string) =>
  Keypair.fromSecret(readDemo(process.env)!.accounts[login]!);

export interface TestWallet {
  key: Keypair;
  /** What it says when asked which network it is on. */
  passphrase: string;
  declines: boolean;
  /** Set to hold the next signature until `release` is called. */
  holds: boolean;
  release: () => void;
  signatures: number;
}

type Request = { type: string; transactionXdr?: string; entryXdr?: string };

export async function installWallet(page: Page, key: Keypair): Promise<TestWallet> {
  const wallet: TestWallet = {
    ...{ key, passphrase, declines: false, holds: false, release: () => {}, signatures: 0 },
  };
  const approve = async () => {
    if (wallet.holds) await new Promise<void>((resolve) => (wallet.release = resolve));
    wallet.signatures++;
    return wallet.declines
      ? { apiError: { code: -4, message: 'The user rejected this request.' } }
      : null;
  };
  await page.exposeFunction('testWallet', async (request: Request) => {
    const address = wallet.key.publicKey();
    switch (request.type) {
      case 'REQUEST_CONNECTION_STATUS':
        return { isConnected: true };
      case 'REQUEST_ALLOWED_STATUS':
      case 'SET_ALLOWED_STATUS':
        return { isAllowed: true };
      case 'REQUEST_ACCESS':
      case 'REQUEST_PUBLIC_KEY':
        return { publicKey: address };
      case 'REQUEST_NETWORK_DETAILS': {
        const networkDetails = { network: 'TEST', networkPassphrase: wallet.passphrase };
        return { networkDetails };
      }
      case 'SUBMIT_TRANSACTION': {
        const refused = await approve();
        if (refused) return refused;
        const transaction = TransactionBuilder.fromXdr(request.transactionXdr!, wallet.passphrase);
        transaction.sign(wallet.key);
        return { signedTransaction: transaction.toXdr(), signerAddress: address };
      }
      case 'SUBMIT_AUTH_ENTRY': {
        const refused = await approve();
        if (refused) return refused;
        const signature = wallet.key.sign(hash(Buffer.from(request.entryXdr!, 'base64')));
        const signedAuthEntry = Buffer.from(signature).toString('base64');
        return { signedAuthEntry, signerAddress: address };
      }
      default:
        return { apiError: { code: -1, message: `The test wallet can't answer ${request.type}` } };
    }
  });
  await page.addInitScript(() => {
    window.addEventListener('message', async ({ source, data }) => {
      if (source !== window || data?.source !== 'FREIGHTER_EXTERNAL_MSG_REQUEST') return;
      const { testWallet } = window as unknown as {
        testWallet: (request: unknown) => Promise<object>;
      };
      const answer = await testWallet(data);
      const envelope = { source: 'FREIGHTER_EXTERNAL_MSG_RESPONSE', messagedId: data.messageId };
      window.postMessage({ ...envelope, ...answer }, window.location.origin);
    });
  });
  return wallet;
}

/** Loads a page and waits for its code, because a click before that does nothing. */
export const visit = (page: Page, path: string) => page.goto(path, { waitUntil: 'networkidle' });

/** Follows a link that must leave this page open, and returns the new tab. */
export async function newTab(page: Page, name: string, within: Page | Locator = page) {
  const before = page.url();
  const opened = page.waitForEvent('popup');
  await within.getByRole('link', { name, exact: true }).click();
  const tab = await opened;
  await tab.waitForLoadState('networkidle');
  expect(page.url()).toBe(before);
  return tab;
}

export async function signIn(page: Page, login: string, to: string) {
  await page.goto(`/auth/demo?to=${encodeURIComponent(to)}`);
  await page.getByRole('button', { name: new RegExp(`^${login}\\b`) }).click();
  await page.waitForURL(`**${to}`, { waitUntil: 'networkidle' });
}

export async function connect(page: Page, button = 'Connect a wallet') {
  await page.getByRole('button', { name: button, exact: true }).click();
  await page.getByRole('button', { name: /^Varial/ }).click();
}
