import { tips } from '@commend/core/schema';
import { and, eq } from 'drizzle-orm';
import type { RequestHandler } from './$types';
import { answer, refuse } from '#lib/server/api.ts';
import { stampOf } from '#lib/server/payment.ts';

const LOOK_MS = 1000;
/** Not `cancelled`, because a late payment by QR code still counts. */
const FINAL = ['paid', 'refunded', 'failed', 'rejected'];
/** Long enough for any payment. After that the browser reconnects by itself. */
const LONGEST_MS = 5 * 60_000;

/** Says each time there is something new about a tip, until nothing more can happen to it. */
export const GET: RequestHandler = ({ params, request }) =>
  answer(params.network, async ({ db }) => {
    if (!/^[\da-f-]{36}$/.test(params.id)) return refuse(404, 'NoSuchTip', 'There is no such tip.');
    const row = and(eq(tips.network, params.network), eq(tips.id, params.id));
    const started = Date.now();
    let last: string | undefined;
    const body = new ReadableStream<Uint8Array>({
      async pull(controller) {
        while (!request.signal.aborted && Date.now() - started < LONGEST_MS) {
          const stamp = await stampOf(db, row);
          if (!stamp || (last && FINAL.includes(last.split(':')[0]!))) break;
          if (stamp !== last) {
            last = stamp;
            controller.enqueue(new TextEncoder().encode(`data: ${stamp}\n\n`));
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
