import { describe, expect, it } from 'vitest';
import { guessHiLo, hiloOf, hiloPays, startHiLo } from './games.js';
import { PLINKO, PLINKO_PAYS, dropBall } from './plinko.js';
import { applyAction, freshProfile, normalizeProfile } from './profile.js';

/** The numbers given, in order. */
const rolled = (...values: number[]) => () => values.shift() ?? 0;

describe('plinko', () => {
  it('falls to the bottom the same way for the same numbers, lands mostly near the middle and pays back about what goes in', () => {
    let seed = 7;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const counts = Array<number>(9).fill(0);
    let paid = 0;
    for (let i = 0; i < 3000; i++) {
      const d = dropBall(100, random);
      counts[d.slot]!++;
      paid += d.win;
      expect(d.path.at(-1)!.y).toBe(PLINKO.height - PLINKO.ballR);
      expect(d.path.length).toBeLessThan(60 * 10);
      expect(d.win).toBe(Math.floor(100 * PLINKO_PAYS[d.slot]!));
    }
    expect(counts[4]!).toBeGreaterThan(counts[0]! * 1.3);
    expect(paid / 300_000).toBeGreaterThan(0.9);
    expect(paid / 300_000).toBeLessThan(1.05);
    expect(dropBall(10, () => 0.25)).toEqual(dropBall(10, () => 0.25));
  });
});

describe('higher or lower', () => {
  it('grows the pot on a right guess and loses it on an equal or wrong card', () => {
    const run = startHiLo(100, rolled(0)); // an ace
    expect(hiloPays(run.card, 'lower')).toBe(0);
    const up = guessHiLo(run, 'higher', rolled(6 / 52)); // a seven
    expect(up).toMatchObject({ step: 1, pot: Math.floor(100 * 0.95 * 13 / 12) });
    expect(guessHiLo(up, 'higher', rolled(19 / 52))).toMatchObject({ outcome: 'lost', pot: 0 });
    expect(hiloOf(up)).toEqual(up);
    expect(hiloOf({ card: 99 })).toBeNull();
  });
});

describe('the casino games in a profile', () => {
  const rich = () => ({ ...freshProfile(), rolls: 1000 });
  it('takes the price, pays the prize and counts both', () => {
    const p = rich();
    const { win } = applyAction(p, { k: 'plinko', bet: 10 }, 0, () => 0.25).drop!;
    expect(p.rolls).toBe(990 + win);
    expect(p.casinoStats?.plinko).toEqual({ plays: 1, spent: 10, gained: win });
  });
  it('stakes no winnings of Plinko balls that are still falling', () => {
    const p = { ...freshProfile(), rolls: 30 };
    expect(applyAction(p, { k: 'plinko', bet: 25, unseen: 10 }, 0, () => 0.25)).toMatchObject({ ok: false });
    expect(p.rolls).toBe(30);
    expect(applyAction(p, { k: 'plinko', bet: 25, unseen: 5 }, 0, () => 0.25).ok).toBe(true);
  });
  it('makes a guess only once, and pays on cashing out', () => {
    const p = rich();
    applyAction(p, { k: 'hilodeal', bet: 100 }, 0, () => 0);
    const guess = { k: 'hilo', move: 'higher', run: 1, step: 0 } as const;
    expect(applyAction(p, guess, 0, () => 0.6).ok).toBe(true);
    expect(applyAction(p, guess, 0, () => 0.6).ok).toBe(false);
    expect(applyAction(p, { k: 'hilo', move: 'cash', run: 1, step: 1 }, 0, () => 0).ok).toBe(true);
    expect(p.rolls).toBe(1002);
    expect(p.casinoStats?.hilo).toEqual({ plays: 1, spent: 100, gained: 102 });
  });
  it('takes at least 50 for a turn of the wheel and pays by where it stops, or a chest', () => {
    const p = rich();
    expect(applyAction(p, { k: 'wheel', bet: 10 }, 0, () => 0).ok).toBe(false);
    expect(applyAction(p, { k: 'wheel', bet: 50 }, 0, () => 8.5 / 24).wheel).toBe(8);
    expect(p.rolls).toBe(1200);
    applyAction(p, { k: 'wheel', bet: 100 }, 0, () => 17.5 / 24);
    expect(p.rolls).toBe(1100);
    expect(p.chests).toEqual(['chest-universal']);
    expect(p.casinoStats?.wheel).toEqual({ plays: 2, spent: 150, gained: 250 });
  });
});

it('pays higher or lower in whole numbers', () => {
  expect(guessHiLo({ bet: 100, card: 5, pot: 100, step: 0 }, 'lower', () => 0).pot).toBe(247);
});
