// Wordings a few cards share, each played once: amounts of which the greater counts (CR 107.1), what a player has not (CR 608.2c),
// tokens by what made them (CR 608.2h), the creatures that convoked a permanent (CR 702.51c), and generators that choose (CR 608.2d).
import { expect, it } from 'vitest';

import { chars } from './characteristics.js';
import { advance } from './testing/advance.js';
import type { PlayTable } from './testing/play.js';
import { aimAt, both, countersOf, fight, pick, playedWhole, readings, say, written } from './testing/play.js';
import { basic, creature } from './testing/scenario.js';
import type { CardSpec } from './testing/scenario.js';

const wood = (tag: string): CardSpec[] => Array.from({ length: 12 }, (_x, i) => basic('Forest', tag + i));
const host = (text: string, pt?: string, cost = '{1}', name = 'Test Host'): CardSpec => written(name, pt ? 'Creature \u{2014} Ox' : 'Enchantment', cost, text, pt ? { pt } : {});
const elk = (name = 'Test Elk', p = 2, t = 2): CardSpec => creature(name, '{G}', p, t, { subtypes: ['Elk'] });
const table = (mine: CardSpec[], hand: CardSpec[] = [], theirs: CardSpec[] = [], more: Parameters<typeof playedWhole>[0] = {}): PlayTable => {
  for (const c of [...mine, ...hand]) expect(readings(c).every((r) => r === 'understood')).toBe(true);
  return playedWhole({ battlefield: [mine, theirs], hands: [hand, []], libraries: [wood('A'), wood('B')], turn: { active: 0, step: 'main1', priority: 0 }, ...more });
};
const life = (t: PlayTable, seat: number): number => t.sc.state.players[seat]?.life as number;
const there = (t: PlayTable, name: string): number => t.sc.state.zones.battlefield.filter((id) => t.sc.state.objects[id]?.tokenDef?.values.name === name).length;

it('other words for what is read already', () => {
  for (const text of [
    "At the beginning of each player's upkeep, that player sacrifices a permanent of their choice for each soot counter on ~.",
    "At the beginning of each player's upkeep, return to its owner's hand each creature that player controls with power greater than the number of cards in their hand.",
    'When ~ enters, each player sacrifices all lands they control except for three.',
    'Whenever ~ attacks, red creatures get +2/+0 and white creatures get +0/+2 until end of turn.',
    'When ~ enters, put a +1/+1 counter on target equipped creature.',
    'Whenever a creature you control attacks, put +1/+1 counters on that creature equal to its power.',
    'Whenever one or more creatures you control attack, they gain indestructible until end of turn.',
    'Whenever you lose life, sacrifice a permanent for each 1 life you lost.',
    'Whenever a creature is put into your graveyard from the battlefield, you may put that card on top of your library.',
  ]) expect([text, readings(host(text, '2/2'))]).toEqual([text, ['understood']]);
});

it('"whichever is greater" is the greater of the two', () => {
  const t = table([elk(), elk('Other Elk')], [host('When ~ enters, you gain life equal to the number of Elks you control or the number of Elk cards in your graveyard, whichever is greater.', '1/1')]);
  const before = life(t, 0);
  t.cast(0, 'Test Host'); t.settle();
  expect(life(t, 0) - before).toBe(2);
});

it('each opponent who does not control one', () => {
  for (const [theirs, lost] of [[[], 1], [[elk()], 0]] as const) {
    const t = table([], [host("When ~ enters, each opponent who doesn't control an Elk loses 1 life.", '1/1')], [...theirs]);
    const before = life(t, 1);
    t.cast(0, 'Test Host'); t.settle();
    expect(before - life(t, 1)).toBe(lost);
  }
});

it('tokens created with it leave with it, and no others', () => {
  const made = 'When ~ enters, create two 1/1 green Saproling creature tokens.';
  const t = table([elk('Test Giant', 5, 5)], [host(made + '\nWhen ~ leaves the battlefield, destroy all tokens created with ~.', '1/1'), host(made, '1/1', '{1}', 'Other Host'), written('Test Bolt', 'Instant', '{1}', 'Destroy target creature.')]);
  t.cast(0, 'Test Host'); t.settle();
  t.cast(0, 'Other Host'); t.settle();
  expect(there(t, 'Saproling')).toBe(4);
  t.cast(0, 'Test Bolt', aimAt(['Test Host'])); t.settle();
  expect(there(t, 'Saproling')).toBe(2);
});

it('what blocks destroys both', () => {
  const t = table([elk('Test Giant', 5, 5)], [], [host('When ~ blocks a creature, destroy both creatures.', '0/4')]);
  fight(t, [['Test Giant', 1]], [['Test Host', 'Test Giant']]);
  expect([t.sc.find('Test Giant').zone, t.sc.find('Test Host').zone]).toEqual(['graveyard', 'graveyard']);
});

it('a blocker grows for each creature it blocks', () => {
  const t = table([elk('Test Giant', 1, 2)], [], [host("Whenever ~ blocks, it gets +1/+1 until end of turn for each creature it's blocking.", '1/1')]);
  fight(t, [['Test Giant', 1]], [['Test Host', 'Test Giant']]);
  expect([t.sc.find('Test Giant').zone, t.sc.find('Test Host').zone]).toEqual(['graveyard', 'battlefield']);
});

it('the generator chooses a creature, or the target', () => {
  const t = table([], [host('When ~ enters, ~ deals 2 damage to a creature an opponent controls chosen at random.', '1/1')], [elk()]);
  t.cast(0, 'Test Host'); t.settle();
  expect(t.sc.find('Test Elk').zone).toBe('graveyard');
  const u = table([], [host('When ~ enters, it deals 4 damage to target opponent chosen at random.', '1/1')]);
  const before = life(u, 1);
  u.cast(0, 'Test Host'); u.settle();
  expect([before - life(u, 1), u.asked.filter((p) => p.body.k === 'targets').length]).toEqual([4, 0]);
});

it('the same damage to you and to a target', () => {
  const t = table([], [host('When ~ enters, you may have ~ deal damage equal to its power to you and any target.', '3/3')]);
  const before = [life(t, 0), life(t, 1)];
  t.cast(0, 'Test Host', both(say(true), aimAt([1]))); t.settle(both(say(true), aimAt([1])));
  expect([life(t, 0), life(t, 1)]).toEqual(before.map((n) => n - 3));
});

it('its controller\'s lands are tapped', () => {
  const t = table([host('Whenever a land enters, tap all lands its controller controls.'), basic('Plains')], [basic('Island')], [basic('Swamp')]);
  t.d.act(0, { t: 'playLand', obj: t.sc.id('Island') } as never); t.settle();
  expect(['Plains', 'Island', 'Swamp'].map((n) => t.sc.find(n).status.tapped)).toEqual([true, true, false]);
});

it('so many cards from the top', () => {
  const t = table([], [host('When ~ enters, you may put it into its owner\'s library fifth from the top.', '1/1')]);
  t.cast(0, 'Test Host', say(true)); t.settle(say(true));
  expect(t.sc.state.zones.library[0]?.indexOf(t.sc.id('Test Host'))).toBe(8); // the top is the end: four lie above it
});

it('the creatures that convoked it get the counters', () => {
  const t = table([elk(), elk('Other Elk')], [host('Convoke\nWhen ~ enters, put a +1/+1 counter on each creature that convoked it.', '1/1', '{G}')]);
  t.cast(0, 'Test Host', pick('Test Elk')); t.settle();
  expect([countersOf(t, 'Test Elk'), countersOf(t, 'Other Elk')]).toEqual([1, 0]);
});

it('cannot be blocked this combat, and draws for two', () => {
  const t = table([elk(), host("Whenever ~ attacks, it can't be blocked this combat.\nWhenever ~ attacks, you and another target player each draw a card.", '2/2')], [], [elk('Their Elk')]);
  const before = [t.hand(0).length, t.hand(1).length, life(t, 1)];
  fight(t, [['Test Host', 1]], [['Their Elk', 'Test Host']], aimAt([1]));
  expect([t.hand(0).length, t.hand(1).length, life(t, 1)]).toEqual([before[0] as number + 1, before[1] as number + 1, before[2] as number - 2]);
});

it('"they" are all that attacked', () => {
  const t = table([elk(), elk('Other Elk'), host('Whenever one or more creatures you control attack, they gain indestructible until end of turn.')], [], [elk('Wall One', 0, 9), elk('Wall Two', 9, 9)]);
  fight(t, [['Test Elk', 1], ['Other Elk', 1]], [['Wall One', 'Test Elk'], ['Wall Two', 'Other Elk']]);
  expect(['Test Elk', 'Other Elk'].map((n) => t.sc.find(n).zone)).toEqual(['battlefield', 'battlefield']);
});

it('batch of other words, read', () => {
  for (const text of [
    "At the beginning of your upkeep, you may sacrifice an artifact. If you don't, tap ~ and it deals 2 damage to you.",
    'At the beginning of your upkeep, unless you sacrifice an Island, sacrifice ~ and it deals 6 damage to you.',
    "When ~ enters, draw three cards. Then if it wasn't kicked, discard three cards.",
    'Whenever you cast a noncreature spell, you may pay {1}. If you do, ~ gets +2/+1 and creatures you control gain haste until end of turn.',
    'Whenever a player casts a spell, that player may pay {2}. If the player does, they draw a card.',
    'At the beginning of your upkeep, roll a six-sided die. If you roll a 6, sacrifice ~. On a 3 or 4, draw a card.',
    'When ~ dies, target creature an opponent controls gets -1/-1 until end of turn. That creature gets -4/-4 instead if you control an artifact.',
    "When ~ enters, you may search your library for a land card, reveal it, put it into your hand, then shuffle. If you don't put a card into your hand this way, create a Food token.",
    'At the beginning of your upkeep, sacrifice ~ unless any player pays {3}.',
    'Whenever ~ attacks, for each opponent, you create a 2/2 black Zombie creature token unless that player sacrifices a creature of their choice.',
    'When ~ enters, draw a card, then choose a color. ~ becomes the chosen color.',
    'Whenever ~ attacks, untap it and all Samurai you control.',
  ]) expect([text, readings(host(text, '2/2'))]).toEqual([text, ['understood']]);
});

it('the creature with the least power, one of those tied', () => {
  const t = table([elk('Test Giant', 5, 5)], [host('When ~ enters, destroy the creature with the least power. If two or more creatures are tied for least power, you choose one of them.', '3/3')], [elk(), elk('Other Elk')]);
  t.cast(0, 'Test Host', pick('Other Elk')); t.settle(pick('Other Elk'));
  expect(['Test Giant', 'Test Elk', 'Other Elk'].map((n) => t.sc.find(n).zone)).toEqual(['battlefield', 'battlefield', 'graveyard']);
});

it('a target with the greatest power among theirs', () => {
  const t = table([elk('Test Giant', 9, 9)], [host('When ~ enters, destroy target creature with the greatest power among creatures your opponents control.', '1/1')], [elk(), elk('Test Ogre', 4, 4)]);
  t.cast(0, 'Test Host'); t.settle();
  expect(['Test Giant', 'Test Elk', 'Test Ogre'].map((n) => t.sc.find(n).zone)).toEqual(['battlefield', 'battlefield', 'graveyard']);
});

it('for each opponent who cannot, so many', () => {
  for (const [cards, gained, counters] of [[0, 4, 2], [1, 0, 0]] as const) {
    const t = table([], [host("When ~ enters, each opponent discards a card. For each opponent who can't, you gain 4 life.", '1/1'), host("When ~ enters, each opponent discards a card. For each opponent who can't, put two +1/+1 counters on ~.", '1/1', '{1}', 'Other Host')], [], {});
    for (const id of [...(t.sc.state.zones.hand[1] ?? [])]) expect(id).toBeUndefined();
    const before = life(t, 0);
    const u = cards === 0 ? t : playedWhole({ battlefield: [[], []], hands: [[host("When ~ enters, each opponent discards a card. For each opponent who can't, you gain 4 life.", '1/1'), host("When ~ enters, each opponent discards a card. For each opponent who can't, put two +1/+1 counters on ~.", '1/1', '{1}', 'Other Host')], [basic('Forest', 'H1'), basic('Forest', 'H2')]], libraries: [wood('A'), wood('B')], turn: { active: 0, step: 'main1', priority: 0 } });
    u.cast(0, 'Test Host'); u.settle();
    u.cast(0, 'Other Host'); u.settle();
    expect([life(u, 0) - before, countersOf(u, 'Other Host')]).toEqual([gained, counters]);
  }
});

it('each creature that blocks beyond the first', () => {
  const t = table([host('Whenever ~ becomes blocked, it gets -1/-1 until end of turn for each creature blocking it beyond the first.', '5/5')], [], [elk('Wall One', 0, 9), elk('Wall Two', 0, 9), elk('Wall Three', 0, 9)]);
  const sizes: (number | null)[] = [];
  fight(t, [['Test Host', 1]], [['Wall One', 'Test Host'], ['Wall Two', 'Test Host'], ['Wall Three', 'Test Host']], () => { sizes.push(chars(t.sc.state, t.sc.lib, t.sc.id('Test Host')).power); return undefined; });
  expect(chars(t.sc.state, t.sc.lib, t.sc.id('Test Host')).power).toBe(3);
});

it('another of the kind, theirs, and how it was', () => {
  const t = table([elk()], [host('When ~ enters, tap up to one target creature. If an opponent controls that creature, put a stun counter on it.', '1/1'), host('When ~ enters, put a +1/+1 counter on target creature. If that creature is another Elk, put two +1/+1 counters on it instead.', '1/1', '{1}', 'Other Host'),
    host('When ~ enters, exile target creature an opponent controls until ~ leaves the battlefield. If that creature had power 2 or less, put a +1/+1 counter on ~.', '1/1', '{1}', 'Third Host')], [elk('Their Elk')]);
  t.cast(0, 'Test Host', aimAt(['Their Elk'])); t.settle(aimAt(['Their Elk']));
  expect(countersOf(t, 'Their Elk', 'stun')).toBe(1);
  t.cast(0, 'Other Host', aimAt(['Test Elk'])); t.settle(aimAt(['Test Elk']));
  expect(countersOf(t, 'Test Elk')).toBe(2);
  t.cast(0, 'Third Host', aimAt(['Their Elk'])); t.settle(aimAt(['Their Elk']));
  expect([t.sc.find('Their Elk').zone, countersOf(t, 'Third Host')]).toEqual(['exile', 1]);
});

it('that player may have it deal damage to them, or you have your Treasure', () => {
  for (const [yes, lost, made] of [[true, 2, 0], [false, 0, 1]] as const) {
    const t = table([host("Whenever an opponent casts a spell, that player may have ~ deal 2 damage to them. If the player doesn't, you create a Treasure token.")], [], [], { hands: [[], [elk()]], turn: { active: 1, step: 'main1', priority: 1 } });
    const before = life(t, 1);
    t.cast(1, 'Test Elk', say(yes)); t.settle(say(yes));
    expect([before - life(t, 1), there(t, 'Treasure')]).toEqual([lost, made]);
  }
});

it('a card of either kind from among those milled', () => {
  const t = table([], [host('When ~ enters, mill three cards. You may put a Plains card or a creature card with mana value 3 or less from among the cards milled this way into your hand.', '1/1')], [], { libraries: [[elk(), basic('Plains'), ...wood('A')], wood('B')] });
  t.cast(0, 'Test Host', both(say(true), pick('Test Elk'))); t.settle(both(say(true), pick('Test Elk')));
  expect([t.sc.find('Test Elk').zone, t.sc.find('Plains').zone]).toEqual(['hand', 'graveyard']);
});
