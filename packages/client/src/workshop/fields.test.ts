import { describe, expect, it } from 'vitest';
import { readFields, writeFields, type CardFields } from './fields.js';
import { checkBlock } from './setFile.js';
import { card } from './testKit.js';

it('adds an element to a card whose opening tag says more', () => {
  for (const open of ['<card id="1">', "<card note='a > b'>", '<card>']) {
    const bare = `${open}</card>`;
    const named = writeFields(bare, { ...readFields(bare, 'Test'), name: 'Ox', layout: 'saga' }, 'Test');
    expect(named.startsWith(open)).toBe(true);
    expect(checkBlock(named)).toBeNull();
    expect(readFields(named, 'Test')).toMatchObject({ name: 'Ox', layout: 'saga' });
  }
});

const write = (block: string, change: Partial<CardFields>): string => writeFields(block, { ...readFields(block, 'Test'), ...change }, 'Test');

describe('card fields', () => {
  it('writing what was read changes nothing', () => {
    for (const block of [
      card('Creature'),
      card('Land', { type: 'Land', mana: '', text: '{T}: Add {G}.\r\nDraw.' }),
      card('Token', { type: 'Token Creature — Ox', extra: '<token>1</token>' }),
      card('Odd', { extra: '<related attach="transform">Other</related>\r\n      <upsidedown>1</upsidedown>' }),
    ]) expect(write(block, {})).toBe(block);
  });

  it('changing the text changes only the text and the colour identity', () => {
    const block = card('A', { extra: '<related>Basketcase</related>' });
    const out = write(block, { text: 'Vigilance\n{R}: Draw a card.' });
    expect(out).toBe(block
      .replace('<text>Vigilance</text>', '<text>Vigilance\r\n{R}: Draw a card.</text>')
      .replace('<coloridentity>W</coloridentity>', '<coloridentity>WR</coloridentity>'));
  });

  it('a new mana cost recomputes cmc, colours and identity', () => {
    const out = write(card('A'), { manaCost: '3BR' });
    expect(out).toContain('<manacost>3BR</manacost>');
    expect(out).toContain('<cmc>5</cmc>');
    expect(out).toContain('<colors>BR</colors>');
    expect(out).toContain('<coloridentity>BR</coloridentity>');
  });

  it('a new type line recomputes maintype and tablerow', () => {
    const instant = write(card('A'), { typeLine: 'Instant' });
    expect(instant).toContain('<maintype>Instant</maintype>');
    expect(instant).toContain('<tablerow>3</tablerow>');
    const land = write(card('A'), { typeLine: 'Land' });
    expect(land).toContain('<tablerow>0</tablerow>');
    expect(land).not.toContain('<cmc>');
    expect(land).not.toContain('<colors>');
    expect(write(card('A'), { typeLine: 'Artifact' })).toContain('<tablerow>1</tablerow>');
  });

  it('an emptied field removes its element; a filled one adds it', () => {
    const none = write(card('A'), { power: '', toughness: '', number: '' });
    expect(none).not.toContain('<pt>');
    expect(none).toContain('<set rarity="common">Test</set>');
    const more = write(card('A'), { flavorText: 'Moo.', loyalty: '3', token: true });
    expect(more).toContain('        <loyalty>3</loyalty>\r\n        <flavortext>Moo.</flavortext>\r\n      </prop>');
    expect(more).toContain('      <token>1</token>\r\n      <tablerow>');
    expect(write(more, { flavorText: '', loyalty: '', token: false })).toBe(card('A'));
    expect(write(none, { power: '2', toughness: '2', number: '1' })).toBe(card('A'));
  });

  it('adds to the real <prop>, not to one in a comment or CDATA', () => {
    const inert = ['<!-- <prop> -->', '<!-- <prop/> -->', '<!-- <prop><pt>9/9</pt></prop> -->', '<![CDATA[<prop>]]>', '<![CDATA[<prop/>]]>', '<![CDATA[<prop></prop>]]>'];
    for (const said of inert) for (const real of ['', '<prop/>', '<prop />', '<prop></prop>', '<prop><layout>saga</layout></prop>']) {
      const block = `<card>\n<name>Ox</name>\n<text>Reach ${said}</text>\n${real}\n</card>`;
      const next = writeFields(block, { ...readFields(block, ''), power: '3', toughness: '4' }, '');
      expect(checkBlock(next), block).toBeNull();
      expect(readFields(next, '')).toMatchObject({ name: 'Ox', power: '3', toughness: '4', layout: real.includes('saga') ? 'saga' : 'normal' });
      expect(next).toContain(`<text>Reach ${said}</text>`);
      // Taking it out again leaves that text alone too.
      expect(writeFields(next, { ...readFields(next, ''), power: '', toughness: '' }, '')).toContain(`<text>Reach ${said}</text>`);
    }
  });

  it('gives a card without <prop> one, rather than writing into the <card> tag', () => {
    for (const bare of ['<card>\n<name>Bare</name>\n</card>', '<card>\n<name>Bare</name>\n<prop/>\n</card>']) {
      const out = write(bare, { typeLine: 'Creature' });
      expect(checkBlock(out), out).toBeNull();
      expect(readFields(out, 'Test')).toMatchObject({ name: 'Bare', typeLine: 'Creature' });
    }
  });

  it('keeps the main type of a battle', () => {
    expect(write(card('A'), { typeLine: 'Battle — Siege' })).toContain('<maintype>Battle</maintype>');
  });

  it('leaves identity colours it cannot work out when the text changes', () => {
    const land = card('A', { type: 'Land', mana: '', text: '{T}: Add {G}.' }).replace('<coloridentity>W</coloridentity>', '<coloridentity>WG</coloridentity>');
    expect(write(land, { text: '{T}: Add {G}!' })).toContain('<coloridentity>WG</coloridentity>');
    expect(write(land, { text: '{T}: Add {R}.' })).toContain('<coloridentity>WR</coloridentity>');
  });

  it('typed markup is escaped', () => {
    const out = write(card('A'), { name: 'A & <B>', text: '"x" > y $& $1', rarity: 'rare', number: '"7"' });
    expect(checkBlock(out)).toBeNull();
    expect(readFields(out, 'Test')).toMatchObject({ name: 'A & <B>', text: '"x" > y $& $1', rarity: 'rare', number: '"7"' });
  });

  it("counts both halves of a split card, and only the front half of an adventure", () => {
    const halves = card("A // B", { mana: "1R // 1U", type: "Instant // Sorcery" });
    const split = write(halves, { layout: "split" });
    expect(split).toContain("<layout>split</layout>");
    expect(split).toContain("<cmc>4</cmc>");
    expect(write(split, { manaCost: "1R // 3U" })).toContain("<cmc>6</cmc>");
    const adventure = write(card("A"), { layout: "adventure", manaCost: "2R // 1R", typeLine: "Creature — Giant // Instant — Adventure" });
    expect(adventure).toContain("<cmc>3</cmc>");
    expect(adventure).toContain("<maintype>Creature</maintype>");
    expect(adventure).toContain("<colors>R</colors>");
  });

  it("keeps the cmc it has for infinity", () => {
    expect(write(card("A"), { manaCost: "{∞}" })).toContain("<cmc>3</cmc>");
  });

  it("gives a Devoid card no colour, but keeps its identity", () => {
    const out = write(card("A"), { text: "Devoid (This card has no color.)", manaCost: "2R" });
    expect(out).not.toContain("<colors>");
    expect(out).toContain("<coloridentity>R</coloridentity>");
  });

  it("sets the colour of a card with no cost, and a new cost leaves a colour chosen by hand", () => {
    const token = card("T", { mana: "", type: "Token Creature — Frog" }).replace("<colors>W</colors>", "").replace("<coloridentity>W</coloridentity>", "");
    expect(readFields(token, "Test").colors).toBe("");
    const green = write(token, { colors: "UG" });
    expect(green).toContain("<colors>UG</colors>");
    expect(green).toContain("<coloridentity>UG</coloridentity>");
    expect(write(green, { colors: "" })).not.toMatch(/<colors>|<coloridentity>/);
    const marked = write(card("A"), { colors: "B" });
    expect(write(marked, { manaCost: "4" })).toContain("<colors>B</colors>");
  });

  it("writes which side a face is", () => {
    expect(write(card("A"), { side: "back" })).toContain("<side>back</side>");
  });

  it("counts half mana as half", () => {
    const out = write(card("A"), { manaCost: "1{HW}" });
    expect(out).toContain("<cmc>1.5</cmc>");
    expect(out).toContain("<colors>W</colors>");
  });

  it("sets the colour identity on its own", () => {
    const out = write(card("A"), { identity: "WG" });
    expect(out).toContain("<coloridentity>WG</coloridentity>");
    expect(out).toContain("<colors>W</colors>");
  });
});
