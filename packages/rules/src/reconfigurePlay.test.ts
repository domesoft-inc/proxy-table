import { describe, expect, it } from 'vitest';
import { written, playTable } from './testing/play.js';
import { chars } from './characteristics.js';

const cub = written('Cub', 'Artifact Creature — Equipment Cat', '{W}', "Reconfigure {2} ({2}: Attach to target creature you control; or unattach from a creature. Reconfigure only as a sorcery. While attached, this isn't a creature.)\nEquipped creature gets +1/+1.", { pt: '1/1' });
const ox = written('Ox', 'Creature — Ox', '{G}', '', { pt: '2/2' });

describe('reconfigure (CR 702.151)', () => {
  it('attaches, stops being a creature, and comes off again', () => {
    const t = playTable({ hands: [[], []], battlefield: [[cub, ox], []] });
    const creature = () => chars(t.sc.state, t.sc.lib, t.sc.id('Cub')).types.includes('creature');
    const size = () => chars(t.sc.state, t.sc.lib, t.sc.id('Ox')).power;
    t.activate(0, 'Cub', 0, (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: t.sc.id('Ox') }]] } : undefined));
    t.settle();
    expect([creature(), size(), t.sc.find('Cub').attachedTo]).toEqual([false, 3, { obj: t.sc.id('Ox') }]);
    t.activate(0, 'Cub', 1);
    t.settle();
    expect([creature(), size(), t.sc.find('Cub').attachedTo]).toEqual([true, 2, null]);
  });
});
