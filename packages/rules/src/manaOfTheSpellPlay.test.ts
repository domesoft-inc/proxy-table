// What a spell was paid with, asked by an ability that triggers on it being cast and by its own permanent
// (CR 106.3, 601.2h, 603.4): from a Treasure, colorless, no color at all, less than its mana value.
import { describe, expect, it } from 'vitest';
import { countersOf, playTable, readCard, readings, written, type PlayTable } from './testing/play.js';
import { basic } from './testing/scenario.js';

const witness = (text: string): ReturnType<typeof readCard> => readCard('Test Witness', 'Enchantment', '{1}', text);
const treasure = readCard('Test Treasure', 'Artifact — Treasure', '{0}', '{T}, Sacrifice Test Treasure: Add {R}.');
const wastes = readCard('Test Waste', 'Land', '', '{T}: Add {C}.');
const elf = readCard('Test Elf', 'Creature — Elf', '{G}', '{T}: Add {R}.', '1/1');
const zap = (name: string): ReturnType<typeof readCard> => readCard(name, 'Sorcery', '{1}', 'You gain 10 life.');
const mana = (t: PlayTable, ...names: string[]): void => { for (const n of names) t.d.act(0, { t: 'manaAbility', obj: t.sc.find(n).id, ability: 0, choice: null }); };

describe('of the spell just cast', () => {
  it('mana from a Treasure, or not', () => {
    const t = playTable({ pools: ['', ''], hands: [[zap('Test One'), zap('Test Two')], []], battlefield: [[treasure, basic('Mountain'), witness('Whenever you cast a spell, if mana from a Treasure was spent to cast it, you gain 1 life.')], []] });
    mana(t, 'Mountain');
    t.cast(0, 'Test One');
    expect(t.life(0)).toBe(50);
    mana(t, 'Test Treasure');
    t.cast(0, 'Test Two');
    expect(t.life(0)).toBe(61);
  });
  it('colorless mana, or none of a color', () => {
    const text = 'Whenever you cast a spell, if {C} was spent to cast it, you gain 1 life.\nWhenever you cast a spell, if no colored mana was spent to cast it, you gain 2 life.\nWhenever you cast a spell, if {R} wasn\'t spent to cast it, you gain 4 life.';
    for (const [land, life] of [[wastes, 57], [basic('Mountain'), 50]] as const) {
      const t = playTable({ pools: ['', ''], hands: [[zap('Test One')], []], battlefield: [[land, witness(text)], []] });
      mana(t, land === wastes ? 'Test Waste' : 'Mountain');
      t.cast(0, 'Test One');
      expect(t.life(0)).toBe(life);
    }
  });
  it('less than its mana value: a spell cast for nothing', () => {
    const t = playTable({ hands: [[readCard('Test Gift', 'Sorcery', '{G}', 'You may cast a spell with mana value 4 or less from your hand without paying its mana cost.'), zap('Test One')], []], battlefield: [[], [witness('Whenever a player casts a spell, if the amount of mana spent to cast it was less than its mana value, Test Witness deals 3 damage to that player.')]] });
    t.cast(0, 'Test Gift', (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.slice(0, 1) } : p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : undefined));
    expect(t.life(0)).toBe(47);
  });
});

describe('of the permanent itself, as it enters', () => {
  it('{B}{B}: two of it, not one', () => {
    const imp = (cost: string): ReturnType<typeof readCard> => readCard('Test Imp', 'Creature — Imp', cost, 'When Test Imp enters, if {B}{B} was spent to cast it, put a +1/+1 counter on it.', '1/1');
    for (const [cost, n] of [['{B}{B}', 1], ['{B}{R}', 0]] as const) {
      const t = playTable({ hands: [[imp(cost)], []] });
      t.cast(0, 'Test Imp');
      expect(countersOf(t, 'Test Imp')).toBe(n);
    }
  });
  it('two or more mana from creatures', () => {
    const ox = readCard('Test Ox', 'Creature — Ox', '{2}', 'When Test Ox enters, if two or more mana from creatures was spent to cast it, put a +1/+1 counter on it.', '1/1');
    const second = readCard('Test Druid', 'Creature — Elf', '{G}', '{T}: Add {R}.', '1/1');
    for (const [from, n] of [[['Test Elf', 'Test Druid'], 1], [['Test Elf', 'Mountain'], 0]] as const) {
      const t = playTable({ pools: ['', ''], hands: [[ox], []], battlefield: [[elf, second, basic('Mountain')], []] });
      mana(t, ...from);
      t.cast(0, 'Test Ox');
      expect(countersOf(t, 'Test Ox')).toBe(n);
    }
  });
});

describe('left by hand', () => {
  it.each(['Whenever Test Card attacks, if {C} was spent to cast it, you gain 1 life.', 'Whenever a creature enters, if {C} was spent to cast it, you gain 1 life.', 'When Test Card enters, if {B}{R}{G} was spent to cast it, you gain 1 life.'])('%s', (text) => {
    expect(readings(written('Test Card', 'Creature — Bear', '{1}', text, { pt: '2/2' }))).not.toContain('understood');
  });
});
