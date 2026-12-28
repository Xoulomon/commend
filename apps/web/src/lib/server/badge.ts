import type { NetworkName } from '@commend/core/networks';

const escape = (text: string) => text.replace(/[&<>"']/g, (each) => `&#${each.charCodeAt(0)};`);

const COURTS = {
  mainnet: { court: '#1f5b3a', board: '#0e1f16', tile: '#1b3024', word: '' },
  testnet: { court: '#a94727', board: '#26120b', tile: '#3a2015', word: ' testnet' },
};
const HEIGHT = 24;
const TILE = 12;

/** A strip of the scoreboard for a README. A picture there can't load our fonts, so every word is
 * told how wide to be and fits whatever the reader has. */
export function drawBadge(repo: string, network: NetworkName, tippers: number, tips: number) {
  const { court, board, tile, word } = COURTS[network];
  const parts: string[] = [];
  let x = 0;
  const write = (text: string, letter = 6.4) => {
    const width = Math.round(text.length * letter);
    parts.push(`<text x="${x}" y="16.5" textLength="${width}">${escape(text)}</text>`);
    x += width;
  };
  const count = (value: number, one: string, many: string) => {
    x += 8;
    for (const digit of String(value)) {
      parts.push(
        `<rect x="${x}" y="3" width="${TILE}" height="18" rx="2" fill="${tile}"/>`,
        `<text x="${x + TILE / 2}" y="17" font-size="15" text-anchor="middle">${digit}</text>`,
      );
      x += TILE + 1;
    }
    x += 4;
    write(value === 1 ? one : many);
  };

  x = 8;
  write(`Commend${word}`, 6.8);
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
    `<title>${title}</title><rect width="${width}" height="${HEIGHT}" fill="${board}"/>` +
    `<rect width="${divide}" height="${HEIGHT}" fill="${court}"/>` +
    `<path d="M${divide} 0V${HEIGHT}" stroke="#fff" stroke-width="2"/>` +
    `<g fill="#fff" font-family="'Arial Narrow','Helvetica Neue',Arial,sans-serif" font-weight="700" font-size="13">` +
    `${parts.join('')}</g></svg>`
  );
}
