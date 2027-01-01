// Wordings a card or two have, read as what they say in other words: who "they" are after a permanent was destroyed or
// sacrificed (CR 608.2c, 608.2h), a discarded card taken from the graveyard (CR 701.9a).
import { expect, it } from 'vitest';

import { chars } from './characteristics.js';
import type { PlayTable } from './testing/play.js';
import { aimAt, countersOf, fight, pick, playedWhole, readings, written } from './testing/play.js';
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
    "At the beginning of your end step, if you have the initiative, draw a card. Draw another card if you've completed a dungeon.",
    "At the beginning of your upkeep, each player draws a card. If you have the city's blessing, instead only you draw a card.",
    'Whenever a creature you control becomes blocked, you may exile it. You may play that card from exile this turn.',
    "Whenever ~ attacks, choose up to one target creature. That creature can't be blocked this turn and has base power and toughness 1/1 until end of turn.",
  ]) expect([text, readings(host(text, '2/2'))]).toEqual([text, ['understood']]);
});

it('a land card discarded this way comes onto the battlefield from the graveyard, another card does not (CR 701.9a)', () => {
  for (const [card, zone] of [[basic('Forest', 'Held'), 'battlefield'], [elk('Held'), 'graveyard']] as const) {
    const t = table([], [host('When ~ enters, draw a card, then discard a card. If you discard a land card this way, put it from your graveyard onto the battlefield tapped.', '1/1'), card]);
    t.cast(0, 'Test Host', pick('Held')); t.settle(pick('Held'));
    expect([t.sc.find('Held').zone, t.sc.find('Held').status?.tapped ?? false]).toEqual([zone, zone === 'battlefield']);
  }
});

it('"they create": the controller of what was destroyed', () => {
  const t = table([], [host('When ~ enters, if you control an Ox, destroy target permanent an opponent controls. They create a Treasure token.', '1/1')], [elk()]);
  t.cast(0, 'Test Host', aimAt(['Test Elk'])); t.settle(aimAt(['Test Elk']));
  const coins = t.sc.state.zones.battlefield.filter((id) => t.sc.state.objects[id]?.tokenDef?.values.name === 'Treasure');
  expect([t.sc.find('Test Elk').zone, coins.map((id) => chars(t.sc.state, t.sc.lib, id).controller)]).toEqual(['graveyard', [1]]);
});

it('another counter when what entered is the stronger one', () => {
  const t = table([host("Whenever another creature you control enters, put a +1/+1 counter on ~. Then if that creature's power is greater than ~'s power, put another +1/+1 counter on ~.", '1/1')], [elk('Small Elk'), elk('Big Elk', 6, 6)]);
  t.cast(0, 'Small Elk'); t.settle();
  expect(countersOf(t, 'Test Host')).toBe(1);
  t.cast(0, 'Big Elk'); t.settle();
  expect(countersOf(t, 'Test Host')).toBe(3);
});

it('the defending player sacrifices, and you have what comes of it only if they did', () => {
  for (const [theirs, coins] of [[[elk()], 1], [[], 0]] as const) {
    const t = table([host('Whenever ~ attacks, defending player sacrifices a creature of their choice. If they do, you create a Treasure token.', '2/2')], [], [...theirs]);
    fight(t, [['Test Host', 1]], []); t.settle();
    expect([there(t, 'Treasure'), t.sc.state.zones.battlefield.some((id) => t.sc.state.objects[id]?.tokenDef?.values.name === 'Treasure' && chars(t.sc.state, t.sc.lib, id).controller === 1)]).toEqual([coins, false]);
  }
});

it('the chosen creature is sacrificed by who controls it', () => {
  const t = table([host('Whenever ~ deals combat damage to a player, choose target creature that player controls. The player sacrifices that creature.', '2/2')], [], [elk(), elk('Elk Two')]);
  fight(t, [['Test Host', 1]], [], aimAt(['Elk Two'])); t.settle(aimAt(['Elk Two']));
  expect(where(t, 'Test Elk', 'Elk Two')).toEqual(['battlefield', 'graveyard']);
});

it('life for each of the creatures that had a counter put on them', () => {
  const t = table([host('Whenever another creature you control enters, put a +1/+1 counter on each other creature you control. You gain 1 life for each of those creatures.', '1/1'), elk('Old Elk')], [elk()]);
  const before = life(t, 0);
  t.cast(0, 'Test Elk'); t.settle();
  expect([life(t, 0) - before, size(t, 'Test Elk'), size(t, 'Test Host')]).toEqual([2, [3, 3], [1, 1]]);
});
