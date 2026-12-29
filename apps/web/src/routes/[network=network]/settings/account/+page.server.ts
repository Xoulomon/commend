import { sessions } from '@commend/core/schema';
import { and, desc, eq, gt, sql } from 'drizzle-orm';
import { openTabsOf } from '#lib/server/account.ts';
import { app } from '#lib/server/app.ts';
import { findRelease } from '#lib/server/release.ts';

const extensionsOf = (userId: string) =>
  and(eq(sessions.userId, userId), eq(sessions.kind, 'extension'));

export async function load({ locals }) {
  if (!locals.user) return { openTabs: [], extensions: [], hasDownload: false };
  const [openTabs, extensions, { release }] = await Promise.all([
    // Null when Stellar didn't answer. Deleting checks again.
    openTabsOf(locals.user).catch(() => null),
    app()
      .db.select({ expiresAt: sessions.expiresAt })
      .from(sessions)
      .where(and(extensionsOf(locals.user.id), gt(sessions.expiresAt, sql`now()`)))
      .orderBy(desc(sessions.expiresAt)),
    findRelease(),
  ]);
  return {
    openTabs,
    extensions: extensions.map(({ expiresAt }) => expiresAt.toISOString()),
    hasDownload: release !== null,
  };
}

export const actions = {
  disconnect: async ({ locals }) => {
    if (locals.user) await app().db.delete(sessions).where(extensionsOf(locals.user.id));
  },
};
