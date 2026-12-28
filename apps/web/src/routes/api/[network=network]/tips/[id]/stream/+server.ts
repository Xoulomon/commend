import { tips } from '@commend/core/schema';
import { and, eq } from 'drizzle-orm';
import type { RequestHandler } from './$types';
import { answer, refuse } from '#lib/server/api.ts';

const LOOK_MS = 1000;
const FINAL = ['paid', 'refunded', 'failed', 'rejected', 'cancelled'];
/** Long enough for any payment. After that the browser reconnects by itself. */
const LONGEST_MS = 5 * 60_000;

/** Sends a tip's state each time it changes, until it can't change any more. */
export const GET: RequestHandler = ({ params, request }) =>
  answer(params.network, async ({ db }) => {
    if (!/^[\da-f-]{36}$/.test(params.id)) return refuse(404, 'NoSuchTip', 'There is no such tip.');
    const row = and(eq(tips.network, params.network), eq(tips.id, params.id));
    const started = Date.now();
    let last: string | undefined;
    const body = new ReadableStream<Uint8Array>({
      async pull(controller) {
        while (!request.signal.aborted && Date.now() - started < LONGEST_MS) {
          const [tip] = await db.select({ state: tips.state }).from(tips).where(row);
          if (!tip || (last && FINAL.includes(last))) break;
          if (tip.state !== last) {
            last = tip.state;
            controller.enqueue(new TextEncoder().encode(`data: ${tip.state}\n\n`));
            return;
          }
          await new Promise((resolve) => setTimeout(resolve, LOOK_MS));
        }
        controller.close();
      },
    });
    return new Response(body, {
      headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-store' },
    });
  });
