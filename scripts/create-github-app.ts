/**
 * Creates the GitHub App from deploy/github-app.json and saves its keys in .env.
 *
 *   node scripts/create-github-app.ts
 *
 * Needs APP_URL in .env, an address that GitHub can reach. Secrets are written, never printed.
 */
import { randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';

const PORT = 3456;
const root = join(import.meta.dirname, '..');
const envFile = join(root, '.env');
process.loadEnvFile(envFile);

const appUrl = process.env.APP_URL?.replace(/\/+$/, '');
if (!appUrl?.startsWith('https://')) {
  throw new Error('Set APP_URL in .env to the https address of your tunnel first');
}
if (process.env.GITHUB_APP_ID) {
  throw new Error('.env already has a GitHub App. Clear GITHUB_APP_ID to make another');
}

const manifest = JSON.stringify({
  ...JSON.parse(
    readFileSync(join(root, 'deploy/github-app.json'), 'utf8').replaceAll('APP_URL', appUrl),
  ),
  redirect_url: `http://localhost:${PORT}/created`,
});
/** GitHub hands this back, which proves that the answer belongs to this run. */
const state = randomBytes(16).toString('hex');

const page = (body: string) => `<!doctype html><meta charset="utf-8"><title>Commend</title>${body}`;
const form = page(`<p>GitHub will ask you to choose a name and create the App.</p>
<form method="post" action="https://github.com/settings/apps/new?state=${state}">
<input type="hidden" name="manifest" value="${manifest.replaceAll('&', '&amp;').replaceAll('"', '&quot;')}">
<button>Continue to GitHub</button></form>`);

interface Created {
  id: number;
  slug: string;
  pem: string;
  webhook_secret: string;
  client_id: string;
  client_secret: string;
}

async function create(code: string): Promise<Created> {
  const response = await fetch(
    `https://api.github.com/app-manifests/${encodeURIComponent(code)}/conversions`,
    { method: 'POST', headers: { accept: 'application/vnd.github+json' } },
  );
  if (!response.ok) throw new Error(`GitHub answered ${response.status}`);
  return (await response.json()) as Created;
}

function save(app: Created) {
  const values = {
    GITHUB_APP_ID: `${app.id}`,
    GITHUB_APP_SLUG: app.slug,
    GITHUB_PRIVATE_KEY: `"${app.pem.trim().replaceAll('\n', '\\n')}"`,
    GITHUB_WEBHOOK_SECRET: app.webhook_secret,
    GITHUB_CLIENT_ID: app.client_id,
    GITHUB_CLIENT_SECRET: app.client_secret,
  };
  let text = readFileSync(envFile, 'utf8');
  for (const [name, value] of Object.entries(values)) {
    const line = new RegExp(`^${name}=.*$`, 'm');
    text = line.test(text)
      ? text.replace(line, () => `${name}=${value}`)
      : `${text.trimEnd()}\n${name}=${value}\n`;
  }
  writeFileSync(envFile, text, { mode: 0o600 });
}

const server = createServer((request, response) => {
  void (async () => {
    const url = new URL(request.url!, `http://localhost:${PORT}`);
    response.setHeader('content-type', 'text/html; charset=utf-8');
    if (url.pathname === '/') return response.end(form);
    const code = url.searchParams.get('code');
    if (url.pathname !== '/created' || !code || url.searchParams.get('state') !== state) {
      response.statusCode = 404;
      return response.end(page('<p>Not found.</p>'));
    }
    try {
      const app = await create(code);
      save(app);
      const install = `https://github.com/apps/${app.slug}/installations/new`;
      response.end(page(`<p>Saved in .env. Next: <a href="${install}">install it</a>.</p>`));
      console.log(`Created ${app.slug} and saved its keys in .env.\nInstall it: ${install}`);
      server.close();
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      response.statusCode = 502;
      response.end(page('<p>That didn’t work. The terminal says why.</p>'));
      console.error(`The App's keys were not saved: ${reason}`);
    }
  })();
});
server.listen(PORT, '127.0.0.1', () => console.log(`Open http://localhost:${PORT}`));
