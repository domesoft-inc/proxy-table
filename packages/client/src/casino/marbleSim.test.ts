import { describe, expect, it } from 'vitest';
import { SECTIONS, type Course } from './marbleCourse.js';
import { longestDrop } from './marbleGaps.js';
import { HUNDRED, SQUEEZE, TUMBLERS } from './marbleHundred.js';
import { MOST_SHOWN, STEP, makeRace, step, type Race } from './marbleSim.js';

const seeded = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

function run(race: Race): Race {
  for (let i = 0; i < (race.seconds * 3) / STEP && race.winner === null; i++) step(race);
  return race;
}

describe('marble race physics', () => {
  it('finishes in about the time the race says, at every length', () => {
    for (const [seconds, seed] of [[15, 5], [30, 11], [60, 23]] as const) {
      const race = run(makeRace(10, seconds, seeded(seed)));
      expect(race.winner).not.toBeNull();
      expect(race.time).toBeGreaterThan(seconds * 0.7);
      expect(race.time).toBeLessThan(seconds * 1.4);
    }
  });
  it('lays a new course each time, full of different contraptions', () => {
    const courses = [1, 2, 3].map((seed) => makeRace(5, 60, seeded(seed * 131)).sections.map((x) => x.kind));
    for (const kinds of courses) expect(new Set(kinds).size).toBeGreaterThan(8);
    expect(new Set(courses.map((c) => c.join())).size).toBe(3);
  });
  it('gets to the end whatever the course', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const race = run(makeRace(8, 30, seeded(seed * 7919)));
      expect(race.winner, `seed ${seed}`).not.toBeNull();
    }
  }, 30_000);
  it('runs differently each time', () => {
    const ends = [1, 2, 3].map((seed) => run(makeRace(5, 15, seeded(seed * 97))).x.join());
    expect(new Set(ends).size).toBe(3);
  });
  it('keeps marbles on the course and apart', () => {
    const race = makeRace(80, 15, seeded(9));
    for (let i = 0; i < 4 / STEP; i++) step(race);
    let worst = Infinity;
    for (let i = 0; i < race.count; i++) {
      expect(race.x[i]).toBeGreaterThanOrEqual(race.r - 0.01);
      expect(race.x[i]).toBeLessThanOrEqual(race.width - race.r + 0.01);
      for (let j = 0; j < i; j++) worst = Math.min(worst, Math.hypot(race.x[i]! - race.x[j]!, race.y[i]! - race.y[j]!));
    }
    expect(worst).toBeGreaterThan(race.r);
  });
  it('keeps a crowd apart, and runs the same race for everyone from one seed', () => {
    const [race, again] = [1, 2].map(() => {
      const one = makeRace(600, 15, seeded(9));
      for (let i = 0; i < 3 / STEP; i++) step(one);
      return one;
    }) as [Race, Race];
    expect(again.x).toEqual(race.x);
    let deep = 0;
    for (let i = 0; i < race.count; i++) for (let j = 0; j < i; j++) if (Math.hypot(race.x[i]! - race.x[j]!, race.y[i]! - race.y[j]!) < race.r) deep += 1;
    // Squeezed for a moment under a heap, but not lying in each other.
    expect(deep).toBeLessThan(race.count * 0.02);
  });
  it('splits the course now and then, and still finishes', () => {
    for (let seed = 1; seed <= 12; seed++) {
      const race = makeRace(8, 60, seeded(seed * 613));
      expect(race.sections.some((s) => s.kind === 'fork'), `seed ${seed}`).toBe(true);
      expect(run(race).winner, `seed ${seed}`).not.toBeNull();
    }
  }, 60_000);
  it('widens the course for a crowd and races no more than it can', () => {
    expect(makeRace(2, 15, seeded(1)).width).toBe(600);
    const crowd = makeRace(1_000_000, 15, seeded(1));
    expect(crowd.count).toBe(MOST_SHOWN);
    expect(crowd.width).toBe(1600);
  });
});

/** A course of just what is given, 600 wide and long enough not to end. */
const bare = (parts: Partial<Course>): Course => ({ width: 600, finish: 5000, discs: [], bars: [], arcs: [], zones: [], sections: [], ...parts });
/** One marble on it, let go at a place. */
function drop(parts: Partial<Course>, x: number, y: number): Race {
  const race = makeRace(1, 30, seeded(3), undefined, bare(parts));
  Object.assign(race.x, [x]);
  Object.assign(race.y, [y]);
  race.vx[0] = race.vy[0] = 0;
  return race;
}
const still = { spin: 0, struck: -9 };

describe('a marble of glass', () => {
  it('rolls down a ramp rather than sliding, faster and faster', () => {
    const race = drop({ bars: [{ kind: 'ramp', x: 300, y: 300, half: 250, angle: 0.3, carry: 0, ...still }] }, 90, 210);
    const speeds: number[] = [];
    for (let i = 0; i < 1 / STEP; i++) {
      step(race);
      if (i % 30 === 29) speeds.push(Math.hypot(race.vx[0]!, race.vy[0]!));
    }
    expect(speeds[3]).toBeGreaterThan(speeds[1]! * 1.5);
    // Rolling: its rim goes as fast as it does.
    expect(race.spin[0]! * race.r).toBeCloseTo(speeds[3]!, -1);
  });
  it('shoots out sideways off a curved ramp', () => {
    const race = drop({ arcs: [{ kind: 'curve', x: 200, y: 300, r: 200, at: Math.PI * 0.75, half: Math.PI * 0.25, ...still }] }, 20, 100);
    for (let i = 0; i < 3 / STEP && race.x[0]! < 230; i++) step(race);
    expect(race.x[0]).toBeGreaterThanOrEqual(230);
    expect(race.vx[0]).toBeGreaterThan(350);
    expect(Math.abs(race.vy[0]!)).toBeLessThan(200);
  });
  it('lands heavily: it bounces less than a quarter as high as it fell', () => {
    const race = drop({ bars: [{ kind: 'ramp', x: 300, y: 500, half: 250, angle: 0, carry: 0, ...still }] }, 300, 200);
    while (race.vy[0]! >= 0) step(race);
    let top = Infinity;
    while (race.vy[0]! < 0) {
      step(race);
      top = race.y[0]!;
    }
    expect(500 - 15 - top).toBeLessThan(75);
    expect(500 - 15 - top).toBeGreaterThan(5);
  });
  it('is held in a drum until a cut comes round', () => {
    const drum = (at: number) => ({ kind: 'drum' as const, x: 300, y: 300, r: 150, at, half: Math.PI / 2 - 0.35, spin: 0.95, struck: -9 });
    const race = drop({ arcs: [drum(0.6), drum(0.6 + Math.PI)] }, 300, 300);
    for (let i = 0; i < 0.6 / STEP; i++) step(race);
    expect(race.y[0]).toBeLessThan(450);
    for (let i = 0; i < 12 / STEP && race.y[0]! < 480; i++) step(race);
    expect(race.y[0]).toBeGreaterThanOrEqual(480);
  });
});

describe('a real course', () => {
  it('leaves hardly a marble behind', () => {
    let held = 0;
    for (let seed = 1; seed <= 25; seed++) {
      const race = makeRace(40, 30, seeded(seed * 77));
      run(race);
      for (let k = 0; k < race.count; k++) {
        if (race.time - race.since[k]! > 9) held += 1;
        expect(race.y[k], `seed ${seed}`).toBeGreaterThan(-400);
      }
    }
    // Of a thousand: the tumblers may be holding a few.
    expect(held).toBeLessThan(40);
  });
  it('has the tumblers once and the big squeeze once, whatever its length', () => {
    for (const count of [5, 150, 1000, 3000]) for (const seconds of [15, 60]) for (let seed = 1; seed <= 25; seed++) {
      const kinds = makeRace(count, seconds, seeded(seed * 991)).sections.map((s) => s.kind);
      for (const kind of [SQUEEZE, TUMBLERS]) expect(kinds.filter((k) => k === kind), `${count} marbles, ${seconds} s, seed ${seed}`).toHaveLength(1);
    }
  });
  it('leaves no lane open to fall down, along the walls or anywhere', () => {
    for (const count of [5, 150, 500, 1000, 3000]) for (let seed = 1; seed <= 12; seed++) {
      const worst = longestDrop(makeRace(count, 30, seeded(seed * 3571)));
      expect(worst.drop, `${count} marbles, seed ${seed}, at ${worst.x}, ${worst.y}`).toBeLessThan(900);
    }
  });
  it('lets a whole crowd through the big squeeze', () => {
    const race = run(makeRace(600, 15, seeded(21), [SQUEEZE]));
    expect(race.winner).not.toBeNull();
  });
});

describe('every contraption', () => {
  const kinds = [...SECTIONS.entries()];
  const byHand = kinds.filter(([, kind]) => !/^x\d+-/.test(kind));
  // Every hand-built one, and a spread of the forged thousand: all of those take minutes.
  const forged = kinds.filter(([at, kind]) => /^x\d+-/.test(kind) && at % 13 === 0);
  it('is there', () => {
    expect(Object.keys(HUNDRED)).toHaveLength(102);
    expect(SECTIONS).toHaveLength(1180);
    expect(new Set(SECTIONS).size).toBe(1180);
    expect(new Set(Object.values(HUNDRED).map((c) => c.title)).size).toBe(102);
  });
  for (const [name, list] of [['built by hand', byHand], ['forged', forged]] as const) it(`lets marbles through when a course is made of it alone: ${name}`, () => {
    const stuck: string[] = [];
    for (const [at, kind] of list) for (const seed of [1, 2]) {
      const race = run(makeRace(8, 15, seeded(seed * 4099 + at * 31), [kind]));
      if (race.winner === null) stuck.push(`${kind}, seed ${seed}`);
    }
    expect(stuck).toEqual([]);
  }, 120_000);
});
