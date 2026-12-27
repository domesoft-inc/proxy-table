// The decks the computer player builds, from an invented library.
import type { Card } from '@proxytable/shared';
import { describe, expect, it } from 'vitest';
import { brew, type Brew } from './brew.js';

function dice(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a * 1664525 + 1013904223) >>> 0;
    return a / 2 ** 32;
  };
}

const make = (name: string, typeLine: string, cmc: number, color: string, more: Partial<Card> = {}): Card =>
  ({
    name, typeLine, cmc, manaCost: cmc === 0 ? '' : (cmc > 1 ? `{${cmc - 1}}` : '') + `{${color}}`, text: '', colors: color && cmc ? [color] : [], colorIdentity: color ? [color] : [],
    side: 'front', related: [], isToken: false, isCustom: false, printings: [{ set: 'TST', num: name }], ...more,
  }) as unknown as Card;

const BASIC: Record<string, string> = { G: 'Forest', R: 'Mountain' };
const library: Card[] = ['G', 'R'].flatMap((c) => [
  make(BASIC[c]!, `Basic Land \u2014 ${BASIC[c]}`, 0, c),
  ...[2, 3, 4].map((n) => make(`${c} Chief ${n}`, 'Legendary Creature \u2014 Elf Warrior', n, c, { pt: `${n}/${n}` })),
  ...Array.from({ length: 80 }, (_, i) => make(`${c} Soldier ${i}`, 'Creature \u2014 Elf Soldier', 1 + (i % 6), c, { pt: `${2 + (i % 6)}/${2 + (i % 6)}` })),
  ...Array.from({ length: 30 }, (_, i) => make(`${c} Bolt ${i}`, 'Sorcery', 1 + (i % 3), c, { text: `${c} Bolt ${i} deals 3 damage to any target.` })),
  ...Array.from({ length: 20 }, (_, i) => make(`${c} Lesson ${i}`, 'Sorcery', 2 + (i % 3), c, { text: 'Draw two cards.' })),
]);
const names = (b: Brew): string[] => b.cards.map((c) => c.name);

describe('a deck of his own', () => {
  it('has a hundred cards, one of each but the basics, in the commander\'s colors', () => {
    for (let seed = 1; seed <= 6; seed++) {
      const b = brew(library, { dice: dice(seed) })!;
      expect(b.commander.typeLine).toMatch(/^Legendary Creature/);
      expect(b.cards).toHaveLength(99);
      const rest = b.cards.filter((c) => !c.typeLine!.startsWith('Basic')).map((c) => c.name);
      expect(new Set(rest).size).toBe(rest.length);
      expect(rest).not.toContain(b.commander.name);
      for (const c of b.cards) for (const x of c.colorIdentity) expect(b.commander.colorIdentity).toContain(x);
      expect(b.cards.filter((c) => /\bLand\b/.test(c.typeLine!)).length).toBeGreaterThanOrEqual(35);
    }
  });

  it('is the same for the same dice, and led by someone he has not just played', () => {
    const one = brew(library, { dice: dice(7) })!;
    expect(names(brew(library, { dice: dice(7) })!)).toEqual(names(one));
    expect(brew(library, { dice: dice(7), avoid: [one.commander.name] })!.commander.name).not.toBe(one.commander.name);
  });

  it('is not built from cards that need a hand, or from too few', () => {
    const odd = library.map((c) => (c.name.includes('Bolt') ? { ...c, text: 'Juggle three hats, then bow to the oldest player.' } : c));
    const b = brew(odd, { dice: dice(3) });
    expect(b === null || names(b).every((n) => !n.includes('Bolt'))).toBe(true);
    expect(brew(library.slice(0, 20), { dice: dice(3) })).toBeNull();
  });

  it('leaves out cards that were never printed on paper', () => {
    const digital = library.map((c) => (c.name.includes('Soldier 1') || c.name.includes('Chief 2') ? { ...c, printings: [{ set: 'YTST', num: '1' }] } : c)) as Card[];
    for (let seed = 1; seed <= 6; seed++) {
      const b = brew(digital, { dice: dice(seed) })!;
      expect([b.commander.name, ...names(b)].filter((n) => n.includes('Soldier 1') || n.includes('Chief 2'))).toEqual([]);
    }
  });
});
