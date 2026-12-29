import { commands, extensionPosts, repos, sessions, tabs, tips, users } from '@commend/core/schema';
import { isOwnTab } from '@commend/core/tabs';
import { sampleRepo } from '@commend/fixtures/github';
import { and, eq, inArray, isNotNull, isNull, or } from 'drizzle-orm';
import { app } from './app.ts';
import { adminRepoIds } from './github-login.ts';

type User = typeof users.$inferSelect;

/** Repositories this person can administer. Null when GitHub wants them to sign in again. */
export async function listAdminRepos(user: User) {
  const { config, db } = app();
  // The only simulated part: Mina runs the sample repository.
  const demoIds = user.login === sampleRepo.owner ? [sampleRepo.githubRepoId] : [];
  const ids = config.demo ? demoIds : await adminRepoIds(user);
  if (!ids) return null;
  if (ids.length === 0) return [];
  return db
    .select()
    .from(repos)
    .where(and(inArray(repos.githubRepoId, ids), isNotNull(repos.installationId)))
    .orderBy(repos.owner, repos.name);
}

/** Their own Tabs that are still open on-chain, as "USDC on testnet". Deleting an account can't close them. */
export async function openTabsOf(user: User): Promise<string[]> {
  const { db, chains } = app();
  const known = await db
    .select()
    .from(tabs)
    .where(and(eq(tabs.githubId, user.githubId), isNull(tabs.closedAt), isOwnTab));
  const open = await Promise.all(
    known.map(async ({ network, currency, ownerAddress }) => {
      const chain = chains.find((each) => each.network.name === network);
      const token = chain?.network.currencies.find(({ code }) => code === currency)?.token;
      if (!chain || !token) return null;
      const [tab, pace] = await Promise.all([chain.getTab(ownerAddress, token), chain.getPace()]);
      const isOpen = tab?.githubId === user.githubId && tab.liveUntilLedger >= pace.ledger;
      return isOpen ? `${currency} on ${network}` : null;
    }),
  );
  return open.filter((each) => each !== null);
}

/** Forgets a person. Their tips stay, without a name: `ghost` is what GitHub itself calls someone
 * who deleted their account. The GitHub ID goes too, so signing in again starts afresh. */
export async function deleteAccount(user: User): Promise<void> {
  await app().db.transaction(async (tx) => {
    await tx.delete(sessions).where(eq(sessions.userId, user.id));
    await tx.delete(extensionPosts).where(eq(extensionPosts.userId, user.id));
    const given = tx
      .select({ id: tips.commandId })
      .from(tips)
      .where(eq(tips.tipperUserId, user.id));
    await tx
      .update(commands)
      .set({ note: null })
      .where(or(eq(commands.tipperUserId, user.id), inArray(commands.id, given)));
    await tx
      .update(tips)
      .set({ receiverDeleted: true })
      .where(eq(tips.receiverGithubId, user.githubId));
    await tx
      .update(users)
      .set({
        // Never a real ID, and unique because the old one was.
        ...{ githubId: -user.githubId - Date.now(), login: 'ghost', avatarUrl: null },
        ...{ githubCreatedAt: null, githubTokenEncrypted: null },
        ...{ githubRefreshTokenEncrypted: null, githubTokenExpiresAt: null, deletedAt: new Date() },
      })
      .where(eq(users.id, user.id));
  });
}
