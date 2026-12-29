import { describe, expect, it } from 'vitest';
import { applyChange } from './change.js';
import { clashes, summarize } from './clashes.js';
import { freshDoc } from './doc.js';
import { groupOf, addGroup, moveCards, noGroups } from './groups.js';
import { cardBlocks } from './setFile.js';
import { spaceCount, withSpaces } from './spaces.js';
import { card, setFile } from './testKit.js';

const token = (name: string): string => card(name).replace('<tablerow>', '<token>1</token><tablerow>');

describe('spaces that tell tokens of one name apart', () => {
  it('are counted and set at the end of the name', () => {
    expect(spaceCount('Ox  ')).toBe(2);
    expect(withSpaces('Ox  ', 0)).toBe('Ox');
    expect(withSpaces('Big Ox', 3)).toBe('Big Ox   ');
    expect(withSpaces('Ox', -1)).toBe('Ox');
    expect(withSpaces('Ox', 999)).toBe(`Ox${' '.repeat(30)}`);
  });

  it('are written into the set file', () => {
    const next = applyChange(freshDoc('T.xml', setFile(token('Ox'))), 0, 'name', withSpaces('Ox', 2), 'Test').doc;
    expect(cardBlocks(next.xml)[0]!.name).toBe('Ox  ');
  });

  it('make tokens different names, but not other cards', () => {
    const warned = (...cards: string[]): boolean[] => clashes(summarize(setFile(...cards)), [], 'T').map((c) => c.name.length > 0);
    expect(warned(token('Ox'), token('Ox '))).toEqual([false, false]);
    expect(warned(token('Ox '), token('Ox '))).toEqual([true, true]);
    expect(warned(card('Ox'), card('Ox '))).toEqual([true, true]);
  });

  it('keep each token in a group of its own', () => {
    const groups = moveCards(addGroup(noGroups(), 'Pond'), ['Ox '], 'Pond');
    expect([groupOf(groups, 'Ox'), groupOf(groups, 'Ox ')]).toEqual(['', 'Pond']);
  });
});

describe('a count already past the limit', () => {
  it('is kept, and cannot be raised', () => {
    const long = `Ox${' '.repeat(31)}`;
    expect(withSpaces('Big Ox', 31, spaceCount(long))).toBe(`Big Ox${' '.repeat(31)}`);
    expect(withSpaces(long, 40)).toBe(long);
  });
});

describe('other white space at the end of a name', () => {
  it('is part of the name', () => {
    expect(spaceCount('Ox\u00a0 ')).toBe(1);
    expect(withSpaces('Ox\u00a0', 2)).toBe('Ox\u00a0  ');
    expect(withSpaces('Ox\t ', 0)).toBe('Ox\t');
  });
});
