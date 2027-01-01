// The Basketball, Elder Scrolls and American borders: thirty materials, each with its own metalwork,
// cloth or timber. A higher tier adds corner pieces, a crest, moving light and a glow of its own.
import { disc, glint, lines, lit, oval, poly, radial, shine, sprite, star, streak, TAU, type C } from '../art/kit.js';
import * as art from '../art/things.js';
import { hexRgb } from '../auras/layers.js';
import { edge, frac } from './common.js';
import { around, fillBand, rail, type Pen } from './kit.js';
import type { Flavour } from '../packs/themes.js';

export interface Trim {
  a: string;
  b: string;
  d: string;
  ra: string;
  tier: number;
}
export const trimOf = (a: string, b: string, d: string, tier: number): Trim => ({ a, b, d, tier, ra: hexRgb(a) });

export interface Material {
  name: string;
  blurb: string;
  /** The band round the card. */
  band(pen: Pen, t: Trim): void;
  /** One corner, drawn with the origin on it and +x, +y into the card, one unit a hundredth of the width. */
  corner(c: C, t: Trim, s: number, i: number): void;
  /** Across the top, about 100 wide, origin in its middle. */
  crest(c: C, t: Trim, s: number): void;
}

// ---- shared metalwork --------------------------------------------------------------------------

/** A diagonal gradient over the card with a highlight that travels. */
function sheen({ c, r, s }: Pen, stops: readonly string[]): CanvasGradient {
  const shift = Math.sin(s * 0.7) * r.width * 0.25;
  const g = c.createLinearGradient(r.x + shift, r.y, r.x + r.width + shift, r.y + r.height);
  stops.forEach((color, i) => g.addColorStop(i / (stops.length - 1), color));
  return g;
}

/** A thick band with a dark edge either side and a lit ridge: it reads as something with depth. */
function beveled(pen: Pen, stops: readonly string[], inner = 3, outer = 11): void {
  const { c, r, u } = pen;
  const width = inner + outer;
  rail(pen, (outer - inner) / 2, width + 3, '#07060a');
  c.fillStyle = sheen(pen, stops);
  fillBand(c, r, outer * u, inner * u, 6 * u);
  rail(pen, outer - 1.2, 1.1, 'rgba(255,255,255,0.55)');
  rail(pen, -inner + 1.2, 1.1, 'rgba(0,0,0,0.6)');
}

const IRON = ['#e8eef6', '#7a8494', '#3a404c', '#aab4c4', '#545c6a', '#cfd8e4', '#2a2e38'];
const GOLD = ['#fff2b8', '#d9a32b', '#8a5c10', '#ffe58a', '#b07c18', '#fff6cc', '#6a4408'];
const BRASS = ['#f8dc9a', '#b08838', '#5a4210', '#e0c070', '#8a6a24', '#f4d488', '#3a2a08'];
const EBONY = ['#4a3a48', '#1c1420', '#08060c', '#34242e', '#140c16', '#503844', '#060408'];
const ICE = ['#ffffff', '#9fdcff', '#2a6ab0', '#d8f4ff', '#5aa8e0', '#ffffff', '#124a80'];
const STONE = ['#a8a8a4', '#6a6a68', '#3a3a3c', '#8a8a84', '#50504e', '#989890', '#2a2a2c'];
const WOOD = ['#e8b468', '#c07c34', '#7a4a14', '#d89c50', '#9a621f', '#e0a85c', '#5a3408'];
const LEATHER = ['#e8843a', '#b8561a', '#6a2c08', '#d86e28', '#8a3c0c', '#e07a30', '#4a1e04'];
const HIDE = ['#b8743c', '#7a4418', '#3e2008', '#9a5a28', '#5a300e', '#a8682f', '#2a1404'];
const COPPER = ['#d8fff0', '#6fc4a4', '#2a6a56', '#a0e4c8', '#48947a', '#c4f4e0', '#1a4436'];
const MARBLE = ['#ffffff', '#dfe2ea', '#a8adbc', '#f4f5f8', '#c0c5d2', '#ffffff', '#8a8fa0'];

const rivets = (pen: Pen, out: number, n: number, color: string, size = 1.7): void => {
  const { c, u } = pen;
  around(pen, n, out, () => {
    disc(c, 0, 0.6 * u, size * u, 'rgba(0,0,0,0.6)');
    disc(c, 0, 0, size * u, color);
    disc(c, -0.5 * u, -0.5 * u, size * 0.4 * u, '#ffffff');
  });
};
/** A two-strand braid running all the way round. */
function braid(pen: Pen, out: number, color: string, swing = 2.6): void {
  const { c, r, u, s } = pen;
  for (const phase of [0, Math.PI]) {
    const pts: number[] = [];
    const n = 220;
    for (let i = 0; i <= n; i++) {
      const p = edge(r, i / n, -out * u);
      const w = Math.sin((i / n) * TAU * 30 + phase + s * 0.6) * swing * u;
      pts.push(p.x + p.nx * w, p.y + p.ny * w);
    }
    lines(c, '#08060a', 3.2 * u, pts);
    lines(c, color, 1.8 * u, pts);
  }
}
/** Carved letters round the band, one after another lighting. */
function runes(pen: Pen, out: number, n: number, color: string, glow: string): void {
  const { c, u, s } = pen;
  const cuts = [[-2, -3, 0, 3, 2, -1], [0, -3, 0, 3, 2.4, -1], [-2, 3, 0, -3, 2, 3], [-2, -2, 2, 2, -2, 2], [-1, -3, 2, 0, -1, 3], [-2, -3, 2, -3, 0, 3]];
  around(pen, n, out, (i) => {
    const on = Math.max(0, Math.sin(s * 2.2 - i * 0.55));
    if (on > 0.3) shine(c, 0, 0, 5 * u, glow, on * 0.8);
    const k = cuts[i % cuts.length]!;
    lines(c, on > 0.6 ? '#ffffff' : color, 1.1 * u, [k[0]! * u, k[1]! * u, k[2]! * u, k[3]! * u, k[4]! * u, k[5]! * u]);
  });
}
/** Points jutting outward. */
function spikes(pen: Pen, out: number, n: number, long: number, fill: string, edgeColor: string): void {
  const { c, u } = pen;
  around(pen, n, out, (i) => {
    const h = long * (i % 3 === 0 ? 1 : i % 3 === 1 ? 0.55 : 0.75);
    poly(c, [-3.2 * u, -1 * u, -0.6 * u, h * 0.5 * u, 0, h * u, 1.2 * u, h * 0.45 * u, 3.2 * u, -1 * u], fill, edgeColor, 0.7 * u);
  });
}
const stitches = (pen: Pen, out: number, color = '#f8e8c0'): void => rail(pen, out, 0.8, color, [3.4, 2.6]);

/** A sprite in corner units. */
const at = (c: C, x: number, y: number, size: number, angle: number, draw: () => void, flip = 1): void => sprite(c, x, y, size, angle, draw, flip);
const ring = (c: C, x: number, y: number, r: number, fill: string, edgeColor = '#08060a'): void => {
  disc(c, x, y + 1, r + 1.4, 'rgba(0,0,0,0.55)');
  disc(c, x, y, r, radial(c, x - r * 0.3, y - r * 0.3, r * 1.7, [[0, '#ffffff'], [0.28, fill], [1, '#0c0a10']]), edgeColor, 1.2);
};
const plate = (c: C, w: number, h: number, stops: readonly string[], edgeColor = '#08060a'): void => {
  const g = c.createLinearGradient(-w / 2, -h / 2, w / 2, h / 2);
  stops.forEach((color, i) => g.addColorStop(i / (stops.length - 1), color));
  poly(c, [-w / 2, -h / 2 + 3, -w / 2 + 4, -h / 2, w / 2 - 4, -h / 2, w / 2, -h / 2 + 3, w / 2 - 5, h / 2, -w / 2 + 5, h / 2], g, edgeColor, 1.4);
};
const horn = (c: C, side: number, fill: string): void =>
  poly(c, [side * 14, -4, side * 30, -10, side * 40, -24, side * 38, -8, side * 28, 2, side * 14, 6], fill, '#08060a', 1.2);

const SCROLLS: readonly Material[] = [
  {
    name: 'Nord Ironwork', blurb: 'Forged plates, a braid of iron and dragon heads at the corners.',
    band: (p, t) => (beveled(p, IRON), braid(p, 4, '#c8d2e0'), rivets(p, 9, 26, '#8a94a8'), rail(p, -1, 1, t.a)),
    corner: (c, t) => (ring(c, -2, -2, 9, '#8a94a4'), at(c, -5, -5, 11, -2.36, () => art.dragonHead(c, 0.2, '#7a8496', '#1c2028', t.a), 1)),
    crest: (c, t) => (horn(c, -1, '#e8dcc0'), horn(c, 1, '#e8dcc0'), plate(c, 40, 22, IRON), at(c, 0, 0, 9, 0, () => art.hornedHelm(c)), disc(c, -15, 0, 2, t.a), disc(c, 15, 0, 2, t.a)),
  },
  {
    name: 'Ebony Spikes', blurb: 'Black plate, cruel points and a light that is not friendly.',
    band: (p, t) => (spikes(p, 8, 34, 11, '#1a1018', t.a), beveled(p, EBONY, 3, 9), rail(p, 2.5, 1.2, t.a), runes(p, 5.6, 30, t.a, t.ra)),
    corner: (c, t, s) => {
      poly(c, [-22, -22, -8, -4, -16, 4, 2, 2, 4, -16, -4, -8], '#140c14', t.a, 1.2);
      ring(c, 0, 0, 6.4, t.a);
      shine(c, 0, 0, 14, t.ra, 0.45 + Math.sin(s * 3) * 0.25);
    },
    crest: (c, t, s) => {
      for (const side of [-1, 1]) horn(c, side, '#140c14');
      plate(c, 34, 22, EBONY, t.a);
      shine(c, 0, 0, 18, t.ra, 0.6);
      poly(c, [-12, 0, 0, -7, 12, 0, 0, 7], '#f4e4c0', '#08060a', 1.2);
      oval(c, Math.sin(s) * 3, 0, 2, 6, '#1a0406');
    },
  },
  {
    name: 'Clockwork Brass', blurb: 'Deep-dwelling engineering that still turns.',
    band: (p, t) => {
      beveled(p, BRASS);
      around(p, 44, 4, (i) => lines(p.c, '#3a2a08', 1.1 * p.u, [-3 * p.u, -3 * p.u, 3 * p.u, -3 * p.u, 3 * p.u, 3 * p.u, -1 * p.u, 3 * p.u, -1 * p.u, i % 2 ? 0 : -1 * p.u]));
      rivets(p, 9.6, 20, '#d8b058', 1.4);
      rail(p, -1.2, 1, t.a);
    },
    corner: (c, t, s, i) => (at(c, -3, -3, 13, 0, () => art.dwemerGear(c, s * (i % 2 ? 0.8 : -0.8))), at(c, 10, -6, 7, 0, () => art.dwemerGear(c, -s * 1.6)), disc(c, -3, -3, 3, t.a, '#2a1a02', 1)),
    crest: (c, t, s) => {
      at(c, -20, 2, 9, 0, () => art.dwemerGear(c, s * 1.3));
      at(c, 20, 2, 9, 0, () => art.dwemerGear(c, -s * 1.3));
      at(c, 0, -1, 15, 0, () => art.dwemerGear(c, s * 0.5));
      ring(c, 0, -1, 5.5, t.a);
    },
  },
  {
    name: 'Dragonbone', blurb: 'Vertebrae down the sides and the skull to match.',
    band: (p, t) => {
      beveled(p, HIDE, 3, 8);
      around(p, 30, 4, () => {
        const u = p.u;
        poly(p.c, [-4.4 * u, -3 * u, -2 * u, -1.4 * u, 0, -3.4 * u, 2 * u, -1.4 * u, 4.4 * u, -3 * u, 3.4 * u, 2 * u, 1.2 * u, 3 * u, 0, 7.4 * u, -1.2 * u, 3 * u, -3.4 * u, 2 * u], '#efe2c0', '#3a2a10', 0.8 * u);
        disc(p.c, 0, 0, 1.3 * u, '#8a7650');
      });
      rail(p, -1.4, 1, t.a);
    },
    corner: (c) => {
      poly(c, [-20, -12, -6, -8, -2, 4, -8, -2], '#f4e8c8', '#3a2a10', 1);
      poly(c, [-12, -20, -8, -6, 4, -2, -2, -8], '#f4e8c8', '#3a2a10', 1);
      ring(c, -2, -2, 7, '#d8c8a0', '#3a2a10');
    },
    crest: (c, t, s) => {
      for (const side of [-1, 1]) horn(c, side, '#efe2c0');
      at(c, 0, -2, 16, 1.57, () => art.dragonHead(c, 0.25 + Math.sin(s * 2) * 0.12, '#e4d4ac', '#5a4824', t.a));
    },
  },
  {
    name: 'Stalhrim', blurb: 'Enchanted ice that does not melt.',
    band: (p, t) => {
      spikes(p, 7, 40, 13, 'rgba(190,235,255,0.92)', '#2a6ab0');
      beveled(p, ICE, 3, 8);
      around(p, 28, 3, (i) => lines(p.c, 'rgba(255,255,255,0.85)', 0.8 * p.u, [-3 * p.u, -3 * p.u, (i % 2 ? 1 : -1) * p.u, 0, 3 * p.u, 4 * p.u]));
      rail(p, -1.2, 1, t.a);
    },
    corner: (c, t, s) => {
      for (const [a, l] of [[-2.36, 20], [-1.8, 14], [-2.9, 14]] as const) at(c, Math.cos(a) * 9, Math.sin(a) * 9, l, a, () => art.iceShard(c));
      glint(c, -4, -4, 8 * Math.max(0, Math.sin(s * 2.4)), t.ra);
    },
    crest: (c, t, s) => {
      for (let i = -2; i <= 2; i++) at(c, i * 9, -4 + Math.abs(i) * 3, 15 - Math.abs(i) * 2, -1.57 + i * 0.3, () => art.iceShard(c));
      ring(c, 0, 4, 7, t.a);
      glint(c, 0, 4, 9 + Math.sin(s * 3) * 3, t.ra);
    },
  },
  {
    name: 'Jarl’s Gold', blurb: 'Knotted gold, as befits the longhouse.',
    band: (p, t) => (beveled(p, GOLD), braid(p, 4, '#ffe58a', 3), rail(p, 9, 1, t.a), around(p, 16, 9, (i) => poly(p.c, [0, -2.6 * p.u, 2.2 * p.u, 0, 0, 2.6 * p.u, -2.2 * p.u, 0], i % 2 ? t.a : t.b, '#2a1800', 0.6 * p.u))),
    corner: (c, t) => {
      ring(c, -2, -2, 10, '#d9a32b', '#2a1800');
      star(c, -2, -2, 7, '#fff2b8', '#6a4408', 8, 0.45);
      ring(c, -2, -2, 3, t.a, '#2a1800');
    },
    crest: (c, t) => {
      plate(c, 50, 20, GOLD, '#2a1800');
      poly(c, [-18, -8, -22, -24, -9, -15, 0, -30, 9, -15, 22, -24, 18, -8], '#ffd86b', '#4a3000', 1.4);
      for (const x of [-12, 0, 12]) ring(c, x, 0, 3.4, x ? t.b : t.a, '#2a1800');
    },
  },
  {
    name: 'Legion Plate', blurb: 'Imperial crimson and banded steel.',
    band: (p, t) => {
      beveled(p, ['#e85a48', '#a8201a', '#5a0c08', '#c8382c', '#7a1410', '#d8463a', '#400806']);
      around(p, 36, 4, () => {
        plate(p.c, 7 * p.u, 9 * p.u, IRON);
        disc(p.c, 0, -2 * p.u, p.u, '#e8c060');
      });
      rail(p, 10.4, 1.4, '#e8c060');
      rail(p, -1.6, 1.4, t.a);
    },
    corner: (c, t) => (ring(c, -2, -2, 9.4, '#c8382c'), star(c, -2, -2, 7.4, '#e8c060', '#3a2000', 4, 0.32), disc(c, -2, -2, 2, t.a)),
    crest: (c, t) => {
      plate(c, 30, 26, ['#c8382c', '#7a1410', '#400806'], '#e8c060');
      // A legion dragon in a diamond.
      poly(c, [0, -12, 12, 0, 0, 12, -12, 0], '#e8c060', '#3a2000', 1.2);
      for (const side of [-1, 1]) poly(c, [side * 3, -3, side * 30, -12, side * 24, -2, side * 28, 2, side * 18, 2, side * 20, 8, side * 4, 5], '#e8c060', '#3a2000', 1);
      at(c, 0, 0, 7, -1.57, () => art.dragonHead(c, 0.2, '#7a1410', '#2a0604', t.a));
    },
  },
  {
    name: 'Carved Stone', blurb: 'Barrow stone with the old words still lit.',
    band: (p, t) => {
      beveled(p, STONE);
      around(p, 22, 4, (i) => lines(p.c, '#1c1c1e', 1.1 * p.u, [6.4 * p.u, -7 * p.u, (i % 3 - 1) * p.u + 6 * p.u, 0, 6.6 * p.u, 7 * p.u]));
      runes(p, 4, 34, t.a, t.ra);
      around(p, 17, 9.6, (i) => i % 3 === 0 && disc(p.c, 0, 0, (1.6 + (i % 2)) * p.u, 'rgba(90,130,60,0.85)'));
    },
    corner: (c, t, s, i) => {
      plate(c, 17, 17, STONE);
      lines(c, t.a, 1.4, [-4, -4, 4, 4], [4, -4, -4, 4]);
      if (i < 2) {
        for (let k = 0; k < 3; k++) {
          const h = 9 + Math.sin(s * 11 + k * 2 + i) * 3;
          oval(c, -2 + (k - 1) * 3, -12 - h / 2, 2.6 - k * 0.3, h / 2, ['rgba(255,120,20,0.85)', 'rgba(255,190,50,0.85)', 'rgba(255,240,190,0.85)'][k]!);
        }
        shine(c, -2, -16, 15, '255,150,40', 0.6);
      }
    },
    crest: (c, t, s) => {
      plate(c, 56, 24, STONE);
      shine(c, 0, 0, 22, t.ra, 0.4 + Math.sin(s * 2) * 0.2);
      at(c, 0, 0, 12, -1.57, () => art.dragonHead(c, 0.4, '#8a8a84', '#2a2a2c', t.a));
      for (const x of [-20, 20]) lines(c, t.a, 1.6, [x - 3, -6, x, 6, x + 3, -3]);
    },
  },
  {
    name: 'Soul Setting', blurb: 'Filled gems held in iron claws.',
    band: (p, t) => {
      beveled(p, EBONY, 3, 9);
      braid(p, 4, '#8a94a8', 2.2);
      around(p, 14, 8, (i) => {
        const u = p.u;
        shine(p.c, 0, 0, 6 * u, t.ra, 0.35 + 0.35 * Math.sin(p.s * 2.4 + i));
        poly(p.c, [0, -4.6 * u, 2.6 * u, 0, 0, 4.6 * u, -2.6 * u, 0], t.a, '#ffffff', 0.6 * u);
      });
    },
    corner: (c, t, s) => {
      shine(c, -3, -3, 17, t.ra, 0.5 + Math.sin(s * 2) * 0.2);
      at(c, -3, -3, 13, -0.78, () => art.soulGem(c, t.a));
      for (const side of [-1, 1]) lines(c, '#aab4c4', 2, [6, 6, -3 + side * 10, -3 - side * 10, -5 + side * 5, -5 - side * 5]);
    },
    crest: (c, t, s) => {
      shine(c, 0, -2, 26, t.ra, 0.55);
      at(c, 0, -3 + Math.sin(s * 2) * 1.5, 18, 0, () => art.soulGem(c, t.a));
      for (const side of [-1, 1]) lines(c, '#aab4c4', 2.6, [side * 4, 14, side * 18, 8, side * 16, -6, side * 10, -10]);
    },
  },
  {
    name: 'War Banner', blurb: 'Timber, hide and the hold colors.',
    band: (p, t) => {
      beveled(p, WOOD);
      around(p, 20, 4, () => lines(p.c, '#3a2004', 0.7 * p.u, [-8 * p.u, -2 * p.u, -1 * p.u, -1 * p.u, 8 * p.u, -2.6 * p.u], [-6 * p.u, 3 * p.u, 7 * p.u, 2 * p.u]));
      rivets(p, 8.6, 18, '#7a8494');
      rail(p, -0.4, 1.6, t.a);
      const u = p.u;
      for (const x of [p.r.x - 12 * u, p.r.x + p.r.width + 12 * u]) {
        const sway = Math.sin(p.s * 2 + x) * 1.8 * u;
        poly(p.c, [x - 6 * u, p.r.y + 10 * u, x + 6 * u, p.r.y + 10 * u, x + 6 * u + sway, p.r.y + 62 * u, x + sway, p.r.y + 52 * u, x - 6 * u + sway, p.r.y + 62 * u], t.a, '#14080a', u);
        poly(p.c, [x, p.r.y + 22 * u, x + 4 * u, p.r.y + 30 * u, x, p.r.y + 38 * u, x - 4 * u, p.r.y + 30 * u], t.b, '#14080a', 0.6 * u);
      }
    },
    corner: (c, _t, _s, i) => {
      ring(c, -2, -2, 8, '#8a94a4');
      if (i < 2) at(c, -8, -9, 13, -0.8, () => art.nordAxe(c));
    },
    crest: (c, t) => {
      at(c, -13, 0, 17, -0.75, () => art.nordAxe(c));
      at(c, 13, 0, 17, 0.75, () => art.nordAxe(c), -1);
      ring(c, 0, 2, 13, t.a, '#14080a');
      ring(c, 0, 2, 4, '#c8d2e0');
      for (let i = 0; i < 8; i++) disc(c, Math.cos((i / 8) * TAU) * 9.6, 2 + Math.sin((i / 8) * TAU) * 9.6, 1.2, '#e8eef6');
    },
  },
];

/** Cords crossing into diamonds down both sides. */
function netting(pen: Pen, color: string, reach: number): void {
  const { c, r, u, s } = pen;
  for (const dir of [-1, 1]) {
    const x0 = dir < 0 ? r.x : r.x + r.width;
    for (const phase of [0, 1]) {
      const pts: number[] = [];
      for (let i = 0; i <= 18; i++) {
        const y = r.y + (r.height * i) / 18;
        const sway = Math.sin(s * 3 - i * 0.5) * 1.4 * u;
        pts.push((i + phase) % 2 ? x0 + dir * reach * u + sway : x0 + dir * u, y);
      }
      lines(c, 'rgba(0,0,0,0.6)', 2 * u, pts);
      lines(c, color, u, pts);
    }
  }
}

const HOOPS: readonly Material[] = [
  {
    name: 'Parquet Floor', blurb: 'Championship hardwood with the lines painted on.',
    band: (p, t) => {
      beveled(p, WOOD);
      around(p, 44, 4, (i) => {
        const u = p.u;
        poly(p.c, [-3.4 * u, -6.6 * u, 3.4 * u, -6.6 * u, 3.4 * u, 6.6 * u, -3.4 * u, 6.6 * u], i % 2 ? 'rgba(255,214,150,0.28)' : 'rgba(90,44,6,0.22)', 'rgba(70,34,4,0.8)', 0.5 * u);
        for (let k = -1; k <= 1; k++) lines(p.c, 'rgba(80,40,6,0.45)', 0.4 * u, i % 2 ? [-3 * u, k * 4 * u, 3 * u, (k * 4 + 0.8) * u] : [k * 2 * u, -6 * u, (k * 2 + 0.6) * u, 6 * u]);
      });
      rail(p, 8.6, 1.3, '#ffffff');
      rail(p, -1.2, 2.2, t.a);
    },
    corner: (c, t) => {
      ring(c, -3, -3, 9, '#e07a24', '#3a1a04');
      at(c, -3, -3, 9, 0, () => art.basketball(c));
      c.strokeStyle = '#ffffff';
      c.lineWidth = 1.6;
      c.beginPath();
      c.arc(0, 0, 17, 0, Math.PI / 2);
      c.stroke();
      disc(c, 13, 13, 1.6, t.a);
    },
    crest: (c, _t, s) => at(c, 0, -1, 19, 0, () => art.hoop(c, Math.max(0, Math.sin(s * 1.6)) ** 6)),
  },
  {
    name: 'Rim and Net', blurb: 'The iron up top and the cords swaying.',
    band: (p, t) => (netting(p, '#ffffff', 13), rail(p, 1, 5, '#07060a'), rail(p, 1, 3, '#ff6a1a'), rail(p, 1.6, 0.8, '#ffd0a0'), rail(p, -2, 1, t.a)),
    corner: (c, t) => (ring(c, -2, -2, 7, '#ff6a1a', '#4a1800'), disc(c, -2, -2, 2.6, t.a)),
    crest: (c, t, s) => {
      plate(c, 46, 30, ['#e8f8ff', '#7ab4d8', '#cfeeff'], '#c8102e');
      lines(c, t.a, 1.6, [-10, -8, 10, -8, 10, 6, -10, 6, -10, -8]);
      oval(c, 0, 9, 17, 4.6, 'rgba(0,0,0,0)', '#ff6a1a', 3.4);
      at(c, 0, 4 + Math.abs(Math.sin(s * 2)) * -8, 8, s * 2, () => art.basketball(c));
    },
  },
  {
    name: 'Pebble Leather', blurb: 'Bound in game ball, seams and all.',
    band: (p, t) => {
      beveled(p, LEATHER);
      const { c, u } = p;
      around(p, 90, 4, (i) => {
        disc(c, 0, ((i % 3) - 1) * 3.6 * u, 0.8 * u, 'rgba(0,0,0,0.3)');
        disc(c, 2 * u, ((i % 2) * 2 - 1) * 2 * u, 0.6 * u, 'rgba(255,200,150,0.4)');
      });
      braid(p, 4, '#1c0e04', 4.6);
      stitches(p, 9);
      rail(p, -1.6, 1.4, t.a);
    },
    corner: (c, t, s, i) => (at(c, -3, -3, 12, s * (i % 2 ? 0.5 : -0.5), () => art.basketball(c)), disc(c, 9, 9, 1.8, t.a)),
    crest: (c, t, s) => {
      plate(c, 56, 16, LEATHER);
      at(c, 0, -3, 15, s * 0.7, () => art.basketball(c));
      for (const x of [-20, 20]) star(c, x, 0, 5, t.a, '#2a0e00');
    },
  },
  {
    name: 'Game Jersey', blurb: 'Mesh, piping and stitched trim.',
    band: (p, t) => {
      beveled(p, [t.a, t.a, '#1a1a22', t.a, t.a]);
      const { c, u } = p;
      around(p, 120, 4, (i) => {
        for (let k = -1; k <= 1; k++) disc(c, (i % 2) * u, k * 3.6 * u, 0.6 * u, 'rgba(0,0,0,0.4)');
      });
      rail(p, 9, 2.6, t.b);
      rail(p, 9, 0.8, '#ffffff');
      rail(p, -0.8, 2.6, t.b);
      stitches(p, 4, 'rgba(255,255,255,0.8)');
    },
    corner: (c, t) => (ring(c, -2, -2, 9, '#ffffff'), star(c, -2, -2, 7, t.a, t.d, 5, 0.45)),
    crest: (c, t) => {
      plate(c, 40, 28, [t.a, t.a, '#101018'], t.b);
      for (const [dx, dy, fill] of [[1.2, 1.6, '#000000'], [0, 0, '#ffffff']] as const) {
        c.font = '900 22px Impact, sans-serif';
        c.textAlign = 'center';
        c.textBaseline = 'middle';
        c.fillStyle = fill;
        c.fillText(String(10 + (t.tier * 7) % 88), dx, dy);
      }
    },
  },
  {
    name: 'Arena Lights', blurb: 'A shot clock overhead and the boards lit up.',
    band: (p, t) => {
      beveled(p, ['#3a404c', '#14161e', '#08090d', '#242834', '#0c0e14']);
      const { c, u, s } = p;
      around(p, 54, 4, (i) => {
        const on = (i + Math.floor(s * 14)) % 6 < 3;
        if (on) shine(c, 0, 0, 5 * u, t.ra, 0.9);
        disc(c, 0, 0, 1.8 * u, on ? t.a : '#2a2420');
      });
      rail(p, 9.4, 1, t.b);
      rail(p, -1.4, 1, t.a);
    },
    corner: (c, t, s, i) => {
      ring(c, -3, -3, 8, '#c8d0dc');
      shine(c, -3, -3, 22, t.ra, 0.4 + 0.3 * Math.sin(s * 4 + i * 1.6));
      star(c, -3, -3, 6, '#ffffff', undefined, 4, 0.2);
    },
    crest: (c, _t, s) => at(c, 0, -2, 19, 0, () => art.shotClock(c, String(24 - (Math.floor(s) % 24)))),
  },
  {
    name: 'Title Banner', blurb: 'Gold, rings and the banners from the rafters.',
    band: (p, t) => {
      beveled(p, GOLD);
      const { c, r, u, s } = p;
      for (const x of [r.x - 13 * u, r.x + r.width + 13 * u]) {
        const sway = Math.sin(s * 1.7 + x) * 1.6 * u;
        poly(c, [x - 7 * u, r.y + 8 * u, x + 7 * u, r.y + 8 * u, x + 7 * u + sway, r.y + 66 * u, x + sway, r.y + 76 * u, x - 7 * u + sway, r.y + 66 * u], t.a, '#e8c060', 1.4 * u);
        for (let i = 0; i < 3; i++) star(c, x + sway * (i / 4), r.y + (22 + i * 14) * u, 3.6 * u, '#ffffff');
      }
      around(p, 40, 4, (i) => i % 2 === 0 && disc(c, 0, 0, 1.6 * u, '#fff6cc', '#6a4408', 0.5 * u));
    },
    corner: (c, t, s) => {
      ring(c, -2, -2, 9, '#d9a32b', '#3a2400');
      oval(c, -2, -2, 5, 5, 'rgba(0,0,0,0)', '#fff2b8', 2.2);
      disc(c, -2, -7, 2.4, t.a, '#ffffff', 0.7);
      glint(c, -5, -6, 7 * Math.max(0, Math.sin(s * 3)));
    },
    crest: (c, _t, s) => (at(c, 0, -5, 18, 0, () => art.trophy(c)), glint(c, -9, -14, 9 * Math.max(0, Math.sin(s * 2.4)))),
  },
  {
    name: 'Laced Up', blurb: 'Criss-crossed laces on a clean sole.',
    band: (p, t) => {
      beveled(p, MARBLE);
      const { c, u } = p;
      around(p, 26, 4, () => {
        lines(c, '#08060a', 3.2 * u, [-6 * u, -5 * u, 6 * u, 5 * u], [-6 * u, 5 * u, 6 * u, -5 * u]);
        lines(c, t.a, 1.9 * u, [-6 * u, -5 * u, 6 * u, 5 * u], [-6 * u, 5 * u, 6 * u, -5 * u]);
        for (const y of [-5, 5]) disc(c, 6 * u, y * u, 1.4 * u, '#8a8fa0', '#20222a', 0.5 * u);
      });
      around(p, 70, 10.4, () => poly(c, [-1.4 * u, -1.6 * u, 1.4 * u, -1.6 * u, 0, 2 * u], '#3a3c46'));
    },
    corner: (c, t, _s, i) => (i < 2 ? ring(c, -2, -2, 7, t.a) : at(c, -4, -2, 14, 0, () => art.sneaker(c, t.a, t.b), i === 3 ? 1 : -1)),
    crest: (c, t, s) => {
      at(c, -13, 0 - Math.abs(Math.sin(s * 3)) * 3, 15, -0.2, () => art.sneaker(c, t.a, t.b), -1);
      at(c, 13, -Math.abs(Math.cos(s * 3)) * 3, 15, 0.2, () => art.sneaker(c, t.a, t.b));
    },
  },
  {
    name: 'Chain Net', blurb: 'Playground steel that rings when it drops.',
    band: (p, t) => {
      beveled(p, ['#4a4e58', '#22252c', '#101216', '#343842', '#181a20'], 3, 8);
      const { c, u } = p;
      around(p, 46, 4, (i) => {
        for (const [w, color] of [[2.8, '#08090c'], [1.6, i % 2 ? '#e8eef6' : '#8a94a8']] as const) {
          c.strokeStyle = color;
          c.lineWidth = w * u;
          c.beginPath();
          c.ellipse(0, 0, (i % 2 ? 5.4 : 2) * u, (i % 2 ? 3 : 4.4) * u, 0, 0, TAU);
          c.stroke();
        }
      });
      rail(p, -2, 1, t.a);
    },
    corner: (c, t) => (ring(c, -2, -2, 8, '#aab4c4'), ring(c, -2, -2, 3.4, t.a)),
    crest: (c, t, s) => {
      oval(c, 0, -8, 22, 6, 'rgba(0,0,0,0)', '#ff6a1a', 4);
      for (let i = 0; i <= 6; i++) {
        const x = -20 + i * 6.7;
        for (let k = 0; k < 3; k++) oval(c, x * (1 - k * 0.16) + Math.sin(s * 3 + k) * k, -3 + k * 6, 2, 3.4, 'rgba(0,0,0,0)', '#dfe6f2', 1.3);
      }
      disc(c, -23, -9, 2.4, t.a);
      disc(c, 23, -9, 2.4, t.a);
    },
  },
  {
    name: 'Glass Board', blurb: 'Tempered glass, a painted square and the padding.',
    band: (p, t) => {
      const { c, r, u, s } = p;
      rail(p, 4, 15, '#07060a');
      c.fillStyle = 'rgba(170,225,255,0.55)';
      fillBand(c, r, 10 * u, 2 * u, 6 * u);
      rail(p, 10.4, 2, '#dfe6f2');
      rail(p, -2, 1.6, '#ffffff');
      rail(p, 4, 1.6, t.a);
      lit(c, () => {
        for (let i = 0; i < 3; i++) {
          const k = frac(s * 0.22 + i / 3);
          const q = edge(r, k, -4 * u);
          streak(c, q.x - 12 * u, q.y + 12 * u, q.x + 12 * u, q.y - 12 * u, 5 * u, '255,255,255', 0.7);
        }
      });
      rivets(p, 4, 12, '#c8d0dc');
    },
    corner: (c, t) => {
      poly(c, [-13, -13, 14, -13, 14, -6, -6, -6, -6, 14, -13, 14], t.a, '#08060a', 1.4);
      lines(c, 'rgba(255,255,255,0.7)', 1.2, [-10, -10, 10, -10], [-10, -10, -10, 10]);
    },
    crest: (c, t, s) => {
      plate(c, 58, 14, [t.a, '#101018'], '#ffffff');
      at(c, 0, -3 - Math.abs(Math.sin(s * 3)) * 9, 9, s * 4, () => art.basketball(c));
    },
  },
  {
    name: 'Ball Rack', blurb: 'The whole rack, rolling round your card.',
    band: (p, t) => {
      beveled(p, IRON, 3, 6);
      rail(p, 10, 2.4, '#8a94a8');
      const { c, r, u, s } = p;
      for (let i = 0; i < 14; i++) {
        const q = edge(r, i / 14 + s * 0.035, -5 * u);
        sprite(c, q.x, q.y, 7.4 * u, s * 2 + i, () => art.basketball(c));
      }
      rail(p, -2.4, 1, t.a);
    },
    corner: (c, t) => (ring(c, -5, -5, 8, t.a), star(c, -5, -5, 6, '#ffffff')),
    crest: (c, t, s) => {
      for (let i = -1; i <= 1; i++) at(c, i * 17, -2 - Math.abs(Math.sin(s * 4 + i)) * 6, 10, s + i, () => art.basketball(c));
      lines(c, t.a, 3, [-28, 9, 28, 9]);
    },
  },
];

const RWB = ['#d4172a', '#ffffff', '#1d3a8a'];
/** Pleated half-rounds of cloth hung along the top or bottom. */
function bunting(c: C, x: number, y: number, r: number, s: number): void {
  for (let ringNo = 0; ringNo < 3; ringNo++) {
    const rr = r * (1 - ringNo * 0.3);
    c.beginPath();
    c.moveTo(x - rr, y);
    for (let i = 0; i <= 10; i++) {
      const a = Math.PI - (i / 10) * Math.PI;
      const wave = 1 + (i % 2 ? 0.06 : -0.03) + Math.sin(s * 2 + i) * 0.012;
      c.lineTo(x + Math.cos(a) * rr * wave, y + Math.sin(a) * rr * 0.8 * wave);
    }
    c.closePath();
    c.fillStyle = RWB[ringNo === 0 ? 0 : ringNo === 1 ? 1 : 2]!;
    c.fill();
    c.strokeStyle = 'rgba(0,0,0,0.5)';
    c.lineWidth = r * 0.04;
    c.stroke();
  }
  for (let i = 1; i < 6; i++) {
    const a = (i / 6) * Math.PI;
    lines(c, 'rgba(0,0,0,0.28)', r * 0.05, [x, y, x + Math.cos(a) * r, y + Math.sin(a) * r * 0.8]);
  }
  star(c, x, y + r * 0.12, r * 0.13, '#ffffff');
}
/** A twisted rope all the way round. */
function rope(pen: Pen, out: number, color: string, shade: string): void {
  const { c, u } = pen;
  rail(pen, out, 6.4, '#1a0e04');
  rail(pen, out, 4.8, color);
  around(pen, 90, out, () => lines(c, shade, 1.1 * u, [-1.6 * u, -2.4 * u, 1.6 * u, 2.4 * u]));
}

const USA: readonly Material[] = [
  {
    name: 'Bunting', blurb: 'Dressed for the parade, pleats and all.',
    band: (p, t) => {
      beveled(p, ['#3a5ac8', '#1d3a8a', '#0c1a46', '#2a4aa8', '#122464'], 3, 9);
      around(p, 34, 3, () => star(p.c, 0, 0, 2.4 * p.u, '#ffffff'));
      rail(p, 9.4, 1.8, '#d4172a');
      rail(p, -1.4, 1.4, t.a);
      const { c, r, u, s } = p;
      for (const x of [r.x + r.width * 0.2, r.x + r.width * 0.8]) bunting(c, x, r.y + r.height + 8 * u, 18 * u, s);
    },
    corner: (c, t, s, i) => {
      if (i < 2) bunting(c, -1, -6, 17, s);
      else (ring(c, -2, -2, 8, '#d4172a'), star(c, -2, -2, 6, '#ffffff'), disc(c, -2, -2, 1.6, t.a));
    },
    crest: (c, _t, s) => (bunting(c, -20, -4, 17, s), bunting(c, 20, -4, 17, s + 1), bunting(c, 0, -9, 23, s + 2)),
  },
  {
    name: 'Stars and Stripes', blurb: 'The flag itself, waving down both sides.',
    band: (p, t) => {
      const { c, r, u, s } = p;
      for (let i = 0; i < 6; i++) {
        const out = 11 - i * 2.2;
        const pts: number[] = [];
        for (let j = 0; j <= 140; j++) {
          const q = edge(r, j / 140, -out * u);
          const w = Math.sin(j * 0.33 - s * 4) * 1.5 * u;
          pts.push(q.x + q.nx * w, q.y + q.ny * w);
        }
        lines(c, i % 2 ? '#ffffff' : '#c8102e', 2.5 * u, pts);
      }
      rail(p, -2.6, 1.2, t.a);
    },
    corner: (c, _t, s, i) => {
      plate(c, 24, 20, ['#2a4ab0', '#1d2a6a', '#101a46'], '#ffffff');
      for (let k = 0; k < 9; k++) star(c, -7 + (k % 3) * 7, -6 + Math.floor(k / 3) * 6, 2.3 + Math.max(0, Math.sin(s * 3 + k + i)) * 0.9, '#ffffff');
    },
    crest: (c, _t, s) => (at(c, -14, -5, 17, -0.1, () => art.flag(c, s), -1), at(c, 14, -5, 17, 0.1, () => art.flag(c, s + 1)), ring(c, 0, 2, 7, '#d9a32b', '#3a2400'), star(c, 0, 2, 5, '#ffffff')),
  },
  {
    name: 'Marble Hall', blurb: 'White columns, a pediment and brass eagle.',
    band: (p, t) => {
      beveled(p, MARBLE);
      const { c, r, u } = p;
      for (const x of [r.x - 9 * u, r.x - 5.4 * u, r.x - 1.8 * u, r.x + r.width + 1.8 * u, r.x + r.width + 5.4 * u, r.x + r.width + 9 * u]) {
        lines(c, 'rgba(120,126,146,0.7)', 1.5 * u, [x, r.y + 8 * u, x, r.y + r.height - 8 * u]);
        lines(c, '#ffffff', 0.6 * u, [x + u, r.y + 8 * u, x + u, r.y + r.height - 8 * u]);
      }
      rail(p, 10, 1.4, '#c8a04a');
      rail(p, -1.6, 1.4, t.a);
    },
    corner: (c) => {
      plate(c, 24, 11, MARBLE, '#5a5e6e');
      oval(c, -8, 2, 4.4, 4.4, 'rgba(0,0,0,0)', '#8a8fa0', 1.8);
      oval(c, 8, 2, 4.4, 4.4, 'rgba(0,0,0,0)', '#8a8fa0', 1.8);
    },
    crest: (c, t, s) => {
      poly(c, [-36, 10, 0, -14, 36, 10], '#eef0f6', '#5a5e6e', 1.6);
      poly(c, [-27, 7, 0, -9, 27, 7], '#c8ccd8');
      at(c, 0, -10 + Math.sin(s * 2), 15, 0, () => art.eagle(c, Math.sin(s * 2.4)));
      star(c, 0, 4, 4, t.a, '#3a2400');
    },
  },
  {
    name: 'Tooled Leather', blurb: 'Saddle work, silver conchos and a lawman’s star.',
    band: (p, t) => {
      beveled(p, HIDE);
      const { c, u } = p;
      around(p, 28, 4, (i) => {
        c.strokeStyle = 'rgba(30,12,0,0.75)';
        c.lineWidth = u;
        c.beginPath();
        c.arc((i % 2 ? 1 : -1) * u, 0, 3.6 * u, 0.3, 5.2);
        c.stroke();
        disc(c, (i % 2 ? 1 : -1) * u, 0, u, '#d8a860');
      });
      stitches(p, 9.4);
      stitches(p, -1.4);
      rail(p, 11, 1, t.a);
    },
    corner: (c, t) => {
      ring(c, -2, -2, 9, '#dfe6f2');
      star(c, -2, -2, 7.4, '#aab4c4', '#2a2e38', 12, 0.7);
      ring(c, -2, -2, 3.2, t.a);
    },
    crest: (c, t, s) => {
      at(c, -24, 2, 11, -0.3, () => art.stetson(c));
      at(c, 24, 2, 11, 0.3, () => art.stetson(c), -1);
      star(c, 0, 0, 17, '#e8c060', '#4a3000', 6, 0.55);
      for (let i = 0; i < 6; i++) disc(c, Math.cos((i / 6) * TAU - Math.PI / 2) * 16, Math.sin((i / 6) * TAU - Math.PI / 2) * 16, 2.4, '#fff2b8', '#4a3000', 0.8);
      ring(c, 0, 0, 5, t.a);
      glint(c, -6, -7, 8 * Math.max(0, Math.sin(s * 2)));
    },
  },
  {
    name: 'Rope and Brass', blurb: 'Twisted hemp pinned with brass stars.',
    band: (p, t) => (beveled(p, [t.d, t.d, '#06060c', t.d, t.d], 3, 10), rope(p, 4.6, '#d8b478', '#7a5420'), rail(p, 10.4, 1.2, '#e8c060'), rail(p, -1.8, 1.2, t.a)),
    corner: (c, t) => (ring(c, -2, -2, 9, '#c89a34', '#3a2400'), star(c, -2, -2, 7.6, '#fff2b8', '#6a4408'), disc(c, -2, -2, 1.8, t.a)),
    crest: (c, t) => {
      c.strokeStyle = '#d8b478';
      for (const [w, color] of [[6, '#1a0e04'], [4, '#d8b478']] as const) {
        c.strokeStyle = color;
        c.lineWidth = w;
        c.beginPath();
        c.arc(-14, 0, 9, 0, TAU);
        c.moveTo(23, 0);
        c.arc(14, 0, 9, 0, TAU);
        c.stroke();
      }
      star(c, 0, -2, 15, '#ffd86b', '#4a3000');
      disc(c, 0, -1, 3, t.a, '#ffffff', 1);
    },
  },
  {
    name: 'Open Highway', blurb: 'Blacktop, a double line and the route shield.',
    band: (p, t) => {
      beveled(p, ['#4a4a52', '#2a2a30', '#141418', '#38383e', '#1c1c22']);
      const { c, u, s, r } = p;
      c.lineDashOffset = -s * u * 18;
      rail(p, 4, 1.8, '#ffd23f', [9, 7]);
      c.lineDashOffset = 0;
      rail(p, 9.2, 1, '#e8e8e8');
      rail(p, -1.4, 1, '#e8e8e8');
      for (let i = 0; i < 2; i++) {
        const q = edge(r, s * 0.09 + i * 0.5, -4 * u);
        shine(c, q.x, q.y, 9 * u, t.ra, 1);
        disc(c, q.x, q.y, 2.6 * u, t.a, '#ffffff', 0.8 * u);
      }
    },
    corner: (c, t) => (poly(c, [-12, 0, 0, -12, 12, 0, 0, 12], '#ffc72c', '#1a1400', 1.8), disc(c, 0, 0, 3.4, t.a, '#1a1400', 1)),
    crest: (c, t) => {
      poly(c, [-22, -15, -10, -12, 0, -17, 10, -12, 22, -15, 24, -2, 16, 12, 0, 18, -16, 12, -24, -2], '#f4f4f6', '#14141a', 2.4);
      poly(c, [-20, -11, 20, -11, 20, -5, -20, -5], '#14141a');
      c.fillStyle = '#14141a';
      c.font = '900 15px Impact, sans-serif';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText('66', 0, 5);
      disc(c, 0, -8, 2, t.a);
    },
  },
  {
    name: 'Verdigris', blurb: 'Harbor copper gone green, torch and crown.',
    band: (p, t) => {
      beveled(p, COPPER);
      around(p, 30, 4, (i) => {
        const u = p.u;
        lines(p.c, 'rgba(20,70,54,0.75)', 0.9 * u, [-4 * u, -5 * u, -4 * u, 4 * u, 0, 6 * u, 4 * u, 4 * u, 4 * u, -5 * u]);
        if (i % 3 === 0) disc(p.c, 0, 0, 1.6 * u, '#1a4436');
      });
      rail(p, 10, 1, '#d8fff0');
      rail(p, -1.6, 1.2, t.a);
    },
    corner: (c, t, s, i) => {
      ring(c, -2, -2, 8, '#6fc4a4', '#0c2a20');
      if (i < 2) at(c, -7, -13, 13, i ? 0.35 : -0.35, () => art.libertyTorch(c, s + i));
      disc(c, -2, -2, 2.4, t.a);
    },
    crest: (c, t) => {
      for (let i = 0; i < 7; i++) {
        const a = -Math.PI + 0.3 + (i / 6) * (Math.PI - 0.6);
        poly(c, [Math.cos(a - 0.13) * 14, 8 + Math.sin(a - 0.13) * 14, Math.cos(a) * 34, 8 + Math.sin(a) * 30, Math.cos(a + 0.13) * 14, 8 + Math.sin(a + 0.13) * 14], '#8fdcc0', '#0c2a20', 1.2);
      }
      plate(c, 34, 12, COPPER, '#0c2a20');
      for (let i = -2; i <= 2; i++) disc(c, i * 6, 0, 2, i ? '#1a4436' : t.a, '#d8fff0', 0.7);
    },
  },
  {
    name: 'Night of the Fourth', blurb: 'Gold rails and shells going off all round.',
    band: (p, t) => {
      beveled(p, ['#2a2a5a', '#12123a', '#06061e', '#1c1c48', '#0c0c2a'], 3, 7);
      rail(p, 7.6, 1.6, '#e8c060');
      rail(p, -1.4, 1.2, t.a);
      const { c, r, u, s } = p;
      lit(c, () => {
        for (let i = 0; i < 6; i++) {
          const k = frac(s * 0.6 + i / 6);
          const q = edge(r, frac(i * 0.381 + Math.floor(s * 0.6 + i / 6) * 0.217), -14 * u);
          const color = ['255,70,80', '255,255,255', '90,150,255', '255,210,80'][i % 4]!;
          for (let j = 0; j < 12; j++) {
            const a = (j / 12) * TAU;
            const far = (3 + k * 13) * u;
            streak(c, q.x + Math.cos(a) * far * 0.4, q.y + Math.sin(a) * far * 0.4 + k * k * 5 * u, q.x + Math.cos(a) * far, q.y + Math.sin(a) * far + k * k * 7 * u, 1.8 * u, color, 1 - k);
          }
        }
      });
    },
    corner: (c, t) => (ring(c, -2, -2, 7.4, '#e8c060', '#3a2400'), star(c, -2, -2, 5.6, t.a, '#ffffff')),
    crest: (c, _t, s) => {
      at(c, -17, 0, 13, -1.95, () => art.firework(c, '#d4172a'));
      at(c, 17, 0, 13, -1.2, () => art.firework(c, '#2a5ad0'));
      at(c, 0, -5 - Math.abs(Math.sin(s * 2)) * 3, 15, -1.57, () => art.firework(c, '#e8c060'));
    },
  },
  {
    name: 'Split Rail', blurb: 'Hand-hewn fence timber and iron nails.',
    band: (p, t) => {
      beveled(p, WOOD, 3, 9);
      around(p, 16, 4, (i) => {
        const u = p.u;
        lines(p.c, '#3a2004', 0.8 * u, [-11 * u, -3 * u, -2 * u, -1.6 * u, 10 * u, -3.4 * u], [-9 * u, 3.4 * u, 0, 2 * u, 11 * u, 3.6 * u]);
        oval(p.c, ((i % 3) - 1) * 4 * u, 0, 2.4 * u, 1.4 * u, 'rgba(90,50,10,0.6)', '#3a2004', 0.6 * u);
      });
      rivets(p, 4, 14, '#5a606e');
      rail(p, -1.4, 1.2, t.a);
    },
    corner: (c, _t, _s, i) => {
      plate(c, 22, 9, WOOD);
      plate(c, 9, 22, WOOD);
      disc(c, 0, 0, 2.6, '#8a94a8', '#14161c', 1);
      if (i < 2) at(c, -9, -10, 12, -0.8, () => art.woodAxe(c));
    },
    crest: (c, t) => {
      plate(c, 54, 20, WOOD, '#2a1400');
      at(c, 0, -1, 13, 0, () => art.bisonHead(c));
      for (const x of [-20, 20]) star(c, x, 0, 5, t.a, '#2a1400');
    },
  },
  {
    name: 'Bell Bronze', blurb: 'Cast bronze that still rings.',
    band: (p, t) => {
      beveled(p, ['#f4c078', '#b07428', '#5a3408', '#d89848', '#80501a', '#eab468', '#3a2004']);
      around(p, 36, 4, (i) => {
        const u = p.u;
        star(p.c, 0, 0, (i % 2 ? 1.6 : 2.8) * u, '#ffe0a8', '#4a2800');
      });
      rail(p, 9.6, 1.2, '#ffe0a8');
      rail(p, -1.4, 1.2, t.a);
    },
    corner: (c, t, s, i) => (at(c, -4, -4, 12, Math.sin(s * 2.4 + i) * 0.35, () => art.libertyBell(c)), disc(c, 9, 9, 1.8, t.a)),
    crest: (c, t, s) => {
      for (let i = 1; i <= 2; i++) {
        c.strokeStyle = `rgba(255,220,140,${1 - frac(s + i / 2)})`;
        c.lineWidth = 2;
        for (const side of [0, Math.PI]) {
          c.beginPath();
          c.arc(0, 0, 14 + frac(s + i / 2) * 18, side - 0.6, side + 0.6);
          c.stroke();
        }
      }
      at(c, 0, -2, 19, Math.sin(s * 2.4) * 0.22, () => art.libertyBell(c));
      disc(c, 0, 18, 2.4, t.a);
    },
  },
];

export const MATERIALS: Record<Exclude<Flavour, 'magic'>, readonly Material[]> = { scrolls: SCROLLS, hoops: HOOPS, usa: USA };

/** A material in its colours at a tier. */
export function paintThemed(m: Material, t: Trim): (pen: Pen, under: CanvasRenderingContext2D) => void {
  return (pen, under) => {
    const { c, r, u, s, rand } = pen;
    const cx = r.x + r.width / 2;
    const cy = r.y + r.height / 2;
    if (t.tier >= 4) oval(under, cx, cy, r.width * 0.84, r.height * 0.68, radial(under, cx, cy, r.height * 0.68, [[0.5, `rgba(${t.ra},${0.2 + (t.tier - 4) * 0.08})`], [1, `rgba(${t.ra},0)`]]));
    if (t.tier >= 7) {
      lit(under, () => {
        for (let i = 0; i < 14; i++) {
          const a = (i / 14) * TAU + s * 0.2;
          poly(under, [cx, cy, cx + Math.cos(a - 0.06) * r.width * 0.8, cy + Math.sin(a - 0.06) * r.width * 0.8, cx + Math.cos(a + 0.06) * r.width * 0.8, cy + Math.sin(a + 0.06) * r.width * 0.8], `rgba(${t.ra},0.3)`);
        }
      });
    }
    c.save();
    m.band(pen, t);
    c.restore();
    // Light running round the rim.
    if (t.tier >= 3) {
      lit(c, () => {
        for (let i = 0; i < (t.tier >= 6 ? 3 : 1); i++) {
          for (let k = 0; k < 8; k++) {
            const q = edge(r, s * 0.13 + i / 3 - k * 0.008, -4 * u);
            shine(c, q.x, q.y, (7 - k * 0.6) * u, k ? t.ra : '255,255,255', 0.75 - k * 0.08);
          }
        }
      });
    }
    if (t.tier >= 1) {
      for (let i = 0; i < 4; i++) {
        const right = i === 1 || i === 3;
        const low = i >= 2;
        c.save();
        c.translate(right ? r.x + r.width : r.x, low ? r.y + r.height : r.y);
        c.scale(right ? -u : u, low ? -u : u);
        m.corner(c, t, s, i);
        c.restore();
      }
    }
    if (t.tier >= 2) {
      c.save();
      c.translate(cx, r.y - 7 * u);
      const size = u * (0.9 + Math.min(4, t.tier - 2) * 0.05);
      c.scale(size, size);
      m.crest(c, t, s);
      c.restore();
    }
    if (t.tier >= 5) {
      for (let i = 0; i < 6 + t.tier; i++) {
        const q = edge(r, frac(rand[i]! + s * 0.04 * (i % 2 ? 1 : -1)), -u * (8 + 12 * rand[i + 20]!));
        glint(c, q.x, q.y, u * 5 * Math.max(0, Math.sin(s * (2 + rand[i + 40]!) + i * 2)), i % 3 ? t.ra : '255,255,255');
      }
    }
    if (t.tier >= 8) {
      lit(c, () => {
        c.lineWidth = 2 * u;
        for (let i = 0; i < 48; i++) {
          const q = edge(r, i / 48, -13 * u);
          const next = edge(r, (i + 1) / 48, -13 * u);
          c.strokeStyle = `hsla(${(i * 7.5 + s * 110) % 360},95%,68%,0.85)`;
          c.beginPath();
          c.moveTo(q.x, q.y);
          c.lineTo(next.x, next.y);
          c.stroke();
        }
      });
    }
  };
}
