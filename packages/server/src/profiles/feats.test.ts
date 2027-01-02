import { describe, expect, it } from 'vitest';
import { countEvents, countView, finalStats, mvpOf, newCount, type Count } from './counter.js';

const ev = (e: object) => ({ e }) as never;
const step = (turn: number, active = 0) => ev({ k: 'step', turn, active, step: 'untap' });
const move = (old: string, next: string | null, from: string, to: string, card: string | null, seat = 0, types = ['creature'], name = 'Bear', cause = 'effect') =>
  ev({ k: 'zone', from, to, old, new: next, card, seat, cause, lki: { name, types, owner: seat, controller: seat } });
const hit = (src: string, to: object, n: number, combat = true) => ev({ k: 'damage', src, to, n, combat });

/** A bear cast on turn 1 by seat 0. */
function withBear(): Count {
  const count = newCount();
  countEvents(count, 0, [step(1), move('h1', 's1', 'hand', 'stack', 'c1'), move('s1', 'b1', 'stack', 'battlefield', 'c1', 0, ['creature'], 'Bear', 'resolve')]);
  return count;
}

describe('what a seat did', () => {
  it('splits damage into dealt, taken, combat and soaked', () => {
    const count = withBear();
    countEvents(count, 0, [hit('b1', { player: 1 }, 5), hit('b1', { player: 1 }, 2, false), hit('x', { player: 0 }, 3), hit('x', { obj: 'b1' }, 1)]);
    expect(finalStats(count, 0, 1)).toMatchObject({ damage: 7, combatDamage: 5, biggestHit: 5, damageTaken: 3, soaked: 1, creature: 1, spells: 1 });
  });

  it('takes the biggest hit of a stack of tokens from one of them, not from all together', () => {
    const swing = (src: string) => ev({ k: 'damage', src, to: { player: 1 }, n: 2_000_000_001, combat: true, shares: [[1, 1], [2, 1_000_000_000]] });
    const count = withBear();
    countEvents(count, 0, [swing('b1')]);
    expect(finalStats(count, 0, 1)).toMatchObject({ damage: 2_000_000_001, biggestHit: 2 });
    // Also where the source is only seen afterwards.
    const late = newCount();
    countEvents(late, 0, [step(1), swing('t1')]);
    late.things.t1 = { card: 't1', owner: 0, controller: 0 };
    expect(finalStats(late, 0, 1)).toMatchObject({ damage: 2_000_000_001, biggestHit: 2 });
  });

  it('counts a hit for each token that dealt damage, and the damage of each token that was hit', () => {
    const counts = (events: never[], late = false): object => {
      const count = newCount();
      if (!late) count.things.t1 = { card: 't1', owner: 0, controller: 0 };
      count.things.t2 = { card: 't2', owner: late ? 1 : 0, controller: late ? 1 : 0 };
      countEvents(count, 0, [step(1), ...events]);
      count.things.t1 = { card: 't1', owner: 0, controller: 0 };
      const { hits, damage, soaked, biggestHit } = finalStats(count, 0, 1);
      return { hits, damage, soaked, biggestHit };
    };
    // Three deal two each, and one had its damage prevented.
    const swing = ev({ k: 'damage', src: 't1', to: { player: 1 }, n: 6, combat: true, shares: [[2, 3], [0, 1]] });
    for (const late of [false, true]) expect(counts([swing], late)).toEqual({ hits: 3, damage: 6, soaked: 0, biggestHit: 2 });
    // Two to each of three.
    const sweep = (many?: number) => ev({ k: 'damage', src: 't1', to: { obj: 't2' }, n: 2, combat: false, ...(many ? { many } : {}) });
    for (const late of [false, true]) {
      const want = { hits: 3, damage: 6, soaked: late ? 0 : 6, biggestHit: 2 };
      expect([counts([sweep(3)], late), counts([sweep(), sweep(), sweep()], late)]).toEqual([want, want]);
    }
  });

  it('counts a stack of tokens for as many as it is: made, attacking, blocking and dying', () => {
    const MANY = 2_000_000_000;
    const gone = (id: string, seat: number, to: string) => ev({ k: 'zone', from: 'battlefield', to, old: id, new: null, card: null, seat, cause: 'destroy', lki: { name: 'Frog', types: ['creature'], owner: seat, controller: seat, many: MANY } });
    const count = newCount();
    count.things.t1 = { card: 't1', owner: 0, controller: 0 };
    countEvents(count, 0, [step(1), ev({ k: 'created', obj: 't1', zone: 'battlefield', controller: 0, many: MANY }), ev({ k: 'attack', obj: 't1', target: { player: 1 }, many: MANY }), ev({ k: 'attack', obj: 't1', target: { player: 1 } }),
      ev({ k: 'block', obj: 't1', attacker: 'x', many: 3 }), gone('t1', 0, 'graveyard'), gone('e1', 1, 'graveyard'), gone('e2', 1, 'exile')]);
    expect(finalStats(count, 0, 1)).toMatchObject({ tokens: MANY, attacks: MANY + 1, blocks: 3, creaturesLost: MANY, foesDestroyed: MANY, foesExiled: MANY });
    // Not past what can be counted.
    countEvents(count, 0, [ev({ k: 'attack', obj: 't1', target: { player: 1 }, many: Number.MAX_SAFE_INTEGER })]);
    expect(finalStats(count, 0, 1).attacks).toBe(Number.MAX_SAFE_INTEGER);
  });

  it('counts other players’ creatures dying apart from its own', () => {
    const count = withBear();
    countEvents(count, 0, [move('e1', 'e2', 'battlefield', 'graveyard', 'c9', 1, ['creature'], 'Ogre', 'destroy'), move('b1', 'g1', 'battlefield', 'graveyard', 'c1', 0, ['creature'], 'Bear', 'destroy')]);
    expect(finalStats(count, 0, 1)).toMatchObject({ foesDestroyed: 1, creaturesLost: 1 });
  });

  it('times its own longest turn', () => {
    const count = newCount();
    countEvents(count, 0, [step(1, 0)], false, 1000);
    countEvents(count, 0, [step(2, 1)], false, 91_000);
    countEvents(count, 0, [step(3, 0)], false, 500_000);
    expect(finalStats(count, 0, 3, 530_000)).toMatchObject({ longestTurn: 90, ownTurns: 2 });
  });
});

describe('the card of the match', () => {
  it('names its damage, following the card from spell to permanent', () => {
    const count = withBear();
    countEvents(count, 0, [hit('b1', { player: 1 }, 18)]);
    expect(mvpOf(count, 0, 1)).toMatchObject({ name: 'Bear', headline: 'Dealt 18 total damage' });
  });

  it('remembers turns survived and returns from the graveyard through several stays', () => {
    const count = withBear();
    countEvents(count, 0, [step(8), move('b1', 'g1', 'battlefield', 'graveyard', 'c1', 0, ['creature'], 'Bear', 'destroy')]);
    for (let i = 0; i < 3; i++) countEvents(count, 0, [move(`g${i + 1}`, `b${i + 2}`, 'graveyard', 'battlefield', 'c1'), move(`b${i + 2}`, `g${i + 2}`, 'battlefield', 'graveyard', 'c1')]);
    expect(mvpOf(count, 0, 8)).toMatchObject({ name: 'Bear', headline: 'Resurrected 3 times & survived 7 turns' });
  });

  it('counts damage as survived only when the card did not die of it', () => {
    const count = withBear();
    countEvents(count, 0, [hit('x', { obj: 'b1' }, 9), move('b1', 'g1', 'battlefield', 'graveyard', 'c1', 0, ['creature'], 'Bear', 'sba')]);
    expect(mvpOf(count, 0, 1)?.feats.join()).not.toContain('Soaked');
  });

  it('is never somebody else’s card, and a land only if it fought', () => {
    const count = newCount();
    countEvents(count, 0, [step(1), move('h', 'f1', 'hand', 'battlefield', 'c5', 0, ['land'], 'Forest', 'play'), move('o', 'o2', 'hand', 'stack', null, 1), step(9)]);
    countView(count, { battlefield: [{ id: 'o3', card: 'c9', def: { name: 'Ogre' }, owner: 1, controller: 1, kind: 'card', rules: { types: ['creature'] } }], stack: [] } as never, 0);
    countEvents(count, 0, [hit('o3', { player: 1 }, 30)]);
    expect(mvpOf(count, 0, 9)).toBeNull();
  });
});
