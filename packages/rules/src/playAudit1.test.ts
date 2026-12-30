// Readings that played as if right and were not, found by playing the cards that are in the most decks,
// each with an invented card of the same wording: an "it" that is gone, a card that was never exiled,
// a creature type chosen as the creature enters, and who draws for a spell that was not countered.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { advance } from './testing/advance.js';
import { aimAt, blockChoices, both, countersOf, pick, playTable, readCard, say, type Chooser, type PlayTable } from './testing/play.js';
import { basic, creature, type CardSpec } from './testing/scenario.js';

const being = (name: string, type: string, pt: string, text = '', cost = '{1}'): CardSpec => readCard(name, 'Creature — ' + type, cost, text, pt);
const ox = (name = 'Test Ox', p = 2, t = 2): CardSpec => creature(name, '{1}', p, t);
const thing = (name: string, text: string): CardSpec => readCard(name, 'Artifact', '{1}', text);
const spell = (name: string, text: string, cost = '{1}'): CardSpec => readCard(name, 'Instant', cost, text);
const lands = (n: number): CardSpec[][] => Array.from({ length: n }, () => Array.from({ length: 8 }, () => basic('Plains')));
const board = (t: PlayTable): string[] => t.names(t.sc.state.zones.battlefield);
const yard = (t: PlayTable, seat: number): string[] => t.names(t.sc.state.zones.graveyard[seat] ?? []);
const hands = (t: PlayTable): number[] => t.sc.state.players.map((_, s) => t.hand(s).length);
/** Both players pass once: the top of the stack resolves, and what it triggered waits. */
const resolveOne = (t: PlayTable): void => { t.d.pass(0); t.d.pass(1); };
const doom = spell('Test Doom', 'Destroy target creature.');

describe('"If it\'s a land card, ... If it\'s a nonland card, ..." of a card that is not there (CR 607.2a, 608.2c)', () => {
  const box = thing('Test Changer', "Whenever you discard a card, you may exile that card from your graveyard.\n{2}, {T}: Draw a card, then discard a card.\n{T}: Put a card exiled with this artifact into its owner's graveyard. If it's a land card, create a Treasure token. If it's a nonland card, create a 2/2 black Rogue creature token.");
  const drop = thing('Test Chute', '{0}: Discard a card.');
  const table = (hand: CardSpec[]): PlayTable => playTable({ libraries: lands(2), battlefield: [[box, drop], []], hands: [hand, []] });
  it('nothing exiled: neither token', () => {
    const t = table([]);
    t.activate(0, 'Test Changer', 2);
    expect(board(t)).toStrictEqual(['Test Changer', 'Test Chute']);
  });
  it('a card its owner did not exile with it does not count', () => {
    const t = table([ox()]);
    t.activate(0, 'Test Chute', 0, say(false));
    t.activate(0, 'Test Changer', 2);
    expect([board(t).length, yard(t, 0)]).toStrictEqual([2, ['Test Ox']]);
  });
  it('a land card makes a Treasure, any other card a Rogue', () => {
    const made = (card: CardSpec): string[] => {
      const t = table([card]);
      t.activate(0, 'Test Chute', 0, say(true));
      expect(yard(t, 0)).toStrictEqual([]);
      t.activate(0, 'Test Changer', 2);
      expect(yard(t, 0)).toHaveLength(1);
      return board(t).slice(2);
    };
    expect([made(basic('Island')), made(ox())]).toStrictEqual([['Treasure'], ['Rogue']]);
  });
});
