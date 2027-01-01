// "Whenever you tap a creature for mana, add an additional {G}" and its kind: any permanent, by a description, and mana
// of the colour that was chosen (CR 605.1b, 605.4a, 106.12).
import { describe, expect, it } from 'vitest';
import { playTable, readCard, readings, written, type PlayTable } from './testing/play.js';
import { basic, placed, type CardSpec } from './testing/scenario.js';

const enchantment = (text: string): CardSpec => readCard('Test Spring', 'Enchantment', '{1}', text);
const dork = readCard('Test Sprout', 'Creature — Elf', '{G}', '{T}: Add {G}.', '1/1');
const rock = readCard('Test Rock', 'Artifact', '{1}', '{T}: Add {C}.');
const pool = (t: PlayTable, seat = 0): string => (t.sc.state.players[seat]?.pool ?? []).map((u) => u.type).sort().join('');
const table = (text: string, more: CardSpec[] = [], theirs: CardSpec[] = []): PlayTable => playTable({ pools: ['', ''], battlefield: [[enchantment(text), dork, rock, basic('Forest'), basic('Island'), ...more].map((c) => placed(c, {})), theirs] });
const tap = (t: PlayTable, name: string, seat = 0): string => { t.d.act(seat, { t: 'manaAbility', obj: t.sc.id(name), ability: 0, choice: null }); return pool(t, seat); };

describe('more mana from what is tapped for mana', () => {
  it('a creature: of yours, and nothing else', () => {
    const text = 'Whenever you tap a creature for mana, add an additional {G}.';
    expect(tap(table(text), 'Test Sprout')).toBe('GG');
    expect(tap(table(text), 'Test Rock')).toBe('C');
  });
  it('a nonland permanent: any type it produced', () => {
    const text = 'Whenever you tap a nonland permanent for mana, add one mana of any type that permanent produced.';
    expect(tap(table(text), 'Test Rock')).toBe('CC');
    expect(tap(table(text), 'Test Sprout')).toBe('GG');
  });
  it('a creature that taps for no mana of its own adds none', () => {
    const t = table('Whenever you tap a creature for mana, add an additional {G}.', [readCard('Test Sage', 'Creature — Elf', '{G}', '{T}: You gain 1 life.', '1/1')]);
    t.activate(0, 'Test Sage', 0);
    expect(pool(t)).toBe('');
  });
  it('not an opponent\'s, unless it says "a player"', () => {
    const mine = playTable({ pools: ['', ''], battlefield: [[dork], [enchantment('Whenever you tap a creature for mana, add an additional {G}.')]] });
    expect(tap(mine, 'Test Sprout')).toBe('G');
    const each = playTable({ pools: ['', ''], battlefield: [[dork], [enchantment('Whenever a player taps a creature for mana, that player adds an additional {G}.')]] });
    expect(tap(each, 'Test Sprout')).toBe('GG');
  });
});

describe('mana of the chosen color', () => {
  const lens = readCard('Test Prism', 'Artifact', '{1}', 'As ~ enters, choose a color.\nWhenever a basic land is tapped for mana of the chosen color, its controller adds an additional one mana of that color.'.replace('~', 'Test Prism'));
  it('one more of that colour from a basic land that makes it, for anybody', () => {
    const t = playTable({ pools: ['C', ''], hands: [[lens], []], battlefield: [[basic('Forest'), basic('Island'), dork], []] });
    t.cast(0, 'Test Prism', (p) => (p.body.k === 'chooseColor' ? { k: 'chooseColor', color: 'G' } : undefined));
    expect(tap(t, 'Island')).toBe('U');
    expect(tap(t, 'Forest')).toBe('GGU');
    expect(tap(t, 'Test Sprout')).toBe('GGGU');
  });
});

describe('what must not be read', () => {
  it.each([
    'Whenever you tap a creature for mana, add one mana of any type that land produced.',
    'Whenever a player taps a creature for mana, add an additional {G}.',
    'Whenever you tap an attacking creature for mana, add an additional {G}.',
    'Whenever a basic land is tapped for mana, its controller adds an additional one mana of that color.',
    'Whenever a land an opponent controls is tapped for mana, its controller adds an additional {G}.',
  ])('%s', (text) => expect(readings(written('Test Odd', 'Enchantment', '{1}', text))).not.toContain('understood'));
});
