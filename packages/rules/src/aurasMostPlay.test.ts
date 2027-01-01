// The rarer things Auras do: to what they are on, to who controls it, and to the player they are on
// (CR 303.4, 502.3, 508.1, 509.1, 601.2f, 613.1, 614.6, 614.9, 702.16, 726.1).
import { describe, expect, it } from 'vitest';
import { charsOnBoard } from './rules.js';
import { aimAt, blockChoices, both, countersOf, fight, playedWhole, readCard, written } from './testing/play.js';
import type { PlayTable } from './testing/play.js';
import type { CardSpec, Placement } from './testing/scenario.js';
import { creature, placed } from './testing/scenario.js';
import { explainAbility } from './text/explain.js';

const aura = (text: string, enchant = 'creature', name = 'Test Veil', cost = '{0}') => readCard(name, 'Enchantment — Aura', cost, 'Enchant ' + enchant + '\n' + text);
const ox = creature('Ox', '{0}', 2, 2);
const cow = creature('Cow', '{0}', 3, 3);
const said = (c: CardSpec): string => c.extra.map((a) => explainAbility(a)).join(' ');
const of = (t: PlayTable, name: string) => charsOnBoard(t.sc.state, t.sc.lib, t.sc.find(name, { zone: 'battlefield' }).id);
const size = (t: PlayTable, name: string) => [of(t, name).power, of(t, name).toughness];
/** An Aura of the first player's on a creature of the second's (or on what is named). */
const on = (text: string, more: { mine?: Placement[]; theirs?: Placement[]; hand?: CardSpec[]; theirHand?: CardSpec[]; at?: string | 0 | 1; enchant?: string; cost?: string } = {}): PlayTable => {
  const t = playedWhole({ hands: [[aura(text, more.enchant, undefined, more.cost), ...(more.hand ?? [])], more.theirHand ?? []], battlefield: [more.mine ?? [cow], more.theirs ?? [ox]], libraries: [0, 1].map(() => Array.from({ length: 6 }, () => creature('Filler', '{1}', 1, 1))) });
  t.cast(0, 'Test Veil', aimAt([more.at ?? 'Ox']));
  return t;
};

describe('read', () => {
  it.each([
    [aura("Enchanted creature gets +1/+1 for each card in its controller's hand."), 'hand'],
    [aura('Enchanted creature gets +X/+Y, where X is half the number of Forests you control, rounded down, and Y is half the number of Forests you control, rounded up.'), 'rounded up'],
    [aura('All creatures attack enchanted creature\'s controller each combat if able.'), 'attack'],
    [aura('The monarch controls enchanted creature.'), 'monarch'],
    [aura("Enchanted creature gets +2/+2 as long as it's a Detective you control. Otherwise, it has base power and toughness 1/1 and can't block Detectives."), 'Detective'],
    [aura("As long as another player controls enchanted creature, it can't attack or block. Otherwise, ~ has umbra armor."), 'umbra armor'],
    [aura('At the beginning of your upkeep, return enchanted creature and all Auras attached to that creature to their owners\' hands.'), 'each Aura attached to'],
    [aura('Sacrifice ~: Destroy all non-Wall creatures blocking enchanted creature.'), 'blocking enchanted creature'],
    [aura('When ~ enters, target player sacrifices a creature of their choice other than enchanted creature.'), 'other than the one ~ is attached to'],
  ])('%#', (c, words) => expect(said(c)).toContain(words));
});

describe('what it is on', () => {
  it('grows by the cards in the hand of who controls it', () => {
    expect(size(on("Enchanted creature gets +1/+1 for each card in its controller's hand.", { hand: [cow], theirHand: [cow, cow] }), 'Ox')).toEqual([4, 4]);
  });
  it('has protection from each color, and the Auras on it stay', () => {
    // A white Aura, which the protection would take off (CR 702.16c).
    const words = 'Enchanted creature gets +2/+2 and has protection from each color.';
    const t = on(words + " This effect doesn't remove Auras.", { cost: '{W}' });
    expect([of(t, 'Test Veil').colors, size(t, 'Ox'), of(t, 'Ox').keywords]).toEqual([['W'], [4, 4], expect.arrayContaining(['protection'])]);
    expect(t.sc.find('Test Veil')).toMatchObject({ zone: 'battlefield', attachedTo: { obj: t.sc.id('Ox') } });
    expect(on(words, { cost: '{W}' }).sc.find('Test Veil').zone).toBe('graveyard');
  });
  it('can\'t block what is as strong as it is tough', () => {
    const t = on("Enchanted creature can't block creatures with power equal to or greater than the enchanted creature's toughness.", { mine: [cow, creature('Rat', '{0}', 1, 1)] });
    const may = blockChoices(t, [['Cow', 1], ['Rat', 1]]);
    expect(may['Ox']).toEqual(['Rat']);
  });
  it('is the monarch\'s', () => {
    const crown = readCard('Test Crown', 'Sorcery', '{0}', 'You become the monarch.');
    const t = on('The monarch controls enchanted creature.', { hand: [crown] });
    expect(of(t, 'Ox').controller).toBe(1);
    t.cast(0, 'Test Crown');
    expect(of(t, 'Ox').controller).toBe(0);
  });
  it('is an artifact and nothing else', () => {
    const t = on('Enchanted permanent is a colorless Treasure artifact with "{T}, Sacrifice this artifact: Add one mana of any color," and it loses all other card types and abilities.', { enchant: 'permanent' });
    expect([of(t, 'Ox').types, of(t, 'Ox').subtypes]).toEqual([['artifact'], ['Treasure']]);
  });
  it('sends the damage dealt to it to who controls it', () => {
    const dart = readCard('Dart', 'Instant', '{0}', 'Dart deals 2 damage to target creature.');
    const t = on('All damage that would be dealt to enchanted creature is dealt to its controller instead.', { hand: [dart] });
    const before = t.life(1);
    t.cast(0, 'Dart', aimAt(['Ox']));
    expect([t.life(1), t.sc.find('Ox').damage]).toEqual([before - 2, 0]);
  });
  it('is exiled with every Aura on it', () => {
    const t = on('{0}: Exile enchanted creature and all Auras attached to it.', { hand: [aura('Enchanted creature gets +1/+1.', 'creature', 'Spare Veil')] });
    t.cast(0, 'Spare Veil', aimAt(['Ox']));
    t.activate(0, 'Test Veil', 1);
    expect(t.names(t.sc.state.zones.battlefield)).toEqual(['Cow']);
  });
  it('is not what "other than enchanted creature" may name', () => {
    const t = on('{0}: Target creature other than enchanted creature gets +1/+1 until end of turn.');
    t.activate(0, 'Test Veil', 1, aimAt(['Cow']));
    expect(size(t, 'Cow')).toEqual([4, 4]);
    expect(() => t.activate(0, 'Test Veil', 1, aimAt(['Ox']))).toThrow();
  });
});

describe('who it is on, and planeswalkers', () => {
  it('creatures attacking enchanted player have an ability; what hurts that player grows', () => {
    const t = on('Creatures attacking enchanted player have trample.\nWhenever a creature deals combat damage to enchanted player, put a +1/+1 counter on that creature.', { enchant: 'player', at: 1, theirs: [] });
    expect(of(t, 'Cow').keywords).not.toContain('trample');
    fight(t, [['Cow', 1]]);
    expect(countersOf(t, 'Cow')).toBe(1);
  });
  it('cards for that player\'s graveyard go under their library', () => {
    const bolt = readCard('Mill', 'Sorcery', '{0}', 'Target player mills two cards.');
    const t = on("If a card would be put into enchanted player's graveyard from anywhere, instead that card is revealed and put on the bottom of that player's library.", { enchant: 'player', at: 1, hand: [bolt] });
    t.cast(0, 'Mill', aimAt([1]));
    const z = t.sc.state.zones;
    expect([z.graveyard[1]?.length, z.library[1]?.length]).toEqual([0, 6]);
  });
  const walker = (name: string) => placed(written(name, 'Legendary Planeswalker — ' + name, '{3}', '+1: Draw a card.', { loyalty: '9' }), { counters: { loyalty: 9 } });
  const sage = walker('Sage');
  it('a creature that deals damage to the enchanted planeswalker is destroyed', () => {
    const cat = readCard('Cat', 'Creature — Cat', '{0}', '{0}: ~ deals 1 damage to target planeswalker.', '2/2');
    const t = on('Whenever a creature deals damage to enchanted planeswalker, destroy that creature.', { enchant: 'planeswalker', at: 'Sage', mine: [cow, cat], theirs: [sage] });
    t.activate(0, 'Cat', 0, aimAt(['Sage']));
    expect(t.names(t.sc.state.zones.battlefield)).not.toContain('Cat');
  });
  it('each planeswalker attacked is one attack, however many attack it', () => {
    const oath = readCard('Test Oath', 'Enchantment', '{0}', 'Whenever an opponent attacks a planeswalker you control with one or more creatures, ~ deals 2 damage to that player and you gain 2 life.');
    const raid = (...at: string[]): number => {
      const t = playedWhole({ battlefield: [[cow, creature('Rat', '{0}', 1, 1)], [oath, sage, walker('Seer')]] });
      const act = t.d.act.bind(t.d);
      t.d.act = (seat, action) => act(seat, action.t === 'answer' && action.answer.k === 'attackers' ? { ...action, answer: { k: 'attackers', attacks: action.answer.attacks.map((a, i) => ({ ...a, target: { obj: t.sc.id(at[i] ?? 'Sage') } })) } } : action);
      const before = t.life(0);
      fight(t, [['Cow', 1], ['Rat', 1]]);
      return before - t.life(0);
    };
    expect([raid('Sage', 'Sage'), raid('Sage', 'Seer')]).toEqual([2, 4]);
  });
  it('gets a rule by how many Auras are on it', () => {
    const knight = readCard('Test Knight', 'Creature — Knight', '{0}', 'As long as ~ is enchanted by exactly one Aura, it has base power and toughness 2/2 and trample.\nAs long as ~ is enchanted by two or more Auras, it has base power and toughness 10/10 and trample.', '1/1');
    const veil = (name: string) => aura('Enchanted creature has vigilance.', 'creature', name);
    const t = playedWhole({ hands: [[veil('One'), veil('Two')], []], battlefield: [[knight], []] });
    expect(size(t, 'Test Knight')).toEqual([1, 1]);
    t.cast(0, 'One', both(aimAt(['Test Knight'])));
    expect(size(t, 'Test Knight')).toEqual([2, 2]);
    t.cast(0, 'Two', aimAt(['Test Knight']));
    expect(size(t, 'Test Knight')).toEqual([10, 10]);
  });
});
