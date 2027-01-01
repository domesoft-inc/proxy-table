// One instruction about several things at once, and about one of two kinds of target (text/grammar/effectSweep.ts).
import { describe, expect, it } from 'vitest';
import { aimAt, countersOf, playedWhole, readCard } from './testing/play.js';
import { basic, creature, placed } from './testing/scenario.js';

const deck = Array.from({ length: 12 }, () => basic('Forest'));

describe('a shield that is larger for some', () => {
  const healer = readCard('Test Healer', 'Creature — Elf Cleric', '{G}', "When ~ enters, prevent the next 1 damage that would be dealt to any target this turn. If it's a green creature, prevent the next 2 damage instead.", '1/5');
  const bolt = readCard('Test Bolt', 'Instant', '{R}', '~ deals 3 damage to any target.');
  const dealt = (at: string | number): number => {
    const t = playedWhole({ battlefield: [[placed(creature('Test Ant', '{G}', 1, 9), {}), placed(creature('Test Rat', '{B}', 1, 9), {})], []], hands: [[healer, bolt], []], libraries: [deck, deck], life: [20, 20] });
    t.cast(0, 'Test Healer', aimAt([at]));
    t.cast(0, 'Test Bolt', aimAt([at]));
    // Nothing is shielded that was not the target: the healer itself is green.
    const spare = typeof at === 'number' ? (t.sc.state.shields ?? []).filter((s) => (s.objs ?? []).length > 0).length : 0;
    return (typeof at === 'number' ? 20 - t.life(at) : t.sc.find(at).damage) + spare * 100;
  };
  it('is as large as the target says (CR 608.2c)', () => {
    expect([dealt('Test Ant'), dealt('Test Rat'), dealt(0), dealt(1)]).toStrictEqual([1, 2, 2, 2]);
  });
});

describe('hand, graveyard and permanents shuffled away', () => {
  it('leave at one moment, each to its owner (CR 608.2c, 701.24a)', () => {
    const sway = readCard('Test Sway', 'Sorcery', '{U}', "Each player shuffles their hand, graveyard, and all permanents they own into their library, then draws two cards. Each player's life total becomes 7.");
    const ant = creature('Test Ant', '{G}', 1, 1);
    const t = playedWhole({ battlefield: [[placed(ant, { controller: 1 }), ant], [ant]], hands: [[sway, ant], [ant, ant]], graveyards: [[ant], [ant]], libraries: [deck, deck], life: [20, 20] });
    const moves = t.cast(0, 'Test Sway').flatMap(({ e }) => (e.k === 'zone' && e.to === 'library' ? [e] : []));
    expect([moves.map((e) => e.from).sort(), new Set(moves.map((e) => e.batch)).size]).toStrictEqual([['battlefield', 'battlefield', 'battlefield', 'graveyard', 'graveyard', 'hand', 'hand', 'hand'], 1]);
    // (The spell itself is still on the stack, CR 608.2n.)
    expect([0, 1].map((s) => [t.hand(s).length, t.sc.state.zones.library[s]!.length, t.sc.state.zones.graveyard[s]!.length, t.life(s)])).toStrictEqual([[2, 14, 1, 7], [2, 14, 0, 7]]);
  });
});

describe('one X for all that is done with it (CR 608.2h)', () => {
  const ant = creature('Test Ant', '{G}', 1, 1);
  const go = (text: string, hands: number[], lives: number[], seats = 2) => {
    const rite = readCard('Test Rite', 'Sorcery', '{U}', text);
    const t = playedWhole({
      players: seats, hands: hands.map((n, i) => [...(i === 0 ? [rite] : []), ...Array.from({ length: n }, () => ant)]), life: lives,
      libraries: hands.map(() => Array.from({ length: 20 }, () => basic('Forest'))),
    });
    t.cast(0, 'Test Rite', aimAt([1]));
    return t.sc.state.players.map((p, i) => [t.hand(i).length, p.life, t.sc.state.zones.graveyard[i]!.length]);
  };
  it('a target that draws, and you gain as much', () => {
    expect(go('Target player draws X cards and you gain X life, where X is the number of cards in their hand.', [0, 3], [20, 20])).toStrictEqual([[0, 23, 1], [6, 20, 0]]);
  });
  it('each player by their own hand', () => {
    expect(go('Each player draws X cards and loses X life, where X is the number of cards in their hand.', [2, 3], [20, 20])).toStrictEqual([[4, 18, 1], [6, 17, 0]]);
  });
  it('each player discards first', () => {
    expect(go('Each player discards X cards and loses X life, where X is the number of cards in their hand.', [2, 3], [20, 20])).toStrictEqual([[0, 18, 3], [0, 17, 3]]);
  });
  it('counters for the creatures of each player: the same number for all', () => {
    const t = playedWhole({
      battlefield: [[ant, creature('Test Ox', '{G}', 2, 2)], [creature('Test Bee', '{G}', 1, 1)]], libraries: [deck, deck],
      hands: [[readCard('Test Rite', 'Sorcery', '{U}', 'Each player puts X +1/+1 counters on each creature they control, where X is the number of creatures with power 2 or less.')], []],
    });
    t.cast(0, 'Test Rite');
    expect(['Test Ant', 'Test Ox', 'Test Bee'].map((n) => countersOf(t, n))).toStrictEqual([3, 3, 3]);
  });
});
