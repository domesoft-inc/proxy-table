import { describe, expect, it } from 'vitest';
import { written, playTable } from './testing/play.js';
import { chars } from './characteristics.js';

const tide = written('Tide', 'Sorcery', '{U}', "Awaken 3—{4}{U} (If you cast this spell for {4}{U}, also put three +1/+1 counters on target land you control and it becomes a 0/0 Elemental creature with haste. It's still a land.)\nDraw a card.");
const isle = written('Isle', 'Basic Land — Island', '', '');

describe('awaken (CR 702.113a)', () => {
  it('wakes a land for the larger cost', () => {
    const t = playTable({ hands: [[tide], []], battlefield: [[isle], []], libraries: [[written('Card', 'Artifact', '{1}', '')], []], pools: ['UUUUU', ''] });
    t.cast(0, 'Tide', (p) => (p.body.k === 'kicker' ? { k: 'kicker', times: [1] } as never : p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: t.sc.id('Isle') }]] } : undefined));
    const d = chars(t.sc.state, t.sc.lib, t.sc.find('Isle').id);
    expect([d.types.includes('land'), d.types.includes('creature'), d.power, t.sc.state.players[0]!.pool.length]).toEqual([true, true, 3, 0]);
  });
});
