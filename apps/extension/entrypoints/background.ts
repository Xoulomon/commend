import condensed from '@fontsource-variable/sofia-sans-extra-condensed/files/sofia-sans-extra-condensed-latin-wght-normal.woff2?inline';
import text from '@fontsource-variable/sofia-sans/files/sofia-sans-latin-wght-normal.woff2?inline';
import { CONNECT_PATH, type Connection } from '@commend/core/extension';
import { browser, type Browser } from 'wxt/browser';
import { defineBackground } from 'wxt/utils/define-background';
import { APP, noAnswer, Problem, type Ask, type Reply } from '../lib/messages.ts';

type Sender = Browser.runtime.MessageSender;

/** In memory only, and hidden from every content script. Closing the browser forgets it. */
const store = browser.storage.session;
const read = async () =>
  (await store.get<{ connection?: Connection }>('connection')).connection ?? null;

export default defineBackground(() => {
  browser.runtime.onMessage.addListener((question: Ask, sender, respond) => {
    if (!isAllowed(question, sender)) return false;
    answer(question).then(
      (data) => respond({ ok: true, data } satisfies Reply),
      (error: unknown) => {
        const { code, message } = error instanceof Problem ? error : noAnswer(question.type);
        respond({ ok: false, code, message } satisfies Reply);
      },
    );
    // Keeps the channel open for the answer.
    return true;
  });
});

/** Each question is taken only from where it belongs: a token from Commend's connect page, the rest
 * from a GitHub page or our own popup. */
function isAllowed(question: Ask, { id, url, frameId, tab }: Sender): boolean {
  if (id !== browser.runtime.id || !url) return false;
  if (url.startsWith(browser.runtime.getURL('/'))) return question.type !== 'connect';
  if (!tab || frameId !== 0) return false;
  const { origin, pathname } = new URL(url);
  if (question.type === 'connect') return origin === APP && pathname === CONNECT_PATH;
  return origin === 'https://github.com' && question.type !== 'disconnect';
}

async function answer(question: Ask): Promise<unknown> {
  switch (question.type) {
    case 'account': {
      const connection = await read();
      return connection && { login: connection.login, avatarUrl: connection.avatarUrl };
    }
    case 'thread': {
      const { repo, number, receiver } = question;
      const query = new URLSearchParams({
        ...{ repo, number: String(number) },
        ...(receiver && { receiver }),
      });
      return call('GET', `/api/extension/thread?${query}`);
    }
    case 'post':
      return call('POST', '/api/extension/tips', question.tip);
    case 'fonts':
      return { text: base64(text), condensed: base64(condensed) };
    case 'connect':
      await store.set({ connection: question.connection });
      return null;
    case 'disconnect': {
      // Forgotten here even if Commend can't be told. Then nobody holds the token until it expires.
      await call('DELETE', '/api/extension/token').catch(() => null);
      await store.remove('connection');
      return null;
    }
  }
}
const base64 = (dataUrl: string) => dataUrl.slice(dataUrl.indexOf(',') + 1);

async function call(method: string, path: string, body?: object): Promise<unknown> {
  const connection = await read();
  if (!connection) {
    throw new Problem('NotConnected', 'Connect the extension to your Commend account first.');
  }
  const response = await fetch(`${APP}${path}`, {
    ...{ method, credentials: 'omit', cache: 'no-store' },
    headers: {
      authorization: `Bearer ${connection.token}`,
      ...(body && { 'content-type': 'application/json' }),
    },
    ...(body && { body: JSON.stringify(body) }),
  });
  if (response.status === 204) return null;
  // Anything but our own JSON came from something in between, and counts as no answer.
  const data = (await response.json()) as { code?: string; message?: string };
  if (response.ok) return data;
  if (!data.code || !data.message) throw new Error(`Commend answered ${response.status}`);
  throw new Problem(data.code, data.message);
}
