import { expect, it } from 'vitest';
import { groupOf, noGroups, putInGroup } from './groups.js';

it('puts cards in a new group, moving them out of another', () => {
  const before = putInGroup(noGroups(), ['Frog'], 'Animals');
  const after = putInGroup(before, ['Frog', 'Newt'], 'Tokens');
  expect(after.names).toEqual(['Animals', 'Tokens']);
  expect([groupOf(after, 'Frog'), groupOf(after, 'Newt')]).toEqual(['Tokens', 'Tokens']);
});

it('uses a group of that name whatever its capitals', () => {
  const after = putInGroup(putInGroup(noGroups(), ['A'], 'Lands'), ['B'], ' lands ');
  expect(after.names).toEqual(['Lands']);
  expect(groupOf(after, 'B')).toBe('Lands');
});
