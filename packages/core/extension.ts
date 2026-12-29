/** What the browser extension and the server say to each other. Browser code imports this, so it holds
 * nothing but types, addresses and small checks. */
import type { NetworkName } from './networks.ts';
import type { TipState } from './states.ts';

export const EXTENSION_VERSION = '1.0.0';
export const CONNECT_PATH = '/extension/connect';

/** What would happen to a tip in one currency, read from the contract. Amounts are decimal strings. */
export interface CurrencyView {
  code: string;
  minimum: string;
  /** `closed`: they had one, so a tip is refused. `none`: a tip waits 24 hours for the first one. */
  tab: 'open' | 'none' | 'closed';
  /** The most that can still be sent now. Null without an open Tab. */
  left: string | null;
  /** The daily cap decides `left`, not the budget. */
  isDaily: boolean;
  perTip: string | null;
  /** Null until someone is chosen. */
  arrival: 'now' | 'no_wallet' | 'not_accepted' | 'changing_wallet' | null;
}

export interface ThreadView {
  network: NetworkName;
  /** As GitHub writes it: "owner/repo". */
  repo: string;
  number: number;
  receiver: { login: string; avatarUrl: string } | null;
  /** The repository's default first, then others with an open Tab. */
  currencies: CurrencyView[];
  /** The latest on this thread. */
  tips: { id: string; amount: string; currency: string; to: string; state: TipState }[];
}

export interface TipPost {
  /** Made once for each tip, so that sending it again posts nothing new. */
  requestId: string;
  /** What the panel showed. If the repository has switched since, nothing is posted. */
  network: NetworkName;
  repo: string;
  number: number;
  receiver: string;
  amount: string;
  currency: string;
  note: string;
}

export interface Connection {
  token: string;
  expiresAt: string;
  login: string;
  avatarUrl: string | null;
}

/** On the connect page, between Commend's page and the extension's script there. */
export type PageMessage =
  | { to: 'commend-extension'; type: 'hello' }
  | { to: 'commend-extension'; type: 'connect'; connection: Connection };
export type ExtensionMessage = { to: 'commend-page'; type: 'ready' | 'connected' | 'failed' };
