import { describe, expect, it } from 'vitest';
import { written, playTable } from './testing/play.js';
import { chars } from './characteristics.js';

const limb = written('Limb', 'Enchantment', '{G}', "All Forests and all Saprolings are 1/1 green Saproling creatures and Forest lands in addition to their other types. (They're affected by summoning sickness.)");
const wood = written('Wood', 'Basic Land — Forest', '', '');
const shroom = written('Shroom', 'Creature — Saproling', '{G}', '', { pt: '3/3' });

describe('lands and tokens made both (CR 613.1d)', () => {
  it('makes a Forest a creature and a Saproling a Forest', () => {
    const t = playTable({ hands: [[], []], battlefield: [[limb, wood, shroom], []] });
    const of = (name: string) => chars(t.sc.state, t.sc.lib, t.sc.id(name));
    expect([of('Wood').types.includes('creature'), of('Wood').power, of('Wood').colors]).toEqual([true, 1, ['G']]);
    expect([of('Shroom').types.includes('land'), of('Shroom').subtypes.includes('Forest'), of('Shroom').power]).toEqual([true, true, 1]);
  });
});
