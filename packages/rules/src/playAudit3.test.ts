// Readings that played as if right and were not, found by playing the cards of the precons one by one,
// each with an invented card of the same wording: a Class whose ability had triggered before it left, a
// copy of a spell that was kicked or had an X, what a card is as it enters, and questions that did not
// say how much they were about.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { aimAt, playTable, readCard, type PlayTable } from './testing/play.js';
import { basic, creature, type CardSpec } from './testing/scenario.js';

const ox = (name = 'Test Ox', p = 2, t = 2): CardSpec => creature(name, '{1}', p, t);
const spell = (name: string, text: string, cost = '{1}'): CardSpec => readCard(name, 'Instant', cost, text);
const lands = (n: number): CardSpec[][] => Array.from({ length: n }, () => Array.from({ length: 8 }, () => basic('Plains')));
const board = (t: PlayTable): string[] => t.names(t.sc.state.zones.battlefield);
const lives = (t: PlayTable): number[] => t.sc.state.players.map((p) => p.life);
/** Both players pass once: the top of the stack resolves, and what it triggered waits. */
const resolveOne = (t: PlayTable): void => { t.d.pass(0); t.d.pass(1); };
const wreck = spell('Test Wreck', 'Destroy target permanent.');

describe('an ability of a Class at its level (CR 717.2a, 603.4, 113.7a)', () => {
  const works = readCard('Test Works', 'Enchantment — Class', '{1}', '(Gain the next level as a sorcery to add its ability.)\nWhenever you gain life, draw a card.\n{1}: Level 2\nWhenever one or more cards leave your graveyard, this Class deals 2 damage to each opponent.\n{1}: Level 3\nSpells you cast from anywhere other than your hand cost {2} less to cast.');
  const dig = readCard('Test Dig', 'Sorcery', '{1}', 'Exile all creature cards from your graveyard.');
  const table = (level2: boolean): PlayTable => {
    const t = playTable({ libraries: lands(2), battlefield: [[works], []], graveyards: [[ox(), ox('Test Elk')], []], hands: [[dig, wreck], []] });
    if (level2) t.activate(0, 'Test Works', 0 + chars(t.sc.state, t.sc.lib, t.sc.id('Test Works')).abilities.findIndex((a) => a.ir.kind === 'activated'));
    return t;
  };
  it('that has triggered does what it says also when the Class has left since', () => {
    const t = table(true);
    t.put(0, 'Test Dig');
    resolveOne(t);
    expect(t.sc.state.zones.stack).toHaveLength(1);
    t.cast(0, 'Test Wreck', aimAt(['Test Works']));
    expect([board(t), lives(t)]).toStrictEqual([[], [40, 38]]);
  });
  it('triggers once for the cards that leave together, and not below its level', () => {
    const at = (level2: boolean): number[] => { const t = table(level2); t.cast(0, 'Test Dig'); return lives(t); };
    expect([at(true), at(false)]).toStrictEqual([[40, 38], [40, 40]]);
  });
});
