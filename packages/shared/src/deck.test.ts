import { describe, expect, it } from 'vitest';
import { parseCardDatabase } from './cockatriceXml.js';
import { buildNameIndex, parseCod, resolveDeck } from './deck.js';
import type { DeckEntry, DeckList } from './deck.js';
import { COCKATRICE_DIR, card, fixture, realData } from './testkit.js';

const c = (name: string, extra: Parameters<typeof card>[0] = {}) => card({ name, ...extra });
const entry = (name: string, extra: Partial<DeckEntry> = {}): DeckEntry => ({ name, set: '', num: '', count: 1, zone: 'main', ...extra });
const deckOf = (entries: DeckEntry[]): DeckList => ({ name: 'T', format: 'commander', entries });

/** A deck document around the given zone/card markup. */
const wrapDeck = (body: string): string =>
  `<?xml version="1.0" encoding="UTF-8"?><cockatrice_deck version="1"><deckname>T</deckname>${body}</cockatrice_deck>`;
/** The [name, zone, count] of every entry parsed from the body. */
const parsed = (body: string) => parseCod(wrapDeck(body)).entries.map((e) => [e.name, e.zone, e.count]);

describe('parseCod', () => {
  const sample = parseCod(fixture('sample.cod'));

  it('reads the sample deck: header, then every entry of every zone in document order', () => {
    expect([sample.name, sample.format, sample.bannerCard]).toEqual(['Sample Commander', 'commander', 'General Tullius']);
    // Names keep trailing spaces and underscores; a missing set or number is ''; uuid is ignored.
    expect(sample.entries.map((e) => [e.name, e.zone, e.set, e.num, e.count])).toEqual([
      ['Ahzidal 1', 'main', 'Loom', '3', 1],
      ['120 Conch Street', 'main', 'Loom', '1', 3],
      ['Buzzer Beater_ Final Possession', 'main', 'Thicket', '51', 1],
      ['Sol Ring  ', 'main', 'Thicket', '232', 1],
      ['Plains', 'main', '', '', 4],
      ['Abraham Lincoln', 'main', 'Loom', '4', 1],
      ['General Tullius', 'commander', 'Loom', '100', 1],
      ['Soldier', 'tokens', 'Loom', '8', 2],
      ['Oracle Arena 2', 'side', 'Thicket', '187', 1],
    ]);
  });

  it('returns an empty deck for an empty or non-deck document, and no bannerCard key when absent', () => {
    const empty = { name: '', format: '', entries: [] };
    expect(parseCod('')).toEqual(empty);
    expect(parseCod('<cockatrice_carddatabase version="4"><cards/></cockatrice_carddatabase>')).toEqual(empty);
    expect(parseCod(wrapDeck('')).entries).toEqual([]);
    const plain = parseCod(wrapDeck('<zone name="main"><card number="1" name="A"/></zone>'));
    expect('bannerCard' in plain).toBe(false);
    expect(plain.format).toBe('');
  });

  it('matches zone names case-insensitively, reads the maybeboard, and falls back to main for unknown ones', () => {
    const zones = ['MAIN', 'commander', 'Tokens', 'SIDE', 'Maybeboard', 'Elsewhere'];
    const body = zones.map((z, i) => `<zone name="${z}"><card number="1" name="${'ABCDEF'[i]}"/></zone>`).join('');
    expect(parsed(body)).toEqual([['A', 'main', 1], ['B', 'commander', 1], ['C', 'tokens', 1], ['D', 'side', 1], ['E', 'maybe', 1], ['F', 'main', 1]]);
  });

  it('takes a group called "Command Zone" or "Commanders" for the commander\'s', () => {
    const body = '<zone name="main"><zone name="Command Zone"><card number="1" name="Boss"/></zone><zone name="Commanders"><card number="1" name="Partner"/></zone></zone>';
    expect(parsed(body)).toEqual([['Boss', 'commander', 1], ['Partner', 'commander', 1]]);
  });

  it('reads a zone nested inside another zone, as in a real Commander deck file', () => {
    const body = '<zone name="main"><card number="1" name="A"/><zone name="Commander"><card number="1" name="Boss"/></zone><card number="2" name="C"/></zone>';
    expect(parsed(body)).toEqual([['A', 'main', 1], ['Boss', 'commander', 1], ['C', 'main', 2]]);
  });

  it('reads cards outside any zone as main, and a lone card without arrays in the XML', () => {
    expect(parseCod(wrapDeck('<card number="2" name="Loose"/>')).entries).toEqual([entry('Loose', { count: 2 })]);
    const solo = '<zone name="side"><card number="1" name="Solo" setShortName="X" collectorNumber="9"/></zone>';
    expect(parseCod(wrapDeck(solo)).entries).toEqual([{ name: 'Solo', set: 'X', num: '9', count: 1, zone: 'side' }]);
  });

  it('keeps numeric-looking names and collector numbers as strings', () => {
    const [first] = parseCod(wrapDeck('<zone name="main"><card number="1" name="1996" setShortName="Loom" collectorNumber="0001"/></zone>')).entries;
    expect([first?.name, first?.num]).toEqual(['1996', '0001']);
  });

  it('defaults a missing or unreadable count to 1, drops counts below 1, and skips nameless cards', () => {
    const body = `<zone name="main"><card name="NoCount"/><card number="" name="EmptyCount"/><card number="lots" name="WordCount"/>
      <card number="0" name="Zero"/><card number="-2" name="Negative"/><card number="12" name="Twelve"/>
      <card number="1"/><card number="1" name=""/></zone>`;
    expect(parsed(body)).toEqual([['NoCount', 'main', 1], ['EmptyCount', 'main', 1], ['WordCount', 'main', 1], ['Twelve', 'main', 12]]);
  });

  it('decodes XML entities, trims the deck name and format, and ignores commented-out cards', () => {
    const deck = parseCod(`<cockatrice_deck version="1"><deckname>  Fish &amp; Chips </deckname><format> commander </format>
      <zone name="main"><!-- <card number="1" name="Gone"/> --><card number="1" name="Say &quot;Hi&quot; &amp; Bye"/></zone></cockatrice_deck>`);
    expect([deck.name, deck.format]).toEqual(['Fish & Chips', 'commander']);
    expect(deck.entries.map((e) => e.name)).toEqual(['Say "Hi" & Bye']);
  });
});

describe('resolveDeck', () => {
  it('resolves what the index holds, lists the rest once however many copies, and repeats cards by count in entry order', () => {
    const [a, b, d] = [c('A'), c('B'), c('D')];
    const ghost = entry('Ghost', { count: 4 });
    const result = resolveDeck(
      deckOf([entry('B', { count: 2 }), ghost, entry('A', { zone: 'tokens' }), entry('D', { zone: 'commander', count: 3 })]),
      buildNameIndex([a, b, d]),
    );
    expect(result.resolved).toEqual([b, b, a, d, d, d]);
    expect(result.missing).toEqual([ghost]);
    expect(resolveDeck(deckOf([]), new Map())).toEqual({ resolved: [], missing: [] });
  });

  it('matches the exact name first, so "Sol Ring" and "Sol Ring  " stay different cards', () => {
    const custom = c('Sol Ring  ', { text: 'custom' });
    const real = c('Sol Ring', { text: 'real' });
    const byName = buildNameIndex([custom, real]);
    expect(resolveDeck(deckOf([entry('Sol Ring  ')]), byName).resolved).toEqual([custom]);
    expect(resolveDeck(deckOf([entry('Sol Ring')]), byName).resolved).toEqual([real]);
  });

  it.each([
    ['the index key has trailing spaces', 'Sol Ring  ', ['Sol Ring']],
    ['the entry has surrounding spaces', 'Sol Ring', ['Sol Ring  ', ' Sol Ring']],
    ['entry and key have different amounts of trailing space', 'Alien Token  ', ['Alien Token ']],
  ])('falls back to the trimmed name when %s', (_why, key, wanted) => {
    const target = c(key);
    const result = resolveDeck(deckOf(wanted.map((n) => entry(n))), buildNameIndex([target]));
    expect(result.resolved).toEqual(wanted.map(() => target));
    expect(result.missing).toEqual([]);
  });

  it('does not match names that differ in anything but surrounding whitespace', () => {
    const result = resolveDeck(deckOf([entry('Sol  Ring')]), buildNameIndex([c('Sol Ring')]));
    expect([result.resolved, result.missing.length]).toEqual([[], 1]);
  });
});

describe('buildNameIndex', () => {
  it('keys cards by their exact name and keeps the first of two with one name, so custom sets listed first win', () => {
    const custom = c('Sol Ring', { text: 'custom' });
    const index = buildNameIndex([custom, c('Sol Ring', { text: 'real' }), c('Island  ')]);
    expect([...index.keys()]).toEqual(['Sol Ring', 'Island  ']);
    expect(index.get('Sol Ring')).toBe(custom);
  });
});

describe.skipIf(!COCKATRICE_DIR)('decks: real Cockatrice data (COCKATRICE_DIR)', () => {
  it('reads every deck file: one entry per card element, with valid counts and zones', (ctx) => {
    const files = realData.decks();
    if (files.length === 0) return ctx.skip();
    const zoneCount = (xml: string, zone: string): number =>
      (new RegExp(`<zone name="${zone}"[^>]*>([\\s\\S]*?)</zone>`, 'i').exec(xml)?.[1]?.match(/<card /g) ?? []).length;
    for (const file of files) {
      const xml = realData.read('decks', file);
      const deck = parseCod(xml);
      expect(deck.entries, file).toHaveLength((xml.match(/<card /g) ?? []).length);
      expect(deck.entries.every((e) => e.name !== '' && e.count >= 1), file).toBe(true);
      expect(deck.entries.every((e) => ['main', 'commander', 'side', 'tokens'].includes(e.zone)), file).toBe(true);
      // A deck that fills a commander or tokens zone must have it in the result.
      if (zoneCount(xml, 'Commander') > 0) expect(deck.entries.some((e) => e.zone === 'commander'), file).toBe(true);
      if (zoneCount(xml, 'tokens') > 0) expect(deck.entries.some((e) => e.zone === 'tokens'), file).toBe(true);
    }
  });

  it('resolves every deck card against the custom sets, cards.xml and tokens.xml without losing any', (ctx) => {
    const files = realData.decks();
    if (files.length === 0 || !realData.has('cards.xml')) return ctx.skip();
    // Custom sets first, so their cards win over a real card of the same name.
    const byName = buildNameIndex([
      ...realData.customCards().map((r) => r.card),
      ...parseCardDatabase(realData.read('cards.xml')),
      ...(realData.has('tokens.xml') ? parseCardDatabase(realData.read('tokens.xml')) : []),
    ]);
    for (const file of files) {
      const deck = parseCod(realData.read('decks', file));
      const { resolved, missing } = resolveDeck(deck, byName);
      // A card this folder's database lacks (a newer set, a typo) is the player's data, not a bug: report it by name.
      if (missing.length > 0) console.warn(`${file}: ${missing.length} card(s) not in this database: ${missing.map((e) => e.name).join('; ')}`);
      const sum = (list: DeckEntry[]): number => list.reduce((n, e) => n + e.count, 0);
      expect(resolved, file).toHaveLength(sum(deck.entries) - sum(missing));
    }
  }, 120_000);
});
