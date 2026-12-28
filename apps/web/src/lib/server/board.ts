import { boardStamp, readBoard } from '@commend/core/boards';
import type { NetworkName } from '@commend/core/networks';
import type { users } from '@commend/core/schema';
import { toFilter, type Choice } from '../board.ts';
import { listAdminRepos } from './account.ts';
import { logError } from './api.ts';
import { app } from './app.ts';

type User = typeof users.$inferSelect;

/** Null when someone has to sign in, or to sign in again, before we know what they run. */
export async function board(network: NetworkName, choice: Choice, user: User | null) {
  const mine = choice.board === 'mine' ? user && (await listAdminRepos(user)) : [];
  if (!mine) return null;
  return readBoard(app().db, network, toFilter(choice), {
    limit: choice.top,
    mine: mine.map(({ githubRepoId }) => githubRepoId),
  });
}

/** What the home page puts on its board, with the choice that it answers. */
export type Found = { choice: Choice } & (
  | ({ state: 'ready' } & NonNullable<Awaited<ReturnType<typeof board>>>)
  | { state: 'sign-in' }
  | { state: 'failed' }
);

export async function find(
  network: NetworkName,
  choice: Choice,
  user: User | null,
): Promise<Found> {
  try {
    const found = await board(network, choice, user);
    return found ? { choice, state: 'ready', ...found } : { choice, state: 'sign-in' };
  } catch (error) {
    logError('Board', error);
    return { choice, state: 'failed' };
  }
}

/** What to compare live updates with. Read it first, or a tip in between would be missed. */
export const stampNow = (network: NetworkName) => boardStamp(app().db, network).catch(() => null);

const LOOK_MS = 1500;
type Listener = (stamp: string) => void;
const watchers = new Map<NetworkName, { listeners: Set<Listener>; stamp: string | null }>();

/** Calls back with the board's stamp now and whenever it changes. However many people watch, the
 * database is asked once. Returns a function that stops it. */
export function watch(network: NetworkName, listener: Listener): () => void {
  let watcher = watchers.get(network);
  if (watcher) {
    watcher.listeners.add(listener);
    if (watcher.stamp) listener(watcher.stamp);
  } else {
    watcher = { listeners: new Set([listener]), stamp: null };
    watchers.set(network, watcher);
    void look(network, watcher.listeners);
  }
  const { listeners } = watcher;
  return () => void listeners.delete(listener);
}

async function look(network: NetworkName, listeners: Set<Listener>) {
  let isFailing = false;
  while (listeners.size > 0) {
    try {
      const stamp = await boardStamp(app().db, network);
      const watcher = watchers.get(network)!;
      if (stamp !== watcher.stamp) {
        watcher.stamp = stamp;
        for (const listener of listeners) listener(stamp);
      }
      isFailing = false;
    } catch (error) {
      // Once is enough to say so. It tries again until everyone has left.
      if (!isFailing) logError('Live updates', error);
      isFailing = true;
    }
    await new Promise((resolve) => setTimeout(resolve, LOOK_MS));
  }
  watchers.delete(network);
}
