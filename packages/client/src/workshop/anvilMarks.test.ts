import { expect, it } from 'vitest';
import { addGroup, isAnvil, markAnvil, noGroups, removeGroup, renameGroup } from './groups.js';

it('remembers which cards came from Card Anvil, whatever their capitals', () => {
  const marked = markAnvil(noGroups(), ['Marsh Toad']);
  expect(isAnvil(marked, 'marsh toad')).toBe(true);
  expect(isAnvil(marked, 'Ace of Hearts')).toBe(false);
  expect(markAnvil(marked, ['Marsh Toad'])).toBe(marked);
});

it('keeps that through changes to the groups', () => {
  const marked = markAnvil(addGroup(noGroups(), 'Frogs'), ['Marsh Toad']);
  expect(isAnvil(renameGroup(marked, 'Frogs', 'Toads'), 'Marsh Toad')).toBe(true);
  expect(isAnvil(removeGroup(marked, 'Frogs'), 'Marsh Toad')).toBe(true);
});
