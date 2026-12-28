import type { Connection, ExtensionMessage, PageMessage } from '@commend/core/extension';
import { defineContentScript } from 'wxt/utils/define-content-script';
import { ask } from '../lib/messages.ts';

const app = new URL(__APP_ORIGIN__);

/** Runs only on Commend's connect page, and passes the token from there to the background worker. */
export default defineContentScript({
  // Match patterns take no port in Firefox. The origin is checked below, and again by the worker.
  matches: [`${app.protocol}//${app.hostname}/extension/connect`],
  main() {
    if (location.origin !== app.origin) return;
    const say = (type: ExtensionMessage['type']) =>
      window.postMessage({ to: 'commend-page', type } satisfies ExtensionMessage, app.origin);

    window.addEventListener('message', (event: MessageEvent<unknown>) => {
      if (event.source !== window || event.origin !== app.origin) return;
      const message = event.data as PageMessage | null;
      if (message?.to !== 'commend-extension') return;
      if (message.type === 'hello') say('ready');
      if (message.type === 'connect' && isConnection(message.connection)) {
        ask({ type: 'connect', connection: message.connection }).then(
          () => say('connected'),
          () => say('failed'),
        );
      }
    });
    // For a page that asked before this script was there.
    say('ready');
  },
});

const isConnection = (value: Connection) =>
  [value?.token, value?.expiresAt, value?.login].every((part) => typeof part === 'string');
