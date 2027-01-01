import { describe, expect, it } from 'vitest';
import { written, playTable } from './testing/play.js';
import { chars } from './characteristics.js';

const arch = written('Arch', 'Land', '', 'As this land enters, choose a basic land type.\nThis land is the chosen type in addition to its other types.\nMana abilities of this land cost an additional 1 life to activate.');
const bolt = written('Spark', 'Instant', '{R}', 'You gain 3 life.');

describe('a chosen land type that costs life (CR 305.7, 601.2f)', () => {
  it('has the type, and tapping it costs 1 life', () => {
    const t = playTable({ hands: [[arch, bolt], []], battlefield: [[], []], pools: ['', ''] });
    t.d.act(0, { t: 'playLand', obj: t.sc.id('Arch'), face: 'front' });
    t.settle((p) => (p.body.k === 'chooseType' ? { k: 'chooseType', type: 'Mountain' } : p.body.k === 'modes' ? { k: 'modes', modes: [3] } : undefined));
    expect(chars(t.sc.state, t.sc.lib, t.sc.id('Arch')).subtypes).toContain('Mountain');
    t.cast(0, 'Spark');
    expect(t.sc.state.players[0]!.life).toBe(42);
  });
});
