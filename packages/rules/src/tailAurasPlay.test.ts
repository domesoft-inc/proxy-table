// What an Aura does to the thing it is on: its land types, what it can't do, and amounts of its controller (CR 303.4).
import { describe, expect, it } from 'vitest';
import { candidatesFor } from './costs.js';
import { objectCant } from './playerRules.js';
import { charsOnBoard, mayBlock, ruleBoard } from './rules.js';
import { aimAt, playedWhole, readCard } from './testing/play.js';

const aura = (text: string, enchant = 'creature') => readCard('Test Veil', 'Enchantment — Aura', '{0}', 'Enchant ' + enchant + '\n' + text);
const cub = readCard('Cub', 'Creature — Bear', '{0}', '', '2/2');
const mole = readCard('Mole', 'Creature — Mole', '{0}', '', '1/1');
const wood = readCard('Wood', 'Land — Forest', '', '');
const on = (text: string, enchant?: string, more: ReturnType<typeof readCard>[] = []) => {
  const t = playedWhole({ hands: [[aura(text, enchant), ...more.slice(1)], []], battlefield: [[mole, ...more.slice(0, 1)], [enchant === 'land' ? wood : cub]], graveyards: [[], [readCard('Lost Cub', 'Creature — Bear', '{0}', '', '2/2'), readCard('Lost Word', 'Instant', '{0}', 'Draw a card.')]] });
  t.cast(0, 'Test Veil', enchant === 'land' ? undefined : aimAt(['Cub']));
  return t;
};
const of = (t: ReturnType<typeof on>, name: string) => charsOnBoard(t.sc.state, t.sc.lib, t.sc.find(name, { zone: 'battlefield' }).id);

describe('what was chosen, and what the enchanted player controls', () => {
  it('a land is the basic land type chosen', () => {
    const t = playedWhole({ hands: [[readCard('Test Veil', 'Enchantment — Aura', '{0}', 'Enchant land\nAs Test Veil enters, choose a basic land type.\nEnchanted land is the chosen type.')], []], battlefield: [[], [wood]] });
    t.cast(0, 'Test Veil', (p) => (p.body.k === 'chooseType' ? { k: 'chooseType', type: 'Island' } : undefined));
    expect(of(t, 'Wood').subtypes).toStrictEqual(['Island']);
  });
  it('lands of yours are it as well', () => {
    const t = playedWhole({ hands: [[readCard('Test Map', 'Artifact', '{0}', 'As Test Map enters, choose a basic land type.\nLands you control are the chosen type in addition to their other types.')], []], battlefield: [[wood], []] });
    t.cast(0, 'Test Map', (p) => (p.body.k === 'chooseType' ? { k: 'chooseType', type: 'Swamp' } : undefined));
    expect(of(t, 'Wood').subtypes).toStrictEqual(['Forest', 'Swamp']);
  });
  it('creatures enchanted player controls', () => {
    const t = playedWhole({ hands: [[readCard('Test Curse', 'Enchantment — Aura Curse', '{0}', 'Enchant player\nCreatures enchanted player controls get -1/-1.')], []], battlefield: [[mole], [cub]] });
    t.cast(0, 'Test Curse', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ player: 1 }]] } : undefined));
    expect([of(t, 'Cub').power, of(t, 'Mole').power]).toStrictEqual([1, 1]);
  });
});

describe('kept from casting, damage by some sources, and when a spell may be cast', () => {
  it('spells with a high mana value, or with an X', () => {
    const t = playedWhole({ hands: [[readCard('Big', 'Sorcery', '{4}', 'Draw a card.'), readCard('Small', 'Sorcery', '{1}', 'Draw a card.')], []], battlefield: [[readCard('Test Judge', 'Creature — Bear', '{0}', 'Noncreature spells with mana value 4 or greater can\'t be cast.\nNoncreature spells with {X} in their mana costs can\'t be cast.', '2/2')], []] });
    expect(() => t.cast(0, 'Big')).toThrow();
    t.cast(0, 'Small');
  });
  it('damage by sources of one kind is prevented', () => {
    const t = on('Prevent all damage that would be dealt to enchanted creature by artifact sources.', undefined, [readCard('Dart', 'Artifact', '{0}', '{0}: Dart deals 1 damage to target creature.'), readCard('Spark', 'Instant', '{0}', 'Spark deals 1 damage to target creature.')]);
    t.activate(0, 'Dart', 0, aimAt(['Cub']));
    expect(t.sc.find('Cub').damage).toBe(0);
    t.cast(0, 'Spark', aimAt(['Cub']));
    expect(t.sc.find('Cub').damage).toBe(1);
  });
  it('before attackers are declared, and not after', () => {
    const word = (when: string) => readCard('Test Word', 'Instant', '{0}', 'Cast this spell only ' + when + '.\nDraw a card.');
    playedWhole({ hands: [[word('before attackers are declared')], []] }).cast(0, 'Test Word');
    expect(() => playedWhole({ hands: [[word('after combat')], []] }).cast(0, 'Test Word')).toThrow();
    expect(() => playedWhole({ hands: [[word("during an opponent's turn, before attackers are declared")], []] }).cast(0, 'Test Word')).toThrow();
  });
  it('any number of lands', () => {
    const t = playedWhole({ hands: [[wood, readCard('Second Wood', 'Land — Forest', '', '')], []], battlefield: [[readCard('Test Bond', 'Enchantment', '{0}', 'You may play any number of lands on each of your turns.')], []] });
    t.d.act(0, { t: 'playLand', obj: t.sc.id('Wood'), face: 'front' });
    t.d.act(0, { t: 'playLand', obj: t.sc.id('Second Wood'), face: 'front' });
    expect(t.sc.state.zones.battlefield).toHaveLength(3);
  });
});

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
    const crew: Parameters<typeof candidatesFor>[3] = { k: 'tapOther', what: { t: 'choose', filter: { types: ['creature'] } }, n: 0, totalPower: 1 };
    expect(candidatesFor(t.sc.state, t.sc.lib, t.sc.find('Cub').controller, crew, null)).not.toContain(t.sc.find('Cub').id);
    expect(candidatesFor(t.sc.state, t.sc.lib, t.sc.find('Cub').controller, { ...crew, saddle: true }, null)).toContain(t.sc.find('Cub').id);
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
