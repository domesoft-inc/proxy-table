import { describe, expect, it } from 'vitest';
import { bonusesFor } from './bonus.js';
import { finishGame, freshProgress } from './state.js';
import { noStats } from './stats.js';
import type { AdvancedStats } from './advanced.js';

const counted = (values: AdvancedStats['values']): AdvancedStats => ({ values, versus: [] });
const long = { won: false, rounds: 9 };
const total = (values: AdvancedStats['values'], game = long): number => bonusesFor(counted(values), game).reduce((n, b) => n + b.xp, 0);

describe('bonus XP', () => {
  it('lists only what happened, with how many of each', () => {
    expect(bonusesFor(counted({ dealt10Turn: true, dealt20Turn: false, knockedOut: 2, flipsWon: 0 }), long)).toEqual([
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
    expect([total(values), total(values, { won: true, rounds: 9 })]).toEqual([0, 25]);
  });
  it('pays for coming through unharmed only in a game that was played out', () => {
    const values = { neverLostCreature: true, noCombatDamage: true };
    expect([total(values), total(values, { won: true, rounds: 4 }), total({ ...values, outHow: 'Conceded' })]).toEqual([6000, 0, 0]);
  });
  it('is added once: a streak does not multiply it', () => {
    const p = { ...freshProgress(), rolls: 0, level: 5, streak: 3 };
    const receipt = finishGame(p, noStats(), { won: true, advanced: counted({ hitEveryone: true }) });
    expect(receipt.totalXp).toBe(receipt.matchXp + 100);
    expect(finishGame({ ...freshProgress(), rolls: 0, level: 5 }, noStats(), { won: true }).bonuses).toBeUndefined();
  });
});
