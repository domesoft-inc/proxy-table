// What stands in for a destruction is asked about in words of its own, an Aura that is sacrificed for what it enchants among it (CR 614.1a, 616.1).
import { describe, expect, it } from 'vitest';
import { aimAt, both, playedWhole, readCard } from './testing/play.js';
import type { Chooser } from './testing/play.js';
import { basic, placed } from './testing/scenario.js';

const ward = readCard('Test Ward', 'Enchantment — Aura', '{1}', 'Enchant land\nIf enchanted land would be destroyed, instead sacrifice ~ and that land gains indestructible until end of turn.');
const raze = readCard('Test Raze', 'Sorcery', '{0}', 'Destroy target land.');
const take = (words: string, asked: string[][]): Chooser => (p) => {
  if (p.body.k !== 'replacement') return undefined;
  asked.push([...p.body.options]);
  return { k: 'replacement', choice: p.body.options.findIndex((o) => o.startsWith(words)) };
};

describe('an Aura that would be sacrificed for the land it enchants, beside a shield counter', () => {
  it.each([
    ['Sacrifice Test Ward', 'graveyard', 1],
    ['Remove a shield counter', 'battlefield', 0],
  ] as const)('%s', (words, aura, shields) => {
    const asked: string[][] = [];
    const t = playedWhole({ hands: [[raze], []], battlefield: [[], [placed(basic('Forest', 'Test Wood'), { counters: { shield: 1 } }), placed(ward, { attachedTo: 'Test Wood' })]] });
    t.cast(0, 'Test Raze', both(aimAt(['Test Wood']), take(words, asked)));
    expect(asked).toHaveLength(1);
    expect(asked[0]?.some((o) => o.startsWith('Sacrifice Test Ward'))).toBe(true);
    expect([t.sc.find('Test Wood').zone, t.sc.find('Test Ward').zone, t.sc.find('Test Wood').counters.shield ?? 0]).toStrictEqual(['battlefield', aura, shields]);
  });
});
