// One instruction about several things at once, and about one of two kinds of target (text/grammar/effectSweep.ts).
import { describe, expect, it } from 'vitest';
import { aimAt, playedWhole, readCard } from './testing/play.js';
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
