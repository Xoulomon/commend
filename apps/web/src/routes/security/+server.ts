import security from '../../../../../docs/SECURITY.md?raw';

/** The same file as in the repository, so the two can't differ. */
export const GET = () =>
  new Response(security, { headers: { 'content-type': 'text/plain; charset=utf-8' } });
