import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseCod, type DeckEntry, type DeckList } from './deck.js';
import { canonicalDeck, codFileName, writeCod } from './deckWrite.js';

const fixture = (name: string): string => readFileSync(new URL('../fixtures/' + name, import.meta.url), 'utf8');
const entry = (name: string, extra: Partial<DeckEntry> = {}): DeckEntry => ({ name, set: '', num: '', count: 1, zone: 'main', ...extra });

describe('writeCod', () => {
  it('writes a file the way Cockatrice lays one out, byte for byte', () => {
    const text = fixture('editor-deck.cod');
    expect(writeCod(parseCod(text))).toBe(text);
  });

  it('keeps a commander in a group of its own a commander, and a sideboard group a sideboard group', () => {
    const nested = parseCod('<cockatrice_deck version="1"><zone name="main"><zone name="Command Zone"><zone name="Partners"><card number="1" name="Boss"/></zone></zone></zone></cockatrice_deck>');
    expect(parseCod(writeCod(nested)).entries.map((e) => [e.name, e.zone])).toEqual([['Boss', 'commander']]);
    const side: DeckList = { name: 'T', format: '', entries: [entry('Spare', { zone: 'side', customZone: 'Commanders' })] };
    expect(parseCod(writeCod(side)).entries.map((e) => [e.name, e.zone])).toEqual([['Spare', 'side']]);
    expect(parseCod(writeCod(side))).toEqual(canonicalDeck(side));
  });

  it('reads back what it wrote: name, format, banner card, comments, tags, zones, set, number and uuid', () => {
    const deck = parseCod(fixture('editor-deck.cod'));
    expect(deck.comments).toBe('Invented deck for the writer tests.\nSecond line with a "quote" and <angle> brackets.');
    expect(deck.tags).toEqual(['Tokens', 'Budget']);
    expect(deck.entries.map((e) => [e.zone, e.name, e.count, e.set, e.num])).toEqual([
      ['main', 'Dawn Recruit', 1, 'DMO', '12'],
      ['main', 'Beacon Keeper_ Last Light  ', 1, 'DMO', '7'],
      ['main', 'Plains', 30, '', ''],
      ['commander', 'Captain Ilsa Vane', 1, 'DMO', '1'],
      ['side', 'Amber Idol', 2, 'DMO', '40'],
      ['tokens', 'Spirit', 1, '', ''],
      ['maybe', 'Twin Paths // Broken Vow', 1, '', ''],
    ]);
    expect(deck.entries[1]?.uuid).toBe('00000000-0000-4000-8000-00000000000a');
    expect(deck.entries[3]?.customZone).toBe('Commander');
    expect(parseCod(writeCod(deck))).toEqual(deck);
  });

  it('round-trips the older sample deck, whose Commander zone is not nested', () => {
    const deck = parseCod(fixture('sample.cod'));
    const back = parseCod(writeCod(deck));
    expect(back).toEqual(canonicalDeck(deck));
    expect(back.entries.filter((e) => e.zone === 'commander').map((e) => e.name)).toEqual(['General Tullius']);
    expect(back.entries.map((e) => e.name).sort()).toEqual(deck.entries.map((e) => e.name).sort());
  });

  it('round-trips any deck to its canonical order', () => {
    const deck: DeckList = {
      name: '  Odd <names> & "marks"  ',
      format: 'commander',
      bannerCard: 'Tilde ~ & Co  ',
      comments: 'one\r\ntwo\n\n  three  ',
      tags: ['a & b', ' ', 'c'],
      entries: [
        entry('Side First', { zone: 'side', count: 3 }),
        entry('Sol Ring  ', { set: 'DMO', num: '0012' }),
        entry('Quote "Card" <x> & y\'s', { set: 'A&B', num: '1a' }),
        entry('Boss', { zone: 'commander' }),
        entry('Partner', { zone: 'commander', set: 'DMO', num: '2' }),
        entry('Maybe', { zone: 'maybe' }),
        entry('In A Pile', { customZone: 'Ramp package' }),
        entry('Side Pile', { zone: 'side', customZone: 'Hate' }),
        entry('Soldier', { zone: 'tokens', count: 4 }),
        entry('Zero', { count: 0 }),
        entry('   '),
      ],
    };
    const back = parseCod(writeCod(deck));
    expect(back).toEqual(canonicalDeck(deck));
    expect(back.name).toBe('Odd <names> & "marks"');
    expect(back.bannerCard).toBe('Tilde ~ & Co  ');
    expect(back.comments).toBe('one\ntwo\n\n  three');
    expect(back.tags).toEqual(['a & b', 'c']);
    expect(back.entries.map((e) => e.zone + ':' + e.name + (e.customZone ? '@' + e.customZone : ''))).toEqual([
      'main:Sol Ring  ',
      'main:Quote "Card" <x> & y\'s',
      'commander:Boss@Commander',
      'commander:Partner@Commander',
      'main:In A Pile@Ramp package',
      'side:Side First',
      'side:Side Pile@Hate',
      'tokens:Soldier',
      'maybe:Maybe',
    ]);
    // Writing what was read changes nothing more.
    expect(writeCod(back)).toBe(writeCod(deck));
  });

  it('writes an empty deck with its header and no zones', () => {
    const text = writeCod({ name: '', format: '', entries: [] });
    expect(text).toContain('<deckname></deckname>');
    expect(text).toContain('<bannerCard providerId=""></bannerCard>');
    expect(text).toContain('<tags/>');
    expect(text).not.toContain('<zone');
    expect(parseCod(text)).toEqual({ name: '', format: '', entries: [] });
  });

  it('nests the commanders in a Commander zone inside the main deck, where Cockatrice counts them as main-deck cards', () => {
    const text = writeCod({ name: 'N', format: '', entries: [entry('Boss', { zone: 'commander' }), entry('Plains', { count: 99 })] });
    const main = text.slice(text.indexOf('<zone name="main">'), text.lastIndexOf('</zone>'));
    expect(main).toContain('<card number="99" name="Plains"/>');
    expect(main).toContain('<zone name="Commander">');
    expect(main.indexOf('Plains')).toBeLessThan(main.indexOf('Commander'));
  });
});

describe('codFileName', () => {
  it('drops what a file name cannot hold and never comes out empty', () => {
    expect(codFileName('Harbor: Hearth / v2?')).toBe('Harbor Hearth v2.cod');
    expect(codFileName('  ...  ')).toBe('deck.cod');
    expect(codFileName('List', 'txt')).toBe('List.txt');
  });
});
