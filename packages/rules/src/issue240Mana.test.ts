// Mana a creature adds to a land's, for a spell that takes only mana creatures made (CR 106.3, 106.6, 605.4a): the payment proposed counts on it.
import { expect, it } from 'vitest';
import { playTable, readCard, type PlayTable } from './testing/play.js';
import { basic, type CardSpec } from './testing/scenario.js';

const sprite = (text: string): CardSpec => readCard('Test Sprite', 'Creature — Elemental', '{1}', text, '1/1');
const more = 'Whenever you tap a land for mana, add an additional {G}.';
const beast = (cost: string): CardSpec => readCard('Test Beast', 'Creature — Beast', cost, 'Spend only mana produced by creatures to cast this spell.', '3/3');
const table = (cost: string, ...board: CardSpec[]): PlayTable => playTable({ pools: ['', ''], hands: [[beast(cost)], []], battlefield: [board, []] });
const tapped = (t: PlayTable): string[] => t.sc.state.zones.battlefield.filter((id) => t.sc.state.objects[id]!.status.tapped).flatMap((id) => t.names([id])).sort();

it.each([
  [more, '{G}', 1],
  [more, '{G}{G}', 2],
  [more, '{1}{G}', 2],
  ['Whenever you tap a land for mana, add one mana of any type that land produced.', '{G}{G}', 2],
])('"%s" pays for %s', (text, cost, taps) => {
  const t = table(cost, sprite(text), basic('Forest', 'Wood A'), basic('Forest', 'Wood B'));
  t.cast(0, 'Test Beast');
  expect([t.sc.find('Test Beast').zone, tapped(t).length]).toStrictEqual(['battlefield', taps]);
  // The land's own is left over: the spell does not take it.
  expect(t.sc.state.players[0]!.pool.every((u) => u.creature !== true)).toBe(true);
});
it('only so far as the creature makes enough', () => {
  const t = table('{G}{G}{G}', sprite(more), basic('Forest', 'Wood A'), basic('Forest', 'Wood B'));
  expect(() => t.cast(0, 'Test Beast')).toThrow();
});
it('what an artifact adds is no such mana', () => {
  const t = table('{G}', readCard('Test Orb', 'Artifact', '{1}', more), basic('Forest', 'Wood A'));
  expect(() => t.cast(0, 'Test Beast')).toThrow();
});
