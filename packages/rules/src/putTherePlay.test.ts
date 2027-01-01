// Graveyard cards "that were put there this turn", from anywhere or milled (CR 400.7, 701.17), and what a returned card is from then on:
// "each of them is a 1/1 Spirit with flying in addition to its other types", "It's a Skeleton ... and has no abilities" (CR 205.1b, 613.1).
import { expect, it } from 'vitest';
import { advance } from './testing/advance.js';
import { aimAt, playTable, readCard, readings, written } from './testing/play.js';
import { creature } from './testing/scenario.js';
import { chars } from './characteristics.js';

const elk = creature('Test Elk', '{1}{G}', 3, 3, { subtypes: ['Elk'], colors: ['G'] });
const wolf = creature('Test Wolf', '{1}{G}', 2, 2, { subtypes: ['Wolf'], colors: ['G'] });
const old = creature('Test Old', '{1}', 1, 1);
const spell = (text: string) => readCard('Test Return', 'Sorcery', '{B}', text);
const field = (t: ReturnType<typeof playTable>, seat = 0) => t.names(t.sc.state.zones.battlefield.filter((id) => chars(t.sc.state, t.sc.lib, id).controller === seat)).sort();

it('milled this turn: only such a card may be the target', () => {
  const t = playTable({ pools: ['UB', ''], hands: [[readCard('Test Grind', 'Sorcery', '{U}', 'Target player mills two cards.'), spell('Put target creature card in a graveyard that was milled this turn onto the battlefield tapped under your control.')], []], graveyards: [[], [old]], libraries: [[], [elk, wolf]] });
  t.cast(0, 'Test Grind', aimAt([1]));
  t.cast(0, 'Test Return');
  expect(field(t)).toHaveLength(1);
  expect(field(t)).not.toContain('Test Old');
});
it('from anywhere this turn: discarded or milled, not what was there before', () => {
  const t = playTable({ pools: ['UB', ''], hands: [[readCard('Test Drop', 'Sorcery', '{U}', 'Each opponent discards their hand, then mills a card.'), spell('Put onto the battlefield under your control all creature cards in all graveyards that were put there from anywhere this turn.')], [elk]], graveyards: [[], [old]], libraries: [[], [wolf]] });
  t.cast(0, 'Test Drop');
  t.cast(0, 'Test Return');
  expect(field(t)).toEqual(['Test Elk', 'Test Wolf']);
});
it('not any more in the next turn', () => {
  const t = playTable({ pools: ['U', ''], battlefield: [[readCard('Test Cage', 'Artifact', '{1}', '{0}: Return to your hand all creature cards in your graveyard that were put there from anywhere this turn.')], []], hands: [[readCard('Test Grind', 'Sorcery', '{U}', 'Mill a card.')], []], libraries: [[old, old, elk, elk], [old, old, old]] });
  t.cast(0, 'Test Grind');
  const now = t.sc.state.turn.number;
  advance(t, (s) => s.turn.active === 0 && s.turn.number > now && s.turn.step === 'main1');
  const before = t.hand(0).length;
  t.activate(0, 'Test Cage', 0);
  expect(t.hand(0)).toHaveLength(before);
});
it('each of several that were returned becomes it', () => {
  const t = playTable({ pools: ['B', ''], hands: [[spell('Return all creature cards from your graveyard to the battlefield. Each of them is a 1/1 Spirit with flying in addition to its other types.')], []], graveyards: [[elk, wolf], []] });
  t.cast(0, 'Test Return');
  const all = t.sc.state.zones.battlefield.map((id) => chars(t.sc.state, t.sc.lib, id));
  expect(all.map((d) => [d.name, d.power, d.toughness, d.subtypes.includes('Spirit'), d.abilities.length]).sort()).toEqual([['Test Elk', 1, 1, true, 1], ['Test Wolf', 1, 1, true, 1]]);
  expect(all.find((d) => d.name === 'Test Elk')?.subtypes).toContain('Elk');
});
it('has no abilities from the moment it is there: what it does as it enters does not happen', () => {
  const herald = readCard('Test Herald', 'Creature — Human', '{1}', 'Flying\nWhen ~ enters, you gain 5 life.', '2/2');
  const t = playTable({ pools: ['B', ''], hands: [[spell("Return target creature card from your graveyard to the battlefield. It's a Skeleton in addition to its other types and has no abilities.")], []], graveyards: [[herald], []] });
  t.cast(0, 'Test Return');
  const d = chars(t.sc.state, t.sc.lib, t.sc.state.zones.battlefield[0]!);
  expect([d.name, d.subtypes, d.abilities.length, t.life(0)]).toEqual(['Test Herald', ['Human', 'Skeleton'], 0, 40]);
});
it('black, and one type more: the colour it had is gone', () => {
  const t = playTable({ pools: ['B', ''], hands: [[spell('Put target creature card from a graveyard onto the battlefield under your control. That creature is black and is a Nightmare in addition to its other creature types.')], []], graveyards: [[], [elk]] });
  t.cast(0, 'Test Return');
  const d = chars(t.sc.state, t.sc.lib, t.sc.state.zones.battlefield[0]!);
  expect([d.controller, d.colors, d.subtypes]).toEqual([0, ['B'], ['Elk', 'Nightmare']]);
});
it.each(['Return target creature card from your graveyard to the battlefield. It\'s a green Mutant with base power and toughness 3/3.', 'Return target creature card in your graveyard that was put there last turn to your hand.', 'Return target creature card from your graveyard to the battlefield. It\'s black and is an artifact in addition to its other types.'])('not: %s', (text) => {
  expect(readings(written('Test Odd', 'Sorcery', '{1}', text))).not.toEqual(['understood']);
});
