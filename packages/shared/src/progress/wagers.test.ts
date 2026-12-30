import { describe, expect, it } from 'vitest';
import { applyAction, freshProfile, normalizeProfile } from './profile.js';
import { chance, timesFor, type OddsAsk } from './wagers.js';

const random = () => 0.5;
const ask: OddsAsk = { kind: 'winner', seat: 0, pick: 0, names: ['Ann', 'Bo'], mine: 0, startingLife: 20 };
const place = { k: 'wagerPlace', room: 'r1', kind: 'winner', seat: 1, pick: 0, amount: 50, names: ['Ann', 'Bo'], mine: 0, startingLife: 20 } as const;

describe('wagers', () => {
  it('gives two unknown players even odds, paying a little under double', () => {
    expect(chance(ask, [])).toBeCloseTo(0.5);
    expect(timesFor(0.5)).toBe(1.8);
  });
  it('makes a narrower guess pay more', () => {
    const range = chance({ ...ask, kind: 'life', pick: 2 }, []);
    const exact = chance({ ...ask, kind: 'exact', pick: 12 }, []);
    expect(exact).toBeLessThan(range);
    expect(timesFor(exact)).toBeGreaterThan(timesFor(range));
    expect(chance({ ...ask, kind: 'exact', pick: 0 }, [])).toBe(0);
    let all = 0;
    for (let pick = 0; pick < 4; pick++) all += chance({ ...ask, kind: 'life', pick }, []);
    expect(all).toBeCloseTo(1);
  });
  it('takes the stake, keeps it over a reload and settles once', () => {
    let p = freshProfile();
    p.rolls = 60;
    expect(applyAction(p, place, 0, random).ok).toBe(true);
    expect(p.rolls).toBe(10);
    expect(applyAction(p, place, 0, random).ok).toBe(false);
    p = normalizeProfile(JSON.parse(JSON.stringify(p)));
    applyAction(p, { k: 'wagerSettle', room: 'r1', facts: { winner: 1, life: [0, 9], draws: [null, null] } }, 0, random);
    expect(p.rolls).toBe(100);
    expect(p.wagers).toBeUndefined();
  });
  it('gives back a bet taken back, left for another room, or that nobody can judge', () => {
    const p = freshProfile();
    p.rolls = 150;
    applyAction(p, place, 0, random);
    applyAction(p, { k: 'wagerCancel', id: p.wagers![0]!.id }, 0, random);
    expect(p.rolls).toBe(150);
    applyAction(p, place, 0, random);
    applyAction(p, { k: 'wagerRefund', room: 'r2' }, 0, random);
    expect(p.rolls).toBe(150);
    applyAction(p, { ...place, kind: 'draws', pick: 1 }, 0, random);
    applyAction(p, { k: 'wagerSettle', room: 'r1', facts: { winner: 0, life: [5, 0], draws: [null, null] } }, 0, random);
    expect(p.rolls).toBe(150);
  });
});
