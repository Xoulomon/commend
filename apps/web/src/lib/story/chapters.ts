/** The welcome story, told by a clock. The words are on the page; `scene.ts` shows the same moments. */
export interface Chapter {
  id: string;
  /** What the clock says. */
  time: string;
  /** For the row of links along the bottom. */
  name: string;
  ground: string;
  isNight: boolean;
}

const NAVY = '#00264d';
const SAND = '#d6d2c4';

export const CHAPTERS = [
  { id: 'midnight', time: '00:14', name: 'Midnight', ground: NAVY, isNight: true },
  { id: 'catch', time: '00:41', name: 'The catch', ground: NAVY, isNight: true },
  { id: 'thanks', time: '01:20', name: 'The thanks', ground: '#0f0f0f', isNight: true },
  { id: 'bounties', time: '10:00', name: 'Bounties', ground: '#00a7b5', isNight: false },
  { id: 'one-line', time: '10:05', name: 'One line', ground: SAND, isNight: false },
  { id: 'limits', time: '10:06', name: 'The limits', ground: SAND, isNight: false },
  { id: 'the-jar', time: '10:07', name: 'The jar', ground: '#b7ace8', isNight: false },
  { id: 'every-desk', time: '00:14', name: 'Every desk', ground: NAVY, isNight: true },
] as const satisfies Chapter[];

export const LISTED = [
  ['Fix a typo in the README', '20'],
  ['Rename the save button', '20'],
  ['Update three packages', '30'],
  ['Add a dark theme', '80'],
  ['Translate the menu', '40'],
  ['Sort the settings page', '50'],
  ['Move to the new router', '120'],
] as const;

/** Mina's cap in the story, in USDC. */
export const PER_TIP = 10;

export const KINDS = [
  {
    id: 'reviews',
    name: 'Reviews',
    says: 'They read the code before it reaches you.',
    lamp: '#fdda24',
  },
  { id: 'fixes', name: 'Fixes', says: 'They mend the thing nobody assigned.', lamp: '#00c2d1' },
  {
    id: 'reports',
    name: 'Bug reports',
    says: 'They write down the steps, so someone can fix it.',
    lamp: '#ff8f5a',
  },
  {
    id: 'docs',
    name: 'Docs',
    says: 'They explain it to people they will never meet.',
    lamp: '#c9bfff',
  },
  {
    id: 'answers',
    name: 'Answers',
    says: 'They answer the same question for the tenth time, kindly.',
    lamp: '#ffffff',
  },
] as const;
export type Kind = (typeof KINDS)[number]['id'];
