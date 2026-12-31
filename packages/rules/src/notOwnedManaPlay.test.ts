import { describe, expect, it } from 'vitest';
import { written, playTable } from './testing/play.js';

const rock = written('Rock', 'Artifact', '{1}', "{T}, Pay 1 life: Add two mana of any one color. Spend this mana only to cast spells you don't own.");
const own = written('Ox', 'Creature — Ox', '{G}{G}', '', { pt: '2/2' });

describe('mana only for spells one does not own (CR 106.6)', () => {
  it('cannot pay for your own card', () => {
    const t = playTable({ hands: [[own], []], battlefield: [[rock], []], pools: ['', ''] });
    let plan: unknown = 'not asked';
    expect(() => t.cast(0, 'Ox', (p) => { if (p.body.k === 'pay') plan = p.body.plan; return undefined; })).toThrow('no default');
    expect(plan).toBeNull();
  });
});
