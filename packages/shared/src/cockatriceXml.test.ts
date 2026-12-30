import { describe, expect, it } from 'vitest';
import { parseCardDatabase } from './cockatriceXml.js';
import { COCKATRICE_DIR, card as makeCard, fixture, realData } from './testkit.js';
import type { Card } from './types.js';

const wrap = (cardsXml: string): string =>
  `<?xml version="1.0" encoding="UTF-8"?><cockatrice_carddatabase version="4"><cards>${cardsXml}</cards></cockatrice_carddatabase>`;
const parse = (cardsXml: string): Card[] => parseCardDatabase(wrap(cardsXml));

describe('parseCardDatabase: mini-set fixture', () => {
  const cards = parseCardDatabase(fixture('mini-set.xml'));
  const get = (name: string): Card => {
    const found = cards.find((x) => x.name === name);
    if (!found) throw new Error(`card not found in fixture: ${name}`);
    return found;
  };

  it('returns the cards in file order', () => {
    expect(cards.map((x) => x.name)).toEqual(['General Tullius', 'Ahzidal 1', 'Ahzidal 2', 'Soldier', '120 Conch Street', 'Abraham Lincoln']);
  });

  it('reads a normal card, keeping the mana cost raw', () => {
    const card = get('General Tullius');
    expect(card).toMatchObject({
      manaCost: '1WU', cmc: 3, colors: ['W', 'U'], colorIdentity: ['W', 'U'], pt: '2/4',
      typeLine: 'Legendary Creature — Human Soldier', mainType: 'Creature', layout: 'normal', side: 'front', isToken: false,
      related: [{ name: 'Soldier' }], printings: [{ set: 'Loom', num: '100', rarity: 'mythic' }],
    });
    expect(card.loyalty).toBeUndefined();
    expect(card.text.startsWith('Vigilance.\nWhenever you cast')).toBe(true);
  });

  it('links a transform front to its back face, with a raw hybrid cost', () => {
    expect(get('Ahzidal 1')).toMatchObject({ layout: 'transform', side: 'front', manaCost: '{B/R}{B/R}', colors: ['B', 'R'], isToken: false });
    expect(get('Ahzidal 1').related[0]).toEqual({ name: 'Ahzidal 2', attach: 'transform' });
    expect(get('Ahzidal 2')).toMatchObject({ layout: 'transform', side: 'back', manaCost: '', related: [] });
  });

  it('marks tokens and collects every printing', () => {
    expect(get('Soldier')).toMatchObject({
      isToken: true, typeLine: 'Token Creature — Soldier',
      printings: [{ set: 'Loom', num: '8' }, { set: 'Loom2', num: '9', rarity: 'common' }],
    });
  });

  it('reads a land with no cost, and a planeswalker with loyalty', () => {
    const land = get('120 Conch Street');
    expect(land).toMatchObject({ mainType: 'Land', manaCost: '', cmc: 0, colors: [], colorIdentity: [] });
    expect(land.pt).toBeUndefined();
    expect(land.text).toContain('{T}: Add {C}.\n{1}, {T}, Sacrifice');
    expect(get('Abraham Lincoln')).toMatchObject({
      mainType: 'Planeswalker', loyalty: '3', manaCost: '1GWU', cmc: 4, colors: ['W', 'U', 'G'], colorIdentity: ['W', 'U', 'G'],
    });
  });
});

describe('parseCardDatabase: edge cases', () => {
  it('returns [] when the document has no cards', () => {
    expect(parseCardDatabase('<cockatrice_carddatabase version="4"></cockatrice_carddatabase>')).toEqual([]);
    expect(parseCardDatabase('<cockatrice_carddatabase version="4"><sets><set><name>X</name></set></sets></cockatrice_carddatabase>')).toEqual([]);
  });

  it('handles a single card, set and related entry (no arrays in the XML)', () => {
    const cards = parse(`<card><name>Lone</name><text>x</text><prop><type>Creature</type></prop>
      <set rarity="rare" num="7">Solo</set><related attach="transform">Lone 2</related></card>`);
    expect(cards).toHaveLength(1);
    expect(cards[0]?.printings).toEqual([{ set: 'Solo', num: '7', rarity: 'rare' }]);
    expect(cards[0]?.related).toEqual([{ name: 'Lone 2', attach: 'transform' }]);
  });

  it('keeps numeric-looking names, text and numbers as strings', () => {
    const [card] = parse('<card><name>1996</name><text>007</text><prop><type>Land</type><pt>2/2</pt><loyalty>4</loyalty></prop><set num="0001" rarity="Common" muId="">Loom</set></card>');
    expect(card).toMatchObject({ name: '1996', text: '007', loyalty: '4', printings: [{ set: 'Loom', num: '0001', rarity: 'Common' }] });
  });

  it('decodes XML entities, normalizes CRLF, and ignores commented-out cards', () => {
    const cards = parse(`<!-- <card><name>Commented</name></card> -->
      <card><name>Say &quot;Hi&quot; &amp; Bye</name><text>&quot;A&quot; &amp; B &lt;C&gt;\r\ntwo</text><prop/></card>`);
    expect(cards.map((x) => x.name)).toEqual(['Say "Hi" & Bye']);
    expect(cards[0]?.text).toBe('"A" & B <C>\ntwo');
  });

  it('falls back to defaults when prop fields are missing, and skips nameless cards', () => {
    const cards = parse('<card><name>Bare</name></card><card><text>no name</text></card>');
    expect(cards).toEqual([makeCard({ name: 'Bare' })]);
  });

  it('keeps related entries without attach and with unrelated attributes', () => {
    const [card] = parse('<card><name>A</name><related>Plain</related><related persistent="persistent">Kept</related></card>');
    expect(card?.related).toEqual([{ name: 'Plain' }, { name: 'Kept' }]);
  });

  it('keeps names exactly as written (trailing spaces tell tokens and art files apart) but trims other fields', () => {
    const cards = parse(`<card><name>Alien Token </name><text>
  Fly  </text><prop><type> Token Creature </type><manacost> 1WU </manacost><cmc> 3 </cmc></prop>
      <set rarity="common" num="1"> Tok </set><related>Alien Token  </related></card><card><name>Alien Token  </name></card>`);
    expect(cards.map((x) => x.name)).toEqual(['Alien Token ', 'Alien Token  ']);
    expect(cards[0]).toMatchObject({
      text: 'Fly', typeLine: 'Token Creature', manaCost: '1WU', cmc: 3,
      printings: [{ set: 'Tok', num: '1', rarity: 'common' }], related: [{ name: 'Alien Token  ' }],
    });
  });

  it('keeps apostrophes, underscores and a Phyrexian hybrid cost as written (quirky-names fixture)', () => {
    const cards = parseCardDatabase(fixture('quirky-names.xml'));
    expect(cards.map((x) => x.name)).toEqual(['Sol Ring  ', "Giant's Camp", 'Buzzer Beater_ Final Possession']);
    expect(cards[2]?.manaCost).toBe('{G/W/P}2');
  });
});

describe.skipIf(!COCKATRICE_DIR)('parseCardDatabase: real Cockatrice data (COCKATRICE_DIR)', () => {
  /** Counts of elements in the XML text itself, so the parser is checked against the file, not a remembered number. */
  const strip = (xml: string): string => xml.replace(/<!--[\s\S]*?-->/g, '');
  const count = (xml: string, pattern: RegExp): number => (strip(xml).match(pattern) ?? []).length;

  it('parses every custom set to the cards, names, tokens, transform links and printings its file writes', (ctx) => {
    const files = realData.customSets();
    if (files.length === 0) return ctx.skip();
    for (const file of files) {
      const xml = realData.read('customsets', file);
      const cards = parseCardDatabase(xml);
      expect(cards, file).toHaveLength(count(xml, /<card>/g));
      expect(cards.every((x) => x.name !== '' && x.printings.length > 0), file).toBe(true);
      expect(cards.filter((x) => x.layout === 'transform'), file).toHaveLength(count(xml, /<layout>transform<\/layout>/g));
      expect(cards.filter((x) => x.isToken), file).toHaveLength(count(xml, /<token>1<\/token>/g));
      const links = cards.flatMap((x) => x.related.filter((r) => r.attach === 'transform'));
      expect(links, file).toHaveLength(count(xml, /<related\s+attach="transform"\s*>/g));
      // Names exactly as the file writes them, trailing spaces included.
      const written = [...strip(xml).matchAll(/<card>\s*<name>([^<]*)<\/name>/g)].map((m) => m[1]?.replace(/&apos;/g, "'").replace(/&amp;/g, '&').replace(/&quot;/g, '"'));
      expect(cards.map((x) => x.name), file).toEqual(written);
    }
  });

  it('parses tokens.xml, flagging real tokens', (ctx) => {
    if (!realData.has('tokens.xml')) return ctx.skip();
    const tokens = parseCardDatabase(realData.read('tokens.xml'));
    expect(tokens.length).toBeGreaterThan(0);
    expect(tokens.every((t) => t.isToken)).toBe(true);
  });

  it('parses cards.xml to the cards its file holds, with several printings and raw mana costs', (ctx) => {
    if (!realData.has('cards.xml')) return ctx.skip();
    const xml = realData.read('cards.xml');
    const cards = parseCardDatabase(xml);
    expect(cards).toHaveLength(count(xml, /<card>/g));
    expect(cards.length).toBeGreaterThan(0);
    expect(cards.every((x) => x.name !== '')).toBe(true);
    expect(cards.some((x) => x.printings.length > 3)).toBe(true);
    expect(cards.some((x) => /^\{[^}]+\}/.test(x.manaCost))).toBe(true); // braced
    expect(cards.some((x) => /^\d+[A-Z]/.test(x.manaCost))).toBe(true); // bare
  }, 120_000);
});
