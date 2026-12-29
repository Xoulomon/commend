/** One path for everything a wallet signs: check the network, prepare, sign, send, and wait for the
 * ledger. Every screen shows the same words for the same moment. */
import { ApiError, post } from './api.ts';
import {
  checkNetwork,
  Declined,
  sign,
  type Connected,
  type Target,
  type WalletOptions,
} from './wallet.svelte.ts';

export interface PreparedTx {
  envelope: string;
}

/** It was sent, and the ledger hasn't answered yet. */
export class Unconfirmed extends Error {}

export class Signing {
  /** What is going on, in words. Null when nothing is. */
  doing = $state<string | null>(null);
  problem = $state<string | null>(null);
  /** For things that ended without harm, such as pressing Cancel. */
  notice = $state<string | null>(null);

  get isBusy() {
    return this.doing !== null;
  }

  /** Runs several steps under one busy state, and catches whatever ends them. */
  async run<T>(work: () => Promise<T>): Promise<T | null> {
    this.problem = this.notice = null;
    this.doing = 'Getting it ready';
    try {
      return await work();
    } catch (error) {
      if (error instanceof Declined) this.notice = error.message;
      else this.problem = error instanceof Error ? error.message : 'Something went wrong.';
      return null;
    } finally {
      this.doing = null;
    }
  }

  /** The hash, once the ledger has it. */
  async send<P extends PreparedTx>(
    options: WalletOptions,
    connected: Connected,
    target: Target,
    prepare: () => Promise<P>,
  ): Promise<{ txHash: string; prepared: P }> {
    const isKnown = await checkNetwork(options, connected, target);
    const prepared = await prepare();
    const label = target.name === 'mainnet' ? 'Mainnet' : 'Testnet';
    this.doing = isKnown
      ? 'Waiting for your wallet'
      : `Waiting for your wallet. Check that it says ${label} before you sign`;
    const envelope = await sign(options, connected, target, prepared.envelope);
    this.doing = 'Signed. Waiting for the ledger to confirm it';
    const { status, txHash } = await post<{ status: string; txHash: string }>(
      `/api/${target.name}/transactions`,
      { envelope },
    ).catch((error: unknown) => {
      if (error instanceof ApiError && !['Offline', 'Unknown'].includes(error.code)) throw error;
      throw new Error(
        "We lost the connection, so we don't know if it went through. Look at your wallet's history before you try again.",
      );
    });
    if (status === 'failed') {
      throw new Error('The ledger turned it down, so nothing changed. Please try again.');
    }
    if (status !== 'succeeded') {
      throw new Unconfirmed(
        "Stellar hasn't confirmed it yet. We keep checking, and it can't happen twice. Reload this page in a minute.",
      );
    }
    return { txHash, prepared };
  }
}
