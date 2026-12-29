import { sql } from 'drizzle-orm';
import { submissions, tabs, walletLinks } from './schema.ts';

/** Whether we know that a Tab's wallet belongs to the person it names. Anyone can open a Tab in
 * someone else's name straight at the contract, so the name alone proves nothing. */
export const isOwnTab = sql<boolean>`(exists (select from ${submissions}
    where ${submissions.network} = ${tabs.network} and ${submissions.signer} = ${tabs.ownerAddress}
      and ${submissions.githubId} = ${tabs.githubId} and ${submissions.status} = 'succeeded'
      and ${submissions.kind} in ('open_tab', 'set_limits'))
  or exists (select from ${walletLinks}
    where ${walletLinks.network} = ${tabs.network} and ${walletLinks.address} = ${tabs.ownerAddress}
      and ${walletLinks.githubId} = ${tabs.githubId}))`;
