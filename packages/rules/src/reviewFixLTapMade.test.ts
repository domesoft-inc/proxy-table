// Many copies of one effect on what lands produce are worked through by how many are left, not by which (CR 616.1): with forty, which ones
// would be more ways than could ever be gone through. Each still counts (CR 614.5).
import { expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { tappedFor } from './tapMade.js';
import { playTable, readCard } from './testing/play.js';
import { basic } from './testing/scenario.js';

const TWICE = 'If you tap a permanent for mana, it produces twice as much of that mana instead.';
const BLACK = 'If a land is tapped for mana, it produces {B} instead of any other type.';
const GREY = 'If a land is tapped for two or more mana, it produces {C} instead of any other type and amount.';
const ways = (...of: [string, number][]): string[] => {
  const t = playTable({ battlefield: [[basic('Forest'), ...of.flatMap(([text, n], k) => Array.from({ length: n }, (_x, i) => readCard('Test Sun ' + k + '-' + i, 'Enchantment', '{2}', text)))], []] });
  return tappedFor(t.sc.state, t.sc.lib, chars(t.sc.state, t.sc.lib, t.sc.id('Forest')), ['G']).map((w) => w.made.join('')).sort();
};
it('forty of one kind, and of two kinds', () => {
  expect(ways([BLACK, 40])).toStrictEqual(['B']);
  expect(ways([BLACK, 20], [GREY, 20])).toStrictEqual(['B']);
});
it('each of several that multiply counts, also beside another kind', () => {
  expect(ways([TWICE, 3])).toStrictEqual(['GGGGGGGG']);
  // The one that makes it {C} comes between the two that double it: last of all it would leave less.
  expect(ways([TWICE, 2], [GREY, 1])).toStrictEqual(['CC']);
});
