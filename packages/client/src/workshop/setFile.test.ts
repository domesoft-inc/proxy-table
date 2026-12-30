import { describe, expect, it } from 'vitest';
import { cardBlocks, checkBlock, insertBlock, removeBlock, replaceBlock, setCode } from './setFile.js';
import { remembered } from './remembered.js';
import { card, setFile } from './testKit.js';

const FILE = setFile(card('Alpha Ox'), card('Beta Imp'), card('Alpha Ox', { text: 'Flying' }));

it('what was worked out is remembered up to a number of cards, then worked out again', () => {
  const worked: string[] = [];
  const nameOf = remembered<string | null>(3);
  const ask = (key: string): string | null => nameOf(key, () => (worked.push(key), key === 'none' ? null : `<${key}>`));
  expect(['a', 'none', 'c', 'a', 'none'].map(ask)).toEqual(['<a>', null, '<c>', '<a>', null]);
  expect(worked).toEqual(['a', 'none', 'c']);
  // A fourth empties it: nothing is held for ever, and what comes back is still right.
  expect(['d', 'a', 'd'].map(ask)).toEqual(['<d>', '<a>', '<d>']);
  expect(worked).toEqual(['a', 'none', 'c', 'd', 'a']);
});

describe('set file blocks', () => {
  it('lists cards in file order, not those in comments', () => {
    expect(cardBlocks(FILE).map((b) => b.name)).toEqual(['Alpha Ox', 'Beta Imp', 'Alpha Ox']);
    expect(setCode(FILE)).toBe('Test');
  });

  it('replacing a block leaves every other byte', () => {
    const b = cardBlocks(FILE)[1]!;
    expect(replaceBlock(FILE, 1, b.xml)).toBe(FILE);
    const changed = replaceBlock(FILE, 1, card('Gamma Elk'));
    expect(changed.slice(0, b.start)).toBe(FILE.slice(0, b.start));
    expect(changed.slice(b.start + card('Gamma Elk').length)).toBe(FILE.slice(b.end));
  });

  it('remove then insert gives the file back', () => {
    cardBlocks(FILE).forEach((b, i) => expect(insertBlock(removeBlock(FILE, i), i, b.xml)).toBe(FILE));
  });

  it("appends before </cards> with the file's indent and line end", () => {
    const more = insertBlock(FILE, 3, card('Delta Yak'));
    expect(more).not.toMatch(/(?<!\r)\n/);
    expect(cardBlocks(more).map((b) => b.name)).toEqual(['Alpha Ox', 'Beta Imp', 'Alpha Ox', 'Delta Yak']);
    expect(more).toContain('\r\n    <card>\r\n      <name>Delta Yak</name>');
  });

  it('checks a block typed by hand', () => {
    expect(checkBlock(card('Fine'))).toBeNull();
    for (const bad of [
      '<card><name>A</name>',
      `${card('A')}${card('B')}`,
      `hello ${card('A')}`,
      card(''),
      card('A', { text: 'salt & pepper' }),
    ]) expect(checkBlock(bad), bad).toEqual(expect.any(String));
  });
});
