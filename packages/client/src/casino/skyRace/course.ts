// The Sky Race's course: bold black shapes hung in a pink sky. It builds a Course for the marble
// race's physics (../marbleSim.ts); only the shapes are its own.
import type { Bar, Course, Disc } from '../marbleCourse.js';

export const WIDE = 600;
const TURN = Math.PI * 2;
const each = (n: number): number[] => Array.from({ length: n }, (_, i) => i);

export function skyCourse(random: () => number): Course {
  const course: Course = { width: WIDE, finish: 0, discs: [], bars: [], zones: [], sections: [] };
  const side = (): number => (random() < 0.5 ? -1 : 1);
  const bar = (x: number, y: number, half: number, angle: number, more: Partial<Bar> = {}): void => {
    course.bars.push({ x, y, half, angle, kind: 'ramp', spin: 0, carry: 0, struck: -9, ...more });
  };
  const disc = (x: number, y: number, r: number, more: Partial<Disc> = {}): void => {
    course.discs.push({ x, y, r, kind: 'peg', struck: -9, ...more });
  };
  /** A curve of short bars, from one angle to another. */
  const arc = (x: number, y: number, radius: number, from: number, to: number): void => {
    const parts = Math.max(1, Math.ceil((radius * Math.abs(to - from)) / 34));
    const step = (to - from) / parts;
    for (const i of each(parts)) {
      const a = from + (i + 0.5) * step;
      bar(x + Math.cos(a) * radius, y + Math.sin(a) * radius, (radius * Math.abs(step)) / 2 + 2, a + Math.PI / 2);
    }
  };

  /** Each takes the height it is given and says how much it used. */
  const shapes: ((y: number) => number)[] = [
    // Rows of crosses between scalloped walls.
    (y) => {
      for (const row of each(5)) for (const i of each(row % 2 ? 3 : 4)) {
        const x = (row % 2 ? 150 : 75) + i * 150;
        bar(x, y + 60 + row * 115, 24, Math.PI / 4);
        bar(x, y + 60 + row * 115, 24, -Math.PI / 4);
      }
      for (const i of each(7)) {
        arc(0, y + 50 + i * 85, 30, -1.2, 1.2);
        arc(WIDE, y + 50 + i * 85, 30, Math.PI - 1.2, Math.PI + 1.2);
      }
      return 640;
    },
    // Staggered bars.
    (y) => {
      for (const row of each(7)) for (const i of each(row % 2 ? 2 : 3)) bar((row % 2 ? 200 : 100) + i * 200, y + 50 + row * 90, 48, 0.07 * side());
      return 680;
    },
    // A wide funnel into a ladder of pegs.
    (y) => {
      bar(115, y + 110, 135, 0.6);
      bar(485, y + 110, 135, -0.6);
      for (const i of each(6)) {
        bar(226, y + 240 + i * 55, 22, 0.35);
        bar(374, y + 240 + i * 55, 22, -0.35);
        disc(300 + (i % 2 ? 24 : -24), y + 268 + i * 55, 7);
      }
      return 620;
    },
    // L-shaped shelves.
    (y) => {
      const first = side();
      for (const i of each(5)) {
        const way = i % 2 ? -first : first;
        const at = (x: number): number => (way > 0 ? x : WIDE - x);
        bar(at(190), y + 70 + i * 130, 195, 0.2 * way);
        // The foot of the L hangs below: standing up, it would be a cup nobody gets out of.
        bar(at(378), y + 132 + i * 130, 24, Math.PI / 2);
      }
      return 730;
    },
    // Rings within rings, each with a way in at the top and a way out at the bottom.
    (y) => {
      for (const c of each(2)) {
        const at = y + 210 + c * 430;
        for (const i of each(3)) {
          // The way out always takes in the lowest point, so nothing can settle in a ring.
          const out = Math.PI / 2 + (random() - 0.5) * 0.6;
          const into = Math.PI * 1.5 + (random() - 0.5) * 1.6;
          arc(300 + (c ? 60 : -60), at, 70 + i * 62, out + 0.55, into - 0.55);
          arc(300 + (c ? 60 : -60), at, 70 + i * 62, into + 0.55, out + TURN - 0.55);
        }
      }
      return 870;
    },
    // Fences: rails with posts.
    (y) => {
      for (const row of each(4)) {
        const way = row % 2 ? -1 : 1;
        const at = (x: number): number => (way > 0 ? x : WIDE - x);
        bar(at(215), y + 90 + row * 140, 215, 0.16 * way);
        // The posts hang under the rail, out of the way of what rolls along it.
        for (const i of each(4)) bar(at(70 + i * 100), y + 108 + row * 140 + (i * 100 - 145) * Math.tan(0.16), 16, Math.PI / 2);
      }
      return 650;
    },
    // Great gears, turning.
    (y) => {
      for (const [x, at, dir] of [[170, 130, 1], [430, 260, -1], [170, 430, -1], [430, 560, 1]] as const) {
        disc(x, y + at, 30);
        for (const i of each(4)) bar(x, y + at, 92, (i * Math.PI) / 4, { kind: 'blade', spin: 1.2 * dir });
      }
      return 700;
    },
  ];

  /** The start: a thick ring with its mouth at the bottom. */
  arc(300, 20, 200, Math.PI / 2 + 0.42, Math.PI / 2 + TURN - 0.42);
  course.sections.push({ kind: 'start', y: -220, height: 500 });
  let y = 300;
  const order = [...shapes];
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [order[i], order[j]] = [order[j]!, order[i]!];
  }
  for (const [i, shape] of order.entries()) {
    const height = shape(y);
    course.sections.push({ kind: `sky${i}`, y, height });
    y += height + 90;
  }
  course.finish = y + 120;
  return course;
}
