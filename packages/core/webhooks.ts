import { createHmac, timingSafeEqual } from 'node:crypto';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { receiveComment } from './commands.ts';
import type { Db } from './db.ts';
import type { GitHub } from './github.ts';
import { enqueue } from './jobs.ts';
import type { Networks } from './networks.ts';
import { installations, repos, webhookDeliveries } from './schema.ts';

/** Checks GitHub's `X-Hub-Signature-256` against the body exactly as it arrived. */
export function isSigned(secret: string, body: Uint8Array, signature: string | null): boolean {
  const expected = Buffer.from(`sha256=${createHmac('sha256', secret).update(body).digest('hex')}`);
  const given = Buffer.from(signature ?? '');
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/** Stores a delivery and queues it. GitHub may send one again, which does nothing new unless the
 * first was never finished. */
export async function storeDelivery(db: Db, deliveryId: string, event: string, payload: unknown) {
  await db.transaction(async (tx) => {
    await tx.insert(webhookDeliveries).values({ deliveryId, event, payload }).onConflictDoNothing();
    const [delivery] = await tx
      .select({ processedAt: webhookDeliveries.processedAt })
      .from(webhookDeliveries)
      .where(eq(webhookDeliveries.deliveryId, deliveryId));
    if (!delivery!.processedAt) await enqueue(tx, 'process_webhook', null, { deliveryId });
  });
}

interface Account {
  login: string;
}
interface HookRepo {
  id: number;
  name: string;
  full_name: string;
  private: boolean;
}
/** The parts of GitHub's payloads that Commend reads. */
interface Payloads {
  installation: {
    action: string;
    installation: { id: number; account: Account };
    repositories?: HookRepo[];
  };
  installation_repositories: {
    installation: { id: number; account: Account };
    repositories_added: HookRepo[];
    repositories_removed: { id: number }[];
  };
  repository: { action: string; repository: HookRepo; installation?: { id: number } };
  issue_comment: {
    action: string;
    issue: { number: number };
    comment: {
      id: number;
      body: string;
      created_at: string;
      user: { id: number; login: string; type: string } | null;
    };
    repository: HookRepo & { owner: Account };
    installation?: { id: number };
  };
}

const ownerOf = (repo: HookRepo) => repo.full_name.split('/')[0]!;

async function saveInstallation(db: Db, id: number, accountLogin: string) {
  await db
    .insert(installations)
    .values({ githubInstallationId: id, accountLogin })
    .onConflictDoUpdate({ target: installations.githubInstallationId, set: { accountLogin } });
}

/** New repositories start on testnet with XLM, which are the column defaults. */
async function saveRepo(db: Db, repo: HookRepo, installationId: number, privacy: 'set' | 'keep') {
  const values = {
    installationId,
    owner: ownerOf(repo),
    name: repo.name,
    isPrivate: repo.private,
  };
  const [saved] = await db
    .insert(repos)
    .values({ githubRepoId: repo.id, ...values })
    .onConflictDoUpdate({
      target: repos.githubRepoId,
      set: {
        ...values,
        // A comment processed late must not reveal a repository that has since become private.
        ...(privacy === 'keep' && { isPrivate: sql`${repos.isPrivate} or ${repo.private}` }),
      },
    })
    .returning();
  return saved!;
}

/** Without an installation Commend no longer hears whether a repository became private. */
const detach = (db: Db, installationId: number, githubRepoIds?: number[]) =>
  db
    .update(repos)
    .set({ installationId: null })
    .where(
      and(
        eq(repos.installationId, installationId),
        githubRepoIds && inArray(repos.githubRepoId, githubRepoIds),
      ),
    );

/** GitHub says nothing while an installation is suspended. Before its repositories show again, asks
 * which are still public and what they are called now. */
async function catchUp(db: Db, github: GitHub, installationId: number) {
  const known = await db.select().from(repos).where(eq(repos.installationId, installationId));
  for (const { id, githubRepoId } of known) {
    const now = await github.getRepo(installationId, githubRepoId);
    if (now) await db.update(repos).set(now).where(eq(repos.id, id));
    else await detach(db, installationId, [githubRepoId]);
  }
}

async function onInstallation(db: Db, github: GitHub, payload: Payloads['installation']) {
  const { action, installation } = payload;
  const row = eq(installations.githubInstallationId, installation.id);
  if (action === 'deleted') {
    await detach(db, installation.id);
    await db.delete(installations).where(row);
    return;
  }
  await saveInstallation(db, installation.id, installation.account.login);
  if (action === 'unsuspend') await catchUp(db, github, installation.id);
  if (action === 'suspend' || action === 'unsuspend') {
    const suspendedAt = action === 'suspend' ? new Date() : null;
    await db.update(installations).set({ suspendedAt }).where(row);
  }
  for (const repo of payload.repositories ?? []) await saveRepo(db, repo, installation.id, 'set');
}

async function onComment(
  db: Db,
  github: GitHub,
  networks: Networks,
  payload: Payloads['issue_comment'],
) {
  const { action, comment, issue, repository, installation } = payload;
  // Only new comments. An edit could otherwise change who a tip was for.
  if (action !== 'created' || !comment.user || !installation) return;
  await saveInstallation(db, installation.id, repository.owner.login);
  const repo = await saveRepo(db, repository, installation.id, 'keep');
  const parsed = await receiveComment(db, networks, repo, {
    id: comment.id,
    body: comment.body,
    threadNumber: issue.number,
    writtenAt: new Date(comment.created_at),
    // The author decides, not the app that sent it: the extension posts through ours for people.
    author: {
      id: comment.user.id,
      login: comment.user.login,
      isPerson: comment.user.type === 'User',
    },
  });
  if (parsed.some(({ ok }) => ok)) await github.react(repo, comment.id, 'eyes');
}

/** Does the work of one stored delivery. Safe to repeat. */
export async function processWebhook(
  db: Db,
  github: GitHub,
  networks: Networks,
  deliveryId: string,
): Promise<void> {
  const row = eq(webhookDeliveries.deliveryId, deliveryId);
  const [delivery] = await db.select().from(webhookDeliveries).where(row);
  if (!delivery || delivery.processedAt) return;
  const { event, payload } = delivery;
  if (event === 'installation') {
    await onInstallation(db, github, payload as Payloads['installation']);
  } else if (event === 'installation_repositories') {
    const changed = payload as Payloads['installation_repositories'];
    const { id, account } = changed.installation;
    await saveInstallation(db, id, account.login);
    for (const repo of changed.repositories_added) await saveRepo(db, repo, id, 'set');
    const removed = changed.repositories_removed.map((repo) => repo.id);
    if (removed.length > 0) await detach(db, id, removed);
  } else if (event === 'repository') {
    // Renamed, transferred, or made private or public.
    const { action, repository, installation } = payload as Payloads['repository'];
    if (action !== 'deleted' && installation) {
      await saveInstallation(db, installation.id, ownerOf(repository));
      await saveRepo(db, repository, installation.id, 'set');
    }
  } else if (event === 'issue_comment') {
    await onComment(db, github, networks, payload as Payloads['issue_comment']);
  }
  await db.update(webhookDeliveries).set({ payload: {}, processedAt: new Date() }).where(row);
}
