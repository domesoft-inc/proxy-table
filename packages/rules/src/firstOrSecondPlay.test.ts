import { describe, expect, it } from 'vitest';
import { written, playTable } from './testing/play.js';

const bank = written('Teller', 'Creature — Ogre', '{3}{R}', 'Whenever another creature you control enters, create a Treasure token if this is the first or second time this ability has resolved this turn. Otherwise, you may pay {X}. When you do, this creature deals X damage to any target.', { pt: '4/3' });
const ox = (tag: string) => written(tag, 'Creature — Ox', '{G}', '', { pt: '1/1' });

describe('the first or second time it resolves', () => {
  it('makes a Treasure twice and not the third time', () => {
    const t = playTable({ hands: [[ox('A'), ox('B'), ox('C')], []], battlefield: [[bank], []] });
    for (const n of ['A', 'B', 'C']) t.cast(0, n);
    expect(t.sc.all('Treasure')).toHaveLength(2);
  });
});
