// The shapes and backgrounds card backs share.
import type { Rarity } from '../types.js';

export interface CardBack {
  id: string;
  name: string;
  rarity: Rarity;
  blurb: string;
  /** The edge colour, for the card's border. */
  edge: string;
  svg: string;
  flavour?: string;
}

/**
 * Gives a back its picture, drawn the first time it is asked for and kept. A drawing is a long
 * string, there are a hundred and fifty of them, and a table shows a handful.
 */
export function drawnLater(back: Omit<CardBack, 'svg'>, draw: () => string): CardBack {
  let made: string | undefined;
  return Object.defineProperty(back, 'svg', { enumerable: true, configurable: true, get: () => (made ??= draw()) }) as CardBack;
}

const each = (n: number, make: (i: number) => string): string => Array.from({ length: n }, (_, i) => make(i)).join('');
const poly = (points: readonly number[], fill: string, extra = ''): string => `<polygon points="${points.join(' ')}" fill="${fill}" ${extra}/>`;
const circle = (x: number, y: number, r: number, fill: string, extra = ''): string => `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}" ${extra}/>`;
const path = (d: string, stroke: string, width: number, fill = 'none'): string =>
  `<path d="${d}" fill="${fill}" stroke="${stroke}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"/>`;
const star = (x: number, y: number, outer: number, inner: number, points: number, fill: string, extra = ''): string =>
  poly(
    Array.from({ length: points * 2 }, (_, i) => {
      const a = (i * Math.PI) / points - Math.PI / 2;
      const d = i % 2 ? inner : outer;
      return [+(x + Math.cos(a) * d).toFixed(1), +(y + Math.sin(a) * d).toFixed(1)];
    }).flat(),
    fill,
    extra,
  );

type Pattern = (color: string) => string;

export const PATTERNS = {
  diagonal: (c) => each(30, (i) => path(`M${i * 22 - 280} 280 l280 -280`, c, 8)),
  diamonds: (c) => each(9, (y) => each(7, (x) => poly([x * 34 + (y % 2) * 17, y * 34, x * 34 + 17 + (y % 2) * 17, y * 34 + 17, x * 34 + (y % 2) * 17, y * 34 + 34, x * 34 - 17 + (y % 2) * 17, y * 34 + 17], c))),
  rays: (c) => each(16, (i) => {
    const a = (i / 16) * Math.PI * 2;
    return poly([100, 140, +(100 + Math.cos(a) * 260).toFixed(0), +(140 + Math.sin(a) * 260).toFixed(0), +(100 + Math.cos(a + 0.2) * 260).toFixed(0), +(140 + Math.sin(a + 0.2) * 260).toFixed(0)], c);
  }),
  rings: (c) => each(9, (i) => circle(100, 140, 20 + i * 22, 'none', `stroke="${c}" stroke-width="8"`)),
  scales: (c) => each(16, (y) => each(7, (x) => path(`M${x * 34 - 17 + (y % 2) * 17} ${y * 19} a17 17 0 0 0 34 0`, c, 4))),
  dots: (c) => each(14, (y) => each(10, (x) => circle(x * 22 + (y % 2) * 11, y * 22, 5, c))),
  chevrons: (c) => each(11, (i) => path(`M0 ${i * 30} l100 40 l100 -40`, c, 9)),
  grid: (c) => each(11, (i) => path(`M${i * 20} 0 V280`, c, 2)) + each(15, (i) => path(`M0 ${i * 20} H200`, c, 2)),
  hexes: (c) => each(9, (y) => each(6, (x) => {
    const cx = x * 40 + (y % 2) * 20;
    const cy = y * 35;
    return path(`M${cx} ${cy - 22} l19 11 v22 l-19 11 l-19 -11 v-22z`, c, 3);
  })),
  waves: (c) => each(14, (i) => path(`M-10 ${i * 22} q27 -20 55 0 t55 0 t55 0 t55 0`, c, 6)),
  sparkles: (c) => each(46, (i) => star((i * 71) % 200, (i * 113) % 280, 3 + (i % 5) * 1.6, 1, 4, c)),
  checks: (c) => each(14, (y) => each(10, (x) => ((x + y) % 2 ? `<rect x="${x * 20}" y="${y * 20}" width="20" height="20" fill="${c}"/>` : ''))),
  court: (c) => each(10, (i) => `<rect x="${i * 20}" width="10" height="280" fill="${c}"/>`) + circle(100, 140, 66, 'none', `stroke="${c}" stroke-width="5"`) + path('M0 140 H200 M40 0 a60 60 0 0 0 120 0 M40 280 a60 60 0 0 1 120 0', c, 5),
  burst: (c) => each(24, (i) => {
    const a = (i / 24) * Math.PI * 2;
    return path(`M${(100 + Math.cos(a) * 62).toFixed(0)} ${(140 + Math.sin(a) * 62).toFixed(0)} L${(100 + Math.cos(a) * (110 + (i % 3) * 40)).toFixed(0)} ${(140 + Math.sin(a) * (110 + (i % 3) * 40)).toFixed(0)}`, c, 5);
  }),
  none: () => '',
} satisfies Record<string, Pattern>;

