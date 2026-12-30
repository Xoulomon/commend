/** What is printed on things in the story: the monitor, the receipt, the bounty cards, the jar's tag. */
import { CanvasTexture, SRGBColorSpace } from 'three';

const INK = '#0f0f0f';
const TEXT = '"Sofia Sans Variable", sans-serif';
const HEAD = '"Sofia Sans Extra Condensed Variable", "Arial Narrow", sans-serif';
const MONO = '"Martian Mono Variable", monospace';

/** A picture that is drawn again whenever its words change. */
export function sheet(width: number, height: number) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const pen = canvas.getContext('2d')!;
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  let last = '';
  return {
    texture,
    draw(key: string, paint: (pen: CanvasRenderingContext2D) => void) {
      if (key === last) return;
      last = key;
      pen.clearRect(0, 0, width, height);
      paint(pen);
      texture.needsUpdate = true;
    },
  };
}

/** Breaks text at spaces, and a word that is too long wherever it must. */
function write(
  pen: CanvasRenderingContext2D,
  text: string,
  [x, y]: [number, number],
  width: number,
  leading: number,
): number {
  let line = '';
  for (const word of text.split(' ')) {
    if (line && pen.measureText(`${line} ${word}`).width > width) {
      pen.fillText(line, x, y);
      y += leading;
      line = word;
    } else line = line ? `${line} ${word}` : word;
    while (pen.measureText(line).width > width && line.length > 1) {
      let end = line.length - 1;
      while (end > 1 && pen.measureText(line.slice(0, end)).width > width) end--;
      pen.fillText(line.slice(0, end), x, y);
      y += leading;
      line = line.slice(end);
    }
  }
  pen.fillText(line, x, y);
  return y + leading;
}

const CODE = [
  ['46', '  for (const tip of waiting) {'],
  ['47', '    const wallet = await find(tip.to);'],
  ['48', '    await retry(() => pay(wallet, tip));'],
  ['49', '    await markPaid(tip);'],
  ['50', '  }'],
];

export type Shown = 'code' | 'catch' | 'thumbs' | 'off' | 'command' | 'reply';

export function paintScreen(pen: CanvasRenderingContext2D, shown: Shown, words: string) {
  pen.fillStyle = shown === 'off' ? '#08090b' : '#fbfaf5';
  pen.fillRect(0, 0, 1024, 640);
  if (shown === 'off') return;
  pen.fillStyle = INK;
  pen.fillRect(0, 0, 1024, 76);
  pen.fillStyle = '#fff';
  pen.font = `800 44px ${HEAD}`;
  pen.fillText('Pay everyone who is waiting', 32, 54);
  pen.font = `600 26px ${TEXT}`;
  pen.textAlign = 'right';
  pen.fillText('#42', 992, 50);
  pen.textAlign = 'left';

  if (shown === 'command' || shown === 'reply') {
    person(pen, 'm', '#fdda24', INK, 124);
    pen.fillStyle = INK;
    pen.font = `700 30px ${TEXT}`;
    pen.fillText('mina', 116, 148);
    pen.font = `400 33px ${MONO}`;
    const [command = '', reply = ''] = words.split('\n');
    const next = write(pen, command, [116, 204], 860, 52);
    if (shown === 'reply') {
      person(pen, 'c', INK, '#fdda24', next + 8);
      pen.fillStyle = INK;
      pen.font = `700 30px ${TEXT}`;
      pen.fillText('commend', 116, next + 32);
      pen.font = `400 34px ${TEXT}`;
      write(pen, reply, [116, next + 82], 860, 46);
    }
    return;
  }
  pen.font = `400 27px ${MONO}`;
  CODE.forEach(([number, code], at) => {
    const y = 136 + at * 54;
    if (number === '48' && shown !== 'code') {
      pen.fillStyle = shown === 'catch' ? '#fdda24' : '#cdeee9';
      pen.fillRect(0, y - 37, 1024, 54);
    }
    pen.fillStyle = '#77746a';
    pen.fillText(number!, 28, y);
    pen.fillStyle = INK;
    pen.fillText(code!, 84, y);
  });
  if (shown === 'code') return;
  pen.strokeStyle = INK;
  pen.lineWidth = 3;
  pen.strokeRect(28, 412, 968, 196);
  person(pen, 't', '#00a7b5', INK, 432, 48);
  pen.fillStyle = INK;
  pen.font = `700 30px ${TEXT}`;
  pen.fillText('tunde', 136, 460);
  pen.font = `400 34px ${TEXT}`;
  write(pen, words, [136, 506], 830, 44);
  if (shown === 'thumbs') {
    pen.fillStyle = INK;
    pen.fillRect(136, 540, 104, 50);
    pen.font = `32px ${TEXT}, "Noto Color Emoji", "Apple Color Emoji", "Segoe UI Emoji"`;
    pen.fillStyle = '#fff';
    pen.fillText('👍 1', 150, 576);
  }
}

function person(
  pen: CanvasRenderingContext2D,
  letter: string,
  ground: string,
  ink: string,
  y: number,
  x = 32,
) {
  pen.fillStyle = ground;
  pen.fillRect(x, y, 60, 60);
  pen.fillStyle = ink;
  pen.font = `800 46px ${HEAD}`;
  pen.textAlign = 'center';
  pen.fillText(letter, x + 30, y + 44);
  pen.textAlign = 'left';
}

export interface Slip {
  amount: string;
  to: string;
  note: string;
  state: string;
}

export function paintSlip(pen: CanvasRenderingContext2D, { amount, to, note, state }: Slip) {
  pen.fillStyle = '#fff';
  pen.fillRect(0, 0, 420, 840);
  pen.fillStyle = INK;
  pen.font = `800 150px ${HEAD}`;
  pen.fillText(amount, 32, 170, 260);
  const { width } = pen.measureText(amount);
  pen.font = `800 72px ${HEAD}`;
  pen.fillText('USDC', 48 + Math.min(width, 260), 170);
  pen.fillRect(32, 200, 356, 6);
  let y = 262;
  for (const [name, value] of [
    ['From', '@mina'],
    ['To', `@${to}`],
    ['For', note],
  ]) {
    pen.fillStyle = '#57564f';
    pen.font = `400 34px ${TEXT}`;
    pen.fillText(name!, 32, y);
    pen.fillStyle = INK;
    pen.font = `600 38px ${TEXT}`;
    y = write(pen, value!, [124, y], 264, 42);
    pen.fillRect(32, y - 22, 356, 2);
    y += 26;
  }
  const isPaid = state === 'Paid';
  pen.fillStyle = isPaid ? '#00a7b5' : '#fdda24';
  pen.fillRect(32, Math.min(y, 640), 356, 92);
  pen.fillStyle = INK;
  pen.font = `800 66px ${HEAD}`;
  pen.fillText(state, 52, Math.min(y, 640) + 68);
}

export function paintCard(
  pen: CanvasRenderingContext2D,
  [title, price]: readonly [string, string],
  isTaken: boolean,
) {
  pen.fillStyle = '#fff';
  pen.fillRect(0, 0, 320, 260);
  pen.fillStyle = INK;
  pen.font = `700 40px ${TEXT}`;
  write(pen, title, [24, 58], 280, 44);
  pen.fillStyle = isTaken ? INK : '#fdda24';
  pen.fillRect(0, 176, 320, 84);
  pen.fillStyle = isTaken ? '#fff' : INK;
  pen.font = `800 64px ${HEAD}`;
  pen.fillText(isTaken ? 'Taken' : `$${price}`, 24, 240);
}

export function paintTag(pen: CanvasRenderingContext2D, name: string) {
  pen.fillStyle = '#fff';
  pen.fillRect(0, 0, 320, 140);
  pen.fillStyle = INK;
  pen.font = `400 34px ${TEXT}`;
  pen.fillText('Kept for', 24, 50);
  pen.font = `800 70px ${HEAD}`;
  pen.fillText(`@${name}`, 24, 114, 280);
}
