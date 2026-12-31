import { describe, expect, it } from 'vitest';
import { written, playTable } from './testing/play.js';
import { chars } from './characteristics.js';

const muddle = written('Muddle', 'Enchantment', '{3}{R}{R}', 'Whenever an artifact, creature, or enchantment enters, its controller chooses target permanent another player controls that shares a card type with it. Exchange control of those permanents.');
const ox = written('Ox', 'Creature — Ox', '{G}', '', { pt: '2/2' });
const elk = written('Elk', 'Creature — Elk', '{G}', '', { pt: '3/3' });
const yak = written('Yak', 'Creature — Yak', '{G}', '', { pt: '1/1' });
const rod = written('Rod', 'Artifact', '{2}', '');

describe('exchanging what entered for something alike (CR 701.12b)', () => {
  it('lets the entering controller choose, among what shares a type', () => {
    const t = playTable({ hands: [[], [elk]], battlefield: [[muddle, ox, rod, yak], []] });
    const oxId = t.sc.id('Ox');
    t.d.act(0, { t: 'pass' });
    let chooser = -1;
    let legal: unknown[] = [];
    t.sc.state.turn.priority = 1;
    t.sc.state.turn.active = 1;
    t.cast(1, 'Elk', (p) => { if (p.body.k !== 'targets') return undefined; chooser = p.seat; legal = p.body.legal[0]!; return { k: 'targets', chosen: [[{ obj: oxId }]] }; });
    expect(legal).toEqual([{ obj: oxId }, { obj: t.sc.id('Yak') }]);
    expect([chooser, chars(t.sc.state, t.sc.lib, oxId).controller, chars(t.sc.state, t.sc.lib, t.sc.id('Elk')).controller]).toEqual([1, 1, 0]);
  });
});
