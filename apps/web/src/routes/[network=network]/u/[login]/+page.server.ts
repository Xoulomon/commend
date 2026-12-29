import { readLine } from '@commend/core/boards';
import { tips, users } from '@commend/core/schema';
import { error } from '@sveltejs/kit';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { TIPS } from '#lib/board.ts';
import { app } from '#lib/server/app.ts';
import { stampNow } from '#lib/server/board.ts';
import { latestTips } from '#lib/server/views.ts';

const SHOWN = 12;

export async function load({ params, depends }) {
  depends(TIPS);
  const { db } = app();
  const { network, login } = params;
  const stamp = await stampNow(network);
  // GitHub gives a name that someone gave up to the next person, so there can be two.
  const people = await db
    .select()
    .from(users)
    .where(and(eq(sql`lower(${users.login})`, login.toLowerCase()), isNull(users.deletedAt)));
  for (const person of people) {
    const { githubId, avatarUrl } = person;
    const [received, given] = await Promise.all([
      readLine(db, network, 'received', githubId),
      readLine(db, network, 'given', githubId),
    ]);
    if (!received && !given) continue;
    const [toThem, fromThem] = await Promise.all([
      latestTips(
        db,
        network,
        SHOWN,
        and(eq(tips.receiverGithubId, githubId), eq(tips.receiverDeleted, false)),
      ),
      latestTips(db, network, SHOWN, eq(tips.tipperUserId, person.id)),
    ]);
    return { stamp, login: person.login, avatarUrl, received, given, toThem, fromThem };
  }
  // The same words for someone who only gave with a hidden name, or in a private repository.
  error(404, `There are no public tips to or from @${login} here.`);
}
