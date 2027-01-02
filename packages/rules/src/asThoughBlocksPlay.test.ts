// Blocks judged as though a keyword were not there, or were (CR 609.4, 509.1b).
import { describe, expect, it } from 'vitest';
import { basic } from './testing/scenario.js';
import type { CardSpec } from './testing/scenario.js';
import { blockChoices, playTable, readCard, readings, written } from './testing/play.js';

const being = (name: string, text = '') => readCard('Test ' + name, 'Creature — Beast', '{1}', text, '2/2');
/** Which attackers the one creature of the other player may block. */
const blocks = (attacker: CardSpec, blocker: CardSpec, more: CardSpec[] = []): boolean => {
  const t = playTable({ battlefield: [[attacker, ...more], [blocker, basic('Island')]] });
  return Object.values(blockChoices(t, [[attacker.card.name, 1]])).flat().length > 0;
};

describe('as though it did not have the keyword', () => {
  it('lets creatures with that landwalk be blocked, and no other', () => {
    const stop = readCard('Test Current', 'Enchantment', '{U}', "Creatures with islandwalk can be blocked as though they didn't have islandwalk.");
    const all = readCard('Test Post', 'Artifact', '{1}', "Creatures with landwalk abilities can be blocked as though they didn't have those abilities.");
    expect(blocks(being('Diver', 'Islandwalk'), being('Guard'))).toBe(false);
    expect(blocks(being('Diver', 'Islandwalk'), being('Guard'), [stop])).toBe(true);
    expect(blocks(being('Diver', 'Islandwalk'), being('Guard'), [all])).toBe(true);
    // Flying is still flying.
    expect(blocks(being('Diver', 'Flying, islandwalk'), being('Guard'), [stop])).toBe(false);
    expect(blocks(being('Diver', 'Islandwalk'), being('Guard'), [readCard('Test Moss', 'Enchantment', '{U}', "Creatures with swampwalk can be blocked as though they didn't have swampwalk.")])).toBe(false);
  });
});

describe('as though it had the keyword', () => {
  it('blocks creatures with shadow, and the rest as before', () => {
    for (const words of ["~ can block creatures with shadow as though they didn't have shadow.", '~ can block creatures with shadow as though it had shadow.']) {
      expect(blocks(being('Shade', 'Shadow'), being('Guard'))).toBe(false);
      expect(blocks(being('Shade', 'Shadow'), being('Guard', words))).toBe(true);
      expect(blocks(being('Ox'), being('Guard', words))).toBe(true);
    }
  });
  it('blocks one kind of flier', () => {
    const guard = being('Guard', '~ can block Dragons as though it had reach.');
    expect(blocks(readCard('Test Wyrm', 'Creature — Dragon', '{1}', 'Flying', '2/2'), guard)).toBe(true);
    expect(blocks(being('Hawk', 'Flying'), guard)).toBe(false);
  });
  it('two keywords that do not match are not read', () => {
    expect(readings(written('Test Odd', 'Creature — Ox', '{1}', '~ can block creatures with shadow as though they didn\'t have flying.', { pt: '1/1' }))).toEqual(['none']);
  });
});
