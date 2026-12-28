// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, expect, test, vi } from 'vitest';
import { findAuthor, placeButtons, readThread } from '../lib/github.ts';

const saved = (name: string) =>
  readFileSync(join(import.meta.dirname, 'pages', `${name}.html`), 'utf8');
const PULL = readThread('https://github.com/mina/centre-court/pull/42')!;
const ISSUE = readThread('https://github.com/mina/centre-court/issues/42')!;

/** Title and all, as a browser would have it. */
function show(page: string, viewer = 'mina') {
  document.documentElement.innerHTML = page.replace('content="mina"', `content="${viewer}"`);
}
const buttons = () => [...document.querySelectorAll<HTMLElement>('[data-commend]')];
const seen = () => buttons().map((button) => `${button.textContent} ${button.dataset.commend}`);
const press = vi.fn();
const place = (thread = PULL) => placeButtons(document, thread, press);

beforeEach(() => show(''));

test.each([
  ['https://github.com/o/r/pull/7', 'o/r', 7, true],
  ['https://github.com/o/r.js/pull/7/files#diff-1', 'o/r.js', 7, true],
  ['https://github.com/o/r/issues/8?q=1#issuecomment-1', 'o/r', 8, false],
])('%s is a thread', (address, repo, number, isPullRequest) => {
  expect(readThread(address)).toEqual({ repo, number, isPullRequest });
});

test.each([
  ...[
    'https://github.com/o/r',
    'https://github.com/o/r/pulls',
    'https://github.com/o/r/issues/new',
  ],
  ...['https://evil.example/o/r/pull/7', 'https://github.com.evil.example/o/r/pull/7'],
  ...['https://github.com/o/r/pull/7x', 'chrome://extensions', ''],
])('"%s" is not a thread', (address) => expect(readThread(address)).toBeNull());

test('a pull request: the author by the title, then each comment and review by someone else', () => {
  show(saved('pull-request'));
  place();
  // Mina's own review, two apps, a bare event and a mention in the text get nothing.
  expect(seen()).toEqual(['Tip author tunde', 'Tip tunde', 'Tip ada', 'Tip ada']);
  expect(buttons()[2]!.getAttribute('aria-label')).toBe('Tip @ada');
});

test('an issue: the author by the title and on the first post, then each comment', () => {
  show(saved('issue'));
  place(ISSUE);
  expect(seen()).toEqual(['Tip author tunde', 'Tip tunde', 'Tip ada', 'Tip tunde', 'Tip ada']);
});

test('on your own thread there is no button for you', () => {
  show(saved('pull-request'), 'Tunde');
  place();
  expect(seen()).toEqual(['Tip mina', 'Tip ada', 'Tip ada']);
});

test('scanning again adds nothing and keeps the same buttons', () => {
  show(saved('pull-request'));
  place();
  const first = buttons();
  place();
  place();
  expect(buttons()).toEqual(first);
});

test('a comment that arrives later gets its button', () => {
  show(saved('pull-request'));
  place();
  document.body.insertAdjacentHTML(
    'beforeend',
    '<h3><strong><a class="author" data-hovercard-type="user" href="/kofi">kofi</a></strong></h3>',
  );
  place();
  expect(seen().at(-1)).toBe('Tip kofi');
  expect(buttons()).toHaveLength(5);
});

test('when GitHub reuses a name for someone else, the button follows', () => {
  show(saved('issue'));
  place(ISSUE);
  const link = document.querySelector('[data-testid="comment-header-left-side-items"] a')!;
  link.setAttribute('href', '/kofi');
  place(ISSUE);
  expect(seen()[2]).toBe('Tip kofi');
  expect(buttons()).toHaveLength(5);
});

test('buttons restored from a cached page are replaced by ones that work', () => {
  show(saved('pull-request'));
  place();
  // What Turbo does: it keeps the HTML, not the listeners.
  document.body.innerHTML = String(document.body.innerHTML);
  const dead = buttons();
  expect(dead).toHaveLength(4);
  place();
  expect(buttons()).toHaveLength(4);
  expect(buttons().some((button) => dead.includes(button))).toBe(false);
});

test('leaving the thread takes the buttons away', () => {
  show(saved('pull-request'));
  place();
  placeButtons(document, null, press);
  expect(buttons()).toHaveLength(0);
});

test('a script on the page cannot press a button', () => {
  show(saved('pull-request'));
  place();
  buttons()[0]!.click();
  expect(press).not.toHaveBeenCalled();
});

test("the author comes from GitHub's own part of the title", () => {
  document.title =
    'x by evil · Pull Request #42 · a by tunde · Pull Request #42 · mina/centre-court';
  expect(findAuthor(document, PULL)).toBe('tunde');
  // Still the page before this one.
  document.title = 'x by tunde · Pull Request #41 · mina/centre-court';
  expect(findAuthor(document, PULL)).toBeNull();
});

test('nothing is added to a page it does not recognise', () => {
  show('<title>Something new</title><h1>New</h1><p><a href="/tunde">tunde</a> commented</p>');
  const before = document.documentElement.innerHTML;
  place();
  expect(document.documentElement.innerHTML).toBe(before);
});
