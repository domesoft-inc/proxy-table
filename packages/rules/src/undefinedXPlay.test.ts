// An X that nothing defines is chosen by nobody (CR 107.3): the ability is left to the players, where it ran with 0 before. One
// that a cost, the spell's own cost, a linked ability or "where X is" defines is read as ever, and is the number chosen.
import { describe, expect, it } from 'vitest';
import { aimAt, both, playedWhole, readCard, written } from './testing/play.js';
import { isAutomatic } from './effects/automatic.js';
import { compileCard } from './text/compile.js';
import type { Chooser } from './testing/play.js';

const automatic = (type: string, cost: string, text: string): boolean => {
  const card = written('Test Glyph', type, cost, text, type.includes('Creature') ? { pt: '2/2' } : type.includes('Planeswalker') ? { loyalty: '4' } : {});
  return [...card.extra, ...(card.extraBack ?? [])].every((a) => isAutomatic(a));
};
const x = (n: number): Chooser => (p) => (p.body.k === 'x' ? { k: 'x', x: n } : undefined);

describe('an X that nothing defines is left by hand', () => {
  it.each([
    ['Creature — Elf', '{G}', '{T}: You gain X life.'],
    ['Creature — Elf', '{G}', '{1}, Sacrifice a creature: Draw X cards.'],
    ['Creature — Elf', '{X}{G}', '{T}: Target creature gets +X/+X until end of turn.'],
    ['Artifact', '{2}', '{T}: Add X mana of any one color.'],
    ['Enchantment', '{2}', 'Creatures you control have "{T}: You gain X life."'],
    ['Planeswalker — Elf', '{3}', '[−2]: You gain X life.'],
    ['Sorcery', '{2}{U}', 'Draw X cards.'],
    ['Instant', '{1}{B}', 'Destroy target creature with mana value X or less.'],
    ['Creature — Hydra', '{G}', '~ enters with X +1/+1 counters on it.'],
    ['Creature — Hydra', '{G}', 'When ~ enters, draw X cards.'],
    ['Creature — Hydra', '{G}', '{X}{G}: ~ gets +X/+X until end of turn.\nWhen ~ enters, draw X cards.'],
    // Nobody is asked how many: it revealed none and gave -0/-0.
    ['Creature — Hydra', '{G}', 'When ~ enters, you may reveal X black cards in your hand. If you do, target creature gets -X/-X until end of turn.'],
  ])('%s %s: %s', (type, cost, text) => { expect(automatic(type, cost, text)).toBe(false); });
});

describe('an X that something defines is read', () => {
  it.each([
    ['Creature — Elf', '{G}', '{X}, {T}: You gain X life.'],
    ['Creature — Elf', '{G}', '{T}, Pay X life: Draw X cards.'],
    ['Creature — Elf', '{G}', '{1}, Sacrifice X creatures: Draw X cards.'],
    ['Creature — Elf', '{G}', '{T}, Sacrifice an artifact with mana value X: Draw X cards.'],
    ['Creature — Elf', '{G}', '{T}: You may pay {X}. If you do, draw X cards.'],
    ['Creature — Elf', '{G}', '{T}: You gain X life, where X is the number of creatures you control.'],
    ['Planeswalker — Elf', '{3}', '[−X]: You gain X life.'],
    ['Sorcery', '{X}{U}', 'Draw X cards.'],
    ['Sorcery', '{2}{U}', 'As an additional cost to cast this spell, pay X life.\nDraw X cards.'],
    ['Sorcery', '{2}{U}', 'Kicker {X}\nDraw a card. If this spell was kicked, draw X cards instead.'],
    ['Creature — Hydra', '{X}{G}', '~ enters with X +1/+1 counters on it.'],
    ['Creature — Hydra', '{X}{G}', 'When ~ enters, draw X cards.'],
    ['Creature — Hydra', '{G}', 'When ~ enters, you may pay {1}{G} any number of times. When you pay this cost one or more times, put that many +1/+1 counters on ~.'],
    ['Creature — Shapeshifter', '{G}', 'You may have this creature enter as a copy of any creature on the battlefield, except it has "{X}: This creature has base power and toughness X/X."'],
    ['Creature — Hydra', '{2}{G}', 'Kicker {X}\nWhen ~ enters, if it was kicked, draw X cards.'],
  ])('%s %s: %s', (type, cost, text) => { expect(automatic(type, cost, text)).toBe(true); });

  it('each part of a card written in two by its own cost', () => {
    const halves = (cost: string): boolean[] => {
      const card = written('Test Scribe // Test Notes', 'Creature — Elf // Sorcery — Adventure', cost, 'Trample\n\n---\n\nDraw X cards.', { pt: '2/2', layout: 'adventure' });
      return (card.extraBack ?? []).map((a) => isAutomatic(a));
    };
    expect([halves('{G} // {X}{U}'), halves('{G} // {2}{U}'), halves('{X}{G} // {2}{U}')]).toEqual([[true], [false], [false]]);
  });
  it('a back face by the cost of its front', () => {
    const face = (name: string, side: 'front' | 'back', manaCost: string, text: string) => ({ ...written(name, 'Creature — Elf', manaCost, text, { pt: '1/1' }).card, side, cmc: 0, printings: [] });
    const back = face('Test Moth', 'back', '', '~ enters with X +1/+1 counters on it.');
    const read = (cost: string, text: string): boolean => compileCard(face('Test Grub', 'front', cost, text) as never, null, { back: back as never }).faces[1]!.abilities.every((a) => isAutomatic(a));
    expect([read('{G}', 'Trample'), read('{X}{G}', 'Trample'), read('{G}', 'Disturb {X}{U}')]).toEqual([false, true, true]);
  });
});

it('the number chosen is the one used: a cost, a loyalty cost, the spell and what enters', () => {
  const t = playedWhole({
    hands: [[readCard('Test Read', 'Sorcery', '{X}{U}', 'Draw X cards.'), readCard('Test Hydra', 'Creature — Hydra', '{X}{G}', '~ enters with X +1/+1 counters on it.', '0/0')], []],
    battlefield: [[readCard('Test Well', 'Artifact', '{1}', '{X}: You gain X life.')], []],
    libraries: [Array.from({ length: 6 }, (_x, i) => readCard('Test Page ' + i, 'Sorcery', '{9}', '')), []],
  });
  t.activate(0, 'Test Well', 0, x(3));
  expect(t.life(0)).toBe(43);
  t.cast(0, 'Test Read', x(2));
  expect(t.hand(0)).toHaveLength(3);
  t.cast(0, 'Test Hydra', both(x(2), aimAt([1])));
  expect(t.sc.find('Test Hydra').counters['+1/+1']).toBe(2);
});
