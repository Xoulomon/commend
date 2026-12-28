/** What the panel, the popup and the connect page ask of the background worker, which alone holds the
 * token and talks to Commend. */
import type { Connection, ThreadView, TipPost } from '@commend/core/extension';
import { browser } from 'wxt/browser';

export const APP = __APP_ORIGIN__;

export type Account = Pick<Connection, 'login' | 'avatarUrl'>;
export interface Fonts {
  text: string;
  condensed: string;
}
export type Ask =
  | { type: 'account' }
  | { type: 'thread'; repo: string; number: number; receiver: string | null }
  | { type: 'post'; tip: TipPost }
  | { type: 'fonts' }
  | { type: 'connect'; connection: Connection }
  | { type: 'disconnect' };
interface Answers {
  account: Account | null;
  thread: ThreadView;
  post: { url: string };
  fonts: Fonts;
  connect: null;
  disconnect: null;
}
export type Reply = { ok: true; data: unknown } | { ok: false; code: string; message: string };

/** Something that couldn't be done, in words meant for the reader. */
export class Problem extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

export async function ask<A extends Ask>(question: A): Promise<Answers[A['type']]> {
  let reply: Reply | undefined;
  try {
    reply = await browser.runtime.sendMessage(question);
  } catch {
    // The worker was stopped, or the extension was updated or removed under this page.
  }
  if (!reply) throw noAnswer(question.type);
  if (!reply.ok) throw new Problem(reply.code, reply.message);
  return reply.data as Answers[A['type']];
}

/** After Send, silence doesn't mean that nothing happened. */
export const noAnswer = (type: Ask['type']) =>
  type === 'post'
    ? new Problem(
        'Unsure',
        "We lost the connection, so we don't know if it was posted. Checking again won't post it twice.",
      )
    : new Problem('Offline', "Couldn't reach Commend. Nothing was posted.");
