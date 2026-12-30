// A marble course, different every time: a stack of contraptions picked and laid out at random.
// Only shapes here; marbleSim.ts moves marbles through them.

export interface Disc {
  x: number;
  y: number;
  r: number;
  kind: 'peg' | 'bumper' | 'hammer';
  /** A hammer swings from a point `length` above (x, y): how far in radians, how fast, and from where. */
  swing?: { length: number; reach: number; rate: number; phase: number };
  /** When a marble last struck it, for the screen. */
  struck: number;
}

export interface Bar {
  x: number;
  y: number;
  half: number;
  angle: number;
  kind: 'ramp' | 'blade' | 'belt' | 'spring' | 'slider';
  /** Turning, in radians a second. */
  spin: number;
  /** Sliding side to side. */
  slide?: { reach: number; rate: number; phase: number };
  /** A belt carries what lies on it this fast along its length. */
  carry: number;
  struck: number;
}

export type Zone =
  /** A blast of air over a box. */
  | { kind: 'fan'; x: number; y: number; w: number; h: number; fx: number; fy: number }
  /** Drags marbles round and in; `turn` is 1 or -1. */
  | { kind: 'vortex'; x: number; y: number; r: number; turn: number }
  /** Whatever touches the mouth comes out at (tx, ty). */
  | { kind: 'portal'; x: number; y: number; r: number; tx: number; ty: number; struck: number };

export const SECTIONS = ['pegs', 'ramps', 'windmills', 'bumpers', 'hammers', 'belts', 'springs', 'portals', 'fans', 'vortex', 'sliders'] as const;
export type Section = (typeof SECTIONS)[number];

export interface Course {
  width: number;
  finish: number;
  discs: Disc[];
  bars: Bar[];
  zones: Zone[];
  /** What is where, from the top. */
  sections: { kind: Section; y: number; height: number }[];
}

const HEIGHTS: Record<Section, number> = { pegs: 260, ramps: 420, windmills: 320, bumpers: 300, hammers: 290, belts: 380, springs: 340, portals: 360, fans: 320, vortex: 340, sliders: 340 };

/** One contraption in the strip from `left`, `wide` across, its top at `y`. */
function lay(course: Course, kind: Section, left: number, wide: number, y: number, random: () => number): void {
  const between = (a: number, b: number): number => a + random() * (b - a);
  const sign = (): number => (random() < 0.5 ? -1 : 1);
  const disc = (x: number, at: number, r: number, what: Disc['kind'], swing?: Disc['swing']): void =>
    void course.discs.push({ x, y: at, r, kind: what, struck: -9, ...(swing ? { swing } : {}) });
  const bar = (what: Bar['kind'], x: number, at: number, half: number, angle: number, more: Partial<Bar> = {}): void =>
    void course.bars.push({ kind: what, x, y: at, half, angle, spin: 0, carry: 0, struck: -9, ...more });
  const mid = left + wide / 2;
  const side = sign();
  /** A ramp off one wall of the strip, falling away from it. */
  const shelf = (from: number, at: number, long: number, slope: number, what: Bar['kind'] = 'ramp', more: Partial<Bar> = {}): void =>
    bar(what, from < 0 ? left + long / 2 : left + wide - long / 2, at, long / 2, from < 0 ? slope : -slope, more);

  /** A little two-bladed wheel to liven up an open stretch. */
  const wheel = (x: number, at: number, half: number): void => {
    const turn = sign() * between(1.6, 3);
    const start = between(0, Math.PI);
    for (let blade = 0; blade < 2; blade++) bar('blade', x, at, half, start + (blade * Math.PI) / 2, { spin: turn });
  };

  switch (kind) {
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
    case 'portals': {
      shelf(side, y + 90, wide * 0.55, 0.3);
      const mouth = side < 0 ? left + wide * 0.78 : left + wide * 0.22;
      // Mostly onward; now and then back up to go round again.
      const back = random() < 0.3;
      course.zones.push({ kind: 'portal', x: mouth, y: y + 200, r: 34, tx: side < 0 ? left + wide * 0.2 : left + wide * 0.8, ty: back ? y + 20 : y + 340, struck: -9 });
      shelf(-side, y + 300, wide * 0.4, 0.3);
      wheel(mid - side * wide * 0.25, y + 100, 40);
      break;
    }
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
  }
}

/** A course `width` across with its finish line at `finish`: every section drawn anew. */
export function makeCourse(width: number, finish: number, random: () => number): Course {
  const course: Course = { width, finish, discs: [], bars: [], zones: [], sections: [] };
  const units = Math.max(1, Math.round(width / 600));
  const unit = width / units;
  // A shuffled bag, refilled when empty, so a course shows as many different things as it can.
  let bag: Section[] = [];
  for (let y = 110; y < finish - 140; ) {
    if (!bag.length) {
      bag = [...SECTIONS];
      for (let i = bag.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [bag[i], bag[j]] = [bag[j]!, bag[i]!];
      }
    }
    const kind = bag.pop()!;
    const height = HEIGHTS[kind];
    for (let u = 0; u < units; u++) lay(course, kind, u * unit, unit, y, random);
    course.sections.push({ kind, y, height });
    y += height;
  }
  return course;
}
