// Four wordings the grammar reads as another wording of the same thing, in every kind of sentence
// they stand in: each must read whole, and the same as its plainer twin.
import { describe, expect, it } from 'vitest';
import { written } from '../testing/play.js';
import { withoutSpans } from './testing.js';

/** What the lines read as, on a card of that type; the words of a target keep their commas, so commas do not count. */
const reads = (type: string, text: string): string => {
  const abilities = written('Test Card', type, '{1}', text).extra;
  expect([...new Set(abilities.map((a) => a.conf))], text).toStrictEqual(['understood']);
  return JSON.stringify(withoutSpans(abilities)).replace(/, /g, ' ');
};
const same = (type: string, text: string, twin: string): void => {
  expect(text).not.toBe(twin);
  expect(reads(type, text), text).toBe(reads(type, twin));
};

describe('"During your turn, ..." is "As long as it\'s your turn, ..." (CR 611.3a)', () => {
  it.each([
    ['the card itself', '~ has flying.'],
    ['the card, sized', '~ gets +2/+0.'],
    ['two changes', '~ gets +1/+1 and has haste.'],
    ['a group', 'creatures you control have first strike.'],
    ['a group, sized', 'other Goblins you control get +1/+0 and have menace.'],
    ['what it is attached to', 'equipped creature has double strike.'],
    ['a quoted ability', 'creatures you control have "{T}: You gain 1 life."'],
    ['types and an ability', 'artifacts you control are Foods in addition to their other types and have "{2}, {T}, Sacrifice this artifact: You gain 3 life."'],
    ['a player', 'you have hexproof.'],
    ['a player, shroud', 'you have shroud.'],
    ['a player and counters', "you can't get poison counters."],
    ['objects and counters', "creatures you control can't get -1/-1 counters."],
  ])('%s', (_what, rest) => same('Enchantment', 'During your turn, ' + rest, "As long as it's your turn, " + rest));
});

describe('"you and/or one or more planeswalkers you control" is "you or a planeswalker you control" (CR 508.1b)', () => {
  it.each([
    ['an opponent', 'Whenever an opponent attacks you and/or one or more planeswalkers you control, draw a card.'],
    ['a player', 'Whenever a player attacks you and/or one or more planeswalkers you control, draw a card.'],
    ['a creature', 'Whenever a creature attacks you and/or one or more planeswalkers you control, draw a card.'],
    ['a creature of some kind', 'Whenever a creature an opponent controls attacks you and/or one or more planeswalkers you control, you may draw a card.'],
    ['what it is attached to', 'Whenever enchanted creature attacks you and/or one or more planeswalkers you control, you gain 1 life.'],
  ])('%s', (_what, text) => same('Enchantment', text, text.replace('you and/or one or more planeswalkers', 'you or a planeswalker')));
});

describe('"non-X, nonland" is both exclusions (CR 109)', () => {
  it.each([
    ['a target', 'Sorcery', 'Destroy target nonartifact, nonland permanent.'],
    ['a subtype', 'Sorcery', 'Exile target non-Saga, nonland permanent.'],
    ['a color', 'Sorcery', 'Destroy target nonblack, nonartifact creature.'],
    ['a token word', 'Sorcery', 'Exile target nonland, nontoken permanent an opponent controls.'],
    ['a group', 'Sorcery', 'Destroy all noncreature, nonland permanents.'],
    ['a spell', 'Sorcery', 'Counter target noncreature, nonartifact spell.'],
    ['a trigger', 'Enchantment', 'Whenever you cast a noncreature, nonartifact spell, draw a card.'],
    ['a trigger on what enters', 'Enchantment', 'Whenever a nonland, nontoken permanent you control enters, you gain 1 life.'],
    ['a card in a graveyard', 'Sorcery', 'Return target noncreature, nonland card from your graveyard to your hand.'],
    ['a static ability', 'Enchantment', 'Nonwhite, nonblack creatures you control get +1/+1.'],
    ['a cost', 'Enchantment', 'Sacrifice a noncreature, nonland permanent: Draw a card.'],
    ['a cost among others', 'Enchantment', '{1}, {T}, Discard a noncreature, nonland card, Sacrifice ~: Draw a card.'],
    ['a possessive', 'Sorcery', "Switch target nonartifact, nonblack creature's power and toughness until end of turn."],
  ])('%s', (_what, type, text) => same(type, text, text.replace(/(non-?[a-z]+), (?=non)/i, '$1 ')));
  it('two parts of a cost stay two', () => {
    const [a] = written('Test Card', 'Enchantment', '{1}', 'Sacrifice a nonland permanent, Discard a card: Draw a card.').extra;
    expect(a).toMatchObject({ kind: 'activated', conf: 'understood', cost: { parts: [{ k: 'sacrifice' }, { k: 'discard' }] } });
  });
});

describe('"Create Name, a legendary ..." is a token with that name (CR 111.4)', () => {
  it.each([
    ['plain', 'Sorcery', 'Create Ember, a legendary 3/3 red Dragon creature token.'],
    ['keywords', 'Sorcery', 'Create Ember, a legendary 3/3 red Dragon creature token with flying and haste.'],
    ['a quoted ability', 'Sorcery', 'Create Ember, a legendary 3/3 red Dragon creature token with "Whenever this creature attacks, draw a card."'],
    ['two types', 'Sorcery', 'Create Ember, a legendary 3/3 colorless Golem artifact creature token.'],
    ['tapped and attacking', 'Sorcery', "Create Ember, a legendary 3/3 red Dragon creature token that's tapped and attacking."],
    ['for each', 'Sorcery', 'Create Ember, a legendary 1/1 red Goblin creature token for each creature you control.'],
    ['for each, with a keyword', 'Sorcery', 'Create Ember, a legendary 1/1 red Goblin creature token with haste for each opponent you have.'],
    ['more after it', 'Sorcery', 'Create Ember, a legendary 3/3 red Dragon creature token. You gain 2 life.'],
    ['an activated ability', 'Enchantment', '{5}, {T}: Create Ember, a legendary 3/3 red Dragon creature token.'],
    ['a chapter', 'Enchantment — Saga', 'I — Create Ember, a legendary 3/3 red Dragon creature token.'],
  ])('%s', (_what, type, text) => same(type, text, text.replace(/Create Ember, (a legendary [^.]*?creature token)/, 'Create $1 named Ember')));
});
