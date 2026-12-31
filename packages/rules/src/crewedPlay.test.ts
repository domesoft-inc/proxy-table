import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { written, playTable } from './testing/play.js';

const first = written('Walker', 'Artifact — Vehicle', '{2}', 'Whenever this Vehicle becomes crewed, up to one other target Vehicle you control becomes an artifact creature until end of turn.\nCrew 1', { pt: '3/4' });
const other = written('Cart', 'Artifact — Vehicle', '{2}', 'Crew 3', { pt: '4/4' });
const pilot = written('Pilot', 'Creature — Pilot', '{1}', '', { pt: '2/2' });

describe('a Vehicle that wakes another when it is crewed', () => {
  it('makes the other one a creature', () => {
    const t = playTable({ hands: [[], []], battlefield: [[first, other, pilot], []] });
    t.activate(0, 'Walker', chars(t.sc.state, t.sc.lib, t.sc.id('Walker')).abilities.findIndex((a) => a.origin.k === 'rule'), (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: [t.sc.id('Pilot')] } : p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: t.sc.id('Cart') }]] } : undefined));
    t.settle((p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: t.sc.id('Cart') }]] } : undefined));
    expect(chars(t.sc.state, t.sc.lib, t.sc.id('Cart')).types).toContain('creature');
  });
});
