import { describe, expect, it } from 'vitest';
import { cardBlocks, checkBlock, insertBlock, misread, removeBlock, replaceBlock, setCode } from './setFile.js';
import { linkFaces } from './faces.js';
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

  it('lists a card whose opening tag says more, and nothing that only looks like one', () => {
    const odd = card('Alpha Ox').replace('<card>', "<card id=\"1\" note='a > b'>");
    const file = setFile(odd, card('Beta Imp').replace('<card>', '<card >'), '<card/>', '<card id="2" />', '<cardinal>x</cardinal>', card('Gamma Elk'));
    expect(cardBlocks(file).map((b) => b.name)).toEqual(['Alpha Ox', 'Beta Imp', 'Gamma Elk']);
    expect(cardBlocks(file)[0]!.xml).toBe(odd);
    expect(checkBlock(odd)).toBeNull();
    expect(misread(file)).toBeNull();
  });

  it('takes a tag written in CDATA or a comment for text', () => {
    const texts = ['<![CDATA[Write <card> as an example.]]>', '<![CDATA[It ends with </card>.]]>', '<![CDATA[<card id="1"><name>X</name></card>]]>', '<![CDATA[</card><card>]]>', '<!-- <card> -->x', '<!-- </card><![CDATA[ -->x', '<![CDATA[<!-- ]]> <![CDATA[<card> --> ]]>'];
    for (const text of texts) {
      const odd = card('Alpha Ox', { text });
      const file = setFile(odd, card('Beta Imp').replace('<card>', '<card id="1">'), card('Gamma Elk'));
      expect(cardBlocks(file).map((b) => b.name), text).toEqual(['Alpha Ox', 'Beta Imp', 'Gamma Elk']);
      expect(cardBlocks(file)[0]!.xml).toBe(odd);
      expect(misread(file), text).toBeNull();
      expect(checkBlock(odd), text).toBeNull();
      // Editing it writes round that text, not into it.
      const linked = cardBlocks(linkFaces(file, 0, 1, 'Test'))[0]!.xml;
      expect(linked).toContain(text);
      expect(linked).toContain('<related attach="transform">Beta Imp</related>');
    }
    // Text does not close a card either.
    const open = card('Alpha Ox', { text: '<![CDATA[</card>]]>' }).replace(/\s*<\/card>$/, '');
    expect(cardBlocks(setFile(open, card('Beta Imp'))).map((b) => b.name)).toEqual(['Beta Imp']);
  });

  it('keeps a card that is not closed apart from the next one, and says so', () => {
    const open = card('Alpha Ox').replace(/\s*<\/card>$/, '');
    for (const [file, listed] of [
      [setFile(open, card('Beta Imp'), card('Gamma Elk')), ['Beta Imp', 'Gamma Elk']],
      // The game reads two cards here as well, but not the same two.
      [setFile(card('Beta Imp'), open, card('Gamma Elk')), ['Beta Imp', 'Gamma Elk']],
      [setFile(card('Beta Imp'), open), ['Beta Imp']],
    ] as const) {
      expect(cardBlocks(file).map((b) => b.name)).toEqual(listed);
      expect(misread(file)).toContain('line');
      const at = listed.length - 1;
      expect(replaceBlock(file, at, card('Delta Yak'))).toBe(file.replace(card(listed[at]!), card('Delta Yak')));
    }
  });

  it('says nothing of a file the game reads the same way', () => {
    for (const file of [FILE, setFile(), setFile(card('A', { text: 'salt & pepper' })), setFile(card(''), card('Alpha Ox '))]) expect(misread(file)).toBeNull();
  });

  it('checks a block typed by hand', () => {
    expect(checkBlock(card('Fine'))).toBeNull();
    for (const bad of [
      '<card><name>A</name>',
      `${card('A')}${card('B')}`,
      `hello ${card('A')}`,
      '<card/>',
      '<cards><name>A</name></card>',
      card('A').replace('<name>', '<card id="2"><name>'),
      card(''),
      card('A', { text: 'salt & pepper' }),
    ]) expect(checkBlock(bad), bad).toEqual(expect.any(String));
  });
});
