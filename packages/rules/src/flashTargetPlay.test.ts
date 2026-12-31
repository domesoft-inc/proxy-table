import { describe, expect, it } from 'vitest';
import { written, playTable } from './testing/play.js';

const ward = written('Ward', 'Enchantment — Aura', '{W}', 'You may cast this spell as though it had flash if it targets a commander.\nEnchant creature');
const ox = written('Ox', 'Creature — Ox', '{G}', '', { pt: '2/2' });
const chief = written('Chief', 'Legendary Creature — Ox', '{G}', '', { pt: '2/2' });

describe('flash only onto a commander', () => {
  it('offers only commanders outside a main phase', () => {
    const t = playTable({ hands: [[ward], []], battlefield: [[ox, chief], []] });
    const card = t.sc.state.cards[t.sc.state.objects[t.sc.id('Chief')]!.card!]!;
    card.commander = true;
    t.sc.state.turn.step = 'upkeep';
    let offered = 0;
    t.cast(0, 'Ward', (p) => { if (p.body.k !== 'targets') return undefined; offered = p.body.legal[0]!.length; return { k: 'targets', chosen: [[{ obj: t.sc.id('Chief') }]] }; });
    expect(offered).toBe(1);
  });
});
