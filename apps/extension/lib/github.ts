/** Everything that depends on github.com's markup. When GitHub changes and nothing matches, no buttons
 * appear and the page is left alone. The popup needs only the address. */

export interface Thread {
  repo: string;
  number: number;
  isPullRequest: boolean;
}

/** Comments and reviews put their author in `strong > a.author`, or on an issue in the link with a test
 * ID. Events such as "added a commit" use a bare `a.author`, and apps have no user card. */
const AUTHORS = [
  'strong > a.author[data-hovercard-type="user"]',
  '[data-testid="comment-header-left-side-items"] a[data-testid="avatar-link"][data-hovercard-type="user"]',
  'a[data-testid="issue-body-header-author"][data-hovercard-type="user"]',
].join(',');
const ISSUE_AUTHOR = 'a[data-testid="issue-body-header-author"]';
const TITLE = '[data-component="TitleArea"] h1, h1.gh-header-title';
const BUTTON = 'button[data-commend]';

export function readThread(address: string): Thread | null {
  if (!URL.canParse(address)) return null;
  const { origin, pathname } = new URL(address);
  const match = /^\/([\w-]+\/[\w.-]+)\/(pull|issues)\/(\d{1,9})(?:\/|$)/.exec(pathname);
  if (origin !== 'https://github.com' || !match) return null;
  return { repo: match[1]!, number: Number(match[3]), isPullRequest: match[2] === 'pull' };
}

/** GitHub logins, and the longer names with an underscore that companies give their people. */
const LOGIN = /^[a-z\d][a-z\d_-]{0,38}$/i;

/** The login a profile link leads to. Apps live under /apps/, so they are not one. */
function loginOf(link: Element | null): string | null {
  const [, login = '', ...rest] = (link?.getAttribute('href') ?? '')
    .replace(/^https:\/\/github\.com/, '')
    .split('/');
  return LOGIN.test(login) && rest.length === 0 ? login : null;
}

/** Whoever opened the thread. On a pull request the page's title says so on every tab, and the last
 * match is GitHub's own, whatever the author wrote before it. */
export function findAuthor(page: Document, thread: Thread): string | null {
  if (!thread.isPullRequest) return loginOf(page.querySelector(ISSUE_AUTHOR));
  const pattern = new RegExp(`.* by (\\S+) · Pull Request #${thread.number} · `, 's');
  const login = pattern.exec(page.title)?.[1] ?? '';
  return LOGIN.test(login) ? login : null;
}

export const findViewer = (page: Document): string | null =>
  page.querySelector<HTMLMetaElement>('meta[name="user-login"]')?.content || null;

/** Buttons that this script made. A copy that GitHub restored from its cache does nothing, so it is
 * replaced. */
const live = new WeakSet<Element>();

function makeButton(
  login: string,
  label: string,
  onPress: (login: string, button: HTMLElement) => void,
) {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = label;
  button.dataset.commend = login;
  button.setAttribute('aria-label', `${label === 'Tip' ? 'Tip' : 'Tip the author,'} @${login}`);
  // GitHub's own classes, so that it follows their size and theme.
  button.className = 'btn btn-sm';
  // GitHub moves an issue's title to the second place of its row. The button has to follow it there.
  button.style.cssText = 'margin-inline-start: 8px; flex: none; align-self: center; order: 1;';
  button.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    // Only a person can press it, not a script on the page.
    if (event.isTrusted) onPress(login, button);
  });
  live.add(button);
  return button;
}

/** Makes the page show exactly one button beside the title and beside each comment and review by
 * someone else. Running it again changes nothing that is still right. */
export function placeButtons(
  page: Document,
  thread: Thread | null,
  onPress: (login: string, button: HTMLElement) => void,
): void {
  const viewer = findViewer(page)?.toLowerCase();
  const right = new Set<Element>();
  const place = (after: Element | null, login: string | null, label: string) => {
    if (!after || !login || login.toLowerCase() === viewer) return;
    const next = after.nextElementSibling;
    if (next?.matches(BUTTON) && live.has(next) && next.getAttribute('data-commend') === login) {
      right.add(next);
      return;
    }
    const button = makeButton(login, label, onPress);
    after.after(button);
    right.add(button);
  };
  if (thread) {
    const title = page.querySelector(TITLE);
    // After the number, which stands outside the heading on a pull request.
    const siblings = [...(title?.parentElement?.children ?? [])].filter((e) => !e.matches(BUTTON));
    place(siblings.at(-1) ?? null, findAuthor(page, thread), 'Tip author');
    for (const link of page.querySelectorAll(AUTHORS)) {
      const isWrapped = link.parentElement!.tagName === 'STRONG';
      place(isWrapped ? link.parentElement : link, loginOf(link), 'Tip');
    }
  }
  for (const button of page.querySelectorAll(BUTTON)) if (!right.has(button)) button.remove();
}
