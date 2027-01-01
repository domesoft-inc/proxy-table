// What a card is explained with says all that was read of it: read again, the words come to the same.
import { describe, expect, it } from 'vitest';
import { readCard, written } from '../testing/play.js';
import { explainAbility } from './explain.js';

const bare = (x: unknown): string => JSON.stringify(x, (k, v: unknown) => (k === 'span' || k === 'text' ? undefined : v));
/** The explanation of every ability of an invented card, which reads back as the same abilities. */
const again = (type: string, text: string): string => {
  const pt = type.startsWith('Creature') ? '1/1' : undefined;
  const card = readCard('Test Word', type, '{2}', text, pt);
  const said = card.extra.map(explainAbility).join('\n');
  const back = written('Test Word', type, '{2}', said, pt === undefined ? {} : { pt });
  expect(back.extra.map((a) => a.conf + ' ' + bare(a)), said).toEqual(card.extra.map((a) => a.conf + ' ' + bare(a)));
  return said;
};
const CAT = 'Creature — Cat';
const SWORD = 'Artifact — Equipment';
const AURA = 'Enchantment — Aura';
const ON_CREATURE = 'Enchant creature\n';
const last = (said: string): string => said.split('\n').pop() as string;

describe('a count is said as it is', () => {
  it('players chosen as it enters', () => {
    expect(again(CAT, 'As ~ enters, choose two players.')).toBe('As ~ enters, choose two players.');
    expect(again(CAT, 'As ~ enters, choose a player.')).toBe('As ~ enters, choose a player.');
  });
  it('cards another player searches for', () => {
    expect(again('Sorcery', 'Target player searches their library for two cards, then shuffles and puts those cards on top.')).toMatch(/for (2|two) cards, then shuffles and puts those cards on top/);
    expect(again('Sorcery', 'Target player searches their library for a card, then shuffles and puts that card on top.')).toBe('Target player searches their library for a card, then shuffles and puts that card on top.');
  });
  it('one card in hand', () => {
    expect(again('Sorcery', 'If you have exactly one card in hand, draw a card.')).toMatch(/exactly (1|one) card in hand/);
    expect(again('Sorcery', 'If you have exactly two cards in hand, draw a card.')).toMatch(/exactly (2|two) cards in hand/);
  });
});

describe('a copy with a target given to it says what is different about it', () => {
  it.each([
    "Whenever you cast a spell, copy that spell. The copy targets ~. The copy isn't legendary.",
    'Whenever you cast a spell, copy that spell. The copy targets ~.',
    "Whenever you cast a spell that targets only ~, copy that spell for each other creature you control that the spell could target. Each copy targets a different one of those creatures. The copies aren't legendary.",
  ])('%s', (text) => { again(CAT, text); });
});

describe('a description is explained in words that are read as the same', () => {
  it.each([
    [AURA, ON_CREATURE + 'When ~ enters, destroy each creature that shares a color with enchanted creature.'],
    [SWORD, 'When ~ enters, destroy each creature that shares a color with equipped creature.'],
    ['Sorcery', 'Destroy each creature the active player has controlled continuously since the beginning of the turn.'],
    ['Sorcery', 'Destroy each creature with total power and toughness 5 or less.'],
    ['Sorcery', 'Destroy each creature with total power and toughness 5 or greater.'],
  ])('%s: %s', (type, text) => { again(type, text); });
});

describe('an event is explained in words that are read as the same', () => {
  it.each([
    [CAT, 'Whenever one or more creatures you control attack one or more players, draw a card.'],
    [CAT, 'Whenever one or more creatures you control attack a player, draw a card.'],
    [CAT, 'Whenever an opponent activates an ability that targets a creature or player, draw a card.'],
    [CAT, 'Whenever an opponent casts a spell that targets a creature or player, draw a card.'],
    [AURA, 'Enchant artifact\nWhenever enchanted artifact becomes tapped or a player activates an ability of enchanted artifact without {T} in its activation cost, draw a card.'],
    [CAT, "Whenever a player activates an artifact's ability without {T} in its activation cost, draw a card."],
  ])('%s: %s', (type, text) => { again(type, text); });
});

describe('a replacement effect is explained in words that are read as the same', () => {
  it.each([
    [CAT, 'As ~ enters, choose a creature type.\nDouble all damage that sources you control of the chosen type would deal.'],
    [SWORD, 'If a source would deal damage to equipped creature, it deals double that damage instead.'],
    [AURA, ON_CREATURE + 'If a source would deal damage to enchanted creature, it deals double that damage instead.'],
    [CAT, 'If a source would deal 3 or more damage to you, it deals 2 damage to you instead.'],
    [CAT, 'If one or more tokens would be created under your control, that many 3/3 blue Shark creature tokens are created instead.'],
    [CAT, 'If you would create a Fish token, create a 3/3 blue Shark creature token instead.'],
    [CAT, 'If you would create a Clue, Food, or Treasure token, instead create one of each.'],
    [AURA, ON_CREATURE + 'If enchanted creature would deal damage to a permanent or player, it deals double that damage instead.'],
    [SWORD, 'If equipped creature would deal damage to a permanent or player, it deals double that damage instead.'],
    ['Sorcery', 'Until your next turn, creatures your opponents control enter tapped.'],
    ['Sorcery', 'This turn, each creature you control enters with an additional +1/+1 counter on it.'],
    [SWORD, 'If a triggered ability of equipped creature triggers, that ability triggers an additional time.'],
  ])('%s: %s', (type, text) => { again(type, text); });
});

describe('when an ability may be activated is explained in words that are read as the same', () => {
  it.each([
    'Activate only if ~ is in your graveyard.',
    'Activate only if ~ is on the battlefield or in your graveyard.',
    "Activate only during an opponent's turn after their upkeep step.",
    'Activate only if ~ entered this turn or if you control a basic land.',
    "Activate only during the declare attackers step and only if you've been attacked this step.",
  ])('%s', (text) => { expect(last(again(CAT, '{1}: Draw a card. ' + text))).toContain('Activate only'); });
  it('of a suspended card', () => { expect(again(CAT, 'Suspend 3—{1}{U}\n{1}: Draw a card. Activate only if ~ is suspended.')).toMatch(/suspended/); });
});

describe('counters that one instruction puts are explained as one instruction', () => {
  it.each([
    'Put two +1/+1 counters and a flying or lifelink counter on target creature.',
    'Put two +1/+1 counters on target creature. Put a flying or lifelink counter on it.',
    'Put a +1/+1 counter and your choice of an indestructible, lifelink, or vigilance counter on target creature.',
  ])('%s', (text) => { again('Sorcery', text); });
});

it('"if it entered under your control" is said so', () => {
  expect(again('Enchantment', 'Whenever a creature enters, if it entered under your control, draw a card.')).toContain('if it entered under your control');
});
