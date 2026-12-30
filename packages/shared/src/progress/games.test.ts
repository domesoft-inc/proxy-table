import { describe, expect, it } from 'vitest';
import { SCRATCH_PRIZES, buyTicket, guessHiLo, hiloOf, hiloPays, startHiLo } from './games.js';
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

describe('scratch cards', () => {
  it('shows three alike only of what was won', () => {
    let seed = 1;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 2000; i++) {
      const t = buyTicket(10, random);
      const counts = new Map<number, number>();
      for (const c of t.cells) counts.set(c, (counts.get(c) ?? 0) + 1);
      expect(t.cells).toHaveLength(9);
      const three = [...counts].filter(([, n]) => n >= 3).map(([c]) => c);
      expect(three).toEqual(t.prize < 0 ? [] : [t.prize]);
      expect(t.win).toBe(t.prize < 0 ? 0 : 10 * SCRATCH_PRIZES[t.prize]!.pays);
    }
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
    applyAction(p, { k: 'scratch', bet: 10 }, 0, () => 0);
    expect(p.casinoStats?.scratch).toEqual({ plays: 1, spent: 10, gained: 1000 });
    expect(p.casinoStats?.plinko).toEqual({ plays: 1, spent: 10, gained: win });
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
  it('gives one wheel spin a day, of rolls or a chest', () => {
    const p = freshProfile();
    const noon = new Date(2026, 0, 1, 12).getTime();
    expect(applyAction(p, { k: 'wheel' }, noon, () => 6.5 / 12).wheel).toBe(6);
    expect(p.chests).toEqual(['chest-universal']);
    expect(applyAction(p, { k: 'wheel' }, noon, () => 0).ok).toBe(false);
    expect(applyAction(p, { k: 'wheel' }, noon + 86_400_000, () => 0).ok).toBe(true);
    expect(p.rolls).toBe(25);
    expect(normalizeProfile(p).wheelDay).toBe(p.wheelDay);
  });
});
