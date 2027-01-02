import { describe, expect, it } from 'vitest';
import { bonusesFor } from './bonus.js';
import { climbOf, draftsWaiting, finishGame, freshProgress } from './state.js';
import { noStats, satOut } from './stats.js';
import type { AdvancedStats } from './advanced.js';

const counted = (values: AdvancedStats['values']): AdvancedStats => ({ values, versus: [] });
const lost = { won: false };
const total = (values: AdvancedStats['values'], game = lost): number => bonusesFor(counted(values), game).reduce((n, b) => n + b.xp, 0);

it('a receipt tells of every level and chest pick, listed or not, also with no room for more picks', () => {
  for (const [full, count] of [[false, 3000], [true, 3000], [true, 50]] as const) {
    const p = { ...freshProgress(), rolls: 0, level: 9, ...(full ? { drafts: Array.from({ length: 500 }, () => ['chest-magic', 'chest-scrolls', 'chest-hoops']) } : {}) };
    const waiting = draftsWaiting(p);
    const r = finishGame(p, { ...noStats(), turns: 12, ownTurns: 6, damage: count * 1000 }, { won: true });
    expect(p.level).toBeGreaterThan(10);
    expect(climbOf(r)).toEqual({ levels: p.level - 9, to: p.level, picks: draftsWaiting(p) - waiting });
    expect(r.reached !== undefined).toBe(p.level - 9 > 1000);
  }
  expect(climbOf({ levels: [] }).levels).toBe(0);
});

describe('bonus XP', () => {
  it('lists only what happened, with how many of each', () => {
    expect(bonusesFor(counted({ dealt10Turn: true, dealt20Turn: false, knockedOut: 2, flipsWon: 0 }), lost)).toEqual([
      { text: 'Dealt 10 or more damage in one turn', xp: 50 },
      { text: 'Players knocked out', count: 2, xp: 200 },
    ]);
  });
  it('stops paying for Treasures at 50, and never for +1/+1 counters', () => {
    expect(total({ treasures: 400 })).toBe(50);
    expect(total({ plusCounters: 400 })).toBe(800);
  });
  it('pays the winning blow to the winner alone', () => {
    const values = { winningBlow: { name: 'Ember Drake', n: 9 } };
    expect([total(values), total(values, { won: true })]).toEqual([0, 25]);
  });
  it('pays for coming through unharmed', () => {
    expect(total({ neverLostCreature: true, noCombatDamage: true })).toBe(6000);
  });
  it('needs something done: nothing on any turn, or gone before the first, is sitting out', () => {
    expect([0, 1, 9].map((ownTurns) => satOut({ ...noStats(), turns: 9, ownTurns }))).toEqual([true, true, true]);
    // Blocking before one's own first turn is playing.
    expect(satOut({ ...noStats(), turns: 2, blocks: 1 })).toBe(false);
  });
  it('is not paid for a game that ended before one whole turn', () => {
    for (const turns of [0, 1]) expect(finishGame({ ...freshProgress(), rolls: 0, level: 5 }, { ...noStats(), turns }, { won: true, advanced: counted({ noCombatDamage: true }) }).bonuses).toBeUndefined();
  });
  it('does not pay for what nobody put to the test, nor for waiting and giving up', () => {
    const safe = { neverLostCreature: true, noCombatDamage: true, quietStretch: 12, endedAbove: true };
    expect(total({ ...safe, mostCreatures: 0, timesAttacked: 0 })).toBe(220);
    expect(total({ ...safe, mostCreatures: 3, timesAttacked: 2 })).toBe(6220);
    expect(total({ ...safe, mostCreatures: 3, timesAttacked: 2, outHow: 'Conceded' })).toBe(0);
  });
  it('asks for playing on about half of your turns', () => {
    const pay = (lands: number) => finishGame({ ...freshProgress(), rolls: 0, level: 5 }, { ...noStats(), turns: 12, ownTurns: 6, lands }, { won: false, advanced: counted({ drew20: true }) }).bonuses;
    expect([pay(2), pay(3)?.length]).toEqual([undefined, 1]);
  });
  it('gives no win for a game a fix decided, and nothing at all for one nobody played', () => {
    const p = { ...freshProgress(), rolls: 0, level: 5, streak: 3 };
    const stats = { ...noStats(), turns: 10, ownTurns: 5, spells: 9 };
    const advanced = counted({ noCombatDamage: true });
    const byHand = finishGame(p, stats, { won: true, place: 1, advanced, unearned: 'byHand' });
    expect(byHand).toMatchObject({ unearned: 'byHand', multiplier: 1, score: 9, placement: { place: 2 } });
    expect([byHand.bonuses, p.streak]).toEqual([undefined, 3]);
    for (const unearned of ['idle', 'short'] as const) expect(finishGame(p, stats, { won: true, advanced, unearned })).toMatchObject({ totalXp: 0, rolls: 0, challenges: [] });
    expect([p.streak, p.rolls]).toEqual([3, byHand.rolls]);
  });
  it('is added once: a streak does not multiply it', () => {
    const p = { ...freshProgress(), rolls: 0, level: 5, streak: 3 };
    const receipt = finishGame(p, { ...noStats(), turns: 2 }, { won: true, advanced: counted({ hitEveryone: true }) });
    expect(receipt.totalXp).toBe(receipt.matchXp + 100);
    expect(finishGame({ ...freshProgress(), rolls: 0, level: 5 }, noStats(), { won: true }).bonuses).toBeUndefined();
  });
});
