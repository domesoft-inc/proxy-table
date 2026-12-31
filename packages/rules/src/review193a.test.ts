// Findings of a second review of the engine's core, each reproduced with invented cards before it was
// fixed: what a card did, and what the rules say of it.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import type { Seat } from './state.js';
import { advance, mainOf } from './testing/advance.js';
import { aimAt, both, countersOf, fight, playTable, readCard, say, type Chooser, type PlayTable } from './testing/play.js';
import { basic, creature, placed, type CardSpec } from './testing/scenario.js';

const ox = (name: string, p = 2, t = 2): CardSpec => creature('Test ' + name, '{1}', p, t);
const being = (name: string, type: string, pt: string, text = '', cost = '{1}'): CardSpec => readCard('Test ' + name, 'Creature — ' + type, cost, text, pt);
const thing = (name: string, type: string, text: string, cost = '{1}'): CardSpec => readCard('Test ' + name, type, cost, text);
const spell = (name: string, text: string, cost = '{0}'): CardSpec => readCard('Test ' + name, 'Instant', cost, text);
const lands = (n = 9): CardSpec[] => Array.from({ length: n }, () => basic('Plains'));
const see = (t: PlayTable, name: string) => chars(t.sc.state, t.sc.lib, t.sc.id(name));
const give = (seat: Seat): Chooser => (p) => (p.body.k === 'choosePlayer' ? { k: 'choosePlayer', seat } : undefined);
/** Activates a mana ability and answers what it asks. */
const tapFor = (t: PlayTable, seat: Seat, name: string, choice: number | null = null, choose?: Chooser): void => {
  t.d.act(seat, { t: 'manaAbility', obj: t.sc.id(name), ability: 0, choice });
  t.settle(choose);
};

describe('activating a mana ability (CR 605.1a, 106.12, 602.2)', () => {
  const grove = thing('Grove', 'Artifact', '{T}: Add {G} for each Elf you control.');
  const chimes = thing('Chimes', 'Artifact', '{T}: A player of your choice adds {C}.');
  const both2 = thing('Pair', 'Artifact', '{T}: Add {W}. A player of your choice adds {C}.');
  const mine = thing('Mine', 'Enchantment', 'Whenever you activate an ability, you gain 1 life.');
  const taps = thing('Taps', 'Enchantment', 'Whenever an opponent taps an artifact for mana, you gain 1 life.');
  const lives = (board: CardSpec, choose?: Chooser): number[] => {
    const t = playTable({ libraries: [lands(), lands()], pools: ['', ''], battlefield: [[board, mine], [mine, taps]] });
    // The second copy of the watcher is the other player's: both watch the one activation.
    tapFor(t, 0, board.card.name, null, choose);
    return [t.life(0) - 40, t.life(1) - 40];
  };
  it('counts also when it adds no mana, but nothing was tapped for mana then (G10)', () => {
    expect(lives(grove)).toStrictEqual([1, 0]);
  });
  it('is done by who activated it, whoever gets the mana (G11), and tapped the artifact for mana (G12)', () => {
    expect(lives(chimes, give(0))).toStrictEqual([1, 1]);
    expect(lives(chimes, give(1))).toStrictEqual([1, 1]);
  });
  it('is one activation when only part of the mana is for a chosen player', () => {
    expect(lives(both2, give(1))).toStrictEqual([1, 1]);
  });
  it('gives the chosen player their mana in each of the ways the rest can come out (G14)', () => {
    const well = thing('Well', 'Artifact', '{T}: Add an amount of mana of a chosen color equal to your devotion to that color. A player of your choice adds {C}.');
    const made = (choice: number): string[] => {
      const t = playTable({ libraries: [lands(), lands()], pools: ['', ''], battlefield: [[well, being('Monk', 'Monk', '1/1', '', '{W}'), being('Elf', 'Elf', '1/1', '', '{G}{G}{G}')], []] });
      tapFor(t, 0, 'Test Well', choice, give(1));
      return t.sc.state.players.map((p) => p.pool.map((u) => u.type).join(''));
    };
    expect([made(0), made(1)]).toStrictEqual([['W', 'C'], ['GGG', 'C']]);
  });
});

describe('mana kept until the end of combat (CR 500.5)', () => {
  it('is ordinary mana once combat is over, whatever kept it as combat ended (G13)', () => {
    const drum = being('Drummer', 'Goblin', '2/2', 'Firebending 1');
    const keep = thing('Vessel', 'Artifact', 'You don\'t lose unspent red mana as steps and phases end.');
    const doom = spell('Doom', 'Destroy target artifact.');
    const t = playTable({ libraries: [lands(), lands()], pools: ['', 'BB'], hands: [[doom], []], battlefield: [[drum, keep], []] });
    fight(t, [['Test Drummer', 1]]);
    expect(t.sc.state.players[0]!.pool.length).toBe(1);
    t.cast(0, 'Test Doom', aimAt(['Test Vessel']));
    expect(t.sc.state.players[0]!.pool.length).toBe(1);
    advance(t, (s) => s.turn.step === 'end');
    expect(t.sc.state.players[0]!.pool.length).toBe(0);
  });
});
