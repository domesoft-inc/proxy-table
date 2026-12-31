import { describe, expect, it } from 'vitest';
import { SECTIONS } from './marbleCourse.js';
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

describe('every contraption', () => {
  it('lets marbles through when a course is made of it alone', () => {
    expect(SECTIONS).toHaveLength(1080);
    // Every hand-built one, and a spread of the forged thousand: all of those take minutes.
    for (const [at, kind] of SECTIONS.entries()) {
      if (at >= 80 && at % 13) continue;
      for (const seed of [1, 2]) {
        const race = run(makeRace(8, 15, seeded(seed * 4099 + at * 31), [kind]));
        expect(race.winner, `${kind}, seed ${seed}`).not.toBeNull();
      }
    }
  }, 120_000);
});
