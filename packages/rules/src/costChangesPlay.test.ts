// Cost changes that count something (CR 601.2f, 118.7, 113.6d), played from invented card text:
// the total the pay prompt asks for, what it says changed it, and whether the spell is offered
// when only the changed cost can be paid. Each change is seen applying and not applying.
import type { CostSymbol } from '@proxytable/shared';
import { describe, expect, it } from 'vitest';
import { legalActions } from './engine.js';
import { aimAt, playTable, written, type Chooser, type PlayTable, readCard } from './testing/play.js';
import type { CardSpec } from './testing/scenario.js';

const named = (card: CardSpec, name: string): CardSpec => ({ ...card, card: { ...card.card, name } });
const words = (mana: readonly CostSymbol[] | undefined): string =>
  (mana ?? []).map((s) => (s.kind === 'generic' ? '{' + s.n + '}' : s.kind === 'color' ? '{' + s.c + '}' : '{?}')).sort().join('');
/** Casts and resolves; returns what the pay prompt asked for and what it said had changed the cost. */
const paid = (t: PlayTable, seat: number, name: string, choose?: Chooser): { cost: string; changes: string[] } => {
  const from = t.asked.length;
  t.cast(seat, name, choose);
  const p = t.asked.slice(from).find((x) => x.body.k === 'pay');
  if (!p || p.body.k !== 'pay') throw new Error('no payment was asked for ' + name);
  return { cost: words(p.body.cost.mana), changes: p.body.changes ?? [] };
};
const offered = (t: PlayTable, seat: number, name: string): boolean => legalActions(t.sc.state, t.sc.lib, seat).some((h) => h.action.t === 'cast' && h.obj === t.sc.id(name));

const bolt = readCard('Test Bolt', 'Instant', '{2}{R}', 'Test Bolt deals 3 damage to any target.');
const relic = (name: string) => written(name, 'Artifact', '{1}', '');
const bear = (name: string) => written(name, 'Creature — Bear', '{2}{G}', '', { pt: '2/2' });

describe('"this spell costs {1} less to cast for each ..." (CR 601.2f, 113.6d)', () => {
  const colossus = readCard('Test Colossus', 'Creature — Golem', '{6}', 'This spell costs {1} less to cast for each artifact you control.', '6/6');

  it('the pay prompt asks for the reduced total and says what changed it; with nothing to count the printed cost stands', () => {
    const t = playTable({ hands: [[colossus], []], battlefield: [[relic('Relic A'), relic('Relic B')], [relic('Their Relic')]] });
    expect(paid(t, 0, 'Test Colossus')).toStrictEqual({ cost: '{4}', changes: ['{2} less'] });
    const none = playTable({ hands: [[colossus], []], battlefield: [[], [relic('Their Relic')]] });
    expect(paid(none, 0, 'Test Colossus')).toStrictEqual({ cost: '{6}', changes: [] });
  });

  it('the spell is offered when the changed cost can be paid, and not when only it could not', () => {
    const field = [[relic('Relic A'), relic('Relic B')], []];
    expect(offered(playTable({ pools: ['RRRR', ''], hands: [[colossus], []], battlefield: field }), 0, 'Test Colossus')).toBe(true);
    expect(offered(playTable({ pools: ['RRR', ''], hands: [[colossus], []], battlefield: field }), 0, 'Test Colossus')).toBe(false);
    expect(offered(playTable({ pools: ['RRRR', ''], hands: [[colossus], []] }), 0, 'Test Colossus')).toBe(false);
  });

  it('"costs X less to cast, where X is the greatest power among Dragon creatures you control"', () => {
    const call = readCard('Test Wyrmcall', 'Sorcery', '{5}{R}', 'Test Wyrmcall costs X less to cast, where X is the greatest power among Dragon creatures you control.\nDraw a card.');
    const dragon = (name: string, pt: string) => written(name, 'Creature — Dragon', '{4}{R}', '', { pt });
    const t = playTable({ hands: [[call], []], battlefield: [[dragon('Small Wyrm', '2/2'), dragon('Great Wyrm', '4/4')], [dragon('Their Wyrm', '7/7')]] });
    expect(paid(t, 0, 'Test Wyrmcall')).toStrictEqual({ cost: '{1}{R}', changes: ['{4} less'] });
    const none = playTable({ hands: [[call], []], battlefield: [[], [dragon('Their Wyrm', '7/7')]] });
    expect(paid(none, 0, 'Test Wyrmcall').cost).toBe('{5}{R}');
  });
});

describe('"strive": more for each target beyond the first (CR 601.2f)', () => {
  const snare = readCard('Test Snare', 'Instant', '{U}', 'Strive — Test Snare costs {1}{G} more to cast for each target beyond the first.\nTap up to three target creatures.');
  const table = () => playTable({ hands: [[snare], []], battlefield: [[], [bear('Bear A'), bear('Bear B'), bear('Bear C')]] });

  it('one target costs what is printed; three cost twice the extra, and all three are tapped', () => {
    const one = table();
    expect(paid(one, 0, 'Test Snare', aimAt(['Bear A']))).toStrictEqual({ cost: '{U}', changes: [] });
    const all = table();
    expect(paid(all, 0, 'Test Snare', aimAt(['Bear A', 'Bear B', 'Bear C']))).toStrictEqual({ cost: '{2}{G}{G}{U}', changes: ['{2}{G}{G} more'] });
    expect(['Bear A', 'Bear B', 'Bear C'].map((n) => all.sc.find(n).status.tapped)).toStrictEqual([true, true, true]);
  });
});

describe('cost changes of permanents that count (CR 601.2f)', () => {
  it('"the first spell you cast each turn costs {1} less for each creature you control": the first, not the second, not the opponent\'s', () => {
    const general = readCard('Test Marshal', 'Creature — Soldier', '{1}{W}', 'The first spell you cast each turn costs {1} less to cast for each creature you control.', '1/1');
    const t = playTable({ hands: [[bolt, named(bolt, 'Second Bolt')], [named(bolt, 'Their Bolt')]], battlefield: [[general, bear('Bear A')], []] });
    expect(paid(t, 0, 'Test Bolt', aimAt([1]))).toStrictEqual({ cost: '{R}', changes: ['{2} less (Test Marshal)'] });
    expect(paid(t, 0, 'Second Bolt', aimAt([1]))).toStrictEqual({ cost: '{2}{R}', changes: [] });
    const theirs = playTable({ turn: { active: 1, priority: 1 }, hands: [[], [named(bolt, 'Their Bolt')]], battlefield: [[general], []] });
    expect(paid(theirs, 1, 'Their Bolt', aimAt([0])).cost).toBe('{2}{R}');
  });

  it('"spells you cast cost {1} more for each spell you have already cast this turn": 0, 1, 2 more', () => {
    const toll = readCard('Test Toll Gate', 'Enchantment', '{1}{R}', 'Spells you cast cost {1} more to cast for each spell you have already cast this turn.');
    const t = playTable({ hands: [[bolt, named(bolt, 'Second Bolt'), named(bolt, 'Third Bolt')], []], battlefield: [[toll], []] });
    expect(paid(t, 0, 'Test Bolt', aimAt([1])).cost).toBe('{2}{R}');
    expect(paid(t, 0, 'Second Bolt', aimAt([1]))).toStrictEqual({ cost: '{3}{R}', changes: ['{1} more (Test Toll Gate)'] });
    expect(paid(t, 0, 'Third Bolt', aimAt([1])).cost).toBe('{4}{R}');
  });

  it('"instants and sorceries you cast cost {1} less for each +1/+1 counter on ~": as many as there are, and only those spells', () => {
    const scholar = readCard('Test Scholar', 'Creature — Wizard', '{1}{U}', 'Instants and sorceries you cast cost {1} less to cast for each +1/+1 counter on Test Scholar.', '1/1');
    const t = playTable({ hands: [[bolt, named(bolt, 'Second Bolt'), bear('Hand Bear')], []], battlefield: [[scholar], []] });
    expect(paid(t, 0, 'Test Bolt', aimAt([1])).cost).toBe('{2}{R}');
    t.d.act(0, { t: 'fix', op: { op: 'counters', on: { obj: t.sc.id('Test Scholar') }, kind: '+1/+1', delta: 2 } });
    expect(paid(t, 0, 'Second Bolt', aimAt([1]))).toStrictEqual({ cost: '{R}', changes: ['{2} less (Test Scholar)'] });
    expect(paid(t, 0, 'Hand Bear').cost).toBe('{2}{G}');
  });
});

describe('a cost change for the turn (CR 611.2)', () => {
  const surge = readCard('Test Surge', 'Sorcery', '{R}', 'Spells you cast this turn cost {2} less to cast.');

  it('from when it resolves, for its controller only', () => {
    const t = playTable({ hands: [[surge, bolt], []] });
    t.cast(0, 'Test Surge');
    expect(paid(t, 0, 'Test Bolt', aimAt([1]))).toStrictEqual({ cost: '{R}', changes: ['{2} less (Test Surge)'] });
    const theirs = playTable({ hands: [[surge], [named(bolt, 'Their Bolt')]] });
    theirs.cast(0, 'Test Surge');
    theirs.d.pass(0);
    expect(paid(theirs, 1, 'Their Bolt', aimAt([0])).cost).toBe('{2}{R}');
    const without = playTable({ hands: [[bolt], []] });
    expect(paid(without, 0, 'Test Bolt', aimAt([1])).cost).toBe('{2}{R}');
  });
});
