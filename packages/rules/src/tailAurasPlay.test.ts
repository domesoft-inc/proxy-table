// What an Aura does to the thing it is on: its land types, what it can't do, and amounts of its controller (CR 303.4).
import { describe, expect, it } from 'vitest';
import { totalPower } from './crew.js';
import { objectCant } from './playerRules.js';
import { charsOnBoard, mayBlock, ruleBoard } from './rules.js';
import { aimAt, playedWhole, readCard } from './testing/play.js';

const aura = (text: string, enchant = 'creature') => readCard('Test Veil', 'Enchantment — Aura', '{0}', 'Enchant ' + enchant + '\n' + text);
const cub = readCard('Cub', 'Creature — Bear', '{0}', '', '2/2');
const mole = readCard('Mole', 'Creature — Mole', '{0}', '', '1/1');
const wood = readCard('Wood', 'Land — Forest', '', '');
const on = (text: string, enchant?: string) => {
  const t = playedWhole({ hands: [[aura(text, enchant)], []], battlefield: [[mole], [enchant === 'land' ? wood : cub]], graveyards: [[], [readCard('Lost Cub', 'Creature — Bear', '{0}', '', '2/2'), readCard('Lost Word', 'Instant', '{0}', 'Draw a card.')]] });
  t.cast(0, 'Test Veil', enchant === 'land' ? undefined : aimAt(['Cub']));
  return t;
};
const of = (t: ReturnType<typeof on>, name: string) => charsOnBoard(t.sc.state, t.sc.lib, t.sc.find(name, { zone: 'battlefield' }).id);

describe('what an Aura does', () => {
  it('a land is a Swamp and nothing else of a basic', () => {
    expect(of(on('Enchanted land is a Swamp.', 'land'), 'Wood').subtypes).toStrictEqual(['Swamp']);
    expect(of(on('Enchanted land is a Mountain, Forest, and Plains.', 'land'), 'Wood').subtypes).toStrictEqual(['Mountain', 'Forest', 'Plains']);
  });
  it('blocks only creatures with flying', () => {
    for (const [text, may] of [['Enchanted creature can block only creatures with flying.', false], ["Enchanted creature can't block creatures you control.", false], ['Enchanted creature gets +1/+1.', true]] as const) {
      const t = on(text);
      expect(mayBlock(t.sc.state, ruleBoard(t.sc.state, t.sc.lib), of(t, 'Mole'), of(t, 'Cub'))).toBe(may);
    }
  });
  it('can\'t become untapped, or crew', () => {
    const t = on("Enchanted creature can't attack, block, or crew Vehicles.");
    expect(totalPower(t.sc.state, t.sc.lib, [t.sc.find('Cub').id])).toBe(0);
    const s = on("Enchanted creature loses all abilities and can't become untapped.");
    expect(objectCant(s.sc.state, s.sc.lib, s.sc.find('Cub').id, 'becomeUntapped')).toBe(true);
  });
  it('other Auras fall off and it stays', () => {
    const t = playedWhole({ hands: [[aura("Enchanted creature can't be the target of spells and can't be enchanted by other Auras."), readCard('Old Veil', 'Enchantment — Aura', '{0}', 'Enchant creature\nEnchanted creature gets +1/+1.')], []], battlefield: [[], [cub]] });
    t.cast(0, 'Old Veil');
    t.cast(0, 'Test Veil');
    expect(t.sc.find('Old Veil').zone).toBe('graveyard');
    expect(t.sc.find('Test Veil').zone).toBe('battlefield');
  });
  it('shrinks by its controller\'s graveyard', () => {
    expect(of(on("Enchanted creature gets -X/-X, where X is the number of creature cards in its controller's graveyard."), 'Cub').power).toBe(1);
  });
  it('legendary, and only as long as it is something', () => {
    expect(of(on('Enchanted creature is legendary, gets +1/+1, and has flying and vigilance.'), 'Cub')).toMatchObject({ supertypes: ['legendary'], power: 3 });
    expect(of(on("As long as enchanted creature isn't legendary, it gets +1/+1."), 'Cub').power).toBe(3);
    expect(of(on('Enchanted creature has base power and toughness 0/4, has defender, loses all other abilities, and is a blue Wall in addition to its other colors and types.'), 'Cub')).toMatchObject({ power: 0, toughness: 4, subtypes: ['Bear', 'Wall'], colors: ['U'] });
  });
});
