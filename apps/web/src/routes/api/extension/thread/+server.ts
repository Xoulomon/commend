import type { RequestHandler } from '@sveltejs/kit';
import { answerExtension, text } from '#lib/server/api.ts';
import { viewThread } from '#lib/server/extension.ts';

export const GET: RequestHandler = ({ request, url }) =>
  answerExtension(request, async (user) => {
    const { searchParams: query } = url;
    const receiver = query.get('receiver');
    return viewThread(
      user,
      text(query.get('repo'), 'The repository'),
      Number(query.get('number')),
      receiver && text(receiver, 'The name', 40),
    );
  });
