// Wordings a few cards share, each played once: cards of the opponents put from exile into graveyards (CR 118.12), counters that
// go to ~ (CR 122.8), creatures that share a colour with one (CR 105.2), one's own creature put into the library (CR 608.2d).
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
const where = (t: PlayTable, ...names: string[]): string[] => names.map((n) => t.sc.find(n).zone);
const size = (t: PlayTable, name: string): (number | null)[] => { const c = chars(t.sc.state, t.sc.lib, t.sc.id(name)); return [c.power, c.toughness]; };

it('other words for what is read already', () => {
  for (const text of [
    'At the beginning of your end step, you may return target creature card with power less than ~\'s from your graveyard to the battlefield with a finality counter on it.',
    'When ~ enters, prevent all combat damage that other creatures would deal this turn.',
    'At the beginning of combat on your turn, up to one target creature becomes a Bird with base power and toughness 1/1 and flying until end of turn.',
    "At the beginning of each player's upkeep, that player untaps ~ and gains control of it.",
    'Whenever ~ attacks, if defending player controls no Walls, it deals 2 damage to each creature without flying that player controls.',
  ]) expect([text, readings(host(text, '2/2'))]).toEqual([text, ['understood']]);
});

it('cards the opponents own, put from exile into their graveyards, as a payment', () => {
  const one = "When ~ enters, you may put a card an opponent owns from exile into that player's graveyard. If you do, you gain 3 life.";
  const two = "When ~ enters, you may put two cards your opponents own from exile into their owners' graveyards. If you do, you gain 3 life.";
  for (const [text, exiled, gained, left] of [[one, 1, 3, 0], [one, 0, 0, 0], [two, 2, 3, 0], [two, 1, 0, 1]] as const) {
    const t = table([], [host(text, '1/1')], [], { exile: [[elk('My Elk')], [elk('Elk One'), elk('Elk Two')].slice(0, exiled)] });
    const before = life(t, 0);
    t.cast(0, 'Test Host', say(true)); t.settle(say(true));
    expect([life(t, 0) - before, t.sc.find('My Elk').zone]).toEqual([gained, 'exile']);
    expect([elk('Elk One'), elk('Elk Two')].slice(0, exiled).filter((c) => t.sc.find(c.card.name).zone === 'exile')).toHaveLength(left);
  }
});

it('a counter removed from it, and what comes of it', () => {
  const t = table([], [host('~ enters with two charge counters on it.\nWhenever another creature you control enters, you may remove a counter from ~. If you do, you gain 1 life.'), elk(), elk('Elk Two'), elk('Elk Three')]);
  const before = life(t, 0);
  t.cast(0, 'Test Host'); t.settle();
  for (const n of ['Test Elk', 'Elk Two', 'Elk Three']) { t.cast(0, n, say(true)); t.settle(say(true)); }
  expect([life(t, 0) - before, countersOf(t, 'Test Host', 'charge')]).toEqual([2, 0]);
});

it('the counters of one that died go to it, all of them or those of one kind', () => {
  const t = table([host('Whenever another creature you control dies, put its counters on ~.', '1/1'), elk('Third Elk')], [host('Whenever another creature you control dies, put its +1/+1 counters on target creature you control.', '1/1', '{1}', 'Other Host'),
    elk(), written('Test Boon', 'Sorcery', '{1}', 'Put two +1/+1 counters and a stun counter on target creature.'), written('Test Bolt', 'Instant', '{1}', 'Destroy target creature.')]);
  t.cast(0, 'Other Host'); t.settle();
  t.cast(0, 'Test Elk'); t.settle();
  t.cast(0, 'Test Boon', aimAt(['Test Elk'])); t.settle();
  t.cast(0, 'Test Bolt', (p, u) => aimAt([u.sc.find('Test Elk').zone === 'battlefield' ? 'Test Elk' : 'Third Elk'])(p, u)); t.settle();
  expect([countersOf(t, 'Test Host'), countersOf(t, 'Test Host', 'stun'), countersOf(t, 'Third Elk'), countersOf(t, 'Third Elk', 'stun')]).toEqual([2, 1, 2, 0]);
});

it('all others that share a colour with the one that entered', () => {
  const blue = creature('Blue Elk', '{U}', 2, 2); const both2 = creature('Mixed Elk', '{G}{U}', 2, 2);
  const t = table([host('Whenever a creature enters, destroy all other creatures that share a color with it.'), elk('Old Elk')], [elk()], [blue, both2]);
  t.cast(0, 'Test Elk'); t.settle();
  expect(where(t, 'Test Elk', 'Old Elk', 'Blue Elk', 'Mixed Elk')).toEqual(['battlefield', 'graveyard', 'battlefield', 'graveyard']);
});

it('one not named as it is, and one not of exactly two colours', () => {
  const t = table([], [host('When ~ enters, exile target creature card not named ~ from a graveyard.', '1/1'), host("When ~ enters, destroy target creature that isn't exactly two colors.", '1/1', '{1}', 'Other Host')], [creature('Mixed Elk', '{G}{U}', 2, 2), elk('Plain Elk')], { graveyards: [[elk('Dead Elk')], []] });
  t.cast(0, 'Test Host'); t.settle();
  expect(t.sc.find('Dead Elk').zone).toBe('exile');
  t.cast(0, 'Other Host', aimAt(['Plain Elk'])); t.settle(aimAt(['Plain Elk']));
  expect(where(t, 'Mixed Elk', 'Plain Elk')).toEqual(['battlefield', 'graveyard']);
  const offered = JSON.stringify(t.asked.filter((p) => p.body.k === 'targets').map((p) => p.body));
  expect(offered.includes(t.sc.id('Mixed Elk') as unknown as string) && offered.includes('"' + t.sc.id('Mixed Elk') + '"')).toBe(false);
});

it('subtypes and card types in one list', () => {
  const t = table([], [host('When ~ enters, return target Equipment, instant, or sorcery card from your graveyard to your hand.', '1/1')], [], { graveyards: [[written('Test Blade', 'Artifact \u{2014} Equipment', '{1}', 'Equip {1}'), elk('Dead Elk')], []] });
  t.cast(0, 'Test Host'); t.settle();
  expect(where(t, 'Test Blade', 'Dead Elk')).toEqual(['hand', 'graveyard']);
});

it('up to one target player mills as many as its power', () => {
  const t = table([], [host("When ~ enters, up to one target player mills cards equal to ~'s power.", '3/3')]);
  t.cast(0, 'Test Host', aimAt([1])); t.settle(aimAt([1]));
  expect([0, 1].map((s) => t.sc.state.zones.graveyard[s]?.length)).toEqual([0, 3]);
});

it('for each graveyard with seven or more cards', () => {
  const t = table([], [host('When ~ enters, put a +1/+1 counter on it for each graveyard with seven or more cards in it.', '1/1')], [], { graveyards: [wood('G').slice(0, 7), wood('H').slice(0, 6)] });
  t.cast(0, 'Test Host'); t.settle();
  expect(size(t, 'Test Host')).toEqual([2, 2]);
});

it('this card from the graveyard on top of the library', () => {
  const t = table([], [elk()], [], { graveyards: [[host('Whenever an Elk you control enters, you may put this card from your graveyard on top of your library.', '1/1')], []] });
  t.cast(0, 'Test Elk', say(true)); t.settle(say(true));
  expect([t.sc.find('Test Host').zone, t.sc.state.zones.library[0]?.at(-1)]).toEqual(['library', t.sc.id('Test Host')]);
});

it('a creature of yours on the bottom of the library', () => {
  const t = table([elk()], [host("When ~ enters, put a creature you control on the bottom of its owner's library.", '1/1')], [elk('Their Elk')]);
  t.cast(0, 'Test Host', pick('Test Elk')); t.settle(pick('Test Elk'));
  expect([t.sc.find('Test Elk').zone, t.sc.state.zones.library[0]?.[0]]).toEqual(['library', t.sc.id('Test Elk')]);
});

it('"if you do" is not done where no card was there for it', () => {
  for (const [yard, drawn] of [[[], 0], [[written('Dead Bolt', 'Instant', '{1}', 'Destroy target creature.')], 1]] as const) {
    const t = table([], [host('When ~ enters, you may put an instant or sorcery card from your graveyard on the bottom of your library. If you do, draw a card.', '1/1')], [], { graveyards: [[...yard], []] });
    t.cast(0, 'Test Host', say(true)); t.settle(say(true));
    expect(t.sc.state.zones.hand[0]).toHaveLength(drawn);
  }
});
