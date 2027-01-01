// A marble course, different every time: a stack of contraptions picked and laid out at random.
// Only shapes here; marbleSim.ts moves marbles through them.
import { closeGaps } from './marbleGaps.js';
import { FORGED, FORK_HEIGHT, layFork } from './marbleForge.js';
import { HUNDRED, SQUEEZE, TUMBLERS } from './marbleHundred.js';
import { MORE, type Contraption, type Tools } from './marbleMore.js';

/** On for the first `on` seconds of every `period`. */
export interface Beat { period: number; on: number; phase: number }

export interface Disc {
  x: number;
  y: number;
  r: number;
  kind: 'peg' | 'bumper' | 'hammer' | 'saw';
  /** A hammer swings from a point `length` above (x, y): how far in radians, how fast, and from where. */
  swing?: { length: number; reach: number; rate: number; phase: number };
  /** Sliding side to side. */
  slide?: { reach: number; rate: number; phase: number };
  /** Going round (x, y). */
  orbit?: { r: number; rate: number; phase: number };
  /** Riding up and down. */
  bob?: { reach: number; rate: number; phase: number };
  /** Swelling by up to `by` and back. */
  grow?: { by: number; rate: number; phase: number };
  /** Gone for the first `open` seconds of every `period`. */
  blink?: { period: number; open: number; phase: number };
  /** When a marble last struck it, for the screen. */
  struck: number;
}

export interface Bar {
  x: number;
  y: number;
  half: number;
  angle: number;
  kind: 'ramp' | 'blade' | 'belt' | 'spring' | 'slider' | 'flipper' | 'piston' | 'door';
  /** Turning, in radians a second. */
  spin: number;
  /** Sliding side to side. */
  slide?: { reach: number; rate: number; phase: number };
  /** Swinging back and forth about its middle. */
  flap?: { reach: number; rate: number; phase: number };
  /** Gone for the first `open` seconds of every `period`. */
  blink?: { period: number; open: number; phase: number };
  /** Riding up and down. */
  bob?: { reach: number; rate: number; phase: number };
  /** A belt carries what lies on it this fast along its length. */
  carry: number;
  struck: number;
}

/** Part of a ring: a curved ramp, a bowl, or a drum with cuts in it. */
export interface Arc {
  /** The middle of the ring. */
  x: number;
  y: number;
  r: number;
  /** The angle its own middle stands at (0 is right, a quarter turn is the bottom), and how far it goes each way. */
  at: number;
  half: number;
  kind: 'curve' | 'drum' | 'spring';
  /** Turning, in radians a second. */
  spin: number;
  slide?: { reach: number; rate: number; phase: number };
  /** Rocking back and forth about the middle of the ring. */
  flap?: { reach: number; rate: number; phase: number };
  bob?: { reach: number; rate: number; phase: number };
  blink?: { period: number; open: number; phase: number };
  struck: number;
}

export type Zone =
  /** A blast of air over a box. */
  | { kind: 'fan'; x: number; y: number; w: number; h: number; fx: number; fy: number; beat?: Beat }
  /** Drags marbles round and in; `turn` is 1 or -1. */
  | { kind: 'vortex'; x: number; y: number; r: number; turn: number }
  /** Low gravity over a box. */
  | { kind: 'moon'; x: number; y: number; w: number; h: number; fx: number; fy: number }
  /** A pad that throws whatever crosses it: (fx, fy) is the speed it leaves at. */
  | { kind: 'boost'; x: number; y: number; w: number; h: number; fx: number; fy: number; struck: number }
  /** Thick slime: slows whatever is in it. */
  | { kind: 'goo'; x: number; y: number; w: number; h: number }
  /** Shoves marbles away from its middle. */
  | { kind: 'push'; x: number; y: number; r: number; beat?: Beat }
  /** Pulls marbles to its middle, in pulses so that none is held for good. */
  | { kind: 'magnet'; x: number; y: number; r: number; beat: Beat }
  /** Catches a marble and fires it out along its swinging barrel. */
  | { kind: 'cannon'; x: number; y: number; r: number; phase: number; struck: number };

const OWN = [
  'pegs', 'ramps', 'windmills', 'bumpers', 'hammers', 'belts', 'springs', 'fans', 'vortex', 'sliders',
  'gears', 'funnel', 'flippers', 'seesaws', 'bumpercars', 'orbits', 'roulette', 'pistons', 'boosters', 'repulsors',
  'goo', 'moon', 'cannons', 'trampolines', 'giantwheel', 'trapdoors', 'diamonds', 'sawblades', 'pachinko',
] as const;
type Own = (typeof OWN)[number];
/** A section's name in the list: one of the hand-built, one of the forged thousand, or a fork. */
export type Section = string;
/** Those of marbleMore.ts, marbleHundred.ts and marbleForge.ts. */
export const EXTRA: Readonly<Record<string, Contraption>> = { ...MORE, ...HUNDRED, ...FORGED };
export const FORK = 'fork';
export const SECTIONS: readonly Section[] = [...OWN, ...Object.keys(EXTRA)];

export interface Course {
  width: number;
  finish: number;
  discs: Disc[];
  bars: Bar[];
  arcs: Arc[];
  zones: Zone[];
  /** What is where, from the top. */
  sections: { kind: Section; y: number; height: number }[];
}

const HEIGHTS: Record<Own, number> = { pegs: 260, ramps: 420, windmills: 320, bumpers: 300, hammers: 290, belts: 380, springs: 340, fans: 320, vortex: 340, sliders: 340,
  gears: 320, funnel: 360, flippers: 320, seesaws: 380, bumpercars: 320, orbits: 340, roulette: 360, pistons: 380, boosters: 340, repulsors: 320,
  goo: 280, moon: 320, cannons: 340, trampolines: 320, giantwheel: 440, trapdoors: 360, diamonds: 320, sawblades: 340, pachinko: 300 };

/** One contraption in the strip from `left`, `wide` across, its top at `y`. */
function lay(course: Course, kind: Section, left: number, wide: number, y: number, random: () => number): void {
  const between = (a: number, b: number): number => a + random() * (b - a);
  const sign = (): number => (random() < 0.5 ? -1 : 1);
  const disc = (x: number, at: number, r: number, what: Disc['kind'], swing?: Disc['swing'], more: Partial<Disc> = {}): void =>
    void course.discs.push({ x, y: at, r, kind: what, struck: -9, ...(swing ? { swing } : {}), ...more });
  const bar = (what: Bar['kind'], x: number, at: number, half: number, angle: number, more: Partial<Bar> = {}): void =>
    void course.bars.push({ kind: what, x, y: at, half, angle, spin: 0, carry: 0, struck: -9, ...more });
  const mid = left + wide / 2;
  const side = sign();
  /** A ramp off one wall of the strip, falling away from it. */
  const shelf: Tools['shelf'] = (from, at, long, slope, what = 'ramp', more = {}) =>
    bar(what, from < 0 ? left + long / 2 : left + wide - long / 2, at, long / 2, from < 0 ? slope : -slope, more);

  /** A little two-bladed wheel to liven up an open stretch. */
  const wheel = (x: number, at: number, half: number): void => {
    const turn = sign() * between(1.6, 3);
    const start = between(0, Math.PI);
    for (let blade = 0; blade < 2; blade++) bar('blade', x, at, half, start + (blade * Math.PI) / 2, { spin: turn });
  };

  /** A barrel's angle when the barrel is at rest, so no two swing together. */
  const any = (): number => between(0, 6);

  const arc: Tools['arc'] = (x, at, r, middle, half, more = {}) =>
    void course.arcs.push({ x, y: at, r, at: middle, half, kind: 'curve', spin: 0, struck: -9, ...more });
  const tools: Tools = { course, left, wide, y, mid, side, between, sign, any, disc, bar, arc, shelf, wheel };
  if (kind === FORK) return layFork(tools, random);
  if (Object.hasOwn(EXTRA, kind)) return EXTRA[kind]!.lay(tools);
  switch (kind as Own) {
    case 'pegs':
      for (let row = 0; row < 4; row++) {
        for (let x = left + 30 + (row % 2) * 35; x < left + wide - 20; x += 70) disc(x + between(-12, 12), y + 30 + row * 55 + between(-9, 9), 6, 'peg');
      }
      break;
    case 'ramps':
      shelf(side, y + 40, wide * between(0.55, 0.7), between(0.24, 0.36));
      shelf(-side, y + 240, wide * between(0.55, 0.7), between(0.24, 0.36));
      wheel(mid - side * wide * 0.3, y + 120, 42);
      disc(mid + side * wide * 0.3, y + 340, 22, 'bumper');
      break;
    case 'windmills': {
      const turn = sign() * between(1.1, 2);
      const spots: [number, number, number][] = [[left + wide * 0.3, y + 100, between(80, 105)], [left + wide * 0.72, y + 215, between(70, 95)]];
      for (const [i, [x, at, half]] of spots.entries()) {
        const start = between(0, Math.PI);
        for (let blade = 0; blade < 2; blade++) bar('blade', x, at, half, start + (blade * Math.PI) / 2, { spin: i ? -turn : turn });
      }
      break;
    }
    case 'bumpers':
      for (let row = 0; row < 3; row++) {
        for (let k = 0; k < 3; k++) disc(left + wide * (0.2 + 0.3 * k + (row % 2 ? 0.1 : -0.05)) + between(-18, 18), y + 55 + row * 95 + between(-12, 12), between(20, 30), 'bumper');
      }
      break;
    case 'hammers':
      for (let k = 0; k < 2; k++) {
        disc(left + wide * (0.3 + 0.4 * k), y + 190 + k * 40, 30, 'hammer', { length: 150, reach: between(0.8, 1.2), rate: between(1.6, 2.4), phase: between(0, 6) });
      }
      break;
    case 'belts':
      shelf(side, y + 50, wide * 0.68, 0.1, 'belt', { carry: side < 0 ? 210 : -210 });
      shelf(-side, y + 230, wide * 0.68, 0.1, 'belt', { carry: side < 0 ? -210 : 210 });
      disc(mid - side * wide * 0.36, y + 170, 22, 'bumper');
      wheel(mid + side * wide * 0.1, y + 325, 40);
      break;
    case 'springs':
      shelf(side, y + 70, wide * 0.3, 0.45);
      bar('spring', mid - side * wide * 0.12, y + 190, 60, -side * 0.3);
      bar('spring', mid + side * wide * 0.26, y + 280, 55, side * 0.34);
      break;
    case 'fans': {
      const blow = sign();
      course.zones.push({ kind: 'fan', x: left + 20, y: y + 40, w: wide - 40, h: 90, fx: blow * 900, fy: 0 });
      course.zones.push({ kind: 'fan', x: left + wide * between(0.2, 0.5), y: y + 170, w: wide * 0.3, h: 130, fx: 0, fy: -640 });
      for (let x = left + 60; x < left + wide - 40; x += 110) disc(x + between(-20, 20), y + 150 + between(-10, 10), 7, 'peg');
      break;
    }
    case 'vortex':
      course.zones.push({ kind: 'vortex', x: mid + between(-60, 60), y: y + 170, r: 150, turn: sign() });
      for (let k = 0; k < 6; k++) disc(mid + Math.cos((k * Math.PI) / 3) * 165, y + 170 + Math.sin((k * Math.PI) / 3) * 140, 7, 'peg');
      break;
    case 'sliders':
      for (let row = 0; row < 3; row++) {
        bar('slider', mid, y + 60 + row * 105, wide * between(0.13, 0.2), between(-0.12, 0.12), { slide: { reach: wide * 0.28, rate: between(0.9, 1.7) * sign(), phase: between(0, 6) } });
      }
      break;
    case 'gears':
      for (let row = 0; row < 2; row++) {
        for (let k = 0; k < 3; k++) {
          const turn = (row + k) % 2 ? 2.4 : -2.4;
          const start = any();
          const x = left + wide * (0.2 + 0.3 * k + (row ? 0.06 : -0.06));
          for (let blade = 0; blade < 3; blade++) bar('blade', x, y + 90 + row * 140, 34, start + (blade * Math.PI) / 3, { spin: turn });
        }
      }
      break;
    case 'funnel':
      shelf(-1, y + 80, wide * 0.42, 0.45);
      shelf(1, y + 80, wide * 0.42, 0.45);
      wheel(mid + between(-40, 40), y + 245, 58);
      break;
    case 'flippers':
      for (const [at, down, tilt] of [[0.14, 90, 1], [0.86, 90, -1], [0.37, 225, -1], [0.63, 225, 1]] as const) {
        bar('flipper', left + wide * at, y + down, wide * 0.11, tilt * 0.3, { flap: { reach: 0.6, rate: between(3, 5) * tilt, phase: any() } });
      }
      break;
    case 'seesaws':
      for (const [at, down] of [[0.3, 80], [0.72, 185], [0.42, 300]] as const) {
        bar('flipper', left + wide * at, y + down, wide * 0.17, 0, { flap: { reach: 0.45, rate: between(1, 1.8) * sign(), phase: any() } });
      }
      break;
    case 'bumpercars':
      for (let row = 0; row < 3; row++) disc(mid, y + 60 + row * 95, 24, 'bumper', undefined, { slide: { reach: wide * 0.4, rate: between(1, 2.2) * sign(), phase: any() } });
      break;
    case 'orbits':
      for (const [at, down] of [[0.3, 110], [0.7, 225]] as const) {
        const rate = between(1.2, 2.2) * sign();
        for (let k = 0; k < 3; k++) disc(left + wide * at, y + down, 15, 'peg', undefined, { orbit: { r: 72, rate, phase: (k * Math.PI * 2) / 3 } });
      }
      break;
    case 'roulette': {
      const rate = between(0.8, 1.4) * sign();
      disc(mid, y + 180, 36, 'bumper');
      for (let k = 0; k < 7; k++) disc(mid, y + 180, 13, 'peg', undefined, { orbit: { r: 135, rate, phase: (k * Math.PI * 2) / 7 } });
      break;
    }
    case 'pistons':
      for (let row = 0; row < 4; row++) {
        const from = row % 2 ? side : -side;
        shelf(from, y + 55 + row * 90, wide * 0.36, 0.14, 'piston', { slide: { reach: wide * 0.13, rate: between(2, 3.4), phase: any() } });
      }
      break;
    case 'boosters':
      for (let k = 0; k < 3; k++) {
        const way = k === 1 ? 0 : sign();
        course.zones.push({ kind: 'boost', x: left + wide * between(0.08, 0.7), y: y + 50 + k * 100, w: wide * 0.22, h: 40, fx: way * 520, fy: way ? -180 : 620, struck: -9 });
      }
      for (let x = left + 50; x < left + wide - 30; x += 100) disc(x + between(-20, 20), y + 110 + between(-10, 10), 7, 'peg');
      break;
    case 'repulsors':
      for (const [at, down] of [[0.27, 80], [0.73, 140], [0.45, 245]] as const) {
        course.zones.push({ kind: 'push', x: left + wide * at + between(-30, 30), y: y + down, r: 88 });
        disc(left + wide * at, y + down, 12, 'peg');
      }
      break;
    case 'goo':
      course.zones.push({ kind: 'goo', x: left + wide * between(0, 0.35), y: y + 80, w: wide * 0.65, h: 100 });
      for (let x = left + 40; x < left + wide - 20; x += 90) disc(x + between(-15, 15), y + 230 + between(-10, 10), 7, 'peg');
      break;
    case 'moon':
      course.zones.push({ kind: 'moon', x: left + 10, y: y + 30, w: wide - 20, h: 260, fx: 0, fy: -520 });
      for (let k = 0; k < 5; k++) disc(left + wide * (0.12 + k * 0.19) + between(-20, 20), y + (k % 2 ? 210 : 100), 22, 'bumper');
      break;
    case 'cannons':
      shelf(side, y + 60, wide * 0.5, 0.3);
      course.zones.push({ kind: 'cannon', x: left + wide * (side < 0 ? 0.74 : 0.26), y: y + 170, r: 32, phase: any(), struck: -9 });
      course.zones.push({ kind: 'cannon', x: left + wide * (side < 0 ? 0.3 : 0.7), y: y + 270, r: 32, phase: any(), struck: -9 });
      break;
    case 'trampolines':
      for (const [at, down] of [[0.22, 90], [0.66, 130], [0.4, 225], [0.84, 260]] as const) bar('spring', left + wide * at, y + down, wide * 0.1, between(0.14, 0.26) * sign());
      break;
    case 'giantwheel': {
      const turn = between(0.7, 1.1) * sign();
      const start = any();
      for (let blade = 0; blade < 4; blade++) bar('blade', mid, y + 220, Math.min(190, wide * 0.34), start + (blade * Math.PI) / 4, { spin: turn });
      break;
    }
    case 'trapdoors':
      for (let row = 0; row < 3; row++) {
        const first = any();
        for (const half of [0, 1]) {
          bar('door', left + wide * (0.25 + half * 0.5), y + 70 + row * 110, wide * 0.235, half ? -0.07 : 0.07, { blink: { period: 2.6, open: 1.1, phase: first + half * 1.3 } });
        }
      }
      break;
    case 'diamonds':
      for (let row = 0; row < 3; row++) {
        for (let x = left + 70 + (row % 2) * 70; x < left + wide - 40; x += 140) {
          for (const tilt of [Math.PI / 4, -Math.PI / 4]) bar('ramp', x + between(-10, 10), y + 60 + row * 95, 18, tilt);
        }
      }
      break;
    case 'sawblades':
      for (let row = 0; row < 3; row++) disc(mid, y + 70 + row * 100, 27, 'saw', undefined, { slide: { reach: wide * 0.36, rate: between(1.4, 2.6) * sign(), phase: any() } });
      break;
    case 'pachinko':
      for (let row = 0; row < 5; row++) {
        for (let x = left + 26 + (row % 2) * 26; x < left + wide - 14; x += 52) disc(x, y + 30 + row * 52, 4, 'peg');
      }
      break;
  }
}

/** A course `width` across with its finish line at `finish`: every section drawn anew. */
/** `only`: a course of just these, for a test. */
export function makeCourse(width: number, finish: number, random: () => number, only: readonly Section[] = SECTIONS): Course {
  const course: Course = { width, finish, discs: [], bars: [], arcs: [], zones: [], sections: [] };
  const units = Math.max(1, Math.round(width / 600));
  const unit = width / units;
  const shuffled = (kinds: readonly Section[]): Section[] => {
    const bag = [...kinds];
    for (let i = bag.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [bag[i], bag[j]] = [bag[j]!, bag[i]!];
    }
    return bag;
  };
  // Shuffled bags, each refilled when empty, so a course shows as many different things as it can.
  // A real one draws mostly from those built by hand: there are ten times as many forged.
  const real = only === SECTIONS;
  const bags = (real ? [[Object.keys(HUNDRED), 0.62], [[...OWN, ...Object.keys(MORE)], 0.85], [Object.keys(FORGED), 1]] as const : [[only, 1]] as const)
    .map(([kinds, upTo]) => ({ kinds, upTo, bag: [] as Section[] }));
  const draw = (): Section => {
    const roll = random();
    const from = bags.find((b) => roll < b.upTo) ?? bags[0]!;
    if (!from.bag.length) from.bag = shuffled(from.kinds);
    return from.bag.pop()!;
  };
  const tall = (kind: Section): number => {
    if (kind === FORK) return FORK_HEIGHT;
    const height = EXTRA[kind]?.height ?? HEIGHTS[kind as Own];
    return typeof height === 'number' ? height : height(kind === SQUEEZE ? width : unit);
  };
  // In every real course the turning circles hold the field up once, and once it all goes through one funnel.
  const first = random() < 0.5;
  const sure = real ? [{ kind: first ? SQUEEZE : TUMBLERS, from: 0.14 + random() * 0.14 }, { kind: first ? TUMBLERS : SQUEEZE, from: 0.5 + random() * 0.14 }] : [];
  for (let y = 110; y < finish - 140; ) {
    let kind: Section;
    if (sure.length && y >= sure[0]!.from * finish) kind = sure.shift()!.kind;
    // Every fourth section or so the course splits. Not in a course made for a test.
    else if (real && course.sections.length % 4 === 2 && y + FORK_HEIGHT < finish - 140 && course.sections.at(-1)!.kind !== FORK) kind = FORK;
    else do kind = draw(); while (real && (kind === SQUEEZE || kind === TUMBLERS));
    // Never so long that no room is left for what every course has.
    if (sure.length && y + tall(kind) + sure.reduce((sum, s) => sum + tall(s.kind), 0) > finish) kind = sure.shift()!.kind;
    const height = tall(kind);
    if (kind === SQUEEZE) lay(course, kind, 0, width, y, random);
    else for (let u = 0; u < units; u++) lay(course, kind, u * unit, unit, y, random);
    course.sections.push({ kind, y, height });
    y += height;
  }
  closeGaps(course, random);
  return course;
}
