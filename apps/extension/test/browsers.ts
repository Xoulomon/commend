/** Drives the built extension in real Chrome and Firefox, on the saved GitHub pages and against a
 * stand-in for Commend. The panel's shadow root is closed, so it is worked like a person would: by
 * keyboard and mouse, checking what reaches the server.
 *
 *   pnpm test:browsers
 *
 * SCREENS=folder saves pictures. FIREFOX=path names the browser if it isn't where this puts it:
 *   pnpm dlx @puppeteer/browsers install firefox@stable --path ~/.cache/puppeteer */
import assert from 'node:assert/strict';
import { globSync, mkdirSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import type { CurrencyView, ThreadView, TipPost } from '@commend/core/extension';
import { launch, type Page } from 'puppeteer-core';

const here = import.meta.dirname;
const name = process.argv[2] as 'chrome' | 'firefox';
// Both can run side by side. package.json builds each for its own port.
const PORT = name === 'chrome' ? 4900 : 4901;
const APP = `http://localhost:${PORT}`;
const PULL = 'https://github.com/mina/centre-court/pull/42';
const TOKEN = 'a'.repeat(43);
const page42 = readFileSync(join(here, 'pages/pull-request.html'), 'utf8');

const XLM: CurrencyView = {
  ...{ code: 'XLM', minimum: '0.10', tab: 'open', left: '82.50', isDaily: false },
  ...{ perTip: '20', arrival: 'now' },
};
const USDC: CurrencyView = {
  ...{ code: 'USDC', minimum: '0.01', tab: 'open', left: '27.50', isDaily: true },
  ...{ perTip: '10', arrival: 'no_wallet' },
};
const thread = (currencies: CurrencyView[], change: Partial<ThreadView> = {}): ThreadView => ({
  ...{ network: 'testnet', repo: 'mina/centre-court', number: 42, currencies },
  receiver: { login: 'tunde', avatarUrl: '' },
  tips: [{ id: 'x', amount: '5', currency: 'XLM', to: 'ada', state: 'paid' }],
  ...change,
});

/** What Commend answers next, and what it was asked. */
let threadAnswer: { status: number; body: unknown } | 'hang' | 'cut';
let postAnswer: { status: number; body: unknown } | 'cut';
let posts: TipPost[] = [];
let tokens: (string | undefined)[] = [];

const server = createServer((request, response) => {
  void (async () => {
    const send = (answer: { status: number; body: unknown }) => {
      response.writeHead(answer.status, { 'content-type': 'application/json' });
      response.end(JSON.stringify(answer.body));
    };
    const { pathname } = new URL(request.url!, APP);
    if (pathname === '/extension/connect') {
      response.setHeader('content-type', 'text/html');
      return response.end(`<title>waiting</title><script>
        addEventListener('message', ({ data }) => {
          if (data.type === 'ready') postMessage({ to: 'commend-extension', type: 'connect',
            connection: { token: '${TOKEN}', expiresAt: '2027-01-04', login: 'mina', avatarUrl: null } });
          if (data.type === 'connected') document.title = 'connected';
        });
        postMessage({ to: 'commend-extension', type: 'hello' });</script>`);
    }
    if (!pathname.startsWith('/api/extension/')) return send({ status: 404, body: {} });
    tokens.push(request.headers.authorization);
    if (request.method === 'POST') {
      let body = '';
      for await (const part of request) body += part;
      posts.push(JSON.parse(body));
      await wait(300);
      return postAnswer === 'cut' ? request.socket.destroy() : send(postAnswer);
    }
    if (threadAnswer === 'hang') return;
    return threadAnswer === 'cut' ? request.socket.destroy() : send(threadAnswer);
  })();
}).listen(PORT);

const screens = process.env.SCREENS;
if (screens) mkdirSync(screens, { recursive: true });

async function run() {
  const firefox =
    process.env.FIREFOX ??
    globSync(join(homedir(), '.cache/puppeteer/firefox/*/firefox/firefox')).at(-1);
  const browser = await launch({
    ...(name === 'chrome'
      ? { channel: 'chrome', enableExtensions: true }
      : { browser: 'firefox', executablePath: firefox }),
    headless: true,
    defaultViewport: { width: 1100, height: 760 },
  });
  const check = async (what: string, work: () => Promise<void>) => {
    await work();
    console.log(`${name}: ${what}`);
  };
  try {
    const id = await browser.installExtension(join(here, `../.output/${name}-mv3`));
    const page = await browser.newPage();
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(String(error)));
    await page.setRequestInterception(true);
    page.on('request', (request) => {
      if (request.url().startsWith(APP)) return void request.continue();
      const isPage = request.url().startsWith(PULL);
      const headers = {
        // GitHub's own, or the panel could pass here and fail there.
        'content-security-policy':
          "default-src 'none'; font-src github.githubassets.com; img-src 'self' data: avatars.githubusercontent.com; script-src github.githubassets.com 'nonce-test'; style-src 'unsafe-inline' github.githubassets.com",
      };
      void request.respond({
        ...{ status: isPage ? 200 : 404, contentType: 'text/html; charset=utf-8', headers },
        body: isPage ? `<!doctype html><html><body>${page42}</body></html>` : '',
      });
    });

    const labels = () =>
      page.$$eval('[data-commend]', (all) =>
        all.map((e) => `${e.textContent} ${(e as HTMLElement).dataset.commend}`),
      );
    const expected = ['Tip author tunde', 'Tip tunde', 'Tip ada', 'Tip ada'];
    const open = async (answer: typeof threadAnswer) => {
      threadAnswer = answer;
      await page.goto(PULL);
      await page.waitForSelector('[data-commend]');
      await page.click('[data-commend="tunde"]');
      await wait(900);
    };
    const picture = async (state: string) => {
      if (screens) await page.screenshot({ path: `${screens}/extension-${name}-${state}.png` });
    };
    /** In Chrome the accessibility tree reaches into the closed root, so the words can be read. */
    const says = async (...words: string[]) => {
      if (name !== 'chrome') return;
      const text = await readAll(page);
      for (const each of words) assert.ok(text.includes(each), `"${each}" is not in: ${text}`);
    };
    const ok = (body: ThreadView) => ({ status: 200, body });
    const no = (code: string, message: string, status = 409) => ({
      ...{ status, body: { code, message } },
    });

    await check('one button each, and none for the viewer, apps or events', async () => {
      await page.goto(PULL);
      await page.waitForSelector('[data-commend]');
      assert.deepEqual(await labels(), expected);
    });
    await check('they come back once when GitHub swaps the page', async () => {
      await page.evaluate(() => {
        const next = document.createElement('body');
        next.innerHTML = document.body.innerHTML;
        document.body.replaceWith(next);
      });
      await wait(300);
      assert.deepEqual(await labels(), expected);
    });
    await check('not connected: says so, and asks Commend nothing', async () => {
      await open(ok(thread([XLM])));
      await picture('not-connected');
      await says('Connect the extension to your Commend account first.');
      assert.equal(tokens.length, 0);
    });
    await check('the page can neither see into the panel nor press it', async () => {
      const roots = await page.evaluate(
        () => [...document.querySelectorAll('*')].filter((each) => each.shadowRoot).length,
      );
      assert.equal(roots, 0);
    });
    await check('it connects from the connect page', async () => {
      await page.goto(`${APP}/extension/connect`);
      await page.waitForFunction(() => document.title === 'connected');
    });

    postAnswer = { status: 200, body: { url: `${PULL}#issuecomment-1` } };
    await check('pressing Send twice posts one comment, with the token', async () => {
      await open(ok(thread([XLM, USDC])));
      await picture('testnet');
      await says(
        'Testnet: play money',
        'Paid straight away',
        '82.50 XLM left in your Tab, 20 per tip',
      );
      const button = await sendButton(page);
      await page.mouse.click(button.x, button.y, { count: 2 });
      await wait(900);
      assert.equal(posts.length, 1);
      const { requestId, ...tip } = posts[0]!;
      assert.match(requestId, /^[\da-f-]{36}$/);
      assert.deepEqual(tip, {
        network: 'testnet',
        ...{ repo: 'mina/centre-court', number: 42, receiver: 'tunde' },
        ...{ amount: '5', currency: 'XLM', note: '' },
      });
      assert.ok(tokens.every((each) => each === `Bearer ${TOKEN}`));
      await picture('sent');
      await says("Posted. Commend will check @tunde's work, then reply in the thread.");
    });
    await check(
      'after a lost answer the same tip is asked about again, never a new one',
      async () => {
        posts = [];
        postAnswer = 'cut';
        await open(ok(thread([XLM])));
        const { x, y } = await sendButton(page);
        await page.mouse.click(x, y);
        await wait(900);
        await picture('unsure');
        await says("Checking again won't post it twice", 'Check again');
        postAnswer = { status: 200, body: { url: `${PULL}#issuecomment-2` } };
        await page.keyboard.press('Enter');
        await wait(900);
        // Chrome repeats a request by itself when a kept connection breaks, so there may be three. The
        // server knows them by their one ID and posts once (extension.test.ts).
        assert.ok(posts.length >= 2);
        for (const each of posts) assert.deepEqual(each, posts[0]);
      },
    );
    await check('Escape closes it and returns to the button', async () => {
      await open(ok(thread([XLM])));
      await page.keyboard.press('Escape');
      await wait(200);
      const at = await page.evaluate(() => (document.activeElement as HTMLElement).dataset.commend);
      assert.equal(at, 'tunde');
    });

    const mainnet = thread([USDC], { network: 'mainnet' });
    const states: [string, typeof threadAnswer, string[]][] = [
      [
        'mainnet',
        ok(mainnet),
        [
          'Mainnet: real money',
          'Send 2 USDC of real money',
          '27.50 USDC left today, 10 per tip',
          'Held until they add a wallet',
        ],
      ],
      ['loading', 'hang', ['Reading your limits']],
      [
        'no-tab',
        ok(thread([{ ...XLM, tab: 'none', left: null, perTip: null }])),
        ["Open a Tab to send this. You can post it now and we'll keep it for 24 hours."],
      ],
      [
        'tab-closed',
        ok(thread([{ ...XLM, tab: 'closed', left: null, perTip: null }])),
        ["Your XLM Tab is closed, so this can't be sent."],
      ],
      [
        'over-limit',
        ok(thread([{ ...XLM, perTip: '3' }])),
        ["That's over your limit of 3 XLM per tip.", 'Change limits'],
      ],
      [
        'over-today',
        ok(thread([{ ...XLM, left: '2.50', isDaily: true }])),
        ["That's over the 2.50 XLM you have left today."],
      ],
      [
        'app-missing',
        no('NotInstalled', "Commend isn't on this repository yet."),
        ["Commend isn't on this repository yet.", 'Add it'],
      ],
      ['offline', 'cut', ["Couldn't reach Commend. Nothing was posted.", 'Try again']],
      [
        'sign-in-expired',
        no('SignInAgain', 'Sign in to Commend again to keep tipping.', 401),
        ['Sign in to Commend again to keep tipping.', 'Sign in'],
      ],
    ];
    for (const [state, answer, words] of states) {
      await check(`state ${state}`, async () => {
        await open(answer);
        await picture(state);
        await says(...words);
      });
    }
    if (name === 'chrome') {
      /** Opens the toolbar popup as a click on the icon would. */
      const popup = async (address: string, state: string, ...words: string[]) => {
        await page.goto(address);
        await wait(300);
        const [target] = await Promise.all([
          browser.waitForTarget((each) => each.url().endsWith('/popup.html')),
          page.triggerExtensionAction(id),
        ]);
        const shown = (await target.asPage())!;
        await wait(900);
        const text = await shown.evaluate(() => document.body.innerText);
        for (const each of words) assert.ok(text.includes(each), `"${each}" is not in: ${text}`);
        if (screens) {
          // As tall as the browser lets a popup grow.
          const height = await shown.evaluate(() => Math.min(600, document.body.scrollHeight));
          const clip = { x: 0, y: 0, width: 376, height };
          await shown.screenshot({ clip, path: `${screens}/extension-popup-${state}.png` });
        }
        return shown;
      };
      await check('popup: the same form for the open thread, and its tips', async () => {
        threadAnswer = ok(thread([XLM]));
        const shown = await popup(PULL, 'testnet', '@mina', '@tunde', '82.50 XLM left', '@ada');
        await shown.close();
        threadAnswer = ok(mainnet);
        await (await popup(PULL, 'mainnet', 'Mainnet: real money')).close();
      });
      await check('popup: someone else by name, then away from a thread', async () => {
        const shown = await popup(PULL, 'mainnet');
        await shown.evaluate(() =>
          [...document.querySelectorAll('button')]
            .find((each) => each.textContent === 'Tip someone else')!
            .click(),
        );
        await wait(200);
        if (screens) {
          await (await shown.$('.ground'))!.screenshot({
            path: `${screens}/extension-popup-name.png`,
          });
        }
        await shown.close();
        await (
          await popup(`${APP}/x`, 'no-thread', 'Open a pull request or issue on GitHub')
        ).close();
      });
      await check('popup: Disconnect forgets the token and tells Commend', async () => {
        const shown = await popup(PULL, 'mainnet');
        tokens = [];
        await shown.evaluate(() =>
          [...document.querySelectorAll('button')]
            .find((each) => each.textContent === 'Disconnect')!
            .click(),
        );
        await wait(600);
        assert.deepEqual(tokens, [`Bearer ${TOKEN}`]);
        await shown.close();
        await (await popup(PULL, 'not-connected', 'Connect the extension')).close();
      });
    }
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}

/** Every name in the accessibility tree, closed shadow roots included. */
async function readAll(page: Page): Promise<string> {
  const tree = await page.accessibility.snapshot({ interestingOnly: false });
  const names: string[] = [];
  const walk = (node: typeof tree) => {
    if (node?.name) names.push(node.name);
    node?.children?.forEach(walk);
  };
  walk(tree);
  return names.join(' | ');
}

/** The panel is 16px from the top right and 360px wide, and Send is the last thing on it. It is found
 * by tabbing backwards from the panel's start, then asking where the pointer would press. */
async function sendButton(page: Page) {
  for (const y of range(740, 300)) {
    const cursor = await page.evaluate((top) => document.elementFromPoint(900, top)?.localName, y);
    // The torn edge is 28px deep, and the button 48px high.
    if (cursor === 'commend-tip') return { x: 900, y: y - 40 };
  }
  throw new Error('The panel is not open');
}
const range = (from: number, to: number) =>
  Array.from({ length: (from - to) / 4 }, (_, index) => from - index * 4);

try {
  await run();
} finally {
  server.close();
  server.closeAllConnections();
}
