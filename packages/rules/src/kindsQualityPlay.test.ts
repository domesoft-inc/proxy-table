// What is said after a list of kinds, and of which of them: "artifact, enchantment, or creature with flying" is any
// artifact, any enchantment, or a creature that flies (CR 302.4, 702.9a), "with mana value 3 or less" is said of them all
// (CR 202.3).
import { describe, expect, it } from 'vitest';
import type { PlayTable } from './testing/play.js';
import { aimAt, countNamed, playedWhole, readings, written } from './testing/play.js';
import { basic, creature } from './testing/scenario.js';
import { chars } from './characteristics.js';
import type { CardSpec } from './testing/scenario.js';

const wood = (tag: string): CardSpec[] => Array.from({ length: 12 }, (_x, i) => basic('Forest', tag + i));
const spell = (name: string, text: string): CardSpec => written(name, 'Instant', '{0}', text);
const rock = written('Test Rock', 'Artifact', '{5}', '');
const shrine = written('Test Shrine', 'Enchantment', '{2}', '');
const ox = creature('Test Ox', '{W}', 2, 4);
const bird = written('Test Bird', 'Creature \u{2014} Bird', '{U}', 'Flying', { pt: '1/1' });
const elf = written('Test Elf', 'Creature \u{2014} Elf', '{G}', '', { pt: '1/1' });
const table = (mine: CardSpec[], theirs: CardSpec[], hand: CardSpec[]): PlayTable =>
  playedWhole({ battlefield: [mine, theirs], hands: [hand, []], libraries: [wood('A'), wood('B')], turn: { active: 0, step: 'main2', priority: 0 } });

describe('a quality only creatures have, after a list that ends in creatures', () => {
  const wind = spell('Test Wind', 'Destroy target artifact, enchantment, or creature with flying.');
  const might = spell('Test Might', 'Exile target artifact, enchantment, or creature with power 2 or greater.');
  it.each([['Test Wind', 'Test Rock'], ['Test Wind', 'Test Shrine'], ['Test Wind', 'Test Bird'], ['Test Might', 'Test Rock'], ['Test Might', 'Test Ox']])('%s takes %s', (card, name) => {
    const t = table([], [rock, shrine, ox, bird], [wind, might]);
    t.cast(0, card, aimAt([name]));
    t.settle(aimAt([name]));
    expect(countNamed(t, name)).toBe(0);
  });
  it.each([['Test Wind', 'Test Ox'], ['Test Might', 'Test Bird']])('%s cannot take %s', (card, name) => {
    const t = table([], [rock, shrine, ox, bird], [wind, might]);
    expect(() => { t.cast(0, card, aimAt([name])); t.settle(aimAt([name])); }).toThrow();
    expect(countNamed(t, name)).toBe(1);
  });
  it('all of them at once, and those without the quality', () => {
    const t = table([], [rock, shrine, ox, bird], [spell('Test Gale', 'Destroy all artifacts and creatures with flying.'), spell('Test Mire', 'Destroy all enchantments and creatures without flying.')]);
    t.cast(0, 'Test Gale'); t.settle();
    expect(['Test Rock', 'Test Shrine', 'Test Ox', 'Test Bird'].map((n) => countNamed(t, n))).toEqual([0, 1, 1, 0]);
    t.cast(0, 'Test Mire'); t.settle();
    expect(['Test Shrine', 'Test Ox'].map((n) => countNamed(t, n))).toEqual([0, 0]);
  });
  it('a creature type beside "creatures with flying": every Elf, and what flies', () => {
    const t = table([elf, ox, bird, written('Test Banner', 'Enchantment', '{1}', 'Elves and creatures with flying you control get +1/+1.')], [], []);
    expect(['Test Elf', 'Test Ox', 'Test Bird'].map((n) => chars(t.sc.state, t.sc.lib, t.sc.id(n)).power)).toEqual([2, 2, 2]);
  });
  it('a mana value is asked of every kind', () => {
    const text = 'Destroy all artifacts and creatures with mana value 3 or less.';
    const t = table([], [rock, ox], [spell('Test Small', text)]);
    t.cast(0, 'Test Small'); t.settle();
    expect([countNamed(t, 'Test Rock'), countNamed(t, 'Test Ox')]).toEqual([1, 0]);
  });
  it('which of two makes of creature it is said of stays with the players', () => {
    expect(readings(written('Test Host', 'Enchantment', '{1}', 'Land creatures and/or creatures you control with menace get +1/+1.'))).not.toEqual(['understood']);
  });
});
