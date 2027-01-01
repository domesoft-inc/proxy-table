// The big entrances (Epic and up). Each is a staged shot: the table darkens, something arrives,
// it lands with a flash, shockwave and cracks, and the air stays busy afterwards.
import { disc, glint, lines, lit, poly, radial, shine, sprite, star, streak, bolt, TAU, type C } from '../art/kit.js';
import * as art from '../art/things.js';
import { hexRgb } from '../auras/layers.js';
import type { Flavour } from '../packs/themes.js';
import type { GroundCosmetic, Rarity } from '../types.js';
import { out, part, pop, splash, type Splash } from './kit.js';

export interface Look {
  a: string;
  b: string;
  d: string;
  ra: string;
  rb: string;
  tier: number;
}
export const lookOf = (a: string, b: string, d: string, tier: number): Look => ({ a, b, d, ra: hexRgb(a), rb: hexRgb(b), tier });

/** When the blow lands, as a part of the whole. */
const HIT = 0.4;

export interface Scene {
  name: string;
  blurb: string;
  /** Behind everything, before and after the hit. */
  set?(fx: Splash, look: Look): void;
  /** The one that arrives. */
  act(fx: Splash, look: Look): void;
}

const floorOf = ({ r }: Splash): number => r.y + r.height;
const at = (c: C, x: number, y: number, size: number, angle: number, draw: () => void, flip = 1): void => sprite(c, x, y, size, angle, draw, flip);
const fading = (c: C, alpha: number, draw: () => void): void => {
  if (alpha <= 0.01) return;
  c.save();
  c.globalAlpha *= Math.min(1, alpha);
  draw();
  c.restore();
};
function ring(c: C, x: number, y: number, rx: number, ry: number, width: number, color: string): void {
  if (rx <= 0 || ry <= 0 || width <= 0) return;
  c.strokeStyle = color;
  c.lineWidth = width;
  c.beginPath();
  c.ellipse(x, y, rx, ry, 0, 0, TAU);
  c.stroke();
}
function smoke(c: C, fx: Splash, x: number, y: number, spread: number, size: number, rgb: string, alpha: number, seed: number): void {
  if (alpha <= 0.01 || size <= 0) return;
  for (let i = 0; i < 9; i++) {
    const a = fx.rand[seed + i]! * TAU;
    const r = size * (0.6 + fx.rand[seed + i + 9]!);
    const px = x + Math.cos(a) * spread * fx.rand[seed + i + 18]!;
    const py = y + Math.sin(a) * spread * 0.45 * fx.rand[seed + i + 27]!;
    disc(c, px, py, r, radial(c, px, py, r, [[0, `rgba(${rgb},${Math.min(1, alpha)})`], [1, `rgba(${rgb},0)`]]));
  }
}
/** A beam of light falling on the card. */
function beam(c: C, x: number, top: number, bottom: number, width: number, rgb: string, alpha: number): void {
  if (alpha <= 0.01 || width <= 0) return;
  lit(c, () => {
    const g = c.createLinearGradient(x, top, x, bottom);
    g.addColorStop(0, `rgba(${rgb},0)`);
    g.addColorStop(1, `rgba(${rgb},${Math.min(1, alpha)})`);
    poly(c, [x - width * 0.25, top, x + width * 0.25, top, x + width / 2, bottom, x - width / 2, bottom], g);
  });
}

// ---- the parts every big entrance shares -------------------------------------------------------

function darken(fx: Splash, look: Look): void {
  const { u, cx, cy, p, k } = fx;
  const amount = (0.45 + (look.tier - 4) * 0.08) * part(k, 0, 0.12) * (1 - part(k, 0.72, 0.95));
  const r = 330 * p;
  disc(u, cx, cy, r, radial(u, cx, cy, r, [[0, `rgba(2,2,8,${amount})`], [0.45, `rgba(2,2,8,${amount * 0.7})`], [1, 'rgba(2,2,8,0)']]));
  // Power drawn inward before the blow.
  if (k < HIT) {
    lit(u, () => {
      for (let i = 0; i < 16 + look.tier * 3; i++) {
        const a = fx.rand[i]! * TAU;
        const q = (fx.rand[i + 60]! + fx.s * 1.4) % 1;
        const far = (1 - q) * 210 * p + 40 * p;
        streak(u, cx + Math.cos(a) * (far + 36 * p), cy + Math.sin(a) * (far + 36 * p), cx + Math.cos(a) * far, cy + Math.sin(a) * far, 3.4 * p, i % 3 ? look.ra : look.rb, q * part(k, 0, 0.1));
      }
    });
    shine(u, cx, cy, (60 + 60 * part(k, 0, HIT)) * p, look.ra, 0.6 * part(k, 0.05, HIT));
  }
}

function slam(fx: Splash, look: Look): void {
  const { u, o, r, cx, cy, p, k, rand } = fx;
  if (k < HIT) return;
  const t = look.tier;
  const after = part(k, HIT, 1);
  const floor = floorOf(fx);
  // Cracks across the table.
  const grow = out(part(k, HIT, HIT + 0.12));
  for (let i = 0; i < 8 + t; i++) {
    let a = (i / (8 + t)) * TAU + rand[i]!;
    let x = cx;
    let y = cy;
    const pts = [x, y];
    for (let j = 0; j < 6; j++) {
      a += (rand[(i * 7 + j) % 180]! - 0.5) * 0.9;
      const step = (19 + t) * p * grow;
      x += Math.cos(a) * step;
      y += Math.sin(a) * step;
      pts.push(x, y);
    }
    const left = 1 - part(k, 0.66, 0.92);
    if (left > 0) {
      lines(u, `rgba(0,0,0,${0.85 * left})`, 7 * p * left, pts);
      lines(u, `rgba(${look.ra},${left})`, 2.6 * p * left, pts);
    }
  }
  // Rays behind, for the best.
  if (t >= 6) {
    lit(u, () => {
      const left = (1 - after) ** 2 * 0.34;
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * TAU + fx.s * 0.35;
        const far = 250 * p * out(part(k, HIT, HIT + 0.2));
        poly(u, [cx, cy, cx + Math.cos(a - 0.055) * far, cy + Math.sin(a - 0.055) * far, cx + Math.cos(a + 0.055) * far, cy + Math.sin(a + 0.055) * far], `rgba(${i % 2 ? look.rb : look.ra},${left})`);
      }
    });
  }
  // Shockwaves along the table.
  for (let i = 0; i < 2 + (t >= 6 ? 1 : 0) + (t >= 8 ? 1 : 0); i++) {
    const q = part(k, HIT + i * 0.05, HIT + 0.3 + i * 0.07);
    if (q <= 0 || q >= 1) continue;
    ring(u, cx, floor - 10 * p, (30 + 190 * out(q)) * p, (12 + 72 * out(q)) * p, (8 - 6 * q) * p, `rgba(${i % 2 ? look.rb : look.ra},${(1 - q) * 0.85})`);
    ring(o, cx, cy, (40 + 150 * out(q)) * p, (60 + 150 * out(q)) * p, (4 - 3 * q) * p, `rgba(255,255,255,${(1 - q) * 0.45})`);
  }
  // The flash and the card's own outline burning.
  const flash = 1 - part(k, HIT, HIT + 0.09);
  if (flash > 0) {
    shine(o, cx, cy, (130 + t * 14) * p, '255,255,255', flash * 0.95);
    glint(o, cx, cy, (170 + t * 12) * p * flash, look.rb, flash);
  }
  const burn = 1 - part(k, HIT, 0.8);
  if (burn > 0) {
    lit(o, () => {
      for (const [grown, width, alpha] of [[2, 9, 0.3], [1, 4, 0.8], [0, 1.6, 1]] as const) {
        o.strokeStyle = grown ? `rgba(${look.ra},${alpha * burn})` : `rgba(255,255,255,${burn})`;
        o.lineWidth = width * p;
        o.strokeRect(r.x - grown * p, r.y - grown * p, r.width + grown * 2 * p, r.height + grown * 2 * p);
      }
    });
    // A bright copy of the card's shape flying outward.
    const q = out(part(k, HIT, HIT + 0.22));
    if (q < 1) {
      o.strokeStyle = `rgba(${look.ra},${1 - q})`;
      o.lineWidth = 3 * p;
      o.strokeRect(cx - (r.width / 2) * (1 + q * 1.5), cy - (r.height / 2) * (1 + q * 1.5), r.width * (1 + q * 1.5), r.height * (1 + q * 1.5));
    }
  }
  // Debris thrown up and falling back.
  if (after < 0.7) {
    const q = after / 0.7;
    for (let i = 0; i < 14 + t * 4; i++) {
      const a = -Math.PI * rand[i + 100]!;
      const speed = (70 + rand[(i + 130) % 200]! * 150) * p;
      const x = cx + Math.cos(a) * speed * q * 1.3;
      const y = floor - 16 * p + Math.sin(a) * speed * q * 1.8 + 230 * p * q * q;
      const size = (2.5 + rand[(i + 150) % 200]! * 5) * p * (1 - q * 0.5);
      at(o, x, y, size, q * 9 + i, () => poly(o, [-50, -20, 0, -50, 45, -5, 15, 45, -35, 30], i % 3 ? look.d : look.a, look.b, 8));
    }
    smoke(o, fx, cx, floor, (50 + 90 * out(q)) * p, 17 * p, '150,140,135', 0.4 * (1 - q), 20);
  }
  // Embers that linger.
  lit(o, () => {
    for (let i = 0; i < 12 + t * 3; i++) {
      const q = (rand[(i + 40) % 200]! + fx.s * (0.25 + rand[(i + 70) % 200]! * 0.3)) % 1;
      const x = cx + (rand[(i + 90) % 200]! - 0.5) * 170 * p + Math.sin(fx.s * 3 + i) * 6 * p;
      const y = floor + 10 * p - q * 200 * p;
      shine(o, x, y, 5 * p, i % 2 ? look.ra : look.rb, Math.sin(q * Math.PI) * part(k, HIT, HIT + 0.1));
    }
  });
  if (t >= 8) {
    lit(o, () => {
      for (let i = 0; i < 40; i++) {
        const q = part(k, HIT + 0.04, 0.85);
        const a = (i / 40) * TAU + q * 1.4;
        const far = (60 + out(q) * 150) * p;
        glint(o, cx + Math.cos(a) * far, cy + Math.sin(a) * far * 1.2, 11 * p * (1 - q), ['77,255,240', '192,123,255', '255,79,195', '255,210,63'][i % 4]!);
      }
    });
  }
}

// ---- the scenes ----------------------------------------------------------------------------

/** Two broad wings behind a flyer, beating. */
function dragonWings(c: C, x: number, y: number, span: number, flap: number, hide: string, edge: string): void {
  for (const side of [-1, 1]) {
    const lift = Math.sin(flap) * 0.4;
    c.save();
    c.translate(x, y);
    c.scale((side * span) / 100, span / 100);
    c.rotate(-lift);
    poly(c, [8, 0, 40, -42, 100, -52, 82, -30, 96, -6, 70, -12, 74, 14, 48, 2, 46, 28, 28, 8, 10, 18], hide, edge, 3);
    lines(c, edge, 3.4, [8, 0, 40, -42, 100, -52], [40, -42, 96, -6], [40, -42, 74, 14], [40, -42, 46, 28]);
    c.restore();
  }
}
function dragonArrives(fx: Splash, look: Look, hide: string, dark: string, breath: boolean): void {
  const { o, u, r, cx, p, k, s } = fx;
  const come = out(part(k, 0.04, HIT));
  const leave = part(k, 0.8, 1);
  const y = r.y - 26 * p - (1 - come) * 220 * p - leave * 150 * p;
  const x = cx + (1 - come) * -130 * p;
  dragonWings(u, x, y - 4 * p, (125 + 25 * come) * p, s * 9, dark, look.a);
  // Neck.
  lines(o, dark, 24 * p, [x, y - 6 * p, x - 18 * p, y - 30 * p, x - 4 * p, y - 52 * p]);
  lines(o, hide, 16 * p, [x, y - 6 * p, x - 18 * p, y - 30 * p, x - 4 * p, y - 52 * p]);
  const roar = part(k, HIT - 0.06, HIT) * (1 - part(k, 0.66, 0.78));
  if (breath && roar > 0) {
    lit(o, () => {
      for (let i = 0; i < 60; i++) {
        const q = (i / 60 + s * 2.4) % 1;
        const px = x + (fx.rand[i]! - 0.5) * q * 150 * p;
        const py = y + 24 * p + q * 150 * p;
        const rr = (5 + q * 20) * p * roar;
        const rgb = q < 0.2 ? '255,255,255' : q < 0.6 ? look.ra : look.rb;
        disc(o, px, py, rr, radial(o, px, py, rr, [[0, `rgba(${rgb},0.8)`], [1, `rgba(${rgb},0)`]]));
      }
    });
  }
  at(o, x, y, (46 + 8 * roar) * p, 1.45, () => art.dragonHead(o, 0.15 + roar * 0.8, hide, dark, look.a));
  shine(o, x, y, 34 * p, look.ra, 0.4 * roar);
}

const MAGIC: readonly Scene[] = [
  {
    name: 'Wyrm Descent',
    blurb: 'A dragon drops out of the dark and breathes over the card.',
    act: (fx, look) => dragonArrives(fx, look, look.a, look.d, true),
  },
  {
    name: 'Sky Fall',
    blurb: 'A burning rock comes out of the sky and takes the table with it.',
    act(fx, look) {
      const { o, cx, cy, p, k, s } = fx;
      if (k < HIT) {
        const q = part(k, 0.08, HIT) ** 2;
        const x = cx + (1 - q) * 210 * p;
        const y = cy - (1 - q) * 270 * p;
        lit(o, () => {
          for (let i = 12; i >= 1; i--) streak(o, x + i * 17 * p, y - i * 22 * p, x, y, (44 - i * 2.6) * p, i % 2 ? look.ra : '255,150,50', 0.3);
        });
        shine(o, x, y, 62 * p, look.ra, 0.9);
        at(o, x, y, 40 * p, s * 8, () => art.meteor(o));
      } else {
        const q = part(k, HIT, 0.75);
        lit(o, () => {
          for (let i = 0; i < 26; i++) {
            const x = cx + (fx.rand[i]! - 0.5) * 170 * p;
            const high = (50 + fx.rand[i + 30]! * 90) * p * (1 - q);
            const base = floorOf(fx) - 6 * p;
            const wave = Math.sin(s * 14 + i) * 6 * p;
            poly(o, [x - 9 * p, base, x + wave, base - high, x + 9 * p, base], i % 2 ? `rgba(${look.ra},${0.55 * (1 - q)})` : `rgba(255,160,50,${0.55 * (1 - q)})`);
          }
        });
      }
    },
  },
  {
    name: 'Phoenix Ascension',
    blurb: 'The card burns, and something with wings rises out of it.',
    act(fx, look) {
      const { o, u, r, cx, p, k, s } = fx;
      const q = out(part(k, HIT, 0.82));
      beam(u, cx, r.y - 240 * p, floorOf(fx), 120 * p * part(k, 0.1, HIT) * (1 - part(k, 0.7, 0.9)), look.ra, 0.7);
      if (k < HIT) {
        for (let i = 0; i < 18; i++) {
          const a = s * 7 + (i / 18) * TAU;
          const far = (110 - 80 * part(k, 0, HIT)) * p;
          shine(o, cx + Math.cos(a) * far, r.y + r.height / 2 + Math.sin(a) * far * 1.3, 11 * p, i % 2 ? look.ra : look.rb, 0.9);
        }
        return;
      }
      const y = r.y + r.height / 2 - q * 118 * p;
      shine(u, cx, y, 130 * p, look.ra, 0.7 * (1 - part(k, 0.75, 1)));
      at(o, cx, y, (40 + 68 * pop(part(k, HIT, 0.58))) * p, 0, () => art.phoenix(o, s * 10));
    },
  },
  {
    name: 'Glacial Eruption',
    blurb: 'Ice bursts up through the table and then shatters.',
    act(fx) {
      const { o, u, r, cx, p, k } = fx;
      const base = floorOf(fx);
      const up = pop(part(k, HIT - 0.1, HIT + 0.04));
      const gone = part(k, 0.74, 0.92);
      for (let i = 0; i < 13; i++) {
        const side = (i - 6) / 6;
        const x = cx + side * 96 * p;
        const high = (58 + fx.rand[i]! * 46 + Math.abs(side) * 34) * p * up;
        const c = i % 3 === 0 || Math.abs(side) > 0.5 ? o : u;
        const rise = Math.abs(side) > 0.5 ? high : high * 0.55;
        if (gone <= 0) at(c, x, base - rise * 0.5, rise * 0.62, -1.57 + side * 0.42, () => art.iceShard(c));
        else {
          for (let j = 0; j < 4; j++) {
            const fall = gone * gone * 130 * p;
            at(o, x + (fx.rand[i * 4 + j]! - 0.5) * 90 * p * gone, base - rise * (j / 4) + fall, 12 * p * (1 - gone), gone * 6 + i + j, () => art.iceShard(o));
          }
        }
      }
      if (k < HIT) {
        for (let i = 0; i < 30; i++) {
          const y = r.y - 80 * p + ((fx.rand[i]! + fx.s * 0.9) % 1) * (r.height + 90 * p);
          glint(o, cx + (fx.rand[i + 40]! - 0.5) * 240 * p, y, 5 * p, '210,240,255', part(k, 0, 0.2));
        }
      }
      smoke(o, fx, cx, base, 110 * p, 22 * p, '200,235,255', 0.4 * part(k, HIT - 0.1, HIT) * (1 - gone), 60);
    },
  },
  {
    name: 'Stormcaller Throne',
    blurb: 'The sky gathers overhead and strikes until the card gives in.',
    act(fx, look) {
      const { o, u, r, cx, p, k, s, rand } = fx;
      const gather = part(k, 0, 0.25) * (1 - part(k, 0.76, 0.94));
      smoke(u, fx, cx, r.y - 78 * p, 120 * p, 36 * p, '38,40,62', 0.95 * gather, 80);
      smoke(u, fx, cx, r.y - 84 * p, 80 * p, 28 * p, look.ra, 0.35 * gather, 100);
      const flick = Math.floor(s * 16);
      const strikes = k < HIT ? (flick % 5 === 0 ? 1 : 0) : k < 0.72 ? 3 : 0;
      for (let i = 0; i < strikes; i++) {
        const tx = cx + (rand[(flick + i * 11) % 200]! - 0.5) * (i ? 190 : 20) * p;
        const ty = i ? floorOf(fx) : r.y + r.height * 0.3;
        bolt(o, cx + (rand[(flick + i * 23) % 200]! - 0.5) * 100 * p, r.y - 100 * p, tx, ty, rand, flick + i * 31, 60 * p, look.ra, (i ? 3 : 7) * p);
        shine(o, tx, ty, 30 * p, look.rb, 0.7);
      }
      if (k >= HIT && k < 0.8) {
        for (let i = 0; i < 6; i++) {
          const a = s * 5 + (i / 6) * TAU;
          const b = a + 0.8;
          bolt(o, cx + Math.cos(a) * 70 * p, r.y + r.height / 2 + Math.sin(a) * 90 * p, cx + Math.cos(b) * 70 * p, r.y + r.height / 2 + Math.sin(b) * 90 * p, rand, flick + i, 22 * p, look.rb, 2.4 * p);
        }
      }
    },
  },
  {
    name: 'Planar Rift',
    blurb: 'Space splits open behind the card and blades of light pour out.',
    set(fx, look) {
      const { u, cx, cy, p, k, s } = fx;
      const open = pop(part(k, 0.08, HIT)) * (1 - part(k, 0.76, 0.93));
      if (open <= 0) return;
      shine(u, cx, cy, 170 * p * open, look.ra, 0.8);
      poly(u, [cx, cy - 165 * p * open, cx + 44 * p * open, cy - 50 * p, cx + 92 * p * open, cy, cx + 40 * p * open, cy + 56 * p, cx, cy + 150 * p * open, cx - 48 * p * open, cy + 48 * p, cx - 88 * p * open, cy, cx - 36 * p * open, cy - 60 * p], '#05030c', look.a, 6 * p);
      for (let i = 0; i < 40; i++) {
        const a = (i / 40) * TAU * 3 + s * 1.8;
        const far = ((i / 40 + s * 0.3) % 1) * 74 * p * open;
        disc(u, cx + Math.cos(a) * far, cy + Math.sin(a) * far * 1.5, 1.8 * p, i % 2 ? look.a : '#ffffff');
      }
    },
    act(fx) {
      const { o, cx, cy, p, k } = fx;
      for (let i = 0; i < 8; i++) {
        const q = out(part(k, HIT - 0.05 + i * 0.012, HIT + 0.14 + i * 0.012));
        const a = -Math.PI / 2 + ((i - 3.5) / 8) * TAU * 0.93;
        const far = q * 108 * p;
        fading(o, q * (1 - part(k, 0.72, 0.88)), () => at(o, cx + Math.cos(a) * far, cy + Math.sin(a) * far * 1.15, 38 * p, a, () => art.crystalSword(o)));
      }
    },
  },
];

const SCROLLS: readonly Scene[] = [
  {
    name: 'Alduin’s Shadow',
    blurb: 'Black wings fill the sky, a roar, and the card is left burning.',
    set(fx) {
      const { u, cx, r, p, k, s } = fx;
      const sky = part(k, 0, 0.2) * (1 - part(k, 0.75, 0.95));
      smoke(u, fx, cx, r.y - 70 * p, 150 * p, 40 * p, '90,20,10', 0.8 * sky, 80);
      for (let i = 0; i < 14; i++) {
        const q = (fx.rand[i]! + s * 0.9) % 1;
        const x = cx + (fx.rand[i + 20]! - 0.5) * 330 * p + q * 30 * p;
        streak(u, x - 18 * p, r.y - 150 * p + q * 280 * p, x, r.y - 120 * p + q * 280 * p, 4 * p, '255,120,30', sky);
      }
    },
    act: (fx, look) => dragonArrives(fx, look, '#2a2430', '#0c0a12', true),
  },
  {
    name: 'Thu’um of Force',
    blurb: 'The Voice hits like a wall: three words, three shockwaves.',
    act(fx, look) {
      const { o, u, r, cx, cy, p, k, s } = fx;
      const mouth = cy + 108 * p;
      // Three words of power carve themselves in, one at a time.
      const words = [[[-9, -12, -2, 12], [2, -12, 9, 4], [-9, 2, 9, 12]], [[-10, -10, 10, -10, -4, 12], [2, -2, 9, 12]], [[-9, 12, -2, -12, 5, 12], [8, -12, 8, 2]]];
      words.forEach((word, i) => {
        const born = part(k, 0.08 + i * 0.09, 0.16 + i * 0.09);
        if (born <= 0) return;
        const flying = out(part(k, HIT + i * 0.05, HIT + 0.24 + i * 0.05));
        const x = cx + (i - 1) * (58 + flying * 70) * p;
        const y = r.y - (34 + (i === 1 ? 14 : 0) + flying * 110) * p;
        fading(o, born * (1 - flying), () => {
          shine(o, x, y, 30 * p, look.ra, 0.9);
          o.save();
          o.translate(x, y);
          o.scale(p * (2 - born) * (1 + flying), p * (2 - born) * (1 + flying));
          for (const stroke of word) {
            lines(o, look.d, 5.4, stroke);
            lines(o, '#ffffff', 2.4, stroke);
          }
          o.restore();
        });
      });
      // The shout itself: rolling rings of air going up through the card.
      for (let i = 0; i < 9; i++) {
        const q = part(k, HIT - 0.04 + i * 0.028, HIT + 0.2 + i * 0.032);
        if (q <= 0 || q >= 1) continue;
        const y = mouth - out(q) * 250 * p;
        const wide = (24 + q * 150) * p;
        lit(o, () => {
          ring(o, cx, y, wide, wide * 0.3, (16 - 13 * q) * p, `rgba(${i % 2 ? look.ra : '190,225,255'},${(1 - q) * 0.75})`);
          ring(o, cx, y - 5 * p, wide * 0.92, wide * 0.26, 2 * p, `rgba(255,255,255,${1 - q})`);
        });
      }
      if (k >= HIT && k < 0.75) {
        for (let i = 0; i < 34; i++) {
          const q = (fx.rand[i]! + s * 2.2) % 1;
          const x = cx + (fx.rand[i + 40]! - 0.5) * (60 + q * 220) * p;
          streak(o, x, mouth - q * 240 * p, x, mouth - q * 240 * p - 34 * p, 2.6 * p, '220,240,255', (1 - q) * (1 - part(k, 0.6, 0.75)));
        }
      }
      shine(u, cx, mouth, 90 * p * part(k, 0.2, HIT) * (1 - part(k, 0.55, 0.7)), '190,225,255', 0.9);
    },
  },
  {
    name: 'Oblivion Gate',
    blurb: 'A Daedric gate grinds up out of the ground, full of fire.',
    set(fx, look) {
      const { u, cx, p, k, s } = fx;
      const rise = out(part(k, 0.06, HIT)) * (1 - part(k, 0.8, 0.96));
      if (rise <= 0) return;
      const base = floorOf(fx) + 14 * p;
      const top = base - 232 * p * rise;
      const mid = base - (base - top) * 0.55;
      const fire = part(k, 0.2, HIT);
      u.save();
      u.beginPath();
      u.ellipse(cx, mid, 66 * p, Math.max(1, (base - top) * 0.5), 0, 0, TAU);
      u.clip();
      disc(u, cx, mid, 170 * p, radial(u, cx, mid, 130 * p, [[0, '#fff0a0'], [0.25, '#ff7a14'], [0.65, '#a81604'], [1, '#2a0000']]));
      lit(u, () => {
        for (let i = 0; i < 70; i++) {
          const a = i * 0.7 + s * 3;
          const far = ((i / 70 + s * 0.45) % 1) * 110 * p;
          disc(u, cx + Math.cos(a) * far * 0.7, mid + Math.sin(a) * far, (3 + (i % 5) * 2) * p * fire, 'rgba(255,170,40,0.35)');
        }
      });
      u.restore();
      for (const side of [-1, 1]) {
        const x = cx + side * 66 * p;
        poly(u, [x + side * 34 * p, base, x + side * 26 * p, mid + 20 * p, x + side * 44 * p, mid - 26 * p, x + side * 14 * p, mid - 40 * p, x + side * 24 * p, top + 24 * p, x - side * 20 * p, top - 12 * p, x - side * 46 * p, top - 6 * p, x - side * 24 * p, top + 14 * p, x - side * 4 * p, top + 38 * p, x + side * 2 * p, mid, x - side * 14 * p, base], '#1a0c10', '#6a1a14', 3 * p);
        for (let i = 0; i < 4; i++) {
          const y = base - (base - top) * (0.2 + i * 0.19);
          poly(u, [x + side * 14 * p, y, x + side * (44 - i * 4) * p, y - 14 * p, x + side * 12 * p, y - 12 * p], '#241016', '#8a2418', 1.6 * p);
          shine(u, x + side * 8 * p, y + 6 * p, 9 * p, look.ra, 0.6 + 0.4 * Math.sin(s * 8 + i));
        }
      }
    },
    act(fx) {
      const { o, cx, p, k } = fx;
      smoke(o, fx, cx, floorOf(fx) + 8 * p, 130 * p, 20 * p, '60,20,14', 0.75 * part(k, 0.05, 0.2) * (1 - part(k, 0.5, 0.75)), 100);
      if (k > HIT) for (const side of [-1, 1]) at(o, cx + side * 80 * p, floorOf(fx) - 190 * p * out(part(k, HIT, 0.8)), 15 * p, side * fx.s * 4, () => art.skullWraith(o, fx.s + side));
    },
  },
  {
    name: 'Dragonsteel Oath',
    blurb: 'Two great axes swing in and a horned helm drops between them.',
    act(fx, look) {
      const { o, u, r, cx, cy, p, k } = fx;
      const swing = part(k, 0.12, HIT) ** 2;
      const leave = part(k, 0.82, 0.96);
      fading(o, part(k, 0.05, 0.14) * (1 - leave), () => {
        for (const side of [-1, 1]) {
          const a = -2.3 + swing * 3.05;
          const x = cx + side * (118 - 58 * swing) * p;
          const y = cy + (-90 + 86 * swing) * p;
          if (swing < 1) {
            for (let i = 1; i <= 4; i++) fading(o, 0.16, () => at(o, x + side * i * 14 * p, y - i * 12 * p, 66 * p, side * (a - i * 0.22), () => art.nordAxe(o), side));
          }
          at(o, x, y, 66 * p, side * a, () => art.nordAxe(o), side);
        }
      });
      const drop = part(k, HIT - 0.04, HIT + 0.08);
      fading(o, drop * (1 - leave), () => {
        const y = r.y - 30 * p - (1 - out(drop)) * 150 * p;
        shine(u, cx, y, 70 * p, look.ra, 0.8);
        at(o, cx, y, 42 * p, 0, () => art.hornedHelm(o));
      });
      if (k > HIT && k < 0.6) glint(o, cx, cy, 90 * p * (1 - part(k, HIT, 0.6)), '255,240,200');
    },
  },
  {
    name: 'Soul Tithe',
    blurb: 'Souls spiral down into a filling gem that bursts.',
    act(fx, look) {
      const { o, u, r, cx, cy, p, k, s } = fx;
      const top = r.y - 34 * p;
      if (k < HIT) {
        for (let i = 0; i < 10; i++) {
          const q = part(k, i * 0.012, 0.3 + i * 0.012);
          if (q <= 0 || q >= 1) continue;
          const spot = (n: number): [number, number] => {
            const a = (i / 10) * TAU + n * 5;
            const far = (1 - n) * 190 * p;
            return [cx + Math.cos(a) * far, top + Math.sin(a) * far * 0.9];
          };
          for (let j = 6; j >= 1; j--) {
            const [x0, y0] = spot(Math.max(0, q - j * 0.035));
            const [x1, y1] = spot(Math.max(0, q - (j - 1) * 0.035));
            lit(o, () => streak(o, x0, y0, x1, y1, (11 - j) * p, look.ra, 1 - j / 8));
          }
          const [x, y] = spot(q);
          shine(o, x, y, 13 * p, look.rb, 1);
        }
      }
      const gone = part(k, HIT, HIT + 0.03);
      const size = (16 + 30 * part(k, 0.05, HIT)) * p;
      shine(u, cx, top, size * 2.6, look.ra, 0.9 * (1 - part(k, HIT, 0.7)));
      if (gone < 1) at(o, cx + Math.sin(s * 40) * 2 * p * part(k, 0.3, HIT), top, size, 0, () => art.soulGem(o, look.a));
      else {
        const q = out(part(k, HIT, 0.72));
        for (let i = 0; i < 14; i++) {
          const a = (i / 14) * TAU;
          fading(o, 1 - q, () => at(o, cx + Math.cos(a) * q * 150 * p, top + Math.sin(a) * q * 150 * p + q * q * 60 * p, 13 * p, a + q * 6, () => art.soulGem(o, look.a)));
        }
        beam(u, cx, r.y - 240 * p, cy + 70 * p, 86 * p * (1 - q), look.ra, 0.9);
      }
    },
  },
  {
    name: 'Dwemer Awakening',
    blurb: 'Ancient gears mesh, the boiler vents, and the core fires.',
    set(fx) {
      const { u, cx, cy, p, k, s } = fx;
      const inn = out(part(k, 0.04, HIT));
      const leave = part(k, 0.82, 0.97);
      fading(u, 1 - leave, () => {
        const spin = k < HIT ? s * 1.4 : s * 5;
        for (const [dx, dy, size, way] of [[-74, -48, 52, 1], [78, -20, 44, -1], [-64, 62, 38, -1], [66, 74, 48, 1], [0, -96, 34, -1]] as const) {
          const far = 1 + (1 - inn) * 2.2;
          at(u, cx + dx * far * p, cy + dy * far * p, size * p, 0, () => art.dwemerGear(u, spin * way));
        }
      });
    },
    act(fx, look) {
      const { o, r, cx, p, k, s } = fx;
      const vent = part(k, 0.22, 0.34) * (1 - part(k, 0.7, 0.85));
      for (const side of [-1, 1]) {
        for (let i = 0; i < 9; i++) {
          const q = (i / 9 + s * 1.6) % 1;
          const x = cx + side * (56 + q * 80) * p;
          const y = floorOf(fx) - 26 * p - q * q * 70 * p;
          disc(o, x, y, (6 + q * 20) * p, radial(o, x, y, (6 + q * 20) * p, [[0, `rgba(230,235,240,${0.6 * vent * (1 - q)})`], [1, 'rgba(230,235,240,0)']]));
        }
      }
      const core = part(k, 0.15, HIT);
      const y = r.y - 26 * p;
      fading(o, core * (1 - part(k, 0.72, 0.86)), () => {
        at(o, cx, y, 26 * p, 0, () => art.dwemerGear(o, -s * 6));
        shine(o, cx, y, (20 + core * 22) * p, look.ra, 1);
        if (k >= HIT) beam(o, cx, y, floorOf(fx), 60 * p * (1 - part(k, HIT, 0.72)), look.ra, 0.9);
      });
    },
  },
];

/** A half court seen from above, lines drawing themselves out from the card. */
function court(fx: Splash, look: Look, grow: number, fade: number): void {
  const { u, cx, cy, p } = fx;
  fading(u, fade, () => {
    const w = 190 * p * grow;
    const h = 150 * p * grow;
    if (w <= 1) return;
    u.fillStyle = 'rgba(184,116,48,0.82)';
    u.fillRect(cx - w, cy - h, w * 2, h * 2);
    for (let i = -9; i <= 9; i++) lines(u, 'rgba(90,48,10,0.4)', 1.4 * p, [cx + (i / 10) * w, cy - h, cx + (i / 10) * w, cy + h]);
    u.strokeStyle = '#fff6e4';
    u.lineWidth = 3 * p;
    u.strokeRect(cx - w, cy - h, w * 2, h * 2);
    ring(u, cx, cy, 62 * p * grow, 62 * p * grow, 3 * p, '#fff6e4');
    ring(u, cx, cy, 26 * p * grow, 26 * p * grow, 3 * p, look.a);
    for (const side of [-1, 1]) {
      u.strokeStyle = look.a;
      u.strokeRect(cx + side * w - (side > 0 ? 62 * p * grow : 0), cy - 40 * p * grow, 62 * p * grow, 80 * p * grow);
      u.strokeStyle = '#fff6e4';
      u.beginPath();
      u.arc(cx + side * w, cy, 108 * p * grow, side > 0 ? Math.PI * 0.62 : -Math.PI * 0.38, side > 0 ? Math.PI * 1.38 : Math.PI * 0.38);
      u.stroke();
    }
  });
}
function spotlights(fx: Splash, alpha: number): void {
  const { u, cx, p, s } = fx;
  for (const side of [-1, 1]) {
    const foot = cx + side * Math.sin(s * 3) * 50 * p;
    const top = cx + side * 190 * p;
    fading(u, alpha, () => lit(u, () => poly(u, [top - 7 * p, floorOf(fx) - 310 * p, top + 7 * p, floorOf(fx) - 310 * p, foot + 62 * p, floorOf(fx), foot - 62 * p, floorOf(fx)], 'rgba(255,244,210,0.2)')));
    disc(u, top, floorOf(fx) - 310 * p, 9 * p, `rgba(255,250,230,${alpha})`);
  }
}
function confettiFall(fx: Splash, look: Look, alpha: number): void {
  const { o, r, cx, p, s, rand } = fx;
  if (alpha <= 0) return;
  for (let i = 0; i < 60; i++) {
    const q = (rand[i]! + s * (0.4 + rand[i + 60]! * 0.35)) % 1;
    const x = cx + (rand[i + 120]! - 0.5) * 320 * p + Math.sin(s * 5 + i) * 8 * p;
    const y = r.y - 130 * p + q * 290 * p;
    o.save();
    o.translate(x, y);
    o.rotate(s * 6 + i);
    fading(o, alpha, () => poly(o, [-4.4 * p, -2.2 * p, 4.4 * p, -2.2 * p, 4.4 * p, 2.2 * p, -4.4 * p, 2.2 * p], [look.a, look.b, '#ffffff', '#ffd23f'][i % 4]!));
    o.restore();
  }
}

const HOOPS: readonly Scene[] = [
  {
    name: 'Posterizer',
    blurb: 'Somebody rises over your card and tears the rim off it.',
    set: (fx, look) => (court(fx, look, out(part(fx.k, 0, 0.3)), 1 - part(fx.k, 0.8, 0.96)), spotlights(fx, part(fx.k, 0.05, 0.2) * (1 - part(fx.k, 0.75, 0.9)))),
    act(fx, look) {
      const { o, r, cx, p, k, s } = fx;
      const rimY = r.y - 34 * p;
      const shake = k > HIT ? Math.sin(s * 46) * 7 * p * (1 - part(k, HIT, 0.66)) : 0;
      const leave = part(k, 0.82, 0.97);
      fading(o, part(k, 0.04, 0.16) * (1 - leave), () => at(o, cx, rimY + shake, 68 * p, shake * 0.004, () => art.hoop(o, part(k, HIT, HIT + 0.1) * (1 - part(k, 0.6, 0.75)))));
      // The dunker's arm comes over the top and hammers it down.
      const q = part(k, 0.12, HIT) ** 2;
      const hang = part(k, HIT, 0.7);
      fading(o, part(k, 0.08, 0.16) * (1 - part(k, 0.68, 0.8)), () => {
        const x = cx + (1 - q) * 150 * p;
        const y = rimY - 40 * p - (1 - q) * 130 * p + Math.sin(q * Math.PI) * -30 * p + shake;
        if (q < 1) for (let i = 1; i <= 3; i++) fading(o, 0.2, () => at(o, x + i * 20 * p, y - i * 17 * p, 72 * p, -0.2, () => art.dunkArm(o, look.a, look.b)));
        at(o, x, y - hang * 6 * p, 72 * p, -0.2 + Math.sin(s * 8) * 0.04 * hang, () => art.dunkArm(o, look.a, look.b));
        if (q < 1) at(o, x - 24 * p, y - 6 * p, 23 * p, s * 9, () => art.basketball(o));
      });
      if (k >= HIT) {
        const drop = part(k, HIT, 0.62);
        const y = rimY + 14 * p + drop * drop * 190 * p - Math.abs(Math.sin(part(k, 0.62, 0.84) * Math.PI)) * 46 * p;
        at(o, cx, y, 27 * p, s * 8, () => art.basketball(o));
        // The backboard glass goes.
        const fly = out(part(k, HIT, 0.72));
        for (let i = 0; i < 22; i++) {
          const a = (i / 22) * TAU;
          fading(o, 1 - fly, () => at(o, cx + Math.cos(a) * (20 + fly * 170) * p, rimY - 20 * p + Math.sin(a) * fly * 120 * p + fly * fly * 80 * p, (7 + fx.rand[i]! * 9) * p, fly * 7 + i, () => poly(o, [-50, 30, -10, -50, 50, 10], 'rgba(200,240,255,0.75)', '#ffffff', 5)));
        }
      }
    },
  },
  {
    name: 'Final Horn',
    blurb: 'The clock runs out with the ball in the air. It drops.',
    set: (fx, look) => (court(fx, look, out(part(fx.k, 0, 0.25)), 1 - part(fx.k, 0.8, 0.96)), spotlights(fx, part(fx.k, 0.05, 0.2) * (1 - part(fx.k, 0.78, 0.92)))),
    act(fx, look) {
      const { o, r, cx, p, k, s } = fx;
      const rimX = cx + 34 * p;
      const rimY = r.y - 18 * p;
      fading(o, part(k, 0.02, 0.1) * (1 - part(k, 0.82, 0.95)), () => {
        at(o, rimX, rimY, 52 * p, 0, () => art.hoop(o, part(k, HIT, HIT + 0.08) * (1 - part(k, 0.55, 0.7))));
        at(o, cx - 66 * p, r.y - 64 * p, 40 * p, 0, () => art.shotClock(o, String(Math.max(0, Math.ceil((1 - part(k, 0, HIT)) * 3)))));
      });
      if (k > HIT && Math.floor(s * 10) % 2 === 0 && k < 0.6) shine(o, cx - 66 * p, r.y - 64 * p, 62 * p, '255,40,40', 0.9);
      const q = part(k, 0.04, HIT);
      const x = cx - 170 * p + (rimX - cx + 170 * p) * q;
      const y = floorOf(fx) - 30 * p + (rimY - floorOf(fx) + 30 * p) * q - Math.sin(q * Math.PI) * 140 * p;
      if (k < HIT) {
        for (let i = 1; i <= 5; i++) {
          const w = Math.max(0, q - i * 0.035);
          shine(o, cx - 170 * p + (rimX - cx + 170 * p) * w, floorOf(fx) - 30 * p + (rimY - floorOf(fx) + 30 * p) * w - Math.sin(w * Math.PI) * 140 * p, (16 - i * 2) * p, look.ra, 0.7);
        }
        at(o, x, y, 25 * p, q * 14, () => art.basketball(o));
      } else {
        const drop = part(k, HIT, 0.7);
        at(o, rimX, rimY + 16 * p + drop * drop * 170 * p, 25 * p * (1 - part(k, 0.68, 0.8)), s * 6, () => art.basketball(o));
        confettiFall(fx, look, part(k, HIT, HIT + 0.08) * (1 - part(k, 0.85, 1)));
      }
    },
  },
  {
    name: 'Banner Night',
    blurb: 'The trophy goes up, the lights swing and the confetti cannons fire.',
    set: (fx) => spotlights(fx, part(fx.k, 0.03, 0.18) * (1 - part(fx.k, 0.82, 0.95))),
    act(fx, look) {
      const { o, u, r, cx, p, k } = fx;
      const drop = out(part(k, 0.06, HIT));
      const leave = part(k, 0.84, 0.97);
      fading(u, 1 - leave, () => {
        for (const side of [-1, 1]) {
          const x = cx + side * 108 * p;
          const top = r.y - 130 * p - (1 - drop) * 140 * p;
          const sway = Math.sin(fx.s * 3 + side) * 4 * p;
          poly(u, [x - 30 * p, top, x + 30 * p, top, x + 30 * p + sway, top + 150 * p, x + sway, top + 176 * p, x - 30 * p + sway, top + 150 * p], look.a, '#ffd86b', 4 * p);
          for (let i = 0; i < 4; i++) star(u, x + sway * (i / 4), top + (26 + i * 33) * p, 10 * p, '#ffffff', look.d);
        }
      });
      const up = pop(part(k, HIT - 0.12, HIT + 0.06));
      fading(o, 1 - leave, () => {
        const y = r.y - 14 * p - up * 40 * p;
        shine(u, cx, y, 100 * p * up, '255,210,90', 0.9);
        at(o, cx, y, 54 * p * up, 0, () => art.trophy(o));
        glint(o, cx - 26 * p, y - 24 * p, 34 * p * Math.max(0, Math.sin(fx.s * 6)));
      });
      if (k >= HIT) confettiFall(fx, look, 1 - part(k, 0.85, 1));
    },
  },
  {
    name: 'Court Inferno',
    blurb: 'A ball on fire screams in and the floor goes up with it.',
    set: (fx, look) => court(fx, look, out(part(fx.k, HIT - 0.04, HIT + 0.14)), 1 - part(fx.k, 0.78, 0.94)),
    act(fx) {
      const { o, cx, cy, p, k, s, rand } = fx;
      const flame = (x: number, y: number, size: number, up: number): void => {
        lit(o, () => {
          for (let i = 0; i < 28; i++) {
            const q = (i / 28 + s * 2.6) % 1;
            const px = x + (rand[i]! - 0.5) * size * (1.6 - q);
            const py = y - q * size * up;
            const rr = size * 0.42 * (1 - q * 0.7);
            const rgb = q < 0.25 ? '255,240,170' : q < 0.6 ? '255,140,30' : '220,40,10';
            disc(o, px, py, rr, radial(o, px, py, rr, [[0, `rgba(${rgb},0.75)`], [1, `rgba(${rgb},0)`]]));
          }
        });
      };
      if (k < HIT) {
        const q = part(k, 0.08, HIT) ** 1.6;
        const x = cx - (1 - q) * 240 * p;
        const y = cy - (1 - q) * 210 * p - Math.sin(q * Math.PI) * 30 * p;
        lit(o, () => {
          for (let i = 10; i >= 1; i--) streak(o, x - i * 20 * p, y - i * 18 * p, x, y, (40 - i * 3) * p, '255,130,20', 0.35);
        });
        flame(x, y, 46 * p, 2.2);
        at(o, x, y, 28 * p, q * 18, () => art.basketball(o));
      } else {
        const q = part(k, HIT, 0.76);
        for (let i = -3; i <= 3; i++) flame(cx + i * 32 * p, floorOf(fx) - 6 * p, 34 * p * (1 - q), 3.2);
        const y = cy - Math.abs(Math.sin(q * Math.PI * 2)) * 110 * p * (1 - q);
        fading(o, 1 - part(k, 0.7, 0.82), () => at(o, cx, y, 30 * p, s * 9, () => art.basketball(o)));
      }
    },
  },
  {
    name: 'Double Crossover',
    blurb: 'Two hard crossovers, smoking soles and a court left spinning.',
    set: (fx, look) => court(fx, look, out(part(fx.k, 0, 0.2)), 1 - part(fx.k, 0.8, 0.96)),
    act(fx, look) {
      const { o, cx, cy, p, k, s } = fx;
      const floor = floorOf(fx);
      // The dribble crosses the card twice.
      const cross = part(k, 0.04, HIT);
      const x = cx + Math.sin(cross * Math.PI * 3) * 120 * p;
      const bounce = Math.abs(Math.cos(cross * Math.PI * 6));
      if (k < HIT) {
        for (let i = 1; i <= 6; i++) {
          const w = Math.max(0, cross - i * 0.025);
          shine(o, cx + Math.sin(w * Math.PI * 3) * 120 * p, floor - Math.abs(Math.cos(w * Math.PI * 6)) * 90 * p, (20 - i * 2) * p, look.ra, 0.6);
        }
        at(o, x, floor - bounce * 90 * p, 24 * p, s * 12, () => art.basketball(o));
      }
      for (const side of [-1, 1]) {
        const skid = out(part(k, side < 0 ? 0.08 : 0.22, side < 0 ? 0.3 : HIT));
        if (skid <= 0) continue;
        const sx = cx + side * (210 - 146 * skid) * p;
        fading(o, 1 - part(k, 0.74, 0.88), () => {
          for (let i = 0; i < 3; i++) lines(o, 'rgba(20,20,24,0.55)', 6 * p, [sx + side * 100 * p * skid, floor + (6 + i * 9) * p, sx, floor + (8 + i * 7) * p]);
          smoke(o, fx, sx + side * 30 * p, floor, 40 * p, 14 * p, '225,225,230', 0.6 * (1 - part(k, HIT, 0.7)), side < 0 ? 20 : 60);
          at(o, sx, floor - 24 * p, 40 * p, side * (1 - skid) * 0.5, () => art.sneaker(o, look.a, look.b), side);
        });
      }
      if (k >= HIT) {
        const q = part(k, HIT, 0.8);
        for (let i = 0; i < 5; i++) {
          const a = s * 7 + (i / 5) * TAU;
          fading(o, 1 - q, () => star(o, cx + Math.cos(a) * 60 * p, cy - 78 * p + Math.sin(a) * 16 * p, 11 * p, '#ffd23f', '#3a2400'));
        }
      }
    },
  },
];

/** The flag unrolling across behind the card. */
function banner(fx: Splash): void {
  const { u, cx, cy, p, k, s } = fx;
  const open = out(part(k, 0.04, HIT));
  fading(u, part(k, 0.02, 0.1) * (1 - part(k, 0.8, 0.95)), () => at(u, cx, cy - 34 * p, 150 * p * (0.3 + 0.7 * open), Math.sin(s * 2) * 0.03, () => art.flag(u, s * 1.4)));
}
/** One firework shell rising and breaking. */
function shell(fx: Splash, x: number, y: number, from: number, rgb: string, size: number): void {
  const { o, p, k, rand } = fx;
  const rise = part(k, from - 0.12, from);
  if (rise > 0 && rise < 1) {
    const at0 = floorOf(fx) + (y - floorOf(fx)) * out(rise);
    lit(o, () => streak(o, x, at0 + 36 * p, x, at0, 5 * p, '255,220,150', 1));
  }
  const q = part(k, from, from + 0.3);
  if (q <= 0 || q >= 1) return;
  shine(o, x, y, size * (1 - q), '255,255,255', (1 - q * 3) * 0.9);
  lit(o, () => {
    for (let i = 0; i < 28; i++) {
      const a = (i / 28) * TAU + rand[i]! * 0.2;
      const far = size * out(q) * (0.75 + rand[(i + 9) % 200]! * 0.45);
      const fall = q * q * 30 * p;
      streak(o, x + Math.cos(a) * far * 0.55, y + Math.sin(a) * far * 0.55 + fall * 0.5, x + Math.cos(a) * far, y + Math.sin(a) * far + fall, 4 * p, rgb, 1 - q);
      if (i % 4 === 0) glint(o, x + Math.cos(a) * far, y + Math.sin(a) * far + fall, 7 * p * (1 - q), '255,255,255');
    }
  });
}

const USA: readonly Scene[] = [
  {
    name: 'Eagle Stoop',
    blurb: 'A bald eagle stoops out of the sun, talons first.',
    set: (fx) => banner(fx),
    act(fx, look) {
      const { o, u, r, cx, p, k, s } = fx;
      const dive = part(k, 0.08, HIT) ** 2;
      const rise = out(part(k, HIT + 0.04, 0.8));
      const x = cx - (1 - dive) * 230 * p;
      const y = r.y + 20 * p - (1 - dive) * 250 * p - rise * 90 * p;
      shine(u, cx - 150 * p, r.y - 190 * p, 110 * p, '255,220,120', 0.8 * (1 - part(k, HIT, 0.6)));
      if (k < HIT) lit(o, () => {
        for (let i = -2; i <= 2; i++) streak(o, x - 130 * p, y - 140 * p + i * 26 * p, x - 30 * p, y - 30 * p + i * 12 * p, 6 * p, '255,255,255', 0.5 * dive);
      });
      fading(o, part(k, 0.06, 0.14) * (1 - part(k, 0.86, 0.98)), () => at(o, x, y, (78 + rise * 18) * p, (1 - dive) * 0.5, () => art.eagle(o, k < HIT ? 0.2 : s * 9)));
      if (k >= HIT) {
        const q = out(part(k, HIT, 0.75));
        for (let i = 0; i < 22; i++) {
          const a = fx.rand[i]! * TAU;
          fading(o, 1 - q, () => at(o, cx + Math.cos(a) * q * 150 * p + Math.sin(s * 4 + i) * 9 * p, r.y + Math.sin(a) * q * 80 * p + q * q * 120 * p, 13 * p, a + q * 3, () => {
            poly(o, [-50, 0, -10, -14, 50, -4, -6, 14], i % 3 ? '#4a2c14' : '#f4f0e4', '#1a0c04', 4);
          }));
        }
      }
    },
  },
  {
    name: 'Grand Finale',
    blurb: 'The flag unrolls and the whole barge of fireworks goes at once.',
    set: (fx) => banner(fx),
    act(fx) {
      const { r, cx, p } = fx;
      const reds = ['255,60,70', '255,255,255', '80,140,255', '255,205,70'];
      for (let i = 0; i < 9; i++) {
        const side = ((i * 5) % 9) - 4;
        shell(fx, cx + side * 36 * p, r.y - (20 + ((i * 7) % 5) * 27) * p, i < 3 ? 0.17 + i * 0.09 : HIT + (i - 3) * 0.06, reds[i % 4]!, (58 + (i % 3) * 22) * p);
      }
    },
  },
  {
    name: 'Cannon Salute',
    blurb: 'A field gun rolls in from each side and both fire on the mark.',
    set: (fx) => banner(fx),
    act(fx) {
      const { o, cx, cy, p, k, s } = fx;
      const roll = out(part(k, 0.04, 0.26));
      const floor = floorOf(fx);
      for (const side of [-1, 1]) {
        const recoil = k > 0.3 ? Math.sin(part(k, 0.3, 0.5) * Math.PI) * 22 * p : 0;
        const x = cx + side * (210 - 92 * roll) * p + side * recoil;
        fading(o, part(k, 0.03, 0.1) * (1 - part(k, 0.82, 0.96)), () => at(o, x, floor - 26 * p, 48 * p, side > 0 ? 0 : 0, () => { o.scale(-side, 1); art.cannon(o); }));
        const mouth = x - side * 46 * p;
        const q = part(k, 0.3, HIT);
        if (q > 0 && q < 1) {
          const bx = mouth + (cx - mouth) * q;
          const by = floor - 36 * p + (cy - floor + 36 * p) * q - Math.sin(q * Math.PI) * 40 * p;
          lit(o, () => streak(o, mouth, floor - 36 * p, bx, by, 15 * p, '255,160,60', 0.8));
          at(o, bx, by, 17 * p, s * 9, () => art.cannonball(o));
          shine(o, mouth, floor - 36 * p, 54 * p * (1 - q), '255,200,90', 1);
          glint(o, mouth, floor - 36 * p, 72 * p * (1 - q), '255,230,160');
        }
        smoke(o, fx, mouth, floor - 34 * p, 46 * p, 22 * p, '215,212,208', 0.75 * part(k, 0.3, 0.34) * (1 - part(k, 0.5, 0.82)), side < 0 ? 40 : 70);
      }
    },
  },
  {
    name: 'Lady Liberty',
    blurb: 'The torch rises behind the card and lights up the whole harbor.',
    set(fx) {
      const { u, cx, cy, p, k, s } = fx;
      const sky = part(k, 0, 0.2) * (1 - part(k, 0.8, 0.95));
      for (let i = 0; i < 26; i++) glint(u, cx + (fx.rand[i]! - 0.5) * 360 * p, cy - 40 * p - fx.rand[i + 30]! * 170 * p, 5 * p * Math.max(0, Math.sin(s * 3 + i)), '220,235,255', sky);
      fading(u, sky, () => {
        for (let row = 0; row < 4; row++) {
          const y = floorOf(fx) + (row * 12 - 6) * p;
          const pts: number[] = [];
          for (let i = 0; i <= 30; i++) pts.push(cx - 180 * p + i * 12 * p, y + Math.sin(i * 0.9 + s * 4 + row) * 5 * p);
          lines(u, row % 2 ? '#2a6a86' : '#4a9ab0', 7 * p, pts);
        }
      });
    },
    act(fx) {
      const { o, u, r, cx, p, k, s } = fx;
      const up = out(part(k, 0.06, HIT));
      const leave = part(k, 0.84, 0.97);
      const y = floorOf(fx) - up * 190 * p;
      const blaze = part(k, HIT, HIT + 0.12) * (1 - leave);
      lit(u, () => {
        for (let i = 0; i < 18; i++) {
          const a = -Math.PI + (i / 17) * Math.PI + Math.sin(s) * 0.05;
          const far = 280 * p * blaze;
          poly(u, [cx, y - 46 * p, cx + Math.cos(a - 0.04) * far, y - 46 * p + Math.sin(a - 0.04) * far, cx + Math.cos(a + 0.04) * far, y - 46 * p + Math.sin(a + 0.04) * far], `rgba(255,214,110,${0.42 * blaze})`);
        }
      });
      fading(o, part(k, 0.05, 0.14) * (1 - leave), () => at(o, cx, y, 66 * p, 0, () => art.libertyTorch(o, s * 1.6)));
      shine(o, cx, y - 56 * p, (26 + 60 * blaze) * p, '255,190,70', 0.9 * up * (1 - leave));
      if (k > HIT) for (let i = 0; i < 4; i++) shell(fx, cx + (i - 1.5) * 90 * p, r.y - (90 + (i % 2) * 40) * p, HIT + 0.08 + i * 0.07, ['255,60,70', '80,140,255'][i % 2]!, 50 * p);
    },
  },
  {
    name: 'Let Freedom Ring',
    blurb: 'The great bell swings and every strike shakes the table.',
    set: (fx) => banner(fx),
    act(fx) {
      const { o, r, cx, cy, p, k, s } = fx;
      const drop = out(part(k, 0.05, 0.28));
      const leave = part(k, 0.84, 0.97);
      const y = r.y - 34 * p - (1 - drop) * 200 * p;
      const swing = Math.sin(part(k, 0.24, 0.9) * Math.PI * 7) * 0.45 * (1 - part(k, 0.6, 0.9));
      fading(o, 1 - leave, () => {
        lines(o, '#5a3408', 7 * p, [cx - 70 * p, y - 46 * p, cx + 70 * p, y - 46 * p]);
        at(o, cx + Math.sin(swing) * 20 * p, y, 52 * p, swing, () => art.libertyBell(o));
      });
      // Each strike rolls out in gold.
      for (let i = 0; i < 6; i++) {
        const q = part(k, 0.3 + i * 0.08, 0.6 + i * 0.08);
        if (q <= 0 || q >= 1) continue;
        lit(o, () => ring(o, cx, y, (40 + out(q) * 190) * p, (34 + out(q) * 160) * p, (7 - 5 * q) * p, `rgba(255,210,100,${1 - q})`));
      }
      if (k > HIT) for (let i = 0; i < 14; i++) {
        const q = (i / 14 + s * 0.6) % 1;
        const a = fx.rand[i]! * TAU;
        fading(o, (1 - q) * (1 - leave), () => star(o, cx + Math.cos(a) * q * 130 * p, cy + Math.sin(a) * q * 110 * p, 8 * p, '#ffffff', '#2a4ab0'));
      }
    },
  },
  {
    name: 'Thundering Herd',
    blurb: 'The herd comes through, and the ground does not forgive.',
    act(fx, look) {
      const { o, u, r, cx, p, k, s } = fx;
      const floor = floorOf(fx);
      const sun = part(k, 0, 0.2) * (1 - part(k, 0.78, 0.94));
      fading(u, sun, () => {
        disc(u, cx, r.y - 10 * p, 96 * p, radial(u, cx, r.y - 10 * p, 96 * p, [[0, '#ffe9a0'], [0.55, '#ff8a2a'], [1, 'rgba(180,40,10,0)']]));
        poly(u, [cx - 190 * p, floor - 40 * p, cx - 120 * p, floor - 96 * p, cx - 70 * p, floor - 96 * p, cx - 30 * p, floor - 40 * p, cx + 50 * p, floor - 40 * p, cx + 84 * p, floor - 80 * p, cx + 140 * p, floor - 80 * p, cx + 190 * p, floor - 40 * p, cx + 190 * p, floor, cx - 190 * p, floor], '#5a2410', '#2a0c04', 3 * p);
      });
      for (let i = 0; i < 7; i++) {
        const q = part(k, 0.04 + i * 0.055, 0.46 + i * 0.055);
        if (q <= 0 || q >= 1) continue;
        const way = i % 2 ? -1 : 1;
        const x = cx + way * (q * 440 - 220) * p;
        const y = floor - (16 + (i % 3) * 22) * p - Math.abs(Math.sin(q * 30 + i)) * 12 * p;
        smoke(o, fx, x - way * 44 * p, floor - 4 * p, 34 * p, 19 * p, '170,120,70', 0.7, i * 13);
        at(o, x, y, (36 - (i % 3) * 4) * p, Math.sin(q * 30 + i) * 0.08 * way, () => art.bisonHead(o));
      }
      if (k >= HIT) {
        const q = out(part(k, HIT, 0.6));
        fading(o, 1 - part(k, 0.74, 0.9), () => at(o, cx, r.y - 38 * p, (108 - 62 * q) * p, Math.sin(s * 30) * 0.06 * (1 - q), () => art.bisonHead(o)));
        for (const side of [-1, 1]) star(o, cx + side * (40 + 40 * q) * p, r.y - 40 * p, 15 * p * (1 - part(k, 0.74, 0.9)), look.a, '#ffffff');
      }
    },
  },
];

export const SCENES: Record<Flavour, readonly Scene[]> = { magic: MAGIC, scrolls: SCROLLS, hoops: HOOPS, usa: USA };
export const sceneNamed = (name: string): Scene => Object.values(SCENES).flat().find((s) => s.name === name)!;

/** How long a staged entrance runs at each tier from Epic up. */
export const sceneMs = (tier: number): number => 2500 + (tier - 4) * 240;

export function paintScene(scene: Scene, look: Look): (fx: Splash) => void {
  return (fx) => {
    darken(fx, look);
    for (const step of [scene.set, (f: Splash) => slam(f, look), scene.act]) {
      if (!step) continue;
      fx.u.save();
      fx.o.save();
      step(fx, look);
      fx.o.restore();
      fx.u.restore();
    }
  };
}

export const cinema = (id: string, name: string, rarity: Rarity, blurb: string, scene: Scene, look: Look): GroundCosmetic => splash(id, name, rarity, blurb, sceneMs(look.tier), paintScene(scene, look));
