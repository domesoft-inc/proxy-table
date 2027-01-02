import { describe, expect, it } from 'vitest';
import * as commanderModule from './commander.js';
import type { DeckSetup, GameSetup } from './contracts.js';
import type { AbilityIR } from './ir.js';
import { dataSpan, keywordAbility } from './ir.js';
import type { CardLibrary } from './library.js';
import { defKey } from './library.js';
import { seedFrom } from './rng.js';
import { defaultSettings, makeState, objectsIn } from './state.js';
import type { CardSpec } from './testing/scenario.js';
import {
  artifact, asCommander, basic, commander, creature, enchantment, expectInvariants, instant, land, libraryOf,
} from './testing/scenario.js';


const rule = (r: 'partner' | 'partnerWith' | 'anyNumber' | 'canBeCommander', arg?: string): AbilityIR =>
  ({ kind: 'deckRule', rule: r, conf: 'understood', span: dataSpan(r), ...(arg ? { arg } : {}) });

const root = commander('Elder Root', '{2}{G}', 3, 4);
const forest = basic('Forest');
const bear = creature('Grove Bear', '{1}{G}', 2, 2);

/** A library holding these cards for seat 0, and the deck naming them. */
function deckOf(commanders: CardSpec[], cards: CardSpec[]): { lib: CardLibrary; deck: DeckSetup } {
  const lib = libraryOf([[...commanders, ...cards]]);
  return { lib, deck: { commanders: commanders.map((c) => defKey(0, c.card.name)), cards: cards.map((c) => defKey(0, c.card.name)) } };
}

const forests = (n: number): CardSpec[] => Array.from({ length: n }, () => forest);

describe('setting the table (CR 103, 903.6, 903.7)', () => {
  function game(seats: number, startingPlayer: number | null, partners = false): { state: ReturnType<typeof makeState>; lib: CardLibrary; setup: GameSetup } {
    const perSeat = Array.from({ length: seats }, (_, s) => {
      const cmd = [commander('Root ' + s, '{G}', 2, 2)];
      if (partners && s === 0) cmd.push(commander('Twig ' + s, '{G}', 1, 1));
      return { cmd, cards: [bear, ...forests(98 - (cmd.length - 1))] };
    });
    const lib = libraryOf(perSeat.map((d) => [...d.cmd, ...d.cards]));
    const setup: GameSetup = {
      decks: perSeat.map((d, s) => ({ commanders: d.cmd.map((c) => defKey(s, c.card.name)), cards: d.cards.map((c) => defKey(s, c.card.name)) })),
      settings: {},
      startingPlayer,
    };
    return { state: makeState(seats, seedFrom([7]), defaultSettings(seats)), lib, setup };
  }

  it.each<[number, number | null]>([[2, 0], [2, 1], [3, null], [4, 2]])('%i players, starting player %s', (seats, start) => {
    const { state, lib, setup } = game(seats, start);
    commanderModule.setup(state, lib, setup);
    expectInvariants(state, lib);
    if (start !== null) expect(state.turn.startingPlayer).toBe(start);
    expect(state.turn.startingPlayer).toBeGreaterThanOrEqual(0);
    expect(state.turn.startingPlayer).toBeLessThan(seats);
    expect(state.turn.active).toBe(state.turn.startingPlayer);
    for (let s = 0; s < seats; s++) {
      expect(state.players[s]!.life).toBe(40);
      expect(state.zones.hand[s]).toHaveLength(7);
      expect(state.zones.library[s]).toHaveLength(92);
    }
    const command = objectsIn(state, 'command');
    expect(command).toHaveLength(seats);
    for (const obj of command) {
      expect(obj.revealedTo).toBe('all');
      expect(state.cards[obj.card!]!.commander).toBe(true);
    }
    expect(Object.values(state.cards).filter((c) => c.commander)).toHaveLength(seats);
    expect(state.events.filter((e) => e.e.k === 'shuffle')).toHaveLength(seats);
    // The mulligans are engine.newGame's to queue.
    expect(state.agenda).toStrictEqual([]);
    expect(state.stage).toBe('mulligan');
  });

  it('the same seed gives the same table', () => {
    const a = game(3, null);
    const b = game(3, null);
    commanderModule.setup(a.state, a.lib, a.setup);
    commanderModule.setup(b.state, b.lib, b.setup);
    expect(a.state).toStrictEqual(b.state);
  });

  it('puts both partners in the command zone', () => {
    const { state, lib, setup } = game(2, 0, true);
    commanderModule.setup(state, lib, setup);
    expectInvariants(state, lib);
    expect(objectsIn(state, 'command').filter((o) => o.owner === 0)).toHaveLength(2);
    expect(state.zones.library[0]).toHaveLength(91);
  });

  it('uses the starting life and hand size of the settings', () => {
    const { lib, setup } = game(2, 0);
    const state = makeState(2, seedFrom([1]), { ...defaultSettings(2), startingLife: 30, startingHandSize: 5 });
    commanderModule.setup(state, lib, setup);
    expect(state.players.map((p) => p.life)).toStrictEqual([30, 30]);
    expect(state.zones.hand.map((h) => h.length)).toStrictEqual([5, 5]);
  });

  it('throws on a deck count that does not match the seats', () => {
    const { state, lib, setup } = game(2, 0);
    expect(() => commanderModule.setup(state, lib, { ...setup, decks: setup.decks.slice(0, 1) })).toThrow(/decks/);
  });
});

describe('commander tax (CR 903.8, 702.124d)', () => {
  it.each<[number, boolean, number]>([[0, true, 0], [1, true, 2], [3, true, 6], [2, false, 0]])('%i casts, commander %s: %i', (casts, isCommander, expected) => {
    const state = makeState(2, seedFrom([1]));
    state.cards.k1 = { key: 'k1', owner: 0, def: '0/x', commander: isCommander, castsFromCommand: casts, obj: null };
    state.cards.k2 = { key: 'k2', owner: 0, def: '0/y', commander: true, castsFromCommand: 5, obj: null };
    expect(commanderModule.tax(state, 'k1')).toBe(expected);
  });

  it('an unknown card has no tax', () => {
    expect(commanderModule.tax(makeState(2, seedFrom([1])), 'nope')).toBe(0);
  });
});

describe('color identity (CR 903.4, 702.124c)', () => {
  it.each<[string, CardSpec[], string[]]>([
    ['the mana cost', [commander('Sky Judge', '{1}{W}{U}', 2, 2)], ['W', 'U']],
    ['partners combined', [commander('Sky Judge', '{1}{W}{U}', 2, 2), commander('Ember Kid', '{R}', 1, 1)], ['W', 'U', 'R']],
    ['mana symbols in the rules text', [commander('Moss Sage', '{1}', 1, 1, { text: '{T}: Add {G}.' })], ['G']],
    ['not reminder text (CR 903.4c)', [commander('Quiet Monk', '{1}', 1, 1, { text: 'Ward (Pay {B} or else.)' })], []],
    ['a hybrid cost', [commander('Twin Spirit', '{B/G}', 1, 1)], ['B', 'G']],
    ['a colorless commander', [commander('Iron Golem', '{4}', 4, 4)], []],
  ])('%s', (_label, cmds, expected) => {
    const lib = libraryOf([cmds]);
    expect(commanderModule.identity(lib, cmds.map((c) => defKey(0, c.card.name)))).toStrictEqual(expected);
  });
});

describe('deck checks: warnings, one per rule (CR 903.5, 903.3, 702.124)', () => {
  it('a legal deck has no warnings', () => {
    const { lib, deck } = deckOf([root], [bear, ...forests(98)]);
    expect(commanderModule.checkDeck(lib, deck)).toStrictEqual([]);
  });

  it.each<[string, () => { lib: CardLibrary; deck: DeckSetup }, RegExp]>([
    ['903.5a: not 100 cards', () => deckOf([root], forests(98)), /99 cards; a Commander deck has exactly 100/],
    ['903.5b: two copies of a nonbasic card', () => deckOf([root], [bear, bear, ...forests(97)]), /2 copies of Grove Bear; only one/],
    ['903.5b: more than a card allows', () => {
      const dwarf = creature('Small Miner', '{G}', 1, 1, { text: 'A deck can have up to three cards named Small Miner.' });
      return deckOf([root], [dwarf, dwarf, dwarf, dwarf, ...forests(95)]);
    }, /4 copies of Small Miner; at most 3/],
    ['903.5c: a card outside the identity', () => deckOf([root], [creature('Red Imp', '{R}', 1, 1), ...forests(98)]), /Red Imp is outside the color identity/],
    ['903.5c: a symbol in the text outside the identity', () => deckOf([root], [artifact('Odd Lens', '{1}', { text: '{T}: Add {U}.' }), ...forests(98)]), /Odd Lens is outside/],
    ['903.5d: a land with a basic land type outside the identity', () => deckOf([root], [land('Bog Field', [], { subtypes: ['Swamp'] }), ...forests(98)]), /Bog Field is outside/],
    ['903.5d: a basic land outside the identity', () => deckOf([root], [basic('Island'), ...forests(98)]), /Island is outside/],
    ['903.3: a commander that is not a legendary creature', () => deckOf([asCommander(creature('Plain Elk', '{G}', 2, 2))], [bear, ...forests(98)]), /Plain Elk cannot be a commander/],
    ['903.3: a legendary noncreature', () => deckOf([asCommander(enchantment('Old Grove', '{G}', { supertypes: ['legendary'] }))], [bear, ...forests(98)]), /Old Grove cannot be a commander/],
    ['702.124: two commanders without partner', () => deckOf([root, commander('Vine Lord', '{G}', 2, 2)], forests(98)), /cannot be commanders together/],
    ['702.124j: partner with a different name', () => deckOf([
      commander('Left Twin', '{G}', 1, 1, { abilities: [rule('partnerWith', 'Someone Else')] }),
      commander('Right Twin', '{G}', 1, 1, { abilities: [rule('partnerWith', 'Left Twin')] }),
    ], forests(98)), /cannot be commanders together/],
    ['702.124f: different partner abilities do not mix', () => deckOf([
      commander('Left Twin', '{G}', 1, 1, { keywords: ['partner'] }),
      commander('Right Twin', '{G}', 1, 1, { abilities: [rule('partnerWith', 'Left Twin')] }),
    ], forests(98)), /cannot be commanders together/],
    ['three commanders', () => deckOf([root, commander('A One', '{G}', 1, 1, { keywords: ['partner'] }), commander('B Two', '{G}', 1, 1, { keywords: ['partner'] })], forests(97)), /3 commanders/],
    ['no commander', () => deckOf([], [bear, ...forests(99)]), /no commander/],
    ['a card the library lacks', () => {
      const d = deckOf([root], [bear, ...forests(98)]);
      return { lib: d.lib, deck: { ...d.deck, cards: [...d.deck.cards.slice(1), '0/missing card'] } };
    }, /not in the card library/],
  ])('%s', (_label, make, warning) => {
    const { lib, deck } = make();
    const warnings = commanderModule.checkDeck(lib, deck);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatch(warning);
  });

  it.each<[string, CardSpec[], CardSpec[]]>([
    ['"any number" as a deck rule', [root], [...Array.from({ length: 30 }, () => creature('Swarm Rat', '{G}', 1, 1, { abilities: [rule('anyNumber')] })), ...forests(69)]],
    ['"any number" in the text', [root], [...Array.from({ length: 30 }, () => creature('Swarm Ant', '{G}', 1, 1, { text: 'A deck can have any number of cards named Swarm Ant.' })), ...forests(69)]],
    ['"can be your commander" (CR 903.3a)', [asCommander(enchantment('Spirit Grove', '{G}', { supertypes: ['legendary'], text: 'Spirit Grove can be your commander.' }))], [bear, ...forests(98)]],
    ['a legendary Vehicle', [asCommander(artifact('Old Cart', '{2}', { supertypes: ['legendary'], subtypes: ['Vehicle'] }))], [creature('Grey Rat', '{1}', 1, 1), ...forests(98).map(() => land('Wastes', ['C'], { supertypes: ['basic'] }))]],
    ['two partners', [commander('Left Twin', '{G}', 1, 1, { keywords: ['partner'] }), commander('Right Twin', '{W}', 1, 1, { text: 'Partner' })], [instant('Bright Leaf', '{G}{W}'), ...forests(97)]],
    ['partner with each other', [
      commander('Left Twin', '{G}', 1, 1, { abilities: [keywordAbility('partnerWith', { arg: 'Right Twin' })] }),
      commander('Right Twin', '{G}', 1, 1, { text: 'Partner with Left Twin' }),
    ], forests(98)],
    ['the same "partner" variant', [
      commander('Left Twin', '{G}', 1, 1, { text: 'Partner—Friends forever' }),
      commander('Right Twin', '{G}', 1, 1, { text: 'Partner—Friends forever' }),
    ], forests(98)],
    ['choose a Background', [
      commander('Wander Knight', '{G}', 2, 2, { text: 'Choose a Background' }),
      asCommander(enchantment('Farm Childhood', '{G}', { supertypes: ['legendary'], subtypes: ['Background'] })),
    ], forests(98)],
  ])('no warning for %s', (_label, cmds, cards) => {
    const lib = libraryOf([[...cmds, ...cards]]);
    const deck = { commanders: cmds.map((c) => defKey(0, c.card.name)), cards: cards.map((c) => defKey(0, c.card.name)) };
    expect(commanderModule.checkDeck(lib, deck)).toStrictEqual([]);
  });
});
