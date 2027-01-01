import { describe, expect, it } from 'vitest';
import { bonusesFor } from './bonus.js';
import { finishGame, freshProgress } from './state.js';
import { noStats } from './stats.js';
import type { AdvancedStats } from './advanced.js';

const counted = (values: AdvancedStats['values']): AdvancedStats => ({ values, versus: [] });
const lost = { won: false };
const total = (values: AdvancedStats['values'], game = lost): number => bonusesFor(counted(values), game).reduce((n, b) => n + b.xp, 0);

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
  it('is not paid for a game that ended before one whole turn', () => {
    for (const turns of [0, 1]) expect(finishGame({ ...freshProgress(), rolls: 0, level: 5 }, { ...noStats(), turns }, { won: true, advanced: counted({ noCombatDamage: true }) }).bonuses).toBeUndefined();
  });
  it('is added once: a streak does not multiply it', () => {
    const p = { ...freshProgress(), rolls: 0, level: 5, streak: 3 };
    const receipt = finishGame(p, { ...noStats(), turns: 2 }, { won: true, advanced: counted({ hitEveryone: true }) });
    expect(receipt.totalXp).toBe(receipt.matchXp + 100);
    expect(finishGame({ ...freshProgress(), rolls: 0, level: 5 }, noStats(), { won: true }).bonuses).toBeUndefined();
  });
});
