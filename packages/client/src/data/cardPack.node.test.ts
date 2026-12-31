import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseCardDatabase } from '@proxytable/shared';
import { describe, expect, it } from 'vitest';
import { cardSharer } from './cardIndex.js';
import { unpackCards } from './cardPack.js';
import { cardWords } from './cardWords.js';
import { parseCardDatabaseChunked } from './chunkedParse.js';

const FIXTURES = fileURLToPath(new URL('../../../shared/fixtures/', import.meta.url));
const READ = `${FIXTURES}card-lists/read/`;
const packs = readdirSync(READ).filter((name) => name.endsWith('.bin'));

/** The .xml a pack was made of: beside it, or one of the ordinary fixtures. */
function xmlOf(pack: string): string {
  const name = pack.replace(/\.bin$/, '.xml');
  const at = readdirSync(READ).includes(name) ? READ : FIXTURES;
  // As the page reads a file: the byte order mark at its start is dropped.
  return new TextDecoder().decode(readFileSync(at + name));
}

function bytesOf(pack: string): ArrayBuffer {
  const bytes = readFileSync(READ + pack);
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

/**
 * Each .bin was written by the shell's parser out of the .xml of the same name, and `cargo test` holds
 * the shell to those very bytes. Here they are held against `parseCardDatabase`. When this fails after a
 * change to that parser, change packages/desktop/src-tauri/src/cards/parse.rs alike, or players of the app
 * go on with the old reading.
 */
describe('what the shell reads out of a card file is what parseCardDatabase reads', () => {
  it('for every kind of oddity in the shared files, and the ordinary fixtures', () => {
    expect(packs.length).toBeGreaterThan(10);
    expect(packs).toEqual(expect.arrayContaining(['mini-set.bin', 'quirky-names.bin', 'rules-text.bin']));
  });

  it.each(packs)('%s', (pack) => {
    const xml = xmlOf(pack);
    for (const isCustom of [false, true]) {
      const share = cardSharer();
      const expected = parseCardDatabase(xml).map((card) => share(card, isCustom));
      const read = unpackCards(bytesOf(pack), isCustom, cardWords());
      expect(read).toStrictEqual(expected);
      // A re-scan compares cards as JSON, so the order of the fields counts too.
      expect(JSON.stringify(read)).toBe(JSON.stringify(expected));
    }
    for (const chunkSize of [1, 2000]) expect(parseCardDatabaseChunked(xml, { chunkSize })).toEqual(parseCardDatabase(xml));
  });
});

describe('unpackCards', () => {
  it('shares what cards have in common, also between files', () => {
    const words = cardWords();
    const [a] = unpackCards(bytesOf('mini-set.bin'), true, words);
    const [b] = unpackCards(bytesOf('mini-set.bin'), true, words);
    expect(b!.colors).toBe(a!.colors);
    expect(Object.isFrozen(a!.colors)).toBe(true);
  });

  it('refuses bytes that are cut off, of another layout, or no pack at all', () => {
    const whole = new Uint8Array(bytesOf('links-and-printings.bin'));
    const read = (bytes: Uint8Array) => () => unpackCards(bytes.slice().buffer as ArrayBuffer, false, cardWords());
    expect(read(whole)).not.toThrow();
    for (let length = 0; length < whole.length; length++) expect(read(whole.subarray(0, length)), String(length)).toThrow();
    expect(read(new Uint8Array([...whole, 0]))).toThrow();
    expect(read(new TextEncoder().encode('<cockatrice_carddatabase version="4"/>'))).toThrow();
    const other = whole.slice();
    other[4] = 99;
    expect(read(other)).toThrow();
  });
});
