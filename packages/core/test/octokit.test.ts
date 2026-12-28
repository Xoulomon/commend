import { Octokit } from 'octokit';
import { expect, test } from 'vitest';
import { octokitGitHub } from '../octokit.ts';

const user = (id: number) => ({
  ...{ __typename: 'User', login: `person-${id}`, databaseId: id },
  createdAt: '2020-01-01T00:00:00Z',
});
const bot = { __typename: 'Bot', login: 'helper' };
const page = (nodes: unknown[], next: string | null = null) => ({
  items: { nodes, pageInfo: { hasNextPage: next !== null, endCursor: next } },
});

/** Answers in the shapes that GitHub gave for real threads. */
function answer(query: string, cursor?: string) {
  if (query.includes('comments(')) {
    return cursor ? page([{ author: user(4) }]) : page([{ author: bot }, { author: null }], 'next');
  }
  if (query.includes('reviews(')) {
    return page([
      { submittedAt: '2026-12-02T00:00:00Z', author: user(3) },
      { submittedAt: null, author: user(9) },
      { submittedAt: '2026-12-01T00:00:00Z', author: user(2) },
    ]);
  }
  if (query.includes('commits(')) {
    const authors = { nodes: [{ user: user(1) }, { user: user(5) }, { user: null }] };
    return page([{ commit: { authors } }]);
  }
  return { __typename: 'PullRequest', author: user(1) };
}

const respond = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const github = (fetch: (url: string, init: { body: string }) => Promise<Response>) =>
  octokitGitHub(async () => new Octokit({ request: { fetch }, retry: { enabled: false } }));
const repo = { owner: 'mina', name: 'court', installationId: 1 };

test('a pull request is read page by page, without bots or unfinished reviews', async () => {
  const real = github(async (_url, { body }) => {
    const { query, variables } = JSON.parse(body);
    return respond(200, { data: { repository: { thread: answer(query, variables.cursor) } } });
  });
  const thread = (await real.getThread(repo, 42))!;
  const ids = (people: { id: number }[]) => people.map(({ id }) => id);
  expect(thread.isPullRequest).toBe(true);
  expect(thread.author?.id).toBe(1);
  expect(ids(thread.commenters)).toEqual([4]);
  expect(ids(thread.committers)).toEqual([1, 5]);
  expect(ids(thread.reviewers)).toEqual([2, 3]);
});

test('a missing thread or person is null, but an outage is an error', async () => {
  const missing = github(async (_url, { body }) =>
    body
      ? respond(200, { data: { repository: null }, errors: [{ type: 'NOT_FOUND', message: '' }] })
      : respond(404, { message: 'Not Found' }),
  );
  expect(await missing.getThread(repo, 42)).toBeNull();
  expect(await missing.getPerson(repo, 'nobody')).toBeNull();
  const down = github(async () => respond(503, { message: 'Unavailable' }));
  await expect(down.getThread(repo, 42)).rejects.toThrow();
  await expect(down.getPerson(repo, 'alice')).rejects.toThrow();
});

test('the bot finds its own comment, not a copy by a person', async () => {
  const user = (type: string) => ({ type });
  const real = github(async () =>
    respond(200, [
      { id: 1, body: '<!-- x --> copied', user: user('User') },
      { id: 2, body: 'another bot quoting <!-- x -->', user: user('Bot') },
      { id: 3, body: '<!-- x -->\nours', user: user('Bot') },
    ]),
  );
  expect(await real.findComment(repo, 42, '<!-- x -->')).toBe(3);
  expect(await real.findComment(repo, 42, '<!-- y -->')).toBeNull();
});

test('a deleted comment is reported, and a deleted command needs no reaction', async () => {
  const gone = github(async () => respond(404, { message: 'Not Found' }));
  expect(await gone.updateComment(repo, 5, 'text')).toBe(false);
  await gone.react(repo, 5, 'eyes');
  const forbidden = github(async () => respond(403, { message: 'Forbidden' }));
  await expect(forbidden.updateComment(repo, 5, 'text')).rejects.toThrow('Forbidden');
});

test('creating a comment is never repeated blindly, because the first may exist', async () => {
  let calls = 0;
  const fetch = async () => {
    calls++;
    return respond(502, { message: 'Bad gateway' });
  };
  const real = octokitGitHub(async () => new Octokit({ request: { fetch } }));
  await expect(real.createComment(repo, 42, 'text')).rejects.toThrow('Bad gateway');
  expect(calls).toBe(1);
});
