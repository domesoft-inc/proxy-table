import { describe, expect, it } from 'vitest';
import { written, playTable } from './testing/play.js';
import { chars } from './characteristics.js';

const alchemist = written('Alchemist', 'Legendary Planeswalker — Gold', '{B}', '[−2]: Target creature becomes a Treasure artifact with "{T}, Sacrifice this artifact: Add one mana of any color" and loses all other card types and abilities.', { loyalty: '5' });
const bear = written('Bear', 'Creature — Bear', '{1}{G}', 'Flying', { pt: '2/2' });

describe('a creature turned into a Treasure (CR 205.1a)', () => {
  it('is an artifact with only the given ability', () => {
    const t = playTable({ hands: [[], []], battlefield: [[alchemist], [bear]] });
    t.sc.find('Alchemist').counters.loyalty = 5;
    t.activate(0, 'Alchemist', 0, (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: t.sc.id('Bear') }]] } : undefined));
    const d = chars(t.sc.state, t.sc.lib, t.sc.id('Bear'))!;
    expect([d.types, d.subtypes, d.keywords]).toEqual([['artifact'], ['Treasure'], []]);
    expect(d.abilities).toHaveLength(1);
  });
});
