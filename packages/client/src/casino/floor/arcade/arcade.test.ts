import { describe, expect, it } from 'vitest';
import { ARCADE, HORSES, arcadeStars } from '@proxytable/shared';
import { ease, sameShape, short } from './cabin.js';
import { DONE_S, POST_S, gallop } from './horseRace.js';
import { powerAt, pushCoins, sent } from './knocks.js';
import { RULES, bendAt, drive, startRace, type Drive, type Kind, type Race } from './raceSim.js';

/** The same numbers every time. */
const dice = (seed: number) => (): number => {
  seed = (seed * 16807) % 2147483647;
  return seed / 2147483647;
};
const KINDS: Kind[] = ['cars', 'bikes', 'karts'];
function race(kind: Kind, hand: (s: Race) => Partial<Drive>, seed = 7): Race {
  const s = startRace();
  const random = dice(seed);
  for (let i = 0; i < 60 * 200 && !s.over; i++) drive(RULES[kind], s, 1 / 60, { steer: 0, brake: false, use: false, burn: false, ...hand(s) }, random);
  return s;
}
/** Keeps to the middle, as one who has the hang of it does. */
const fair = (kind: Kind) => (s: Race): Partial<Drive> => {
  const me = s.cars[0]!;
  const off = me[1]! - bendAt(RULES[kind].course, me[0]! + 14) * 60;
  return { steer: off > 0.7 ? -1 : off < -0.7 ? 1 : 0, use: true, burn: s.fuel > 0.5 };
};

describe('the races', () => {
  it.each(KINDS)('%s: a fair driver wins something, and one asleep at the wheel does not', (kind) => {
    const races = [3, 11, 29, 47].map((seed) => race(kind, fair(kind), seed));
    expect(races.every((s) => s.over)).toBe(true);
    // A greasy lap can cost anyone the prize now and then.
    expect(races.filter((s) => arcadeStars(kind, s.score) > 0).length).toBeGreaterThan(2);
    const asleep = race(kind, () => ({}));
    expect(asleep.over).toBe(true);
    expect(asleep.score).toBeLessThan(ARCADE[kind].goals[0]);
    expect(asleep.cars.flat().every(Number.isFinite)).toBe(true);
  });
});

describe('the horses', () => {
  it('lets only the winner reach the post first, whatever the race', () => {
    for (let seed = 1; seed < 60; seed++) for (let winner = 0; winner < HORSES.length; winner++) {
      const at = gallop(seed, winner, POST_S);
      expect(at[winner]).toBeCloseTo(1);
      expect(at.every((far, i) => i === winner || far < 1)).toBe(true);
      expect(gallop(seed, winner, DONE_S).every((far) => far >= 1)).toBe(true);
    }
  });
});

describe('the coin pusher', () => {
  it('pushes a full bed over the edge, a coin at a time', () => {
    const coins = Array.from({ length: 70 }, (_, i) => [((i % 10) - 4.5) * 0.11, 0.38 - Math.floor(i / 10) * 0.096, 0, 0, 0]);
    const s = { score: 0, left: -1, over: false, say: '', coins, time: 0, stock: 0, x: 0, wait: 0, still: 0 };
    let out = 0;
    for (let i = 0; i < 60 * 40; i++) {
      if (i % 40 === 0) s.coins.push([Math.sin(i) * 0.4, -0.45, 1, 0, 0.3]);
      const { won, lost } = pushCoins(s, 1 / 60);
      out += won.length + lost;
    }
    expect(out).toBeGreaterThan(5);
    expect(s.coins.length + out).toBe(130);
    expect(s.coins.flat().every(Number.isFinite)).toBe(true);
  });
});

describe("Ogre's Bell", () => {
  it('fills and drains, and only a blow at nearly full power rings it', () => {
    expect([0, 0.5, 1, 1.5, 2].map(powerAt)).toEqual([0, 0.5, 1, 0.5, 0]);
    expect(sent(1, 0.5)).toBe(1);
    expect(sent(1, 0)).toBeLessThan(1);
    expect(sent(0.9, 1)).toBeLessThan(0.97);
    expect(sent(0, 1)).toBe(0.05);
  });
});

describe('what the others are shown', () => {
  it('takes only what has the shape of the game', () => {
    const like = { score: 0, say: '', cars: [[0, 0]] };
    expect(sameShape({ score: 4, say: 'Go', cars: [[1, 2], [3, 4]] }, like)).toBe(true);
    for (const bad of [null, 4, {}, { ...like, score: 'x' }, { ...like, score: NaN }, { ...like, cars: [['x']] }, { ...like, cars: [[1]] }, { ...like, cars: Array(601).fill([0]) }]) expect(sameShape(bad, like)).toBe(false);
  });
  it('moves smoothly, but jumps in whole numbers', () => {
    expect(ease({ x: 0.5, lap: 1 }, { x: 1.5, lap: 2 }, 0.5)).toEqual({ x: 1, lap: 2 });
    expect(short({ x: 1.23456 })).toEqual({ x: 1.235 });
  });
});
