/** Signing in with GitHub, and asking it as that person which repositories they run. */
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { users } from '@commend/core/schema';
import { eq } from 'drizzle-orm';
import { app } from './app.ts';

type User = typeof users.$inferSelect;

/** AES-256-GCM, with the nonce and the tag in front. */
function encrypt(text: string): string {
  const key = app().config.tokenKey;
  if (!key) throw new Error('TOKEN_ENCRYPTION_KEY is not set');
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, nonce);
  const body = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  return Buffer.concat([nonce, cipher.getAuthTag(), body]).toString('base64');
}

function decrypt(stored: string): string {
  const key = app().config.tokenKey;
  if (!key) throw new Error('TOKEN_ENCRYPTION_KEY is not set');
  const bytes = Buffer.from(stored, 'base64');
  const decipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12));
  decipher.setAuthTag(bytes.subarray(12, 28));
  return Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString('utf8');
}

interface Tokens {
  access_token: string;
  refresh_token?: string;
  expires_in?: number;
}

/** GitHub answers 200 even when it refuses, with the reason inside. */
async function requestTokens(parameters: Record<string, string>): Promise<Tokens> {
  const { github } = app().config;
  if (!github) throw new Error('The GitHub App is not configured');
  const answer = await fetch('https://github.com/login/oauth/access_token', {
    method: 'POST',
    headers: { accept: 'application/json', 'content-type': 'application/json' },
    body: JSON.stringify({
      ...{ client_id: github.clientId, client_secret: github.clientSecret },
      ...parameters,
    }),
    signal: AbortSignal.timeout(15_000),
  });
  const body = (await answer.json()) as Tokens & { error?: string };
  if (!body.access_token) throw new Error(`GitHub sign-in: ${body.error ?? answer.status}`);
  return body;
}

/** GitHub answered, and the answer was no. Without this, nobody knows whether it did the work. */
export class GitHubRefused extends Error {
  readonly status: number;
  constructor(status: number, path: string) {
    super(`GitHub answered ${status} for ${path.split('?')[0]}`);
    this.status = status;
  }
}

export async function askGitHub<T>(token: string, path: string, body?: object): Promise<T> {
  const answer = await fetch(`https://api.github.com${path}`, {
    ...(body && { method: 'POST', body: JSON.stringify(body) }),
    headers: {
      ...{ accept: 'application/vnd.github+json', authorization: `Bearer ${token}` },
      'user-agent': 'commend',
    },
    signal: AbortSignal.timeout(15_000),
  });
  if (!answer.ok) throw new GitHubRefused(answer.status, path);
  return (await answer.json()) as T;
}

const stored = ({ access_token, refresh_token, expires_in }: Tokens) => ({
  githubTokenEncrypted: encrypt(access_token),
  githubRefreshTokenEncrypted: refresh_token ? encrypt(refresh_token) : null,
  githubTokenExpiresAt: expires_in ? new Date(Date.now() + expires_in * 1000) : null,
});

/** Turns GitHub's one-time code into a user here. */
export async function finishLogin(code: string): Promise<User> {
  const tokens = await requestTokens({ code });
  const profile = await askGitHub<{
    id: number;
    login: string;
    avatar_url: string;
    created_at: string;
  }>(tokens.access_token, '/user');
  const values = {
    login: profile.login,
    avatarUrl: profile.avatar_url,
    githubCreatedAt: new Date(profile.created_at),
    ...stored(tokens),
  };
  const [user] = await app()
    .db.insert(users)
    .values({ githubId: profile.id, ...values })
    .onConflictDoUpdate({ target: users.githubId, set: values })
    .returning();
  return user!;
}

/** The person's own token, renewed if it ran out. Null when they have to sign in again. */
export async function userToken({ id }: User): Promise<string | null> {
  return app().db.transaction(async (tx) => {
    // GitHub takes each refresh token once, so two requests must not renew it side by side.
    const [user] = await tx.select().from(users).where(eq(users.id, id)).for('update');
    if (!user?.githubTokenEncrypted) return null;
    const expires = user.githubTokenExpiresAt?.getTime() ?? Infinity;
    if (expires > Date.now() + 60_000) return decrypt(user.githubTokenEncrypted);
    if (!user.githubRefreshTokenEncrypted) return null;
    try {
      const tokens = await requestTokens({
        grant_type: 'refresh_token',
        refresh_token: decrypt(user.githubRefreshTokenEncrypted),
      });
      await tx.update(users).set(stored(tokens)).where(eq(users.id, id));
      return tokens.access_token;
    } catch (error) {
      console.warn('Renewing a GitHub token:', error instanceof Error ? error.message : error);
      return null;
    }
  });
}

/** GitHub IDs of the repositories with Commend that this person can administer, asked afresh every
 * time because rights change. Null when they have to sign in again. */
export async function adminRepoIds(user: User): Promise<number[] | null> {
  const token = await userToken(user);
  if (!token) return null;
  const ids: number[] = [];
  const { installations } = await askGitHub<{ installations: { id: number }[] }>(
    token,
    '/user/installations?per_page=100',
  );
  for (const { id } of installations) {
    for (let page = 1; ; page++) {
      const { repositories } = await askGitHub<{
        repositories: { id: number; permissions?: { admin: boolean } }[];
      }>(token, `/user/installations/${id}/repositories?per_page=100&page=${page}`);
      ids.push(...repositories.filter((repo) => repo.permissions?.admin).map((repo) => repo.id));
      if (repositories.length < 100) break;
    }
  }
  return ids;
}
