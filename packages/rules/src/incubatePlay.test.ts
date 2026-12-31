import { describe, expect, it } from 'vitest';
import { written, playTable } from './testing/play.js';
import { chars } from './characteristics.js';

const sweep = written('Sweep', 'Sorcery', '{3}{W}{W}', 'Exile all creatures. Incubate X, where X is the number of creatures exiled this way.');
const ox = written('Ox', 'Creature — Ox', '{G}', '', { pt: '2/2' });
const elk = written('Elk', 'Creature — Elk', '{G}', '', { pt: '2/2' });

describe('a double-faced token from incubate (CR 701.53, 111.10i, 712)', () => {
  it('gets a counter for each creature exiled and transforms into a creature', () => {
    const t = playTable({ hands: [[sweep], []], battlefield: [[ox], [elk]] });
    t.cast(0, 'Sweep');
    const id = t.sc.state.zones.battlefield[0]!;
    const before = chars(t.sc.state, t.sc.lib, id);
    expect([before.name, before.types, t.sc.state.objects[id]!.counters['+1/+1']]).toEqual(['Incubator', ['artifact'], 2]);
    t.d.act(0, { t: 'activate', obj: id, ability: 0 });
    t.settle();
    const after = chars(t.sc.state, t.sc.lib, id);
    expect([after.name, after.types, after.power, after.toughness]).toEqual(['Phyrexian Token', ['artifact', 'creature'], 2, 2]);
  });
});
