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

describe('"its controller" of a spell that could not be countered, at a later time (CR 101.2, 603.7c, 608.2h)', () => {
  const denial = spell('Test Denial', "Counter target spell. Its controller may draw up to two cards at the beginning of the next turn's upkeep.\nYou draw a card at the beginning of the next turn's upkeep.");
  const two: Chooser = (p) => (p.body.k === 'chooseNumber' ? { k: 'chooseNumber', n: 2 } : undefined);
  const after = (target: CardSpec): number[] => {
    const t = playTable({ players: 3, libraries: lands(3), hands: [[target], [denial], []] });
    t.put(0, target.card.name);
    t.d.pass(0);
    t.cast(1, 'Test Denial', aimAt([target.card.name]));
    expect(hands(t)).toStrictEqual([0, 0, 0]);
    advance(t, (s) => s.turn.active === 1 && s.turn.step === 'draw', two);
    return hands(t);
  };
  // The third number stands for the player who has nothing to do with it; the second draws one here and one for the turn.
  it('that player draws all the same, whether the spell became a permanent or not', () => {
    expect(after(being('Test Snail', 'Snail', '2/2', "This spell can't be countered."))).toStrictEqual([2, 2, 0]);
    expect(after(spell('Test Balm', "This spell can't be countered.\nYou gain 1 life."))).toStrictEqual([2, 2, 0]);
  });
  it('as for a spell that was countered', () => {
    expect(after(ox())).toStrictEqual([2, 2, 0]);
  });
});

describe('a creature type chosen as the creature enters (CR 614.12, 616.1f)', () => {
  const mimic = (name = 'Test Mimic'): CardSpec => readCard(name, 'Artifact Creature — Shapeshifter', '{2}', 'As this creature enters, choose a creature type.\nThis creature is the chosen type in addition to its other types.\nEach other creature you control of the chosen type enters with an additional +1/+1 counter on it.', '2/1');
  const type = (word: string): Chooser => (p) => (p.body.k === 'chooseType' ? { k: 'chooseType', type: word } : undefined);
  const second = (first: string, word: string, more: CardSpec[] = []): PlayTable => {
    const t = playTable({ libraries: lands(2), battlefield: [more, []], hands: [[mimic(), mimic('Test Mimic Two')], []] });
    t.cast(0, 'Test Mimic', type(first));
    t.cast(0, 'Test Mimic Two', type(word));
    return t;
  };
  it('the second is of that type as it enters: the first gives it a counter', () => {
    const t = second('Goblin', 'Goblin');
    expect([countersOf(t, 'Test Mimic'), countersOf(t, 'Test Mimic Two')]).toStrictEqual([0, 1]);
    expect(chars(t.sc.state, t.sc.lib, t.sc.id('Test Mimic Two')).power).toBe(3);
  });
  it('of another type it gets none; of a type it is printed with it gets one, once', () => {
    expect(countersOf(second('Goblin', 'Elf'), 'Test Mimic Two')).toBe(0);
    expect(countersOf(second('Shapeshifter', 'Elf'), 'Test Mimic Two')).toBe(1);
    expect(countersOf(second('Shapeshifter', 'Shapeshifter'), 'Test Mimic Two')).toBe(1);
  });
  it('the counter is doubled as any other', () => {
    const more = readCard('Test Season', 'Enchantment', '{1}', 'If one or more +1/+1 counters would be put on a creature you control, twice that many +1/+1 counters are put on it instead.');
    expect(countersOf(second('Goblin', 'Goblin', [more]), 'Test Mimic Two')).toBe(2);
  });
  it('two that enter together give each other nothing', () => {
    const t = playTable({ libraries: lands(2), graveyards: [[mimic(), mimic('Test Mimic Two')], []], hands: [[spell('Test Rite', 'Return all creature cards from your graveyard to the battlefield.')], []] });
    t.cast(0, 'Test Rite', type('Goblin'));
    expect(board(t)).toHaveLength(2);
    expect([countersOf(t, 'Test Mimic'), countersOf(t, 'Test Mimic Two')]).toStrictEqual([0, 0]);
  });
  it('an opponent\'s first gives nothing', () => {
    const t = playTable({ libraries: lands(2), battlefield: [[], [mimic()]], hands: [[mimic('Test Mimic Two')], []] });
    t.sc.find('Test Mimic').chosen = { types: ['Goblin'] };
    t.cast(0, 'Test Mimic Two', type('Goblin'));
    expect(countersOf(t, 'Test Mimic Two')).toBe(0);
  });
});

describe('"It can\'t be blocked" after an instruction about this creature, which is gone (CR 608.2c, 608.2h)', () => {
  const turtle = being('Test Turtle', 'Turtle', '4/4', "Whenever this creature or another artifact you control enters, put a +1/+1 counter on this creature. It can't be blocked this turn.");
  const golem = readCard('Test Golem', 'Artifact Creature — Golem', '{1}', 'Haste', '1/1');
  const table = (): PlayTable => {
    const t = playTable({ libraries: lands(2), battlefield: [[turtle], [ox()]], hands: [[golem, doom], []] });
    t.put(0, 'Test Golem');
    resolveOne(t);
    expect(t.sc.state.zones.stack).toHaveLength(1);
    return t;
  };
  it('it is not the artifact that entered', () => {
    const t = table();
    t.cast(0, 'Test Doom', aimAt(['Test Turtle']));
    expect(blockChoices(t, [['Test Golem', 1]])).toStrictEqual({ 'Test Ox': ['Test Golem'] });
  });
  it('still there, it is this creature', () => {
    const t = table();
    t.settle();
    expect(countersOf(t, 'Test Turtle')).toBe(1);
    expect(blockChoices(t, [['Test Golem', 1], ['Test Turtle', 1]])).toStrictEqual({ 'Test Ox': ['Test Golem'] });
  });
});

describe('"Each creature that convoked this spell connives" when one of them has left (CR 701.50b)', () => {
  const scheme = spell('Test Plot', 'Convoke\nDestroy target creature or planeswalker. Each creature that convoked this spell connives.', '{2}{B}{B}');
  const cast = (aim: string, tapped: string[]): PlayTable => {
    const t = playTable({ libraries: [[ox('Card A'), ox('Card B'), ox('Card C')], []], pools: ['BBBB', ''], hands: [[scheme], []], battlefield: [[ox('Test Rat'), ox('Test Bat')], [ox('Their Ox')]] });
    t.cast(0, 'Test Plot', both(aimAt([aim]), (p, x) => (p.body.k === 'chooseObjects' && p.title.includes('convoke') ? pick(...tapped)(p, x) : undefined)));
    return t;
  };
  it('it connives as it last was: a card is drawn and discarded, and no counter is put', () => {
    const t = cast('Test Rat', ['Test Rat', 'Test Bat']);
    expect([board(t), countersOf(t, 'Test Bat'), t.sc.state.zones.library[0]!.length, yard(t, 0).sort()]).toStrictEqual([['Test Bat', 'Their Ox'], 1, 1, ['Card A', 'Card B', 'Test Plot', 'Test Rat']]);
  });
  it('one that another player has taken since: that player draws, discards and puts the counter (CR 701.50a)', () => {
    const t = playTable({ libraries: [[ox('Card A'), ox('Card B')], [ox('Card X'), ox('Card Y')]], pools: ['BBBB', ''], hands: [[scheme], []], battlefield: [[ox('Test Rat'), ox('Test Bat')], [ox('Their Ox')]] });
    t.put(0, 'Test Plot', both(aimAt(['Their Ox']), (p, x) => (p.body.k === 'chooseObjects' && p.title.includes('convoke') ? pick('Test Rat', 'Test Bat')(p, x) : undefined)));
    t.d.act(0, { t: 'fix', op: { op: 'control', obj: t.sc.id('Test Rat'), to: 1, until: 'permanent' } });
    t.settle();
    expect([yard(t, 0).sort(), yard(t, 1).sort(), countersOf(t, 'Test Rat'), countersOf(t, 'Test Bat')]).toStrictEqual([['Card A', 'Test Plot'], ['Card X', 'Their Ox'], 1, 1]);
  });
  it('with all of them there each does; one that did not convoke does not', () => {
    const t = cast('Their Ox', ['Test Rat']);
    expect([countersOf(t, 'Test Rat'), countersOf(t, 'Test Bat'), t.sc.state.zones.library[0]!.length]).toStrictEqual([1, 0, 2]);
  });
});

describe('choosing the creature that stays (CR 101.4)', () => {
  const ask = (text: string): string[] => {
    const t = playTable({ libraries: lands(2), battlefield: [[ox('Ox A'), ox('Ox B')], []], hands: [[spell('Test Vows', text)], []] });
    t.cast(0, 'Test Vows', pick('Ox B'));
    expect(countersOf(t, 'Ox B', 'vow') + countersOf(t, 'Ox B')).toBe(1);
    return [...t.asked.flatMap((p) => (p.body.k === 'chooseObjects' ? [p.body.text] : [])), board(t).join(', ')];
  };
  it('the question says that it is kept, when the rest are sacrificed', () => {
    expect(ask('Each player puts a vow counter on a creature they control and sacrifices the rest.')).toStrictEqual(['Choose one of these to keep.', 'Ox B']);
  });
  it('and does not where nothing is', () => {
    expect(ask('Each player chooses a creature they control. Put a +1/+1 counter on each of those creatures.')).toStrictEqual(['Choose one of these.', 'Ox A, Ox B']);
  });
});
