import { people } from '@commend/fixtures/github';
import { users } from '@commend/core/schema';
import { error, redirect } from '@sveltejs/kit';
import { app } from '#lib/server/app.ts';
import { safePath, startSession } from '#lib/server/session.ts';
import type { Actions } from './$types';

export function load({ url }) {
  if (!app().config.demo) error(404, "There's nothing at this address.");
  return { to: safePath(url.searchParams.get('to')) };
}

export const actions: Actions = {
  default: async ({ request, cookies }) => {
    const { config, db } = app();
    if (!config.demo) error(404, "There's nothing at this address.");
    if (!config.sessionSecret) error(503, 'The demo is still setting itself up. Try again soon.');
    const form = await request.formData();
    const person = Object.values(people).find(({ login }) => login === form.get('login'));
    if (!person) error(400, 'Choose one of the sample people.');
    const { id: githubId, login, createdAt: githubCreatedAt } = person;
    const [user] = await db
      .insert(users)
      .values({ githubId, login, githubCreatedAt })
      .onConflictDoUpdate({ target: users.githubId, set: { login } })
      .returning();
    await startSession(cookies, user!.id);
    redirect(303, safePath(String(form.get('to') ?? '')));
  },
};
