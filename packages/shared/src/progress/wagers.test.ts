import { describe, expect, it } from 'vitest';
import { applyAction, freshProfile, normalizeProfile, type ProfileAction } from './profile.js';
import { chance, rangesFor, timesFor, wagerPays, type GameFacts, type OddsAsk } from './wagers.js';

const random = () => 0.5;
const ask: OddsAsk = { kind: 'winner', seat: 0, pick: 0, names: ['Ann', 'Bo'], mine: 0, startingLife: 20 };
const place = { k: 'wagerPlace', room: 'r1', kind: 'winner', seat: 1, pick: 0, amount: 50, names: ['Ann', 'Bo'], mine: 0, startingLife: 20 } as const;

const settle = (facts: Partial<GameFacts>, final = true): ProfileAction => ({ k: 'wagerSettle', room: 'r1', final, facts: { winner: null, life: [20, 20], turns: null, seconds: null, stats: [null, null], ...facts } });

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
    applyAction(p, settle({ winner: 1, life: [0, 9] }), 0, random);
    expect(p.rolls).toBe(100);
    expect(p.wagers).toBeUndefined();
  });
  it('takes any whole stake, up to everything', () => {
    const p = freshProfile();
    p.rolls = 1234;
    for (const amount of [0, -5, 2.5, 1235]) expect(applyAction(p, { ...place, amount }, 0, random).ok).toBe(false);
    expect(applyAction(p, { ...place, amount: 1234 }, 0, random).ok).toBe(true);
    expect(p.rolls).toBe(0);
  });
  it('lets a bet be taken back until the game starts, and never after', () => {
    let p = freshProfile();
    p.rolls = 150;
    applyAction(p, place, 0, random);
    applyAction(p, { k: 'wagerCancel', id: p.wagers![0]!.id }, 0, random);
    expect(p.rolls).toBe(150);
    applyAction(p, place, 0, random);
    applyAction(p, { k: 'wagerLock', room: 'r1' }, 5, random);
    p = normalizeProfile(JSON.parse(JSON.stringify(p)));
    expect(applyAction(p, { k: 'wagerCancel', id: p.wagers![0]!.id }, 0, random).ok).toBe(false);
    expect(applyAction(p, place, 0, random).ok).toBe(false);
    expect(p.rolls).toBe(100);
  });
  it('loses a locked bet on a game that was walked away from, and gives an open one back', () => {
    const p = freshProfile();
    p.rolls = 150;
    applyAction(p, place, 0, random);
    applyAction(p, { k: 'wagerSweep', room: 'r2' }, 0, random);
    expect(p.rolls).toBe(150);
    applyAction(p, place, 0, random);
    applyAction(p, { k: 'wagerLock', room: 'r1' }, 5, random);
    applyAction(p, { k: 'wagerSweep', room: 'r1' }, 0, random);
    expect(p.rolls).toBe(100);
    expect(p.wagers).toBeUndefined();
  });
  it('pays each of several bets on what it was about, and waits for what nobody has said yet', () => {
    const p = freshProfile();
    p.rolls = 500;
    for (const more of [{}, { kind: 'rounds', seat: 0, pick: 1 }, { kind: 'spells', seat: 1, pick: 2 }] as const) applyAction(p, { ...place, ...more }, 0, random);
    expect(p.rolls).toBe(350);
    applyAction(p, settle({ winner: 1, life: [0, 9], turns: 15 }, false), 0, random);
    expect(p.wagers!.map((w) => w.kind)).toEqual(['spells']);
    const after = p.rolls;
    applyAction(p, settle({ winner: 1, life: [0, 9], stats: [null, { spells: 12 }] }), 0, random);
    expect(p.rolls).toBeGreaterThan(after + 50);
    expect(p.wagers).toBeUndefined();
  });
  it('has outcomes whose chances add up, so that betting on all of them never pays', () => {
    for (const kind of ['rounds', 'clock', 'life', 'draws', 'tokens'] as const) {
      const odds = rangesFor(kind, 20).map((_, pick) => chance({ ...ask, kind, pick }, []));
      expect(odds.reduce((a, b) => a + b, 0)).toBeCloseTo(1);
      for (const p of odds) expect(p * timesFor(p)).toBeLessThan(1);
    }
  });
});

it('never gives a new wager the number of an old one', () => {
  const p = { ...freshProfile(), rolls: 1000 };
  const act = (action: ProfileAction) => applyAction(p, action, 0, random);
  act(place);
  const first = p.wagers![0]!.id;
  act({ k: 'wagerCancel', id: first });
  act({ ...place, room: 'r2' });
  act({ k: 'wagerCancel', id: first });
  expect(p.wagers).toHaveLength(1);
  expect(normalizeProfile(p).wagerNo).toBe(p.wagerNo);
});

it('pays odds such as 1.15 in full', () => {
  expect(wagerPays({ amount: 100, times: 1.15 })).toBe(115);
});

it('drops a saved wager with odds no bet is ever given', () => {
  const wager = { id: 1, room: 'r', kind: 'winner', seat: 0, pick: 0, amount: 1, times: 1e308, startingLife: 20 };
  expect(normalizeProfile({ ...freshProfile(), wagers: [wager] }).wagers).toBeUndefined();
});
