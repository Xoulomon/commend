import type { NetworkName } from '@commend/core/networks';

const escape = (text: string) => text.replace(/[&<>"']/g, (each) => `&#${each.charCodeAt(0)};`);

const GROUNDS = {
  mainnet: { ground: '#00a7b5', word: '' },
  testnet: { ground: '#b7ace8', word: ' testnet' },
};
const BLACK = '#0f0f0f';
const HEIGHT = 24;
const TILE = 12;

/** A strip of the scoreboard for a README. A picture there can't load our fonts, so every word is
 * told how wide to be and fits whatever the reader has. */
export function drawBadge(repo: string, network: NetworkName, tippers: number, tips: number) {
  const { ground, word } = GROUNDS[network];
  const parts: string[] = [];
  let x = 0;
  const write = (text: string, letter = 6.4, fill = '#fff') => {
    const width = Math.round(text.length * letter);
    parts.push(
      `<text x="${x}" y="16.5" textLength="${width}" fill="${fill}">${escape(text)}</text>`,
    );
    x += width;
  };
  const count = (value: number, one: string, many: string) => {
    x += 8;
    for (const digit of String(value)) {
      parts.push(
        `<rect x="${x}" y="3" width="${TILE}" height="18" rx="2" fill="#2a2a2e"/>`,
        `<text x="${x + TILE / 2}" y="17" font-size="15" text-anchor="middle">${digit}</text>`,
      );
      x += TILE + 1;
    }
    x += 4;
    write(value === 1 ? one : many);
  };

  x = 8;
  write(`Commend${word}`, 6.8, BLACK);
  const divide = (x += 8);
  if (tips === 0) {
    x += 8;
    write('no tips yet');
  } else {
    count(tips, 'tip', 'tips');
    if (tippers > 0) count(tippers, 'tipper', 'tippers');
  }
  const width = x + 8;
  const title = escape(
    `${repo} on Commend${word}: ${tips} ${tips === 1 ? 'tip' : 'tips'} from ${tippers} ${tippers === 1 ? 'tipper' : 'tippers'}`,
  );
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${HEIGHT}" role="img" aria-label="${title}">` +
    `<title>${title}</title><rect width="${width}" height="${HEIGHT}" fill="${BLACK}"/>` +
    `<rect width="${divide}" height="${HEIGHT}" fill="${ground}"/>` +
    `<g fill="#fff" font-family="'Arial Narrow','Helvetica Neue',Arial,sans-serif" font-weight="700" font-size="13">` +
    `${parts.join('')}</g></svg>`
  );
}
