// Fifty more contraptions for the marble course, one entry each: its name on the course, its colour,
// how much height it takes and how it is laid out. marbleCourse.ts shuffles them in with its own.
import type { Bar, Course, Disc, Zone } from './marbleCourse.js';

/** What a contraption is built with. Its strip runs `wide` across from `left`, its top at `y`. */
export interface Tools {
  course: Course;
  left: number;
  wide: number;
  y: number;
  mid: number;
  /** -1 or 1, for which way round this one is built. */
  side: number;
  between(a: number, b: number): number;
  sign(): number;
  /** A starting angle, so that no two move together. */
  any(): number;
  disc(x: number, at: number, r: number, kind: Disc['kind'], swing?: Disc['swing'], more?: Partial<Disc>): void;
  bar(kind: Bar['kind'], x: number, at: number, half: number, angle: number, more?: Partial<Bar>): void;
  shelf(from: number, at: number, long: number, slope: number, kind?: Bar['kind'], more?: Partial<Bar>): void;
  wheel(x: number, at: number, half: number): void;
}

interface Contraption {
  title: string;
  hue: number;
  height: number;
  lay(t: Tools): void;
}

const TURN = Math.PI * 2;
const zone = (t: Tools, z: Zone): void => void t.course.zones.push(z);
/** `n` numbers from 0. */
const each = (n: number): number[] => Array.from({ length: n }, (_, i) => i);
const at = (t: Tools, share: number): number => t.left + t.wide * share;
/** A row of pegs right across, to scatter what comes through. */
const scatter = (t: Tools, down: number, gap = 100): void => {
  for (let x = t.left + 50; x < t.left + t.wide - 30; x += gap) t.disc(x + t.between(-15, 15), t.y + down + t.between(-8, 8), 7, 'peg');
};
const upright = Math.PI / 2;

export const MORE = {
  spiral: { title: 'SPIRAL', hue: 260, height: 400, lay: (t) => {
    for (const i of each(22)) {
      const a = i * 0.62 * t.side;
      t.disc(t.mid + Math.cos(a) * (30 + i * 9), t.y + 200 + Math.sin(a) * (20 + i * 7), 8, 'peg');
    }
  } },
  galaxy: { title: 'GALAXY', hue: 285, height: 380, lay: (t) => {
    const rate = t.between(0.7, 1.1) * t.side;
    for (const arm of [0, Math.PI]) for (const i of each(4)) t.disc(t.mid, t.y + 190, 10, 'peg', undefined, { orbit: { r: 45 + i * 38, rate, phase: arm + i * 0.5 } });
    t.disc(t.mid, t.y + 190, 18, 'bumper');
  } },
  zigzag: { title: 'ZIGZAG', hue: 195, height: 440, lay: (t) => {
    for (const i of each(4)) t.shelf(i % 2 ? -t.side : t.side, t.y + 40 + i * 100, t.wide * 0.55, 0.3);
  } },
  chevrons: { title: 'CHEVRONS', hue: 40, height: 340, lay: (t) => {
    for (const row of each(2)) {
      for (const k of each(2)) {
        const x = at(t, 0.28 + 0.44 * k + (row ? 0.08 : -0.04));
        t.bar('ramp', x - 34, t.y + 90 + row * 150, 44, -0.6);
        t.bar('ramp', x + 34, t.y + 90 + row * 150, 44, 0.6);
      }
    }
  } },
  cups: { title: 'CATCH CUPS', hue: 20, height: 360, lay: (t) => {
    for (const [share, down] of [[0.27, 90], [0.72, 170], [0.4, 270]] as const) {
      t.bar('ramp', at(t, share) - 55, t.y + down, 40, 0.75);
      t.bar('ramp', at(t, share) + 55, t.y + down, 40, -0.75);
    }
  } },
  staircase: { title: 'STAIRCASE', hue: 215, height: 420, lay: (t) => {
    for (const i of each(5)) t.bar('ramp', at(t, t.side < 0 ? 0.12 + i * 0.18 : 0.88 - i * 0.18), t.y + 60 + i * 70, t.wide * 0.09, 0.12 * t.side);
  } },
  slalom: { title: 'SLALOM', hue: 185, height: 360, lay: (t) => {
    for (const row of each(3)) for (let x = at(t, 0.12) + (row % 2) * 45; x < at(t, 0.92); x += 90) t.bar('ramp', x, t.y + 70 + row * 110, 34, upright + 0.04 * t.sign());
  } },
  lanes: { title: 'LANES', hue: 155, height: 400, lay: (t) => {
    for (const i of [1, 2, 3]) t.bar('ramp', at(t, i / 4), t.y + 200, 150, upright);
    for (const lane of each(4)) for (const row of each(3)) t.disc(at(t, (lane + 0.5) / 4) + (row % 2 ? 22 : -22), t.y + 100 + row * 100, 9, lane % 2 ? 'peg' : 'bumper');
  } },
  ringfort: { title: 'RING FORT', hue: 330, height: 400, lay: (t) => {
    for (const i of each(12)) t.disc(t.mid + Math.cos((i / 12) * TURN) * 150, t.y + 200 + Math.sin((i / 12) * TURN) * 150, 8, 'peg');
    for (const i of each(3)) t.disc(t.mid + Math.cos((i / 3) * TURN) * 55, t.y + 200 + Math.sin((i / 3) * TURN) * 55, 22, 'bumper');
  } },
  smiley: { title: 'SMILEY', hue: 55, height: 380, lay: (t) => {
    t.disc(t.mid - 85, t.y + 100, 30, 'bumper');
    t.disc(t.mid + 85, t.y + 100, 30, 'bumper');
    for (const i of each(7)) t.disc(t.mid - 150 + i * 50, t.y + 220 + Math.sin((i / 6) * Math.PI) * 80, 9, 'peg');
  } },
  starwheel: { title: 'STAR WHEEL', hue: 45, height: 400, lay: (t) => {
    const spin = 0.9 * t.side;
    const start = t.any();
    for (const i of each(5)) t.bar('blade', t.mid, t.y + 200, Math.min(160, t.wide * 0.28), start + (i * Math.PI) / 5, { spin });
  } },
  crossfield: { title: 'CROSS FIELD', hue: 175, height: 340, lay: (t) => {
    for (const row of each(3)) {
      for (let x = at(t, 0.14) + (row % 2) * 70; x < at(t, 0.92); x += 140) {
        t.bar('ramp', x, t.y + 70 + row * 100, 22, 0);
        t.bar('ramp', x, t.y + 70 + row * 100, 22, upright);
      }
    }
  } },
  clockhands: { title: 'CLOCKWORK', hue: 35, height: 420, lay: (t) => {
    t.bar('blade', t.mid, t.y + 210, 170, t.any(), { spin: 0.5 * t.side });
    t.bar('blade', t.mid, t.y + 210, 100, t.any(), { spin: 2.2 * t.side });
    for (const i of each(8)) t.disc(t.mid + Math.cos((i / 8) * TURN) * 200, t.y + 210 + Math.sin((i / 8) * TURN) * 185, 7, 'peg');
  } },
  propellers: { title: 'PROPELLERS', hue: 205, height: 320, lay: (t) => {
    for (const i of each(4)) t.bar('blade', at(t, 0.14 + i * 0.24), t.y + 110 + (i % 2) * 110, 55, t.any(), { spin: (i % 2 ? -5 : 5) * t.side });
  } },
  scissors: { title: 'SCISSORS', hue: 0, height: 360, lay: (t) => {
    for (const [share, down] of [[0.3, 100], [0.7, 250]] as const) {
      const rate = t.between(2, 3);
      const phase = t.any();
      for (const way of [1, -1]) t.bar('flipper', at(t, share), t.y + down, t.wide * 0.14, way * 0.5, { flap: { reach: 0.45 * way, rate, phase } });
    }
  } },
  crusher: { title: 'CRUSHER', hue: 10, height: 380, lay: (t) => {
    for (const row of each(3)) {
      const rate = t.between(1.8, 2.6);
      const phase = t.any();
      for (const way of [1, -1]) t.bar('piston', at(t, 0.5 - way * 0.34), t.y + 70 + row * 115, t.wide * 0.11, way * 0.08, { slide: { reach: t.wide * 0.11 * way, rate, phase } });
    }
  } },
  elevators: { title: 'ELEVATORS', hue: 120, height: 440, lay: (t) => {
    for (const i of each(4)) t.bar('slider', at(t, 0.14 + i * 0.24), t.y + 210, t.wide * 0.085, 0.14 * (i % 2 ? 1 : -1), { bob: { reach: 130, rate: t.between(1, 1.8), phase: i * 1.6 } });
  } },
  wave: { title: 'THE WAVE', hue: 200, height: 360, lay: (t) => {
    for (const row of each(2)) for (const i of each(7)) t.bar('slider', at(t, 0.08 + i * 0.14), t.y + 110 + row * 150, t.wide * 0.042, 0, { bob: { reach: 45, rate: 2.4, phase: i * 0.8 + row * 3 } });
  } },
  pendulums: { title: 'PENDULUM WALL', hue: 230, height: 340, lay: (t) => {
    for (const i of each(6)) t.disc(at(t, 0.1 + i * 0.16), t.y + 230, 17, 'bumper', { length: 130, reach: 0.55, rate: 2.2, phase: i * 0.7 });
  } },
  wrecking: { title: 'WRECKING BALL', hue: 15, height: 420, lay: (t) => {
    t.disc(t.mid, t.y + 320, 58, 'hammer', { length: 270, reach: t.between(0.75, 0.95), rate: 1.3, phase: t.any() });
    scatter(t, 385, 120);
  } },
  ferris: { title: 'FERRIS WHEEL', hue: 310, height: 440, lay: (t) => {
    const rate = 0.8 * t.side;
    for (const i of each(6)) {
      const orbit = { r: 160, rate, phase: (i / 6) * TURN };
      for (const dx of [-24, 0, 24]) t.disc(t.mid + dx, t.y + 220, 10, 'peg', undefined, { orbit });
    }
    t.disc(t.mid, t.y + 220, 24, 'bumper');
  } },
  solar: { title: 'SOLAR SYSTEM', hue: 50, height: 440, lay: (t) => {
    t.disc(t.mid, t.y + 220, 42, 'bumper');
    for (const [r, size, rate] of [[95, 14, 1.9], [145, 20, 1.2], [200, 17, 0.7]] as const) t.disc(t.mid, t.y + 220, size, 'bumper', undefined, { orbit: { r, rate: rate * t.side, phase: t.any() } });
  } },
  atoms: { title: 'ATOMS', hue: 165, height: 340, lay: (t) => {
    for (const [share, down] of [[0.28, 110], [0.72, 230]] as const) {
      t.disc(at(t, share), t.y + down, 16, 'bumper');
      for (const [r, rate] of [[46, 3.4], [78, -2.2]] as const) for (const i of each(2)) t.disc(at(t, share), t.y + down, 9, 'peg', undefined, { orbit: { r, rate, phase: i * Math.PI + t.any() } });
    }
  } },
  breathing: { title: 'BREATHING BUMPERS', hue: 340, height: 360, lay: (t) => {
    for (const row of each(2)) for (const k of each(3)) t.disc(at(t, 0.2 + 0.3 * k + (row ? 0.08 : -0.04)), t.y + 100 + row * 160, 14, 'bumper', undefined, { grow: { by: 30, rate: 2.2, phase: t.any() } });
  } },
  balloons: { title: 'BALLOONS', hue: 355, height: 380, lay: (t) => {
    for (const [share, down] of [[0.25, 90], [0.75, 140], [0.5, 280]] as const) t.disc(at(t, share), t.y + down, 12, 'peg', undefined, { grow: { by: 55, rate: 1.1, phase: t.any() }, bob: { reach: 30, rate: 1.4, phase: t.any() } });
    scatter(t, 215);
  } },
  ghosts: { title: 'GHOST PEGS', hue: 250, height: 340, lay: (t) => {
    for (const row of each(5)) for (let x = at(t, 0.08) + (row % 2) * 30; x < at(t, 0.95); x += 60) t.disc(x, t.y + 50 + row * 60, 9, 'peg', undefined, { blink: { period: 2.4, open: 1.1, phase: row * 0.5 + x * 0.01 } });
  } },
  checkers: { title: 'CHECKERS', hue: 5, height: 340, lay: (t) => {
    for (const row of each(3)) for (const k of each(5)) t.disc(at(t, 0.12 + k * 0.19), t.y + 70 + row * 100, 24, 'bumper', undefined, { blink: { period: 2, open: 1, phase: (row + k) % 2 } });
  } },
  drawbridge: { title: 'DRAWBRIDGE', hue: 28, height: 340, lay: (t) => {
    const first = t.any();
    for (const row of each(2)) {
      for (const way of [-1, 1]) t.bar('door', t.mid + way * t.wide * 0.24, t.y + 110 + row * 140, t.wide * 0.235, -way * 0.18, { blink: { period: 3, open: 1.3, phase: first + row * 1.5 } });
    }
  } },
  shutters: { title: 'SHUTTERS', hue: 90, height: 360, lay: (t) => {
    for (const row of each(3)) for (const k of each(5)) t.bar('door', at(t, 0.1 + k * 0.2), t.y + 80 + row * 100, t.wide * 0.072, 0.1 * t.side, { blink: { period: 1.8, open: 0.8, phase: k * 0.36 + row * 0.6 } });
  } },
  magnets: { title: 'MAGNETS', hue: 0, height: 360, lay: (t) => {
    for (const [share, down, late] of [[0.22, 90, 0], [0.78, 180, 0.8], [0.38, 290, 1.6]] as const) {
      zone(t, { kind: 'magnet', x: at(t, share), y: t.y + down, r: 120, beat: { period: 2.4, on: 1, phase: late } });
      t.disc(at(t, share), t.y + down, 13, 'peg');
    }
  } },
  blackhole: { title: 'BLACK HOLE', hue: 265, height: 420, lay: (t) => {
    zone(t, { kind: 'magnet', x: t.mid, y: t.y + 210, r: 190, beat: { period: 3.2, on: 1.4, phase: t.any() } });
    for (const i of each(5)) t.disc(t.mid, t.y + 210, 13, 'saw', undefined, { orbit: { r: 80, rate: 2.6 * t.side, phase: (i / 5) * TURN } });
  } },
  geysers: { title: 'GEYSERS', hue: 190, height: 360, lay: (t) => {
    for (const i of each(3)) zone(t, { kind: 'fan', x: at(t, 0.08 + i * 0.32), y: t.y + 80, w: t.wide * 0.2, h: 220, fx: 0, fy: -1500, beat: { period: 2.4, on: 0.7, phase: i * 0.8 } });
    scatter(t, 180);
  } },
  gusts: { title: 'GUST ALLEY', hue: 180, height: 400, lay: (t) => {
    for (const i of each(3)) zone(t, { kind: 'fan', x: t.left + 10, y: t.y + 50 + i * 115, w: t.wide - 20, h: 80, fx: (i % 2 ? -1100 : 1100) * t.side, fy: 0, beat: { period: 2, on: 1.1, phase: i * 0.7 } });
    scatter(t, 140, 130);
    scatter(t, 260, 130);
  } },
  windstairs: { title: 'WINDY STAIRS', hue: 150, height: 420, lay: (t) => {
    for (const i of each(3)) {
      const from = i % 2 ? -t.side : t.side;
      t.shelf(from, t.y + 60 + i * 130, t.wide * 0.5, 0.2);
      zone(t, { kind: 'fan', x: t.left + 10, y: t.y + 80 + i * 130, w: t.wide - 20, h: 60, fx: from * 600, fy: 0 });
    }
  } },
  tractor: { title: 'TRACTOR BEAM', hue: 100, height: 420, lay: (t) => {
    zone(t, { kind: 'fan', x: t.mid - 60, y: t.y + 40, w: 120, h: 320, fx: 0, fy: -1250, beat: { period: 3, on: 1.2, phase: t.any() } });
    t.shelf(-1, t.y + 130, t.wide * 0.32, 0.4);
    t.shelf(1, t.y + 130, t.wide * 0.32, 0.4);
    t.wheel(t.mid, t.y + 385, 45);
  } },
  quicksand: { title: 'QUICKSAND', hue: 38, height: 340, lay: (t) => {
    for (const row of each(3)) for (const k of each(2)) zone(t, { kind: 'goo', x: at(t, 0.04 + k * 0.5 + (row % 2) * 0.22), y: t.y + 50 + row * 90, w: t.wide * 0.24, h: 60 });
    scatter(t, 320, 90);
  } },
  molasses: { title: 'MOLASSES RAMPS', hue: 25, height: 400, lay: (t) => {
    for (const i of each(2)) {
      const from = i ? -t.side : t.side;
      t.shelf(from, t.y + 80 + i * 180, t.wide * 0.65, 0.34);
      zone(t, { kind: 'goo', x: from < 0 ? t.left : at(t, 0.55), y: t.y + 30 + i * 180, w: t.wide * 0.45, h: 80 });
    }
  } },
  moonsprings: { title: 'MOON SPRINGS', hue: 240, height: 420, lay: (t) => {
    zone(t, { kind: 'moon', x: t.left + 10, y: t.y + 30, w: t.wide - 20, h: 360, fx: 0, fy: -430 });
    for (const [share, down] of [[0.2, 130], [0.55, 220], [0.82, 320], [0.35, 370]] as const) t.bar('spring', at(t, share), t.y + down, t.wide * 0.09, 0.2 * t.sign());
  } },
  launchramp: { title: 'LAUNCH RAMP', hue: 75, height: 380, lay: (t) => {
    t.shelf(t.side, t.y + 80, t.wide * 0.6, 0.35);
    zone(t, { kind: 'boost', x: at(t, t.side < 0 ? 0.6 : 0.2), y: t.y + 170, w: t.wide * 0.2, h: 40, fx: -t.side * 680, fy: -220, struck: -9 });
    for (const i of each(4)) t.disc(at(t, 0.15 + i * 0.23), t.y + 320, 18, 'bumper');
  } },
  pingpong: { title: 'PING PONG', hue: 130, height: 420, lay: (t) => {
    for (const i of each(4)) {
      const from = i % 2 ? 1 : -1;
      zone(t, { kind: 'boost', x: from < 0 ? t.left : at(t, 0.86), y: t.y + 50 + i * 95, w: t.wide * 0.14, h: 55, fx: -from * 760, fy: -90, struck: -9 });
    }
    scatter(t, 110, 140);
    scatter(t, 300, 140);
  } },
  twinpools: { title: 'TWIN WHIRLPOOLS', hue: 225, height: 360, lay: (t) => {
    for (const i of each(2)) zone(t, { kind: 'vortex', x: at(t, 0.26 + i * 0.48), y: t.y + 160 + i * 40, r: 115, turn: i ? -t.side : t.side });
    scatter(t, 320, 90);
  } },
  minefield: { title: 'SHOCK FIELD', hue: 60, height: 380, lay: (t) => {
    for (const row of each(3)) {
      for (const k of each(3)) {
        const x = at(t, 0.18 + k * 0.3 + (row % 2) * 0.1);
        zone(t, { kind: 'push', x, y: t.y + 80 + row * 110, r: 60, beat: { period: 1.6, on: 0.6, phase: (row + k) * 0.53 } });
        t.disc(x, t.y + 80 + row * 110, 6, 'peg');
      }
    }
  } },
  sawmill: { title: 'SAWMILL', hue: 210, height: 380, lay: (t) => {
    for (const [share, down] of [[0.28, 110], [0.72, 260]] as const) {
      const rate = 2 * t.sign();
      for (const i of each(3)) t.disc(at(t, share), t.y + down, 18, 'saw', undefined, { orbit: { r: 65, rate, phase: (i / 3) * TURN } });
    }
  } },
  swingsaws: { title: 'SWINGING SAWS', hue: 350, height: 380, lay: (t) => {
    for (const i of each(3)) t.disc(at(t, 0.2 + i * 0.3), t.y + 220 + (i % 2) * 90, 26, 'saw', { length: 160, reach: 0.9, rate: 2, phase: i * 2.1 });
  } },
  battery: { title: 'CANNON BATTERY', hue: 18, height: 360, lay: (t) => {
    for (const i of each(3)) zone(t, { kind: 'cannon', x: at(t, 0.18 + i * 0.32), y: t.y + 120 + (i % 2) * 110, r: 30, phase: t.any(), struck: -9 });
    scatter(t, 320, 80);
  } },
  swapgates: { title: 'SWAP GATES', hue: 295, height: 420, lay: (t) => {
    for (const way of [-1, 1]) zone(t, { kind: 'portal', x: t.mid + way * t.wide * 0.3, y: t.y + 150, r: 34, tx: t.mid - way * t.wide * 0.3, ty: t.y + 290, struck: -9 });
    t.shelf(-1, t.y + 70, t.wide * 0.25, 0.4);
    t.shelf(1, t.y + 70, t.wide * 0.25, 0.4);
    t.wheel(t.mid, t.y + 250, 70);
  } },
  relaybelts: { title: 'RELAY BELTS', hue: 140, height: 440, lay: (t) => {
    for (const i of each(4)) {
      const way = i % 2 ? -1 : 1;
      t.bar('belt', at(t, i % 2 ? 0.66 : 0.34), t.y + 60 + i * 100, t.wide * 0.22, 0.08 * way * t.side, { carry: way * t.side * 260 });
    }
  } },
  springwalls: { title: 'SPRING WALLS', hue: 80, height: 420, lay: (t) => {
    for (const i of each(3)) {
      t.bar('spring', t.left + 20, t.y + 80 + i * 130, 45, upright - 0.35);
      t.bar('spring', t.left + t.wide - 20, t.y + 145 + i * 130, 45, -upright + 0.35);
    }
    for (const i of each(4)) t.disc(t.mid + (i % 2 ? 60 : -60), t.y + 90 + i * 90, 16, 'bumper');
  } },
  turnstiles: { title: 'TURNSTILES', hue: 170, height: 340, lay: (t) => {
    for (const k of each(4)) {
      const spin = (k % 2 ? -1.8 : 1.8) * t.side;
      const start = t.any();
      for (const blade of each(2)) t.bar('blade', at(t, 0.13 + k * 0.247), t.y + 170, t.wide * 0.085, start + blade * upright, { spin });
    }
    scatter(t, 60, 90);
    scatter(t, 290, 90);
  } },
  hourglass: { title: 'HOURGLASS', hue: 48, height: 420, lay: (t) => {
    for (const way of [-1, 1]) {
      t.bar('ramp', t.mid + way * t.wide * 0.27, t.y + 110, t.wide * 0.2, -way * 0.5);
      t.bar('ramp', t.mid + way * t.wide * 0.27, t.y + 300, t.wide * 0.2, way * 0.5);
    }
    t.wheel(t.mid, t.y + 205, 24);
    scatter(t, 385, 90);
  } },
} satisfies Record<string, Contraption>;
