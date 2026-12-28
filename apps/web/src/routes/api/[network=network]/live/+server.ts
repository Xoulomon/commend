import type { RequestHandler } from './$types';
import { answer } from '#lib/server/api.ts';
import { watch } from '#lib/server/board.ts';

/** After this the browser reconnects by itself, so a connection that died unnoticed can't pile up. */
const LONGEST_MS = 5 * 60_000;

/** Says that a tip has landed, or that one on the boards has changed. Not which: the pages ask the
 * boards again, and those decide what may be shown. */
export const GET: RequestHandler = ({ params, request }) =>
  answer(params.network, async () => {
    let stop = () => {};
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        const unwatch = watch(params.network, (stamp) =>
          controller.enqueue(new TextEncoder().encode(`data: ${stamp}\n\n`)),
        );
        const timer = setTimeout(() => {
          stop();
          controller.close();
        }, LONGEST_MS);
        stop = () => {
          unwatch();
          clearTimeout(timer);
        };
        request.signal.addEventListener('abort', stop);
      },
      cancel: () => stop(),
    });
    return new Response(body, {
      headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-store' },
    });
  });
