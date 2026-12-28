/** The visitor's wallet. Its code is loaded only when they connect or sign. */
import { call, post } from './api.ts';

/** What we use of a Stellar Wallets Kit module. */
interface WalletModule {
  isAvailable(): Promise<boolean>;
  getAddress(params: { skipRequestAccess?: boolean }): Promise<{ address: string }>;
  signTransaction(
    xdr: string,
    options: { networkPassphrase: string; address: string },
  ): Promise<{ signedTxXdr: string }>;
  signAuthEntry(
    message: string,
    options: { networkPassphrase: string; address: string },
  ): Promise<{ signedAuthEntry: string }>;
  getNetwork(): Promise<{ networkPassphrase: string }>;
}

interface Listed {
  id: string;
  name: string;
  site: string | null;
  load: () => Promise<WalletModule>;
}

const KIT: Listed[] = [
  {
    ...{ id: 'varial', name: 'Varial (formerly Freighter)', site: 'https://varialwallet.com' },
    load: async () =>
      new (await import('@creit.tech/stellar-wallets-kit/modules/varial')).VarialModule(),
  },
  {
    ...{ id: 'xbull', name: 'xBull', site: 'https://xbull.app' },
    load: async () =>
      new (await import('@creit.tech/stellar-wallets-kit/modules/xbull')).xBullModule(),
  },
  {
    ...{ id: 'albedo', name: 'Albedo', site: 'https://albedo.link' },
    load: async () =>
      new (await import('@creit.tech/stellar-wallets-kit/modules/albedo')).AlbedoModule(),
  },
  {
    ...{ id: 'lobstr', name: 'LOBSTR', site: 'https://lobstr.co' },
    load: async () =>
      new (await import('@creit.tech/stellar-wallets-kit/modules/lobstr')).LobstrModule(),
  },
  {
    ...{ id: 'hana', name: 'Hana', site: 'https://hanawallet.io' },
    load: async () =>
      new (await import('@creit.tech/stellar-wallets-kit/modules/hana')).HanaModule(),
  },
];

/** The demo keeps a throwaway testnet wallet for each sample person. */
const sampleWallet = (login: string): Listed => ({
  ...{ id: 'sample', name: `${login}'s sample wallet`, site: null },
  load: async () => ({
    isAvailable: async () => true,
    getAddress: () => call<{ address: string }>('GET', '/demo/sign'),
    signTransaction: (envelope) => post('/demo/sign', { envelope }),
    signAuthEntry: () => Promise.reject({ code: -3 }),
    getNetwork: () => Promise.reject({ code: -3 }),
  }),
});

function walletConnect(projectId: string): Listed {
  return {
    ...{ id: 'wallet_connect', name: 'Phone wallet (WalletConnect)', site: null },
    load: async () => {
      const { WalletConnectModule } =
        await import('@creit.tech/stellar-wallets-kit/modules/wallet-connect');
      const { origin } = location;
      const metadata = {
        ...{ name: 'Commend', description: 'Tip open-source contributors', url: origin },
        icons: [`${origin}/icon.svg`],
      };
      return new WalletConnectModule({ projectId, metadata });
    },
  };
}

export interface WalletOptions {
  /** Login of a sample person in the demo. */
  sample: string | null;
  walletConnectId: string | null;
}

const listWallets = ({ sample, walletConnectId }: WalletOptions): Listed[] => [
  ...(sample ? [sampleWallet(sample)] : []),
  ...KIT,
  ...(walletConnectId ? [walletConnect(walletConnectId)] : []),
];

export interface Choice {
  id: string;
  name: string;
  site: string | null;
  isAvailable: boolean;
}

export type Connected = { id: string; name: string; address: string };

const within = <T>(ms: number, work: Promise<T>, otherwise: T) =>
  Promise.race([work, new Promise<T>((resolve) => setTimeout(() => resolve(otherwise), ms))]);

/** Each wallet module is made once, because WalletConnect keeps its session inside. */
// eslint-disable-next-line svelte/prefer-svelte-reactivity -- a cache, never shown
const loaded = new Map<string, Promise<WalletModule>>();
function load(listed: Listed): Promise<WalletModule> {
  const key = listed.id + listed.name;
  let module = loaded.get(key);
  if (!module) loaded.set(key, (module = listed.load()));
  return module;
}

export async function findWallets(options: WalletOptions): Promise<Choice[]> {
  return Promise.all(
    listWallets(options).map(async (listed) => {
      const { id, name, site } = listed;
      const check = load(listed).then((module) => module.isAvailable());
      const isAvailable = await within(
        2500,
        check.catch(() => false),
        false,
      );
      return { id, name, site, isAvailable };
    }),
  );
}

const find = (options: WalletOptions, id: string) => {
  const listed = listWallets(options).find((each) => each.id === id);
  if (!listed) throw new Error("That wallet isn't available here.");
  return listed;
};

export async function connect(options: WalletOptions, id: string): Promise<Connected> {
  const listed = find(options, id);
  const { address } = await (await load(listed)).getAddress({});
  return { id, name: listed.name, address };
}

const KEY = 'commend:wallet';

/** Shared by every page. Only the address is remembered; permission stays with the wallet. */
class WalletState {
  current = $state<Connected | null>(null);

  restore(options: WalletOptions) {
    const saved = localStorage.getItem(KEY);
    const known = saved ? (JSON.parse(saved) as Connected) : null;
    // A sample wallet belongs to one sample person.
    const isListed = listWallets(options).some(
      ({ id, name }) => id === known?.id && name === known.name,
    );
    this.current = isListed ? known : null;
  }
  use(wallet: Connected) {
    this.current = wallet;
    localStorage.setItem(KEY, JSON.stringify(wallet));
  }
  forget() {
    this.current = null;
    localStorage.removeItem(KEY);
  }
}
export const wallet = new WalletState();

export class WrongNetwork extends Error {}
/** They pressed Cancel. That is an answer, not an error. */
export class Declined extends Error {}

function explainWallet(error: unknown): Error {
  const { code, message } = (error ?? {}) as { code?: number; message?: string };
  if (code === -4 || /reject|cancel|declin|denied|closed/i.test(message ?? '')) {
    return new Declined('Nothing changed. You cancelled in your wallet.');
  }
  return new Error(
    `Your wallet couldn't sign this. Nothing changed. It said: ${message ?? 'no reason'}`,
  );
}

export interface Target {
  name: string;
  passphrase: string;
}

/** Before every signature. Most wallets can't say which network they are on, and for those the
 * answer is false: the page then asks the person to look. */
export async function checkNetwork(
  options: WalletOptions,
  connected: Connected,
  target: Target,
): Promise<boolean> {
  if (connected.id === 'sample') return true;
  const module = await load(find(options, connected.id));
  let passphrase: string;
  try {
    ({ networkPassphrase: passphrase } = await module.getNetwork());
  } catch {
    return false;
  }
  if (passphrase === target.passphrase) return true;
  const label = target.name === 'mainnet' ? 'Mainnet' : 'Testnet';
  throw new WrongNetwork(
    `Your wallet is on another network. Switch it to ${label}, then try again. Nothing was signed.`,
  );
}

export async function sign(
  options: WalletOptions,
  { id, address }: Connected,
  target: Target,
  envelope: string,
): Promise<string> {
  const module = await load(find(options, id));
  try {
    const signing = { networkPassphrase: target.passphrase, address };
    return (await module.signTransaction(envelope, signing)).signedTxXdr;
  } catch (error) {
    throw explainWallet(error);
  }
}

export async function signMessage(
  options: WalletOptions,
  { id, address }: Connected,
  target: Target,
  message: string,
): Promise<string> {
  const module = await load(find(options, id));
  try {
    const signing = { networkPassphrase: target.passphrase, address };
    return (await module.signAuthEntry(message, signing)).signedAuthEntry;
  } catch (error) {
    if ((error as { code?: number }).code === -3) {
      throw new Error("That wallet can't sign a switch like this. Use the 48-hour way instead.", {
        cause: error,
      });
    }
    throw explainWallet(error);
  }
}
