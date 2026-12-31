import { parseCardDatabase } from '@proxytable/shared';
import { describe, expect, it } from 'vitest';
import { cardsXml } from '../testing/fakeFs.js';
import { parseCardDatabaseChunked } from './chunkedParse.js';

const CARDS = Array.from({ length: 7 }, (_, i) => ({
  name: `Card ${i}${i % 3 === 0 ? '  ' : ''}`,
  text: i % 2 === 0 ? 'Draw a card & gain <1> life.' : '',
  sets: [['SET', String(i)] as [string, string], ['ALT', String(i + 100)] as [string, string]],
}));
const XML = cardsXml(CARDS);

describe('parseCardDatabaseChunked', () => {
  it('gives the same cards as parsing the whole file, whatever the chunk size', () => {
    const whole = parseCardDatabase(XML);
    expect(whole).toHaveLength(7);
    for (const chunkSize of [1, 2, 3, 7, 100]) {
      expect(parseCardDatabaseChunked(XML, { chunkSize })).toEqual(whole);
    }
  });

  it('reports progress up to 1', () => {
    const seen: number[] = [];
    parseCardDatabaseChunked(XML, { chunkSize: 2, onProgress: (fraction) => seen.push(fraction) });
    expect(seen.length).toBeGreaterThan(2);
    expect(seen).toEqual([...seen].sort((a, b) => a - b));
    expect(seen.at(-1)).toBe(1);
    expect(seen.every((fraction) => fraction > 0 && fraction <= 1)).toBe(true);
  });

  it('is not thrown by a commented-out card, like the template in tokens.xml', () => {
    const withComment = XML.replace(
      '<cards>',
      '<cards>\n<!--\n<card><name>Template</name><set picURL=""></set></card>\n-->',
    );
    const whole = parseCardDatabase(withComment);
    expect(whole).toHaveLength(7);
    expect(parseCardDatabaseChunked(withComment, { chunkSize: 1 })).toEqual(whole);
  });

  it('stays fast on a large file with no comments (60 MB cards.xml has 36,000 cards)', () => {
    const big = cardsXml(Array.from({ length: 30_000 }, (_, i) => ({ name: `Card ${i}`, text: 'x'.repeat(100) })));
    const began = performance.now();
    expect(parseCardDatabaseChunked(big)).toHaveLength(30_000);
    // Well under a second alone; the bound only catches the parser going quadratic again.
    expect(performance.now() - began).toBeLessThan(20_000);
  }, 60_000);

  it('copes with a file that has no cards, or is not a card database', () => {
    expect(parseCardDatabaseChunked('<cockatrice_carddatabase version="4"><cards/></cockatrice_carddatabase>')).toEqual([]);
    expect(parseCardDatabaseChunked('')).toEqual([]);
    expect(parseCardDatabaseChunked('<html></html>')).toEqual([]);
  });

  it('is not misled by a commented-out card after the end of the list', () => {
    const xml = '<cockatrice_carddatabase><cards><card><name>Whole</name><set num="1">ABC</set></card></cards><!-- <card></card> --></cockatrice_carddatabase>';
    expect(parseCardDatabaseChunked(xml)).toEqual(parseCardDatabase(xml));
    expect(parseCardDatabaseChunked(xml)[0]?.printings).toHaveLength(1);
  });
});
