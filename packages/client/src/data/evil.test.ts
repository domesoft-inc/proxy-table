// The evil score on invented cards: what counts, what only reads alike, and how a deck adds up.
import { describe, expect, it } from 'vitest';
import { cardEvil, deckEvil, evilText, titleOf, titleOfCard, withVotes } from './evil.js';
import { parseEvilList } from './evilList.js';

const card = (text: string, typeLine = 'Enchantment', name = 'Grim Tidings') => ({ name, typeLine, text });
const why = (text: string, typeLine?: string, name?: string): string[] => cardEvil(card(text, typeLine, name)).reasons.map((r) => r.why);

describe('a card', () => {
  it.each([
    ['Take an extra turn after this one.', 'Sorcery', 'Takes extra turns'],
    ['Destroy all lands.', 'Sorcery', 'Destroys all lands'],
    ['Destroy all Islands.', 'Sorcery', 'Destroys every land of a type'],
    ['Players skip their untap steps.', 'Enchantment', 'Nobody untaps'],
    ["Nonland permanents don't untap during their controllers' untap steps.", 'Enchantment', 'Keeps everything tapped'],
    ['Whenever an opponent casts a spell, you may draw a card unless that player pays {1}.', 'Enchantment', 'Taxes what others do'],
    ['Whenever an opponent draws a card, that player may pay {2}.', 'Enchantment', 'Taxes what others do'],
    ["Your opponents can't cast spells from anywhere other than their hands.", 'Creature — Human', 'Stops others casting'],
    ['Each opponent discards their hand.', 'Sorcery', 'Empties hands'],
    ['Each opponent sacrifices a creature of their choice.', 'Sorcery', 'Makes everyone sacrifice'],
    ['Gain control of target creature.', 'Sorcery', 'Steals what others have'],
    ['Return target nonland permanent you don’t control to its owner’s hand.\nOverload {6}{U}', 'Instant', 'Hits everyone else at once'],
    ['Destroy all creatures.', 'Sorcery', 'Destroys everything'],
  ])('%s', (text, typeLine, reason) => {
    expect(why(text, typeLine)[0]).toBe(reason);
  });

  it.each([
    ['its own drawback', 'You skip your draw step.'],
    ['its own drawback, by name', "Grim Tidings can't attack unless you control another creature.", 'Creature — Wall'],
    ['paying with its own lands', 'When this creature enters, sacrifice it unless you sacrifice five lands.', 'Creature — Beast'],
    ['its own lands coming back', 'Return all lands you control to your hand.', 'Sorcery'],
    ['a turn of its own to untap', "This artifact doesn't untap during your untap step.", 'Artifact'],
    ['poison it only looks for', 'If an opponent has three or more poison counters, draw a card.'],
    ['what a reminder says', 'Flying (Players skip their untap steps.)', 'Creature — Bird'],
    ['nothing at all', '', 'Creature — Bear'],
    ['mana', '{T}: Add {G}.', 'Creature — Elf Druid'],
  ])('is not evil for %s', (...[, text, typeLine]) => {
    expect(why(text!, typeLine)).toEqual([]);
  });

  it('is a little evil for what every deck does, and worse for doing it again and again', () => {
    expect(cardEvil(card('Destroy target creature.', 'Instant')).shown).toBe(1);
    expect(cardEvil(card('Counter target spell.', 'Instant')).shown).toBe(2);
    const once = cardEvil(card('Each opponent discards a card.', 'Sorcery'));
    const often = cardEvil(card('At the beginning of your upkeep, each opponent discards a card.'));
    expect(often.value).toBeGreaterThan(once.value);
    expect(often.reasons[0]!.why).toBe('Makes everyone discard, again and again');
  });

  it('counts each kind of thing once, is never above 10, and is not evil for its length', () => {
    const line = 'Each opponent discards a card.';
    expect(cardEvil(card(Array(5).fill(line).join('\n'), 'Sorcery')).value).toBe(cardEvil(card(line, 'Sorcery')).value);
    expect(cardEvil(card('Destroy all lands.\nTake an extra turn after this one.\nEach opponent discards their hand.', 'Sorcery')).value).toBe(10);
  });

  it('takes a score known beforehand over its text when that is higher, and says so', () => {
    const quiet = card('{T}: Add {G} for each creature you control.', 'Land');
    expect(cardEvil(quiet, 2.2)).toMatchObject({ value: 2.2, shown: 2, reasons: [{ kind: 'Reputation' }] });
    const loud = card('Destroy all lands.', 'Sorcery');
    expect(cardEvil(loud, 3)).toEqual(cardEvil(loud));
  });

  it('is only ever made worse by votes, and less by them than by its text', () => {
    expect(withVotes(6, 0.5)).toBe(6);
    expect(withVotes(0, 3)).toBeCloseTo(3);
    expect(withVotes(9, 3)).toBeCloseTo(9.3);
    expect(withVotes(10, 4)).toBe(10);
  });
});

describe('a deck', () => {
  const nasty = card('Destroy all lands.', 'Sorcery', 'Bare Earth');
  const mild = card('Destroy target creature.', 'Instant', 'Small Mercy');
  const bear = card('', 'Creature — Bear', 'Bear');
  const score = (...rows: Parameters<typeof deckEvil>[0]): number => deckEvil(rows).score;

  it('is 0 without a single evil card, or with cards nobody knows', () => {
    expect(score()).toBe(0);
    expect(score({ card: bear, count: 99 }, { card: undefined, count: 1 })).toBe(0);
    expect(titleOf(0)).toBe('Pure of Heart');
  });

  it('is told apart by single cards, and rises ever slower without reaching 100', () => {
    const five = score({ card: nasty, count: 5 }, { card: bear, count: 95 });
    const ten = score({ card: nasty, count: 10 });
    const twenty = score({ card: nasty, count: 20 });
    expect(five).toBeGreaterThan(30);
    expect(ten - five).toBeGreaterThan(twenty - ten);
    expect(twenty).toBeLessThan(100);
    expect(evilText(score({ card: mild, count: 1 }))).not.toBe('0.00');
  });

  it('minds one nasty card more than many mild ones, and a commander more than another card', () => {
    expect(score({ card: nasty, count: 1 })).toBeGreaterThan(score({ card: mild, count: 9 }));
    expect(score({ card: nasty, count: 1, commander: true })).toBeGreaterThan(score({ card: nasty, count: 1 }));
  });

  it('is worse with cards that find the nasty ones', () => {
    const tutor = card('Search your library for a card, put that card into your hand, then shuffle.', 'Sorcery', 'Ask Around');
    const both = score({ card: nasty, count: 5 }, { card: tutor, count: 5 });
    const apart = 1 - (1 - score({ card: nasty, count: 5 }) / 100);
    expect(both / 100).toBeGreaterThan(apart);
  });

  it('lists its worst cards first', () => {
    expect(deckEvil([{ card: mild, count: 1 }, { card: bear, count: 1 }, { card: nasty, count: 1 }]).worst.map((w) => w.name)).toEqual(['Bare Earth', 'Small Mercy']);
  });

  it('has a name for every score', () => {
    for (let s = 0; s <= 100; s++) expect(titleOf(s)).toBeTruthy();
    for (let s = 0; s <= 10; s++) expect(titleOfCard(s)).toBeTruthy();
  });
});

it('reads the shipped list by its lines', () => {
  expect([...parseEvilList('98 Some Card\r\n5 7 Wonders\n\nbroken\n')]).toEqual([['Some Card', 9.8], ['7 Wonders', 0.5]]);
});
