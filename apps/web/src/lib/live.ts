import { invalidate } from '$app/navigation';
import type { NetworkName } from '@commend/core/networks';
import { TIPS } from './board.ts';

const RETRY_MS = 5000;

/** Loads such a page's data again whenever a tip lands. `seen` is the stamp it was loaded with.
 * Returns a function that stops it. */
export function follow(network: NetworkName, seen: string | null): () => void {
  let source: EventSource | null = null;
  let retry: ReturnType<typeof setTimeout> | undefined;
  const close = () => {
    clearTimeout(retry);
    source?.close();
    source = null;
  };
  // A browser allows only a few open connections to one site, so a tab nobody sees gives its up.
  const open = () => {
    close();
    if (document.hidden) return;
    source = new EventSource(`/api/${network}/live`);
    source.onmessage = ({ data }: MessageEvent<string>) => {
      if (data === seen) return;
      seen = data;
      void invalidate(TIPS);
    };
    source.onerror = () => {
      // It reconnects by itself, unless the answer was an error.
      if (source?.readyState === EventSource.CLOSED) retry = setTimeout(open, RETRY_MS);
    };
  };
  open();
  document.addEventListener('visibilitychange', open);
  return () => {
    document.removeEventListener('visibilitychange', open);
    close();
  };
}
