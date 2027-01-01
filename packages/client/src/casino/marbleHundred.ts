// A hundred more contraptions for the marble course, most of them with curves in: turning drums with
// cuts in them, funnels, half pipes and ski jumps. Two stand in every real race: the tumblers, which
// hold the whole field up, and the big squeeze, one funnel right across the course.
import type { Arc, Bar, Disc, Zone } from './marbleCourse.js';
import type { Contraption, Tools } from './marbleMore.js';

const TURN = Math.PI * 2;
const DOWN = Math.PI / 2;
const UP = -DOWN;
const each = (n: number): number[] => Array.from({ length: n }, (_, i) => i);

/** The tools, with places given as a share of the strip across and pixels down from its top. */
function kit(t: Tools) {
  /** Curves are drawn for a strip 600 wide and made smaller for a narrower one. */
  const u = Math.min(1.05, t.wide / 600);
  const X = (share: number): number => t.left + t.wide * share;
  const arc = (x: number, y: number, r: number, mid: number, half: number, more?: Partial<Arc>): void => t.arc(X(x), t.y + y, r * u, mid, half, more);
  const bar = (x: number, y: number, half: number, angle: number, more?: Partial<Bar>, kind: Bar['kind'] = 'ramp'): void => t.bar(kind, X(x), t.y + y, half * u, angle, more);
  const dot = (x: number, y: number, r: number, kind: Disc['kind'] = 'peg', more?: Partial<Disc>): void => t.disc(X(x), t.y + y, r, kind, undefined, more);
  const zone = (z: Zone): void => void t.course.zones.push(z);
  /** A ring with `cuts` ways in and out of it, each `wide` radians, turning. */
  const drum = (x: number, y: number, r: number, cuts: number, wide: number, spin: number, more?: Partial<Arc>): void => {
    const start = t.any();
    for (const k of each(cuts)) arc(x, y, r, start + (k * TURN) / cuts, Math.PI / cuts - wide / 2, { kind: 'drum', spin, ...more });
  };
  /** Blades crossed on one axle. */
  const wheel = (x: number, y: number, half: number, blades: number, spin: number): void => {
    const start = t.any();
    for (const k of each(blades)) bar(x, y, half, start + (k * Math.PI) / blades, { spin }, 'blade');
  };
  /** A quarter pipe off a wall: `from` -1 for the left. What falls down the wall shoots out across. */
  const pipe = (from: number, y: number, r: number, flat = 0.1, more?: Partial<Arc>): void => {
    const half = (Math.PI / 2 - flat) / 2;
    const mid = Math.PI - half;
    t.arc(from < 0 ? t.left + r * u : t.left + t.wide - r * u, t.y + y, r * u, from < 0 ? mid : Math.PI - mid, half, more);
  };
  /** Two sides falling to a hole, `hole` pixels wide whatever the strip. */
  const funnel = (x: number, y: number, reach: number, hole: number, slope: number, more?: Partial<Bar>, kind: Bar['kind'] = 'ramp'): void => {
    const long = (t.wide * reach - hole / 2) / Math.cos(slope);
    for (const way of [-1, 1]) t.bar(kind, X(x) + way * (hole / 2 + (t.wide * reach - hole / 2) / 2), t.y + y, long / 2, -way * slope, more);
  };
  /** A row of pegs right across. */
  const scatter = (y: number, gap = 90, r = 7): void => {
    for (let x = t.left + gap / 2; x < t.left + t.wide - 20; x += gap) t.disc(x + t.between(-12, 12), t.y + y + t.between(-7, 7), r, 'peg');
  };
  return { u, X, arc, bar, dot, zone, drum, wheel, pipe, funnel, scatter, side: t.side, any: t.any, between: t.between, sign: t.sign };
}
type Kit = ReturnType<typeof kit>;

const made = (title: string, hue: number, height: Contraption['height'], lay: (k: Kit, t: Tools) => void): Contraption => ({ title, hue, height, lay: (t) => lay(kit(t), t) });
/** In radians a second: slow enough to hold marbles up, quick enough to let them go. */
const SLOW = 0.95;

export const SQUEEZE = 'squeeze';
export const TUMBLERS = 'tumblers';

/** How steep the big funnel is, and how wide its mouth: room for a few marbles of any size abreast. */
const LEAN = 0.5;
const MOUTH = 78;
const deep = (wide: number): number => ((wide - MOUTH) / 2) * Math.tan(LEAN);

export const HUNDRED: Record<string, Contraption> = {
  [SQUEEZE]: made('THE BIG SQUEEZE', 46, (wide) => deep(wide) + 400, (_, t) => {
    const fall = deep(t.wide);
    const long = (t.wide - MOUTH) / 2 / Math.cos(LEAN);
    for (const way of [-1, 1]) {
      t.bar('ramp', t.mid + way * (MOUTH / 2 + (t.wide - MOUTH) / 4), t.y + 40 + fall / 2, long / 2, -way * LEAN);
      t.bar('ramp', t.mid + way * (MOUTH / 2), t.y + 40 + fall + 30, 30, DOWN);
    }
    // Out of the mouth and over a hill of pegs, to spread the field again.
    for (const row of each(4)) for (const i of each(row + 1)) t.disc(t.mid + (i - row / 2) * 76, t.y + fall + 165 + row * 58, row ? 9 : 20, row ? 'peg' : 'bumper');
  }),
  [TUMBLERS]: made('THE TUMBLERS', 200, (wide) => wide * 1.24 + 30, (_, t) => {
    // Staggered and all but touching, so that the way down is through them.
    const r = t.wide * 0.262;
    for (const row of each(4)) {
      const left = row % 2 === (t.side < 0 ? 0 : 1);
      const start = t.any();
      for (const k of each(2)) t.arc(t.left + (left ? r + 4 : t.wide - r - 4), t.y + r + 20 + row * r * 0.93, r, start + k * Math.PI, DOWN - 0.34, { kind: 'drum', spin: SLOW * (left ? 1 : -1) });
    }
  }),

  // ---- drums ----
  twindrums: made('TWIN DRUMS', 265, 360, (k) => {
    for (const i of each(2)) k.drum(0.26 + i * 0.48, 175, 128, 2, 0.75, i ? SLOW : -SLOW);
  }),
  bigdrum: made('THE GREAT DRUM', 24, 520, (k) => {
    k.drum(0.5, 255, 225, 3, 0.5, SLOW * 0.75 * k.side);
    k.dot(0.5, 255, 24, 'bumper');
  }),
  dolls: made('RUSSIAN DOLLS', 330, 480, (k) => {
    k.drum(0.5, 235, 205, 3, 0.5, 0.7 * k.side);
    k.drum(0.5, 235, 112, 2, 0.95, -1.1 * k.side);
  }),
  washer: made('WASHING MACHINE', 190, 440, (k) => {
    k.drum(0.5, 215, 180, 2, 0.6, 0.8 * k.side);
    k.wheel(0.5, 215, 75, 2, -2.2 * k.side);
  }),
  drumsteps: made('DRUM STAIRS', 130, 560, (k) => {
    for (const i of each(3)) k.drum(k.side < 0 ? 0.2 + i * 0.3 : 0.8 - i * 0.3, 115 + i * 160, 92, 2, 0.95, SLOW * (i % 2 ? -1 : 1));
  }),
  bubbles: made('BUBBLES', 180, 420, (k) => {
    for (const [x, y] of [[0.15, 80], [0.5, 110], [0.85, 80], [0.32, 255], [0.68, 255], [0.1, 340], [0.9, 340]] as const) k.drum(x, y, 62, 2, 1.25, k.sign() * 1.2);
  }),
  mouths: made('HUNGRY MOUTHS', 50, 420, (k) => {
    for (const [x, y, way] of [[0.25, 110, 0], [0.75, 110, Math.PI], [0.5, 290, DOWN]] as const) k.arc(x, y, 85, way + Math.PI, Math.PI - 0.6, { kind: 'drum', flap: { reach: 1.5, rate: 1.3, phase: k.any() } });
  }),
  gyro: made('GYROSCOPE', 285, 460, (k) => {
    for (const i of each(3)) k.drum(0.5, 225, 70 + i * 65, 2 + i, 1.15 - i * 0.28, (i % 2 ? -0.9 : 0.9) * k.side);
  }),
  rollingdrums: made('ROLLING DRUMS', 95, 480, (k) => {
    for (const i of each(2)) k.drum(0.5, 120 + i * 215, 92, 2, 1, i ? -1.1 : 1.1, { slide: { reach: 130 * k.u, rate: 0.8, phase: i * Math.PI } });
  }),
  drumlift: made('DRUM LIFT', 155, 440, (k) => {
    for (const i of each(3)) k.drum(0.18 + i * 0.32, 215, 78, 2, 1.1, i % 2 ? 1 : -1, { bob: { reach: 85, rate: 0.9, phase: i * 2.1 } });
  }),
  combination: made('COMBINATION LOCK', 210, 460, (k) => {
    for (const i of each(3)) k.drum(0.5, 225, 205 - i * 62, 1, 1 + i * 0.3, (i % 2 ? -1 : 1) * (0.9 + i * 0.2));
  }),
  basket: made('TIPPING BASKETS', 32, 460, (k) => {
    for (const [x, y] of [[0.22, 90], [0.74, 130], [0.45, 300]] as const) k.arc(x, y, 82, DOWN, 1.35, { kind: 'drum', spin: k.sign() * 1.3 });
  }),
  sawdrum: made('DANGER DRUM', 2, 440, (k) => {
    k.drum(0.5, 215, 180, 3, 0.62, 0.8 * k.side);
    for (const i of each(2)) k.dot(0.5, 215, 17, 'saw', { orbit: { r: 80 * k.u, rate: -1.8 * k.side, phase: i * Math.PI } });
  }),
  magnetdrum: made('HYPNO DRUM', 300, 440, (k, t) => {
    k.drum(0.5, 215, 175, 2, 0.75, SLOW * k.side);
    k.zone({ kind: 'vortex', x: t.mid, y: t.y + 215, r: 150 * k.u, turn: k.side });
  }),
  yinyang: made('YIN YANG', 220, 440, (k) => {
    k.drum(0.5, 215, 185, 2, 0.7, 0.7 * k.side);
    for (const i of each(2)) k.dot(0.5, 215, 30, 'bumper', { orbit: { r: 85 * k.u, rate: 0.7 * k.side, phase: i * Math.PI } });
  }),

  // ---- funnels ----
  twinfunnel: made('DOUBLE FUNNEL', 205, 380, (k) => {
    for (const x of [0.25, 0.75]) k.funnel(x, 130, 0.245, 66, 0.62);
    k.wheel(0.25, 290, 42, 2, 1.8);
    k.wheel(0.75, 290, 42, 2, -1.8);
  }),
  funnelchain: made('FUNNEL CHAIN', 170, 620, (k) => {
    for (const i of each(3)) k.funnel(0.5 + (i % 2 ? 0.16 : -0.16) * k.side, 90 + i * 195, 0.3, 70, 0.55);
  }),
  trumpet: made('THE TRUMPET', 42, 460, (k, t) => {
    // Curved sides, steep at the top of the hole.
    const r = (t.wide / 2 - 40) / k.u;
    for (const way of [-1, 1]) t.arc(way < 0 ? t.left : t.left + t.wide, t.y + 50 + r * k.u, r * k.u, way < 0 ? UP / 2 : Math.PI - UP / 2, Math.PI / 4 - 0.02);
    k.dot(0.5, 60 + r * k.u + 60, 22, 'bumper');
  }),
  plughole: made('THE PLUGHOLE', 195, 420, (k, t) => {
    k.funnel(0.5, 120, 0.49, 110, 0.5);
    k.zone({ kind: 'vortex', x: t.mid, y: t.y + 225, r: 110, turn: k.side });
    k.drum(0.5, 320, 62, 2, 1.3, 1.3 * k.side);
  }),
  sieve: made('THE SIEVE', 78, 380, (k) => {
    for (const way of [-1, 1]) for (const i of each(3)) k.bar(0.5 + way * (0.43 - i * 0.145), 80 + i * 72, 29, -way * 0.5);
    k.dot(0.5, 300, 20, 'bumper');
  }),
  shaker: made('SHAKY FUNNEL', 350, 400, (k, t) => {
    k.funnel(0.5, 130, 0.36, 76, 0.55, { slide: { reach: t.wide * 0.1, rate: 2.2, phase: k.any() } }, 'slider');
    k.scatter(330, 85);
  }),
  bigtop: made('BIG TOP', 358, 420, (k) => {
    // A tent: funnel turned over, its peak shut.
    for (const way of [-1, 1]) k.bar(0.5 + way * 0.17, 130, 112, way * 0.5);
    for (const way of [-1, 1]) k.arc(0.5 + way * 0.36, 300, 62, DOWN - way * 0.5, 0.8, { flap: { reach: 0.8, rate: 1.4, phase: k.any() } });
    k.wheel(0.5, 300, 52, 2, 1.7 * k.side);
  }),
  fountain: made('FUNNEL FOUNTAIN', 187, 420, (k, t) => {
    k.funnel(0.5, 130, 0.48, 92, 0.52);
    k.zone({ kind: 'fan', x: t.mid - 46, y: t.y + 90, w: 92, h: 260, fx: 0, fy: -2100, beat: { period: 2.6, on: 0.8, phase: k.any() } });
    k.scatter(370, 80);
  }),
  drain: made('CORNER DRAIN', 225, 540, (k, t) => {
    for (const i of each(2)) t.shelf(i ? -k.side : k.side, t.y + 130 + i * 250, t.wide - 100, 0.34);
  }),
  valve: made('SAFETY VALVE', 14, 440, (k, t) => {
    k.funnel(0.5, 120, 0.48, 96, 0.5);
    t.bar('door', t.mid, t.y + 245, 50, 0.12 * k.side, { blink: { period: 2.2, open: 1.3, phase: k.any() } });
    k.drum(0.5, 350, 58, 2, 1.4, k.side);
  }),
  crown: made('THE CROWN', 52, 360, (k) => {
    for (const i of each(3)) k.funnel(0.17 + i * 0.33, 100, 0.155, 60, 0.75);
    for (const i of each(2)) k.dot(0.335 + i * 0.33, 250, 24, 'bumper');
  }),
  drumfunnel: made('DRUM IN THE DRAIN', 245, 520, (k) => {
    k.funnel(0.5, 115, 0.49, 150, 0.48);
    k.drum(0.5, 330, 105, 2, 0.95, SLOW * k.side);
  }),
  sidefunnels: made('SIDE POCKETS', 145, 420, (k) => {
    for (const i of each(3)) k.funnel(i % 2 ? 0.74 : 0.26, 80 + i * 130, 0.2, 64, 0.5);
  }),
  egg: made('EGG TIMER', 37, 500, (k) => {
    k.funnel(0.5, 120, 0.46, 74, 0.55);
    for (const way of [-1, 1]) k.arc(0.5 + way * 0.16, 360, 100, way < 0 ? Math.PI * 0.85 : Math.PI * 0.15, 0.75);
    k.dot(0.5, 300, 15, 'bumper');
  }),

  // ---- curved ramps ----
  skijump: made('SKI JUMP', 198, 420, (k, t) => {
    // Rocks a little, so that nothing comes to rest in the dip.
    t.arc(t.mid - k.side * t.wide * 0.08, t.y - 10, 250 * k.u, DOWN - k.side * 0.3, 0.62, { flap: { reach: 0.42, rate: 1.1, phase: k.any() } });
    k.scatter(350, 95);
  }),
  halfpipe: made('HALF PIPE', 258, 400, (k) => {
    k.pipe(-1, 60, 220, 0.16);
    k.pipe(1, 60, 220, 0.16);
    k.wheel(0.5, 345, 40, 2, 2);
  }),
  swoops: made('THE SWOOPS', 160, 560, (k) => {
    for (const i of each(3)) k.pipe((i % 2 ? 1 : -1) * k.side, 20 + i * 165, 165, 0.06);
  }),
  snake: made('THE SNAKE', 108, 600, (k) => {
    for (const i of each(4)) {
      const way = (i % 2 ? -1 : 1) * k.side;
      k.arc(0.5 - way * 0.14, 95 + i * 135, 105, way > 0 ? 2.5 : Math.PI - 2.5, 0.85);
    }
  }),
  luge: made('LUGE RUN', 188, 480, (k, t) => {
    t.shelf(k.side, t.y + 60, t.wide * 0.5, 0.6);
    k.pipe(-k.side, 130, 170, 0.02);
    k.bar(0.5 + k.side * 0.2, 400, 75, k.side * 0.35);
  }),
  waterfall: made('WATERFALL', 204, 460, (k) => {
    for (const i of each(5)) k.arc(k.side < 0 ? 0.1 + i * 0.19 : 0.9 - i * 0.19, 120 + i * 65, 58, UP + k.side * -0.75, 0.75);
  }),
  rollercoaster: made('ROLLER COASTER', 340, 440, (k) => {
    k.arc(0.24, 190, 95, UP, 1.1);
    k.arc(0.76, 190, 95, UP, 1.1);
    k.arc(0.5, 235, 62, DOWN, 1.1, { flap: { reach: 1, rate: 1.2, phase: k.any() } });
    k.scatter(390, 80);
  }),
  kickers: made('QUARTER KICKERS', 65, 480, (k) => {
    for (const i of each(4)) k.pipe(i % 2 ? 1 : -1, 50 + i * 100, 78, 0);
    for (const i of each(3)) k.dot(0.5, 110 + i * 130, 20, 'bumper');
  }),
  ess: made('S-BENDS', 275, 460, (k) => {
    for (const x of [0.25, 0.75]) {
      k.arc(x, 110, 72, Math.PI, 1.2);
      k.arc(x, 290, 72, 0, 1.2);
    }
  }),
  barrelroll: made('CORKSCREW', 312, 520, (k) => {
    for (const i of each(5)) k.arc(0.5, 90 + i * 85, 130, i * 1.25 * k.side, 0.55, { spin: 0.6 * k.side });
  }),
  slidepool: made('WATER SLIDE', 192, 460, (k, t) => {
    k.pipe(k.side, 40, 230, 0.12);
    k.zone({ kind: 'goo', x: t.left + (k.side < 0 ? t.wide * 0.5 : 0), y: t.y + 300, w: t.wide * 0.5, h: 80 });
    k.scatter(415, 85);
  }),
  rampchute: made('CANNONBALL RUN', 20, 480, (k, t) => {
    k.pipe(k.side, 30, 200, 0);
    k.zone({ kind: 'cannon', x: k.X(0.5 - k.side * 0.3), y: t.y + 330, r: 32, phase: k.any(), struck: -9 });
    k.dot(0.5 + k.side * 0.22, 385, 26, 'bumper');
  }),

  // ---- domes and bowls ----
  domes: made('THE DOMES', 166, 380, (k) => {
    for (const [x, y] of [[0.2, 120], [0.8, 120], [0.5, 210], [0.2, 320], [0.8, 320]] as const) k.arc(x, y, 62, UP, 1.25);
  }),
  rainbow: made('RAINBOW', 300, 400, (k) => {
    for (const i of each(3)) k.arc(0.5, 290, 75 + i * 62, UP + 0.5 * (i % 2 ? 1 : -1), 0.72);
  }),
  umbrellas: made('UMBRELLAS', 222, 420, (k) => {
    for (const [x, y] of [[0.25, 130], [0.75, 170], [0.48, 330]] as const) {
      k.arc(x, y, 76, UP, 1.05, { flap: { reach: 0.55, rate: 1.6, phase: k.any() } });
      k.dot(x, y, 10);
    }
  }),
  scales: made('DRAGON SCALES', 138, 400, (k) => {
    for (const row of each(3)) for (const i of each(4)) k.arc(0.11 + i * 0.24 + (row % 2) * 0.1, 95 + row * 115, 36, UP, 1.15);
  }),
  lilypads: made('LILY PADS', 122, 420, (k, t) => {
    for (const row of each(3)) k.arc(0.5, 190 + row * 110, 125, UP, 0.5, { slide: { reach: t.wide * 0.3, rate: 0.9 + row * 0.2, phase: k.any() } });
  }),
  igloos: made('IGLOOS', 186, 380, (k) => {
    for (const [x, y] of [[0.24, 170], [0.76, 290]] as const) {
      k.arc(x, y, 95, UP - 0.95, 0.6);
      k.arc(x, y, 95, UP + 0.95, 0.6);
    }
  }),
  jellyfish: made('JELLYFISH', 292, 440, (k) => {
    for (const i of each(3)) {
      const bob = { reach: 45, rate: 1.5, phase: i * 2 };
      k.arc(0.2 + i * 0.3, 170 + (i % 2) * 130, 55, UP, 1.4, { bob });
      for (const j of [-1, 1]) k.dot(0.2 + i * 0.3 + j * 0.04, 190 + (i % 2) * 130, 6, 'peg', { bob });
    }
  }),
  trampdomes: made('BOUNCY CASTLE', 335, 380, (k) => {
    for (const [x, y] of [[0.2, 150], [0.5, 110], [0.8, 150], [0.35, 300], [0.65, 300]] as const) k.arc(x, y, 48, UP, 1.1, { kind: 'spring' });
  }),
  rockingbowls: made('ROCKING BOWLS', 28, 460, (k) => {
    for (const [x, y] of [[0.27, 80], [0.73, 170], [0.35, 300]] as const) k.arc(x, y, 92, DOWN, 0.85, { flap: { reach: 1.1, rate: 1.3, phase: k.any() } });
  }),
  cradle: made('THE CRADLE', 212, 420, (k) => {
    k.arc(0.5, 60, 245, DOWN, 0.85, { flap: { reach: 0.65, rate: 1, phase: k.any() } });
    k.scatter(365, 75);
  }),
  sugarbowls: made('CRACKED BOWLS', 310, 440, (k) => {
    for (const [x, y] of [[0.26, 70], [0.74, 70], [0.5, 240]] as const) for (const way of [-1, 1]) k.arc(x, y, 105, DOWN + way * 0.88, 0.5);
  }),
  scoops: made('ICE CREAM SCOOPS', 345, 440, (k) => {
    for (const [x, y] of [[0.24, 120], [0.76, 120], [0.5, 310]] as const) for (const i of each(2)) k.arc(x, y, 80, i * Math.PI, 0.6, { spin: 1.5 * (x < 0.5 ? 1 : -1) });
  }),
  eyelids: made('WINKING EYES', 176, 380, (k) => {
    for (const i of each(2)) {
      k.arc(0.26 + i * 0.48, 190, 90, UP, 1.1, { blink: { period: 2.8, open: 1.2, phase: i * 1.4 } });
      k.dot(0.26 + i * 0.48, 200, 34, 'bumper');
    }
  }),
  armadillo: made('ARMADILLO', 34, 420, (k) => {
    for (const i of each(4)) k.arc(0.5, 300, 60 + i * 48, UP + (i % 2 ? 0.25 : -0.25), 0.85 - i * 0.1, { flap: { reach: 0.4, rate: 1.1 + i * 0.3, phase: i } });
  }),

  // ---- wheels ----
  waterwheel: made('WATER WHEEL', 200, 480, (k) => {
    for (const i of each(6)) k.arc(0.5, 235, 165, (i * TURN) / 6, 0.2, { spin: 0.9 * k.side });
    k.wheel(0.5, 235, 150, 3, 0.9 * k.side);
  }),
  ninjastars: made('NINJA STARS', 215, 400, (k, t) => {
    for (const row of each(2)) k.wheel(0.5 + (row ? 0.2 : -0.2), 110 + row * 170, 62, 3, 3 * (row ? 1 : -1));
    for (const i of each(2)) k.dot(0.5, 195, 14, 'saw', { slide: { reach: t.wide * 0.4, rate: 1.3, phase: i * Math.PI } });
  }),
  eggbeater: made('EGG BEATER', 58, 400, (k) => {
    for (const i of each(2)) k.wheel(0.36 + i * 0.28, 190, 92, 2, i ? -1.6 : 1.6);
  }),
  paddles: made('PADDLE STEAMER', 12, 420, (k) => {
    for (const i of each(2)) k.wheel(i ? 0.99 : 0.01, 130 + i * 140, 120, 3, i ? -1.3 : 1.3);
    k.drum(0.5, 200, 75, 2, 1.1, k.side);
  }),
  clocktower: made('CLOCK TOWER', 44, 460, (k) => {
    k.drum(0.5, 225, 195, 4, 0.42, 0.25 * k.side);
    k.bar(0.5, 225, 120, k.any(), { spin: 1.1 }, 'blade');
  }),
  whisks: made('FIVE WHISKS', 84, 420, (k) => {
    for (const [x, y] of [[0.16, 90], [0.84, 90], [0.5, 200], [0.16, 320], [0.84, 320]] as const) k.wheel(x, y, 54, 2, k.sign() * 2.2);
  }),
  lighthouse: made('LIGHTHOUSE', 56, 440, (k) => {
    k.dot(0.5, 220, 34, 'bumper');
    for (const i of each(2)) k.arc(0.5, 220, 130, i * Math.PI, 0.5, { spin: 1.2 * k.side });
    for (const i of each(3)) k.arc(0.5, 220, 195, (i * TURN) / 3, 0.35, { spin: -0.7 * k.side });
  }),
  carousel: made('CAROUSEL', 318, 420, (k) => {
    for (const i of each(5)) k.dot(0.5, 205, 20, i % 2 ? 'bumper' : 'peg', { orbit: { r: 150 * k.u, rate: 0.9 * k.side, phase: (i * TURN) / 5 } });
    k.drum(0.5, 205, 78, 2, 1.1, -k.side);
  }),
  pinwheels: made('PINWHEELS', 350, 420, (k) => {
    for (const [x, y] of [[0.26, 130], [0.74, 270]] as const) for (const i of each(4)) k.arc(x + Math.cos(i * DOWN) * 0.07, y + Math.sin(i * DOWN) * 42, 42, i * DOWN + 0.8, 0.9, { flap: { reach: 0.7, rate: 2, phase: 0 } });
  }),
  revolving: made('REVOLVING DOORS', 168, 400, (k) => {
    for (const i of each(3)) {
      k.wheel(0.18 + i * 0.32, 190, 66, 2, i % 2 ? -1.1 : 1.1);
      for (const way of [-1, 1]) k.arc(0.18 + i * 0.32, 190, 88, way < 0 ? Math.PI : 0, 0.45);
    }
  }),

  // ---- things that move ----
  excavators: made('EXCAVATORS', 48, 460, (k) => {
    for (const i of each(3)) k.arc(0.2 + i * 0.3, 190 + (i % 2) * 60, 60, DOWN, 1, { bob: { reach: 80, rate: 1.1, phase: i * 2 }, flap: { reach: 1.2, rate: 1.1, phase: i * 2 + 1.5 } });
  }),
  ferry: made('FERRY CROSSING', 208, 420, (k, t) => {
    for (const i of each(2)) k.arc(0.5, 30 + i * 175, 110, DOWN, 0.65, { slide: { reach: t.wide * 0.3, rate: 1, phase: i * Math.PI }, flap: { reach: 0.7, rate: 1.7, phase: k.any() } });
    k.scatter(370, 90);
  }),
  pianokeys: made('PIANO KEYS', 240, 360, (k) => {
    for (const i of each(8)) k.bar(0.065 + i * 0.125, 130 + (i % 2) * 90, 29, 0.16 * (i % 2 ? 1 : -1), { bob: { reach: 32, rate: 3, phase: i * 1.1 } }, 'slider');
  }),
  escalator: made('ESCALATOR', 118, 460, (k, t) => {
    for (const i of each(2)) t.bar('belt', k.X(0.5 + (i ? 0.13 : -0.13) * k.side), t.y + 110 + i * 190, t.wide * 0.33, (i ? -0.3 : 0.3) * k.side, { carry: (i ? -170 : 170) * k.side });
    k.wheel(0.5, 400, 46, 2, 1.8);
  }),
  typewriter: made('TYPEWRITER', 30, 380, (k) => {
    for (const row of each(3)) for (const i of each(6)) k.dot(0.08 + i * 0.165 + (row % 2) * 0.05, 75 + row * 105, 13, 'peg', { bob: { reach: 26, rate: 4, phase: i * 1.7 + row } });
  }),
  lava: made('LAVA LAMP', 8, 440, (k) => {
    for (const i of each(6)) k.dot(0.1 + i * 0.16, 215, 18, 'bumper', { bob: { reach: 130, rate: 0.7 + i * 0.09, phase: i * 1.9 }, grow: { by: 14, rate: 1.3, phase: i } });
  }),
  sharks: made('SHARK TANK', 202, 440, (k, t) => {
    for (const row of each(3)) {
      const slide = { reach: t.wide * 0.34, rate: 0.9 + row * 0.25, phase: row * 2 };
      k.arc(0.5, 120 + row * 125, 40, UP, 0.9, { slide });
      k.dot(0.5, 120 + row * 125, 15, 'saw', { slide });
    }
  }),
  gates: made('CASTLE GATES', 26, 460, (k) => {
    for (const row of each(2)) for (const way of [-1, 1]) k.arc(0.5 + way * 0.25, 120 + row * 190, 125, UP, 0.95, { blink: { period: 3, open: 1.3, phase: row * 1.5 + (way > 0 ? 0.7 : 0) } });
  }),
  metronomes: made('METRONOMES', 152, 400, (k) => {
    for (const i of each(4)) k.bar(0.14 + i * 0.24, 130 + (i % 2) * 135, 62, DOWN, { flap: { reach: 0.95, rate: 2, phase: i * 0.8 } }, 'flipper');
  }),
  windshield: made('WINDSCREEN WIPERS', 196, 420, (k) => {
    for (const i of each(2)) k.bar(0.28 + i * 0.44, 120 + i * 160, 125, 0, { flap: { reach: 1.1, rate: 1.1, phase: i * 1.5 } }, 'flipper');
  }),
  curtain: made('BEAD CURTAIN', 282, 400, (k) => {
    for (const i of each(7)) for (const j of each(4)) k.dot(0.08 + i * 0.14, 70 + j * 78, 7, 'peg', { slide: { reach: 8 + j * 9, rate: 1.7, phase: i * 0.6 } });
  }),
  crocodile: made('CROCODILE', 112, 420, (k) => {
    for (const way of [-1, 1]) {
      k.bar(0.5 + way * 0.26, 150, 92, -way * 0.28, { flap: { reach: 0.38 * way, rate: 1.6, phase: 0 } }, 'flipper');
      for (const i of each(3)) k.dot(0.5 + way * (0.1 + i * 0.14), 300, 11);
    }
  }),

  // ---- mazes and grids ----
  brickwall: made('BROKEN WALL', 16, 400, (k) => {
    for (const row of each(4)) for (const i of each(4)) if ((i + row) % 3 !== 1) k.bar(0.12 + i * 0.24 + (row % 2) * 0.1 - 0.03, 60 + row * 85, 38, 0.32 * (row % 2 ? 1 : -1));
  }),
  maze: made('THE MAZE', 250, 520, (k) => {
    const s = k.side;
    for (const [x, y, half, lean] of [[0.27, 70, 140, 0.3], [0.8, 175, 90, -0.3], [0.2, 260, 90, 0.3], [0.7, 360, 140, -0.3], [0.2, 455, 70, 0.3]] as const) k.bar(s < 0 ? x : 1 - x, y, half, -s * lean);
    k.bar(0.5, 205, 24, DOWN);
  }),
  waffle: made('WAFFLE IRON', 38, 400, (k) => {
    for (const row of each(4)) for (const i of each(4)) k.bar(0.13 + i * 0.24 + (row % 2) * 0.05, 65 + row * 85, 25, row % 2 ? 0.78 : -0.78);
  }),
  beehive: made('BEEHIVE', 47, 420, (k) => {
    for (const [x, y] of [[0.18, 90], [0.5, 90], [0.82, 90], [0.34, 220], [0.66, 220], [0.18, 345], [0.5, 345], [0.82, 345]] as const) for (const i of [0, 1]) k.arc(x, y, 50, i ? -0.25 : Math.PI + 0.25, 0.8);
  }),
  chutes: made('LAUNDRY CHUTES', 232, 420, (k) => {
    for (const i of each(5)) k.bar(0.1 + i * 0.2, 190, 105, DOWN + (i % 2 ? 0.28 : -0.28));
    k.scatter(360, 80);
  }),
  xylophone: made('XYLOPHONE', 90, 420, (k) => {
    for (const i of each(6)) k.bar(k.side < 0 ? 0.11 + i * 0.155 : 0.89 - i * 0.155, 330 - i * 48, 37, -k.side * 0.35, {}, 'spring');
  }),
  arrowheads: made('ARROWHEADS', 72, 420, (k) => {
    for (const [x, y] of [[0.25, 90], [0.75, 90], [0.5, 200], [0.25, 320], [0.75, 320]] as const) for (const way of [-1, 1]) k.bar(x + way * 0.05, y, 42, way * 0.9);
  }),
  anthill: made('ANTHILL', 22, 440, (k) => {
    for (const row of each(5)) for (const i of each(row + 1)) k.dot(0.5 + (i - row / 2) * 0.17, 60 + row * 78, 11 + (row % 2) * 4, row % 2 ? 'bumper' : 'peg');
  }),
  ribcage: made('THE RIBCAGE', 355, 480, (k) => {
    for (const i of each(4)) for (const way of [-1, 1]) k.arc(0.5 + way * 0.06, 95 + i * 95, 110, way < 0 ? Math.PI + 0.35 : -0.35, 0.5);
  }),
  venetian: made('VENETIAN BLINDS', 148, 420, (k) => {
    for (const row of each(3)) for (const i of each(5)) k.bar(0.1 + i * 0.2, 80 + row * 120, 45, 0.5, { flap: { reach: 0.95, rate: 1, phase: row * 1.4 } }, 'flipper');
  }),

  // ---- air, slime and machines ----
  windtower: made('UPDRAUGHT', 184, 440, (k, t) => {
    k.zone({ kind: 'fan', x: k.X(0.36), y: t.y + 60, w: t.wide * 0.28, h: 300, fx: 0, fy: -1500, beat: { period: 2.4, on: 1, phase: k.any() } });
    for (const way of [-1, 1]) for (const i of each(3)) k.arc(0.5 + way * 0.3, 90 + i * 115, 55, way < 0 ? 2.1 : Math.PI - 2.1, 0.6);
  }),
  jacuzzi: made('JACUZZI', 190, 420, (k, t) => {
    k.arc(0.5, 90, 215, DOWN - 0.72, 0.5);
    k.arc(0.5, 90, 215, DOWN + 0.72, 0.5);
    for (const i of each(3)) k.zone({ kind: 'push', x: k.X(0.25 + i * 0.25), y: t.y + 180, r: 70, beat: { period: 1.8, on: 0.7, phase: i * 0.6 } });
  }),
  swamp: made('THE SWAMP', 96, 440, (k, t) => {
    k.zone({ kind: 'goo', x: t.left, y: t.y + 120, w: t.wide, h: 90 });
    for (const i of each(4)) k.arc(0.14 + i * 0.24, 110 + (i % 2) * 130, 50, UP, 0.95, { bob: { reach: 16, rate: 1.6, phase: i } });
  }),
  railgun: made('SLINGSHOTS', 88, 460, (k, t) => {
    for (const i of each(2)) {
      const from = i ? -k.side : k.side;
      k.pipe(from, 20 + i * 190, 125, 0);
      k.zone({ kind: 'boost', x: from < 0 ? t.left + 105 * k.u : t.left + t.wide - 175 * k.u, y: t.y + 108 + i * 190, w: 70 * k.u, h: 30, fx: -from * 560, fy: -170, struck: -9 });
    }
  }),
  blackout: made('GRAVITY WELL', 262, 460, (k, t) => {
    k.zone({ kind: 'magnet', x: t.mid, y: t.y + 225, r: 180 * k.u, beat: { period: 2.6, on: 1.1, phase: k.any() } });
    k.drum(0.5, 225, 150, 3, 0.75, -SLOW * k.side);
  }),
  popcorn: made('POPCORN MAKER', 54, 420, (k) => {
    k.arc(0.5, 110, 200, DOWN - 0.65, 0.42, { kind: 'spring' });
    k.arc(0.5, 110, 200, DOWN + 0.65, 0.42, { kind: 'spring' });
    for (const way of [-1, 1]) k.dot(0.5 + way * 0.36, 90, 22, 'bumper');
  }),
  pinballtop: made('PINBALL TABLE', 325, 480, (k) => {
    for (const [x, y] of [[0.5, 80], [0.34, 165], [0.66, 165]] as const) k.dot(x, y, 29, 'bumper');
    for (const way of [-1, 1]) {
      k.bar(0.5 + way * 0.37, 290, 72, -way * 0.6);
      k.bar(0.5 + way * 0.15, 390, 48, -way * 0.3, { flap: { reach: 0.55 * way, rate: 3.2, phase: 0 } }, 'flipper');
    }
  }),
  moonbowl: made('MOON CRATERS', 236, 440, (k, t) => {
    k.zone({ kind: 'moon', x: t.left, y: t.y + 30, w: t.wide, h: 370, fx: 0, fy: -480 });
    for (const [x, y] of [[0.22, 110], [0.76, 170], [0.4, 290]] as const) for (const way of [-1, 1]) k.arc(x, y, 62, DOWN + way * 0.95, 0.4);
  }),
  sandwich: made('THE PRESS', 10, 420, (k) => {
    for (const i of each(3)) for (const way of [-1, 1]) k.bar(0.18 + i * 0.32, 190 + way * 52, 46, 0.3 * (i % 2 ? 1 : -1), { bob: { reach: 32, rate: 2, phase: i * 1.3 + (way < 0 ? Math.PI : 0) } }, 'slider');
    k.scatter(355, 90);
  }),
  knight: made('SWORD AND SHIELD', 218, 440, (k) => {
    k.arc(0.3, 150, 95, UP, 1.15, { flap: { reach: 0.5, rate: 1.2, phase: k.any() } });
    k.bar(0.74, 190, 105, k.any(), { spin: 1.4 * k.side }, 'blade');
    k.arc(0.34, 290, 70, DOWN, 0.6, { flap: { reach: 1, rate: 1.5, phase: k.any() } });
  }),
  threepointer: made('THREE POINTER', 27, 440, (k, t) => {
    // Two hoops to drop through, on the move, and a ball to knock about under them.
    for (const i of each(2)) for (const way of [-1, 1]) k.bar(0.5 + way * 0.085, 100 + i * 140, 26, DOWN + way * 0.25, { slide: { reach: t.wide * 0.26, rate: 1, phase: i * Math.PI } }, 'slider');
    for (const i of each(3)) k.dot(0.2 + i * 0.3, 350, 24, 'bumper');
  }),
  firework: made('CATHERINE WHEEL', 15, 440, (k) => {
    for (const i of each(6)) k.arc(0.5, 215, 60 + i * 24, i * 1.05, 0.5, { spin: 1.1 * k.side });
    k.dot(0.5, 215, 18, 'bumper');
  }),
  bookends: made('THE ACCORDION', 172, 420, (k, t) => {
    for (const i of each(3)) for (const way of [-1, 1]) k.arc(0.5 + way * 0.24, 110 + i * 110, 70, way < 0 ? 0 : Math.PI, 0.7, { slide: { reach: t.wide * 0.08 * way, rate: 1.5, phase: i * 1.2 } });
  }),
};
