import { openTabsOf } from '#lib/server/account.ts';

export async function load({ locals }) {
  if (!locals.user) return { openTabs: [] };
  return {
    // Null when Stellar didn't answer. Deleting checks again.
    openTabs: await openTabsOf(locals.user).catch(() => null),
  };
}
