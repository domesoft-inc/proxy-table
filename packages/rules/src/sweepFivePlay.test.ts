// What a card says of itself while it is cast, attacks or dies, each in a game: cascade by the graveyard, a graveyard alone to be cast from, what the defending player has, lethal damage by power (CR 113.6, 120.6, 508.1c, 509.1b, 601.3, 614.1a, 704.5g).
import { describe, expect, it } from 'vitest';
import { aimAt, playedWhole, readCard, readings, written } from './testing/play.js';
import { chars } from './characteristics.js';
import { basic, creature } from './testing/scenario.js';

const thing = (text: string, type = 'Creature — Scout', pt: string | undefined = '2/2', cost = '{0}', name = 'Test Thing') => readCard(name, type, cost, text, pt);
const yes = (p: { body: { k: string } }) => (p.body.k === 'yesNo' ? { k: 'yesNo' as const, yes: true } : undefined);
const plains = (n: number) => Array.from({ length: n }, () => basic('Plains'));

describe('read', () => {
  it.each([
    'You may cast this card from your graveyard if you pay {1} more to cast it for each other creature card in your graveyard.',
    'You may cast this card from your graveyard, but not from anywhere else.',
    'This creature escapes with two +1/+1 counters on it. When it enters this way, each opponent sacrifices a non-Gorgon creature of their choice.',
    "Except for creatures named Test Thing and artifact creatures, creatures you control can't attack.",
    'As this creature enters, choose a creature type.\nEach creature card in your graveyard has the chosen creature type in addition to its other types.',
    'This spell has cascade as long as there are four or more card types among cards in your graveyard.',
    "This creature can't attack unless defending player controls an enchantment or an enchanted permanent.",
    "This creature can't be blocked unless defending player controls three or more creatures that share a creature type.",
    'Lethal damage dealt to creatures you control is determined by their power rather than their toughness.',
  ])('%s', (text) => expect([...new Set(readings(thing(text)))]).toEqual(['understood']));
  it('a fixed amount', () => expect(readings(written('Test Spell', 'Instant', '{1}', 'If any source would deal 1 or more damage to a permanent or player this turn, it deals 2 damage to that permanent or player instead.'))).toEqual(['understood']));
});

it('cascade only with four card types in the graveyard', () => {
  const four = [basic('Plains'), creature('Test Ogre', '{1}', 3, 3), readCard('Test Relic', 'Artifact', '{1}', ''), readCard('Test Shock', 'Instant', '{1}', 'You gain 1 life.')];
  for (const [yard, life] of [[four, 43], [four.slice(1), 40]] as const) {
    const t = playedWhole({ hands: [[thing('This spell has cascade as long as there are four or more card types among cards in your graveyard.', 'Creature — Scout', '2/2', '{3}')], []], graveyards: [[...yard], []], pools: ['CCC', ''],
      libraries: [[readCard('Test Blessing', 'Sorcery', '{1}', 'You gain 3 life.'), ...plains(5)], plains(5)] });
    t.cast(0, 'Test Thing', yes);
    expect(t.life(0)).toBe(life);
  }
});

it('cast from the graveyard and from nowhere else', () => {
  const text = 'You may cast this card from your graveyard, but not from anywhere else.';
  const t = playedWhole({ hands: [[thing(text)], []], graveyards: [[thing(text, 'Creature — Scout', '2/2', '{0}', 'Test Other')], []] });
  expect(() => t.cast(0, 'Test Thing')).toThrow();
  t.cast(0, 'Test Other');
  expect(t.sc.find('Test Other').zone).toBe('battlefield');
});

it('dearer from the graveyard for each other creature card there, not from the hand', () => {
  const text = 'You may cast this card from your graveyard if you pay {1} more to cast it for each other creature card in your graveyard.';
  const game = (others: number) => playedWhole({ hands: [[thing(text)], []], graveyards: [[thing(text, 'Creature — Scout', '2/2', '{0}', 'Test Other'), ...Array.from({ length: others }, (_, i) => creature('Test Ogre ' + i, '{1}', 3, 3))], []], pools: ['C', ''] });
  const one = game(1);
  one.cast(0, 'Test Other');
  expect(one.sc.find('Test Other').zone).toBe('battlefield');
  const two = game(2);
  expect(() => two.cast(0, 'Test Other')).toThrow();
  const hand = game(2);
  hand.cast(0, 'Test Thing');
  expect(hand.sc.find('Test Thing').zone).toBe('battlefield');
});

it('damage is 2 whatever it was', () => {
  const t = playedWhole({ hands: [[readCard('Test Level', 'Instant', '{0}', 'If any source would deal 1 or more damage to a permanent or player this turn, it deals 2 damage to that permanent or player instead.'), readCard('Test Bolt', 'Instant', '{0}', 'Test Bolt deals 5 damage to any target.'), readCard('Test Spark', 'Instant', '{0}', 'Test Spark deals 1 damage to any target.')], []] });
  t.cast(0, 'Test Level');
  t.cast(0, 'Test Bolt', aimAt([1]));
  expect(t.life(1)).toBe(38);
  t.cast(0, 'Test Spark', aimAt([1]));
  expect(t.life(1)).toBe(36);
});

it('lethal damage by power: a 1/4 dies of one, a 4/1 lives through three, a 0/3 lives undamaged', () => {
  const bolt = (n: number, name: string) => readCard(name, 'Instant', '{0}', name + ' deals ' + n + ' damage to target creature.');
  const t = playedWhole({ battlefield: [[thing('Lethal damage dealt to creatures you control is determined by their power rather than their toughness.', 'Creature — Dinosaur', '7/3'), creature('Test Wall', '{1}', 1, 4), creature('Test Elemental', '{1}', 4, 1), creature('Test Egg', '{1}', 0, 3)], []], hands: [[bolt(1, 'Test Spark'), bolt(3, 'Test Bolt')], []] });
  t.cast(0, 'Test Spark', aimAt(['Test Wall']));
  expect(t.sc.find('Test Wall').zone).toBe('graveyard');
  t.cast(0, 'Test Bolt', aimAt(['Test Elemental']));
  expect(t.sc.find('Test Elemental').zone).toBe('battlefield');
  expect(t.sc.find('Test Egg').zone).toBe('battlefield');
});

it('creature cards in the graveyard are of the chosen type', () => {
  const t = playedWhole({ hands: [[thing('As this creature enters, choose a creature type.\nEach creature card in your graveyard has the chosen creature type in addition to its other types.')], []], graveyards: [[creature('Test Ogre', '{1}', 3, 3)], []] });
  t.cast(0, 'Test Thing');
  expect(chars(t.sc.state, t.sc.lib, t.sc.id('Test Ogre')).subtypes.length).toBeGreaterThan(0);
});
