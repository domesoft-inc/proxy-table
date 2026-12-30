import { describe, expect, it } from 'vitest';
import { written, playTable } from './testing/play.js';
import { chars } from './characteristics.js';

const core = written('Frame Core', 'Legendary Artifact — Vehicle', '{2}', "{5}, Exile this Vehicle, Exile four other artifact creatures and/or Vehicles you control: Create Frame, a legendary 10/10 Construct artifact creature token with flying, vigilance, trample, lifelink, and haste that's all colors. When that token leaves the battlefield, return all cards exiled with this Vehicle except this card to the battlefield tapped under their owners' control.", { pt: '3/3' });
const bots = [1, 2, 3, 4].map((n) => written('Bot ' + n, 'Artifact Creature — Robot', '{1}', '', { pt: '1/1' }));
const snip = written('Snip', 'Instant', '{B}', 'Destroy target creature.');

describe('combining into one token and coming apart (CR 603.7c, 607.2a)', () => {
  it('returns the four, tapped, when the token leaves', () => {
    const t = playTable({ hands: [[snip], []], battlefield: [[core, ...bots], []] });
    const ids = bots.map((_b, i) => t.sc.id('Bot ' + (i + 1)));
    t.activate(0, 'Frame Core', 0, (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: ids } : undefined));
    const field = () => t.sc.state.zones.battlefield.map((id) => [chars(t.sc.state, t.sc.lib, id).name, t.sc.state.objects[id]!.status.tapped]);
    expect(field()).toEqual([['Mechtitan', false]]);
    const token = t.sc.state.zones.battlefield[0]!;
    t.cast(0, 'Snip', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: token }]] } : undefined));
    expect(field().sort()).toEqual([['Bot 1', true], ['Bot 2', true], ['Bot 3', true], ['Bot 4', true]]);
    expect(t.sc.state.zones.exile.length).toBe(1);
  });
});
