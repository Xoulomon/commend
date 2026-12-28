import { REPOSITORY } from '@commend/core/app';
import { EXTENSION_VERSION } from '@commend/core/extension';
import { logError } from './api.ts';
import { app } from './app.ts';

export interface ReleaseFile {
  name: string;
  url: string;
  /** SHA-256 as GitHub computed it from the file it serves. */
  checksum: string;
}
export interface Release {
  page: string;
  chrome: ReleaseFile;
  firefox: ReleaseFile;
}

const MINUTES = 10;
let kept: { release: Release | null; until: number } | undefined;

/** The published files, straight from GitHub, so this page can't name one that isn't there. Null when
 * there is no release or GitHub doesn't answer. */
export async function findRelease(): Promise<Release | null> {
  if (kept && kept.until > Date.now()) return kept.release;
  let release: Release | null = null;
  try {
    // Unnamed callers share 60 questions an hour with everyone at the same address, which on a host
    // can be many. Naming our App gives us our own allowance.
    const { github } = app().config;
    const login = Buffer.from(`${github?.clientId}:${github?.clientSecret}`).toString('base64');
    const answer = await fetch(
      `https://api.github.com/repos/${REPOSITORY}/releases/tags/extension-v${EXTENSION_VERSION}`,
      {
        headers: {
          ...{ accept: 'application/vnd.github+json', 'user-agent': 'commend' },
          ...(github?.clientId && { authorization: `Basic ${login}` }),
        },
        signal: AbortSignal.timeout(5000),
      },
    );
    if (answer.ok) release = readRelease((await answer.json()) as GitHubRelease);
    else if (answer.status !== 404) throw new Error(`GitHub answered ${answer.status}`);
  } catch (error) {
    logError('Extension release', error);
  }
  kept = { release, until: Date.now() + MINUTES * 60_000 };
  return release;
}

interface GitHubRelease {
  html_url: string;
  assets: { name: string; browser_download_url: string; digest: string | null }[];
}
function readRelease({ html_url, assets }: GitHubRelease): Release | null {
  const find = (browser: string): ReleaseFile | null => {
    const name = `commend-extension-${EXTENSION_VERSION}-${browser}.zip`;
    const asset = assets.find((each) => each.name === name);
    const checksum = asset?.digest?.replace(/^sha256:/, '');
    return asset && checksum ? { name, url: asset.browser_download_url, checksum } : null;
  };
  const [chrome, firefox] = [find('chrome'), find('firefox')];
  return chrome && firefox ? { page: html_url, chrome, firefox } : null;
}
