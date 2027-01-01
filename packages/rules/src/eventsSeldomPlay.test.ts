// Trigger events few cards have (text/grammar/eventsRare.ts seldom), played out: who tapped a creature (CR 701.26a),
// what an explore revealed (701.44a), the total power of an attack (508.1), base power and toughness (208.4b), a
// block told from the other side (509.3).
import { describe, expect, it } from 'vitest';
import { aimAt, countersOf, fight, playTable, readCard, readings, written } from './testing/play.js';
import { basic, placed } from './testing/scenario.js';
import type { CardSpec } from './testing/scenario.js';
import { explainAbility } from './text/explain.js';

const witness = (text: string): CardSpec => readCard('Test Witness', 'Enchantment', '{1}', text);
const bear = (name: string, pt = '2/2', text = ''): CardSpec => readCard(name, 'Creature — Bear', '{G}', text, pt);
const sorcery = (name: string, text: string): CardSpec => readCard(name, 'Sorcery', '{B}', text);
const words = (text: string, name = 'Test Card'): string[] => {
  const s = written(name, 'Creature — Bear', '{1}', text, { pt: '2/2' });
  return s.extra.map((a, i) => (readings(s)[i] === 'understood' ? explainAbility(a) : 'by hand'));
};
const COUNT = 'put a charge counter on Test Witness.';

describe('read, and near misses left by hand', () => {
  it.each([
    ['Whenever you tap an untapped creature an opponent controls, draw a card.', ['Whenever you tap an untapped creature an opponent controls, draw a card.']],
    ['Whenever a creature you control explores a nonland card, draw a card.', ['Whenever a creature you control explores a nonland card, draw a card.']],
    ['Whenever you attack with creatures with total power 6 or greater, draw a card.', ['Whenever you attack with creatures with total power 6 or greater, draw a card.']],
    ['Whenever this creature attacks while you have the most life or are tied for most life, draw a card.', ['Whenever ~ attacks while you have the most life or are tied for most life, draw a card.']],
    ['Whenever a creature with deathtouch blocks or becomes blocked by this creature, destroy that creature.', ['Whenever ~ blocks a creature with deathtouch, destroy that creature.', 'Whenever ~ becomes blocked by a creature with deathtouch, destroy that creature.']],
    // Whose creature is not said; "it" is either of two; whose the card revealed is not "the creature".
    ['Whenever you tap an untapped creature, draw a card.', ['by hand']],
    ['Whenever a creature with deathtouch blocks or becomes blocked by this creature, destroy it.', ['by hand', 'by hand']],
    ['Whenever a creature you control explores a creature card, draw a card.', ['by hand']],
    ['Whenever this creature enters from your hand, draw a card.', ['by hand']],
  ])('%s', (text, says) => expect(words(text)).toStrictEqual(says));
  it('a Ring-bearer is chosen on a card named after the Ring', () => {
    expect(words('Whenever you choose a creature as your Ring-bearer, draw a card.', 'Song of the Ring')).toStrictEqual(['Whenever you choose a creature as your Ring-bearer, draw a card.']);
  });
});

describe('at the table', () => {
  it('you tap it: by your effect, once, and not when it attacks or is tapped already', () => {
    const t = playTable({ hands: [[sorcery('Test Chill', 'Tap target creature.'), sorcery('Test Frost', 'Tap target creature.'), sorcery('Test Nap', 'Tap target creature.')], []],
      battlefield: [[witness('Whenever you tap an untapped creature an opponent controls, ' + COUNT), bear('Test Bear')], [bear('Test Ox')]] });
    t.cast(0, 'Test Nap', aimAt(['Test Bear']));
    expect(countersOf(t, 'Test Witness', 'charge')).toBe(0);
    t.cast(0, 'Test Chill', aimAt(['Test Ox']));
    t.cast(0, 'Test Frost', aimAt(['Test Ox']));
    expect(countersOf(t, 'Test Witness', 'charge')).toBe(1);
  });
  it('another player who taps their own creature is not you', () => {
    const t = playTable({ battlefield: [[bear('Test Ox')], [witness('Whenever you tap an untapped creature an opponent controls, ' + COUNT)]] });
    fight(t, [['Test Ox', 1]]);
    expect(t.sc.find('Test Ox').status.tapped).toBe(true);
    expect(countersOf(t, 'Test Witness', 'charge')).toBe(0);
  });
  it.each([['Forest', basic('Forest'), 1, 0], ['Test Ox', bear('Test Ox'), 0, 1]] as const)('explores %s', (_n, top, land, other) => {
    const t = playTable({ hands: [[sorcery('Test Trail', 'Target creature you control explores.')], []], libraries: [[top], []],
      battlefield: [[bear('Test Bear'), readCard('Test Map', 'Enchantment', '{1}', 'Whenever a creature you control explores a land card, put a charge counter on Test Map.'), witness('Whenever a creature you control explores a nonland card, ' + COUNT)], []] });
    t.cast(0, 'Test Trail', aimAt(['Test Bear']));
    expect([countersOf(t, 'Test Map', 'charge'), countersOf(t, 'Test Witness', 'charge')]).toStrictEqual([land, other]);
  });
  it('the total power of all the creatures you attack with, whoever they attack', () => {
    const make = (): ReturnType<typeof playTable> => playTable({ players: 3, battlefield: [[bear('Test Bear', '3/3'), bear('Test Ox', '3/3'), bear('Test Cub', '9/9'), witness('Whenever you attack with creatures with total power 6 or greater, ' + COUNT)], [], []] });
    const t = make();
    fight(t, [['Test Bear', 1], ['Test Ox', 2]]);
    expect(countersOf(t, 'Test Witness', 'charge')).toBe(1);
    const u = make();
    fight(u, [['Test Bear', 1]]);
    expect(countersOf(u, 'Test Witness', 'charge')).toBe(0);
  });
  it('one or more players attacked: once, and each of those players', () => {
    const deck = [basic('Forest'), basic('Forest')];
    const t = playTable({ players: 4, libraries: [deck, deck, deck, deck], battlefield: [[bear('Test Bear'), bear('Test Ox'), bear('Test Cub'), witness('Whenever one or more Bears you control attack one or more players, you and those players each draw a card.')], [], [], []] });
    fight(t, [['Test Bear', 1], ['Test Ox', 1], ['Test Cub', 3]]);
    expect([0, 1, 2, 3].map((s) => t.hand(s).length)).toStrictEqual([1, 1, 0, 1]);
  });
  it('base power and toughness: a counter changes neither', () => {
    const t = playTable({ battlefield: [[placed(bear('Test Cub', '2/2'), { counters: { '+1/+1': 1 } }), bear('Test Ox', '3/3'), witness('Whenever a creature you control with base power and toughness 2/2 attacks, ' + COUNT)], []] });
    fight(t, [['Test Cub', 1], ['Test Ox', 1]]);
    expect(countersOf(t, 'Test Witness', 'charge')).toBe(1);
  });
  it('blocked by a creature with deathtouch: that creature is destroyed, the other is not', () => {
    const t = playTable({ battlefield: [[bear('Test Bear', '1/9', 'Whenever a creature with deathtouch blocks or becomes blocked by Test Bear, destroy that creature.')], [bear('Test Asp', '0/5', 'Deathtouch'), bear('Test Ox', '0/5')]] });
    fight(t, [['Test Bear', 1]], [['Test Asp', 'Test Bear'], ['Test Ox', 'Test Bear']]);
    expect([t.sc.find('Test Asp').zone, t.sc.find('Test Ox').zone]).toStrictEqual(['graveyard', 'battlefield']);
  });
  it('while you have the most life or are tied for it', () => {
    const make = (life: number[]): ReturnType<typeof playTable> => playTable({ life, battlefield: [[bear('Test Bear', '2/2', 'Whenever Test Bear attacks while you have the most life or are tied for most life, put a +1/+1 counter on it.')], []] });
    const t = make([40, 40]);
    fight(t, [['Test Bear', 1]]);
    expect(countersOf(t, 'Test Bear')).toBe(1);
    const u = make([30, 40]);
    fight(u, [['Test Bear', 1]]);
    expect(countersOf(u, 'Test Bear')).toBe(0);
  });
});
