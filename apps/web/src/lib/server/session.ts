import { createHmac, randomBytes } from 'node:crypto';
import { sessions, users } from '@commend/core/schema';
import type { Cookies } from '@sveltejs/kit';
import { and, eq, gt, sql } from 'drizzle-orm';
import { app } from './app.ts';

const COOKIE = 'commend_session';
const DAYS = 30;

/** Only this is stored, so a copy of the database can't be used to sign in. */
function hashToken(token: string): string {
  const { sessionSecret } = app().config;
  if (!sessionSecret) throw new Error('SESSION_SECRET is not set');
  return createHmac('sha256', sessionSecret).update(token).digest('hex');
}

export const cookieOptions = () =>
  ({
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    secure: app().config.appUrl.startsWith('https://'),
  }) as const;

export async function startSession(cookies: Cookies, userId: string): Promise<void> {
  const token = randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + DAYS * 86_400_000);
  await app()
    .db.insert(sessions)
    .values({ tokenHash: hashToken(token), userId, kind: 'web', expiresAt });
  cookies.set(COOKIE, token, { ...cookieOptions(), expires: expiresAt });
}

export async function readSession(cookies: Cookies) {
  const token = cookies.get(COOKIE);
  if (!token) return null;
  const [row] = await app()
    .db.select({ user: users })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(
      and(
        eq(sessions.tokenHash, hashToken(token)),
        eq(sessions.kind, 'web'),
        gt(sessions.expiresAt, sql`now()`),
      ),
    );
  return row?.user ?? null;
}

export async function endSession(cookies: Cookies): Promise<void> {
  const token = cookies.get(COOKIE);
  if (token) {
    await app()
      .db.delete(sessions)
      .where(eq(sessions.tokenHash, hashToken(token)));
  }
  cookies.delete(COOKIE, cookieOptions());
}

/** Somewhere on this site to go back to, never another one. */
export const safePath = (to: string | null) => (to && /^\/(?![/\\])/.test(to) ? to : '/');
