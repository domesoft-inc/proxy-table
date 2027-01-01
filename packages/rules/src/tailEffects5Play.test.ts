// Wordings one or two cards print: read, and one game with an invented card for each construct.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { maxHandSize } from './rules.js';
import type { PlayTable } from './testing/play.js';
import { aimAt, pick, playedWhole, readCard, readings, written } from './testing/play.js';
import { basic, creature } from './testing/scenario.js';
import { learnNames } from './text/compile.js';

const deck = Array.from({ length: 12 }, () => basic('Forest'));
const ant = creature('Test Ant', '{G}', 1, 1);
const bee = creature('Test Bee', '{G}', 1, 1);
const cow = creature('Test Cow', '{2}{G}', 3, 3);
const elk = creature('Test Elk', '{G}', 2, 2);
const spell = (text: string) => readCard('Test Spell', 'Sorcery', '{B}', text);
const where = (t: PlayTable, name: string): string => t.sc.find(name).zone;
const clues = (t: PlayTable, seat: number): number => t.sc.state.zones.battlefield.filter((id) => { const c = chars(t.sc.state, t.sc.lib, id); return c.controller === seat && c.subtypes.includes('Clue'); }).length;

describe('read', () => {
  it.each([
    'Each player sacrifices all artifacts, enchantments, and nonbasic lands they control. For each land sacrificed this way, its controller may search their library for a basic land card and put it onto the battlefield tapped. Then each player who searched their library this way shuffles.',
    'Choose target creature. You get {E}{E}, then you may pay any amount of {E}. The creature gets -1/-1 until end of turn for each {E} paid this way.',
    'Each player who controls the most creatures draws a card.',
  ])('%s', (text) => expect(readings(written('Test Spell', 'Sorcery', '{B}', text))).toEqual(['understood']));
  it('a card named after what it does (CR 701.13)', () => {
    expect(readings(written('Exile', 'Instant', '{W}', 'Exile target nonwhite attacking creature. You gain life equal to its toughness.'))).toEqual(['understood']);
  });
});

describe('each player', () => {
  it.each([[[ant, bee], [cow], [1, 0]], [[ant], [cow], [1, 1]]] as const)('who controls the most creatures: those tied for it too', (mine, theirs, made) => {
    const t = playedWhole({ battlefield: [[...mine], [...theirs]], hands: [[spell('Each player who controls the most creatures investigates. Then destroy all creatures.')], []], libraries: [deck, deck] });
    t.cast(0, 'Test Spell');
    expect([clues(t, 0), clues(t, 1)]).toStrictEqual([...made]);
    expect(where(t, 'Test Cow')).toBe('graveyard');
  });

  it('may exile any number of cards, then loses life for what is left', () => {
    const t = playedWhole({ hands: [[spell('Each player may exile any number of cards from their graveyard. Then each player loses 1 life for each card in their graveyard.')], []], graveyards: [[ant, bee], [cow, elk]], libraries: [deck, deck] });
    t.cast(0, 'Test Spell', (p, x) => (p.body.k !== 'chooseObjects' ? undefined : p.seat === 0 ? pick('Test Ant', 'Test Bee')(p, x) : pick('Test Cow')(p, x)));
    expect(['Test Ant', 'Test Bee', 'Test Cow', 'Test Elk'].map((n) => where(t, n))).toStrictEqual(['exile', 'exile', 'exile', 'graveyard']);
    expect([t.life(0), t.life(1)]).toStrictEqual([40, 39]);
  });

  it('returns what has the greatest mana value of theirs, then discards', () => {
    const t = playedWhole({ battlefield: [[], [cow, elk, basic('Swamp')]], hands: [[spell('Each opponent returns a nonland permanent they control with the greatest mana value among permanents they control to its owner\'s hand, then discards a card.')], []], libraries: [deck, deck] });
    t.cast(0, 'Test Spell');
    expect(['Test Cow', 'Test Elk', 'Swamp'].map((n) => where(t, n))).toStrictEqual(['graveyard', 'battlefield', 'battlefield']);
  });

  it('sacrifices artifacts, enchantments and lands that are not basic', () => {
    const t = playedWhole({ battlefield: [[readCard('Test Cup', 'Artifact', '{1}', ''), basic('Swamp')], [readCard('Test Rune', 'Enchantment', '{1}', ''), readCard('Test Cave', 'Land', '', ''), cow]], hands: [[spell('Each player sacrifices all artifacts, enchantments, and nonbasic lands they control.')], []], libraries: [deck, deck] });
    t.cast(0, 'Test Spell');
    expect(['Test Cup', 'Swamp', 'Test Rune', 'Test Cave', 'Test Cow'].map((n) => where(t, n))).toStrictEqual(['graveyard', 'battlefield', 'graveyard', 'graveyard', 'battlefield']);
  });
});

describe('the rest', () => {
  it('life for the creature cards in the hand of the one who controlled it', () => {
    const t = playedWhole({ battlefield: [[], [cow]], hands: [[spell('Destroy target creature with mana value 4 or less. You gain 1 life for each creature card in its controller\'s hand.'), ant], [bee, elk, basic('Swamp')]], libraries: [deck, deck] });
    t.cast(0, 'Test Spell', aimAt(['Test Cow']));
    expect(t.life(0)).toBe(42);
  });

  it('a smaller hand for the rest of the game (CR 402.2)', () => {
    const t = playedWhole({ hands: [[spell('Draw three cards. Your maximum hand size is reduced by three for the rest of the game.'), ant, bee, cow], []], libraries: [deck, deck] });
    t.cast(0, 'Test Spell');
    expect([maxHandSize(t.sc.state, t.sc.lib, 0), maxHandSize(t.sc.state, t.sc.lib, 1)]).toStrictEqual([4, 7]);
  });
  it('in the order in which the effects came to be (CR 613.11)', () => {
    const less = spell('Draw three cards. Your maximum hand size is reduced by three for the rest of the game.');
    const [two, none] = [readCard('Test Ledger', 'Enchantment', '{1}', 'Your maximum hand size is two.'), readCard('Test Tower', 'Enchantment', '{1}', 'You have no maximum hand size.')];
    const size = (cards: string[]) => {
      const t = playedWhole({ hands: [[less, two, none], []], libraries: [deck, deck] });
      for (const c of cards) t.cast(0, c);
      return maxHandSize(t.sc.state, t.sc.lib, 0);
    };
    expect([['Test Spell', 'Test Ledger'], ['Test Ledger', 'Test Spell'], ['Test Ledger', 'Test Tower'], ['Test Tower', 'Test Ledger'], ['Test Tower', 'Test Spell']].map(size)).toStrictEqual([2, 0, null, 2, null]);
  });

  it('a token that the card itself calls by its name', () => {
    const text = '{T}: If you don\'t control a creature named Dosk, create Dosk, a legendary 3/3 green Dog creature token.';
    const card = written('Test Host', 'Artifact', '{1}', text);
    expect(learnNames([card.card as never])).toStrictEqual(['Dosk', 'Test Host']);
  });
});
