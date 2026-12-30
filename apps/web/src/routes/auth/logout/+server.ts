import { redirect, type RequestHandler } from '@sveltejs/kit';
import { endSession } from '#lib/server/session.ts';

export const POST: RequestHandler = async ({ cookies }) => {
  await endSession(cookies);
  redirect(303, '/testnet');
};
