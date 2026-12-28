import { mount, unmount } from 'svelte';
import { browser } from 'wxt/browser';
import { createShadowRootUi } from 'wxt/utils/content-script-ui/shadow-root';
import { defineContentScript } from 'wxt/utils/define-content-script';
import { findAuthor, findViewer, placeButtons, readThread } from '../lib/github.ts';
import { ask } from '../lib/messages.ts';
import { css } from '../ui/css.ts';
import Panel from '../ui/Panel.svelte';

export default defineContentScript({
  matches: ['https://github.com/*'],
  // Nothing of ours is reachable from the page, not even a stylesheet.
  cssInjectionMode: 'manual',
  main(ctx) {
    let close = () => {};
    let address = location.pathname;

    async function openPanel(receiver: string, button: HTMLElement) {
      const thread = readThread(location.href);
      if (!thread) return;
      close();
      const ui = await createShadowRootUi(ctx, {
        ...{ name: 'commend-tip', mode: 'closed', position: 'inline', anchor: 'body' },
        // Otherwise GitHub would take the typing for its keyboard shortcuts.
        isolateEvents: true,
        css,
        onMount: (target) =>
          mount(Panel, { target, props: { ...thread, receiver, onclose: () => close() } }),
        onRemove: (panel) => void (panel && unmount(panel)),
      });
      close = () => {
        close = () => {};
        ui.remove();
        if (button.isConnected) button.focus();
      };
      ui.mount();
      void loadFonts();
    }

    function scan() {
      // The panel belongs to the thread it was opened on.
      const thread = readThread(location.href);
      if (location.pathname !== address) {
        address = location.pathname;
        close();
      }
      placeButtons(document, thread, (login, button) => void openPanel(login, button));
    }

    let isDue = false;
    const observer = new MutationObserver(() => {
      if (isDue) return;
      isDue = true;
      ctx.requestAnimationFrame(() => {
        isDue = false;
        scan();
      });
    });
    // Not the body, because GitHub replaces the body itself when it moves to another page.
    observer.observe(document.documentElement, { childList: true, subtree: true });
    ctx.onInvalidated(() => {
      observer.disconnect();
      // The next version of the extension adds its own.
      placeButtons(document, null, () => {});
    });
    ctx.addEventListener(window, 'wxt:locationchange', scan);
    scan();

    // The popup suggests the author.
    browser.runtime.onMessage.addListener((message, { id }, respond) => {
      if (id !== browser.runtime.id || message !== 'author') return;
      const thread = readThread(location.href);
      const author = thread && findAuthor(document, thread);
      respond(author?.toLowerCase() === findViewer(document)?.toLowerCase() ? null : author);
    });
  },
});

let hasFonts = false;
/** GitHub's page allows no fonts by address, so they are handed over as bytes. Without them the panel
 * still works in a plainer face. */
async function loadFonts() {
  if (hasFonts) return;
  try {
    const { text, condensed } = await ask({ type: 'fonts' });
    for (const [name, data] of [
      ['Sofia Sans Variable', text],
      ['Sofia Sans Extra Condensed Variable', condensed],
    ] as const) {
      const face = new FontFace(name, Uint8Array.from(atob(data), (c) => c.charCodeAt(0)).buffer, {
        weight: '1 1000',
      });
      document.fonts.add(await face.load());
    }
    hasFonts = true;
  } catch (error) {
    console.warn("Commend couldn't load its fonts:", error);
  }
}
