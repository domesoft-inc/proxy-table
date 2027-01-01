// Static abilities that ask or count something of each permanent they change: "as long as it's legendary", "for each other
// creature that shares a creature type with it", "for each Equipment attached to it" (CR 611.3a, 613.1, 613.4c, 205.3m).
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import type { PlayTable } from './testing/play.js';
import { fight, playedWhole, readCard, readings, written } from './testing/play.js';
import type { CardSpec } from './testing/scenario.js';
import { basic, placed } from './testing/scenario.js';

const rule = (text: string, name = 'Test Rule') => readCard(name, 'Enchantment', '{2}', text);
const being = (name: string, type = 'Creature — Elk', pt = '1/1', cost = '{1}', text = '') => readCard('Test ' + name, type, cost, text, pt);
const gear = (text: string, name = 'Test Hammer') => readCard(name, 'Artifact — Equipment', '{3}', text + '\nEquip {0}');
const size = (t: PlayTable, name: string): string => { const d = chars(t.sc.state, t.sc.lib, t.sc.id('Test ' + name)); return d.power + '/' + d.toughness; };
const has = (t: PlayTable, name: string, kw: string): boolean => chars(t.sc.state, t.sc.lib, t.sc.id('Test ' + name)).keywords.includes(kw as never);
const table = (...mine: (CardSpec | ReturnType<typeof placed>)[]): PlayTable => playedWhole({ battlefield: [mine, [being('Foe')]], libraries: [[basic('Plains')], [basic('Plains')]] });
/** Two creatures and one Equipment, attached to the one named. */
const worn = (on: string, item: CardSpec, ...more: CardSpec[]): PlayTable => {
  const t = table(...more, item);
  t.sc.find(item.card.name).attachedTo = { obj: t.sc.id('Test ' + on) };
  return t;
};

describe('as long as it is ...', () => {
  it('is asked of the equipped creature', () => {
    const item = gear("Equipped creature gets +3/+0 as long as it's legendary.");
    const all = [being('King', 'Legendary Creature — Elk'), being('Elk')];
    expect(size(worn('King', item, ...all), 'King')).toBe('4/1');
    expect(size(worn('Elk', item, ...all), 'Elk')).toBe('1/1');
  });
  it('one of two types, as the layers before have made it', () => {
    const item = gear('As long as equipped creature is a Human or an Angel, it has vigilance.');
    const all = [being('Man', 'Creature — Human'), being('Angel', 'Creature — Angel'), being('Elk')];
    expect(['Man', 'Angel', 'Elk'].map((n) => has(worn(n, item, ...all), n, 'vigilance'))).toEqual([true, true, false]);
    expect(has(worn('Elk', item, ...all, rule('Creatures you control are Humans in addition to their other types.')), 'Elk', 'vigilance')).toBe(true);
  });
  it('is asked of each land apart, animated or not', () => {
    const t = table(rule("Each land gets +2/+2 as long as it's a creature."), being('Grove', 'Land Creature — Forest', '1/1', ''), basic('Plains'), being('Elk'));
    expect([size(t, 'Grove'), size(t, 'Elk')]).toEqual(['3/3', '1/1']);
  });
  it('and may be denied: attacking creatures lose what the others have', () => {
    const t = table(rule("Each other creature you control gets +3/+3 as long as it's not attacking or blocking."), being('Elk'), being('Ox'));
    expect([size(t, 'Elk'), size(t, 'Foe')]).toEqual(['4/4', '1/1']);
    const life = t.life(1);
    fight(t, [['Test Elk', 1]]);
    expect(t.life(1)).toBe(life - 1);
    expect(size(t, 'Ox')).toBe('4/4');
  });
});

describe('counted for each', () => {
  it('those that share a creature type with it', () => {
    const t = table(rule('Each creature gets +1/+1 for each other creature on the battlefield that shares at least one creature type with it.'),
      being('Elk'), being('Druid', 'Creature — Elf Druid'), being('Shape', 'Creature — Shapeshifter', '1/1', '{1}', 'Changeling'));
    expect(['Elk', 'Druid', 'Shape', 'Foe'].map((n) => size(t, n))).toEqual(['3/3', '2/2', '4/4', '3/3']);
  });
  it('only yours, for the equipped creature', () => {
    const t = worn('Elk', gear('Equipped creature gets +1/+1 for each other creature you control that shares a creature type with it.'), being('Elk'), being('Doe'), being('Cat', 'Creature — Cat'));
    expect([size(t, 'Elk'), size(t, 'Doe')]).toEqual(['2/2', '1/1']);
  });
  it('the Equipment attached to it', () => {
    const t = worn('Elk', gear('Equipped creature gets +0/+1.'), being('Elk'), being('Ox'), rule('Each creature you control gets +2/+0 for each Equipment attached to it.'));
    expect([size(t, 'Elk'), size(t, 'Ox')]).toEqual(['3/2', '1/1']);
  });
  it('its mana value, its colors, its creature types up to a number', () => {
    expect(size(worn('Ox', gear('Equipped creature gets +X/+X, where X is its mana value.'), being('Ox', 'Creature — Ox', '1/1', '{3}{R}')), 'Ox')).toBe('5/5');
    expect(size(worn('Ox', gear('Equipped creature gets +1/+0 for each of its colors.'), being('Ox', 'Creature — Ox', '1/1', '{G}{R}')), 'Ox')).toBe('3/1');
    const t = table(rule('Each non-Human creature you control gets +1/+1 for each of its creature types, to a maximum of 10.'),
      being('Druid', 'Creature — Elf Druid'), being('Man', 'Creature — Human Elf'), being('Shape', 'Creature — Shapeshifter', '1/1', '{1}', 'Changeling'));
    expect([size(t, 'Druid'), size(t, 'Shape'), size(t, 'Man')]).toEqual(['3/3', '1/1', '1/1']);
  });
});

it.each([
  "Each Vehicle you control can't be blocked as long as it's a creature.",
  "Equipped creature gets +3/+0 as long as it's lonely.",
  'Each creature gets +1/+1 for each other creature on the battlefield that shares at least two creature types with it.',
])('left by hand: %s', (text) => expect(readings(written('Test Odd', 'Enchantment', '{1}', text))).not.toContain('understood'));
