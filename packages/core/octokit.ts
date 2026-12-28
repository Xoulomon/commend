import { RequestError, type App, type Octokit } from 'octokit';
import type { GitHub, Person, Thread } from './github.ts';

/** An `Actor` or `User` in GitHub's GraphQL. Only a person has an ID and a date here. */
interface Actor {
  __typename: string;
  login: string;
  databaseId?: number;
  createdAt?: string;
}

const PERSON = `fragment person on Actor {
  __typename login ... on User { databaseId createdAt }
}`;

/** A deleted account is null. A bot carries no user ID, and nothing may be paid to one. */
const toPeople = (actors: (Actor | null)[]): Person[] =>
  actors.flatMap((actor) =>
    actor?.__typename === 'User'
      ? [
          {
            id: actor.databaseId!,
            login: actor.login,
            isPerson: true,
            createdAt: new Date(actor.createdAt!),
          },
        ]
      : [],
  );

export function octokitGitHub(clientFor: (installationId: number | null) => Promise<Octokit>) {
  const github: GitHub = {
    async getPerson(repo, login) {
      const octokit = await clientFor(repo.installationId);
      try {
        const { data } = await octokit.rest.users.getByUsername({ username: login });
        return {
          id: Number(data.id),
          login: data.login,
          isPerson: data.type === 'User',
          createdAt: new Date(data.created_at),
        };
      } catch (error) {
        if (error instanceof RequestError && error.status === 404) return null;
        throw error;
      }
    },

    async getThread(repo, number) {
      const octokit = await clientFor(repo.installationId);
      const variables = { owner: repo.owner, name: repo.name, number };
      /** Reads every page of one connection on the thread. */
      const pages = async (on: string, connection: string, fields: string) => {
        const query = `query ($owner: String!, $name: String!, $number: Int!, $cursor: String) {
          repository(owner: $owner, name: $name) { thread: issueOrPullRequest(number: $number) {
            ... on ${on} { items: ${connection}(first: 100, after: $cursor) {
              nodes { ${fields} } pageInfo { hasNextPage endCursor }
            } }
          } }
        } ${PERSON}`;
        const result = await octokit.graphql.paginate(query, variables);
        return result.repository.thread.items.nodes;
      };

      const { repository } = await octokit
        .graphql<{
          repository: { thread: { __typename: string; author: Actor | null } | null } | null;
        }>(
          `query ($owner: String!, $name: String!, $number: Int!) {
          repository(owner: $owner, name: $name) { thread: issueOrPullRequest(number: $number) {
            __typename ... on Issue { author { ...person } } ... on PullRequest { author { ...person } }
          } }
        } ${PERSON}`,
          variables,
        )
        .catch(notFound);
      const thread = repository?.thread;
      if (!thread) return null;

      type Authored = { author: Actor | null };
      const isPullRequest = thread.__typename === 'PullRequest';
      const [comments, reviews, commits]: [
        Authored[],
        (Authored & { submittedAt: string | null })[],
        { commit: { authors: { nodes: { user: Actor | null }[] } } }[],
      ] = await Promise.all([
        pages(thread.__typename, 'comments', 'author { ...person }'),
        isPullRequest ? pages('PullRequest', 'reviews', 'submittedAt author { ...person }') : [],
        isPullRequest
          ? pages(
              'PullRequest',
              'commits',
              'commit { authors(first: 10) { nodes { user { ...person } } } }',
            )
          : [],
      ]);
      // A review that is still being written has no date.
      const submitted = reviews
        .filter((review) => review.submittedAt !== null)
        .sort((a, b) => Date.parse(a.submittedAt!) - Date.parse(b.submittedAt!));
      const result: Thread = {
        isPullRequest,
        author: toPeople([thread.author])[0] ?? null,
        commenters: toPeople(comments.map((comment) => comment.author)),
        committers: toPeople(
          commits.flatMap(({ commit }) => commit.authors.nodes.map((author) => author.user)),
        ),
        reviewers: toPeople(submitted.map((review) => review.author)),
      };
      return result;
    },
  };
  return github;
}

/** GraphQL reports a missing repository or thread as an error, with null data beside it. */
function notFound(error: unknown): { repository: null } {
  const errors = (error as { errors?: { type?: string }[] }).errors;
  if (errors?.length && errors.every(({ type }) => type === 'NOT_FOUND')) {
    return { repository: null };
  }
  throw error;
}

export const appGitHub = (app: App) =>
  octokitGitHub((installationId) => {
    if (installationId === null) throw new Error('This repository has no GitHub App installation');
    return app.getInstallationOctokit(installationId);
  });
