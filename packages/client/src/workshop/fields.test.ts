import { describe, expect, it } from 'vitest';
import { readFields, writeFields, type CardFields } from './fields.js';
import { checkBlock } from './setFile.js';
import { card } from './testKit.js';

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
});
