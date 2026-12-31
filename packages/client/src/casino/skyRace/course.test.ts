import { describe, expect, it } from 'vitest';
import { STEP, makeRace, step } from '../marbleSim.js';
import { skyCourse } from './course.js';

const seeded = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

describe('the sky course', () => {
  it('is one every racer can get down', () => {
    for (let at = 1; at <= 10; at++) {
      const random = seeded(at * 7919);
      const course = skyCourse(random);
      const race = makeRace(8, course.finish / 140, random, undefined, course);
      race.r = 17;
      for (let i = 0; i < 240 / STEP && race.winner === null; i++) step(race);
      expect(race.winner, `course ${at}: got to ${Math.round(race.lead)} of ${Math.round(race.finish)}`).not.toBeNull();
    }
  }, 60_000);
});
