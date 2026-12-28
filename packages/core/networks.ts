/**
 * The only place for passphrases, URLs, issuers, contract IDs and explorer links.
 * Issuers were checked against Circle's and Stellar's own pages (PRD section 17) on 28 December 2026.
 */
import { Asset, StrKey } from '@stellar/stellar-sdk';

export const NETWORK_NAMES = ['testnet', 'mainnet'] as const;
export type NetworkName = (typeof NETWORK_NAMES)[number];

export interface Currency {
  code: string;
  /** Null for XLM, which has no issuer. */
  issuer: string | null;
  /** The Stellar Asset Contract. A test derives it again from code and issuer. */
  token: string;
  /** What its value follows, for display. The dollar needs no oracle. */
  price: 'xlm' | 'eur' | 'usd';
}

export interface Network {
  name: NetworkName;
  passphrase: string;
  rpcUrl: string;
  horizonUrl: string;
  /** The tipjar contract. Null until one is deployed. */
  contractId: string | null;
  currencies: Currency[];
  /** SEP-40 price contracts, all answering in US dollars. */
  oracles: { xlm: string; eur: string };
}

/** Mainnet is null, and its switch disabled, until every MAINNET_ variable is set. */
export type Networks = { testnet: Network; mainnet: Network | null };

export type Env = Record<string, string | undefined>;

const TESTNET = {
  name: 'testnet',
  passphrase: 'Test SDF Network ; September 2015',
  rpcUrl: 'https://soroban-testnet.stellar.org',
  horizonUrl: 'https://horizon-testnet.stellar.org',
  currencies: [
    {
      code: 'XLM',
      issuer: null,
      token: 'CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC',
      price: 'xlm',
    },
    {
      code: 'USDC',
      issuer: 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5',
      token: 'CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA',
      price: 'usd',
    },
    {
      code: 'EURC',
      issuer: 'GB3Q6QDZYTHWT7E5PVS3W7FUT5GVAFC5KSZFFLPU25GO7VTC3NM2ZTVO',
      token: 'CCUUDM434BMZMYWYDITHFXHDMIVTGGD6T2I5UKNX5BSLXLW7HVR4MCGZ',
      price: 'eur',
    },
  ],
  oracles: {
    xlm: 'CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63',
    eur: 'CCSSOHTBL3LEWUCBBEB5NJFC2OKFRC74OWEIJIZLRJBGAAU4VMU5NV4W',
  },
} satisfies Omit<Network, 'contractId'>;

const MAINNET = {
  name: 'mainnet',
  passphrase: 'Public Global Stellar Network ; September 2015',
  currencies: [
    {
      code: 'XLM',
      issuer: null,
      token: 'CAS3J7GYLGXMF6TDJBBYYSE3HQ6BBSMLNUQ34T6TZMYMW2EVH34XOWMA',
      price: 'xlm',
    },
    {
      code: 'USDC',
      issuer: 'GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN',
      token: 'CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75',
      price: 'usd',
    },
    {
      code: 'EURC',
      issuer: 'GDHU6WRG4IEQXM5NZ4BMPKOXHW76MZM4Y2IEMFDVXBSDP6SJY4ITNPP2',
      token: 'CDTKPWPLOURQA2SGTKTUQOWRCBZEORB4BWBOMJ3D3ZTQQSGE5F6JBQLV',
      price: 'eur',
    },
    {
      code: 'USDT0',
      issuer: 'GATISXX6BZ6NC7IKQBY37CJD4SOZL3CYZJWXEDG6JVIY4WBS6KXJHN6Q',
      token: 'CBSJZEIO5C7KC2SF3MKSNXXJSW5G3VTNBX4ATMKUI3B2MR4JKM4R26YF',
      price: 'usd',
    },
  ],
  oracles: {
    xlm: 'CAFJZQWSED6YAWZU3GWRTOCNPPCGBN32L7QV43XX5LZLFTK6JLN34DLN',
    eur: 'CBKGPWGKSKZF52CFHMTRR23TBWTPMRDIYZ4O2P5VS65BMHYH4DXMCJZC',
  },
} satisfies Omit<Network, 'contractId' | 'rpcUrl' | 'horizonUrl'>;

const MAINNET_VARIABLES = [
  'MAINNET_RPC_URL',
  'MAINNET_HORIZON_URL',
  'MAINNET_CONTRACT_ID',
  'MAINNET_OPERATOR_SECRET',
  'MAINNET_DEPOSIT_SECRET',
] as const;

export function loadNetworks(env: Env): Networks {
  const testnet: Network = {
    ...TESTNET,
    rpcUrl: env.TESTNET_RPC_URL || TESTNET.rpcUrl,
    horizonUrl: env.TESTNET_HORIZON_URL || TESTNET.horizonUrl,
    contractId: contractId(env, 'TESTNET_CONTRACT_ID'),
    currencies: [...TESTNET.currencies, ...demoCurrency(env)],
  };
  if (!MAINNET_VARIABLES.every((name) => env[name])) return { testnet, mainnet: null };
  return {
    testnet,
    mainnet: {
      ...MAINNET,
      rpcUrl: env.MAINNET_RPC_URL!,
      horizonUrl: env.MAINNET_HORIZON_URL!,
      contractId: contractId(env, 'MAINNET_CONTRACT_ID'),
    },
  };
}

/** Demo mode issues its own test dollar, so that nobody needs a faucet for one. */
function demoCurrency(env: Env): Currency[] {
  const issuer = env.DEMO_TUSD_ISSUER;
  if (!issuer) return [];
  const token = new Asset('TUSD', issuer).contractId(TESTNET.passphrase);
  return [{ code: 'TUSD', issuer, token, price: 'usd' }];
}

function contractId(env: Env, variable: string): string | null {
  const id = env[variable];
  if (!id) return null;
  if (!StrKey.isValidContract(id)) throw new Error(`${variable} is not a contract ID`);
  return id;
}

export function explorerUrl(
  network: NetworkName,
  kind: 'tx' | 'contract' | 'account',
  id: string,
): string {
  const path = network === 'mainnet' ? 'public' : 'testnet';
  return `https://stellar.expert/explorer/${path}/${kind}/${id}`;
}
