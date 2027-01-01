import { describe, expect, it } from 'vitest';
import { written, playTable } from './testing/play.js';

const husk = written('Husk', 'Artifact — Equipment', '{1}', 'Whenever this Equipment becomes unattached from a permanent, sacrifice that permanent.\nEquip {1}');
const ox = written('Ox', 'Creature — Ox', '{G}', '', { pt: '2/2' });
const elk = written('Elk', 'Creature — Elk', '{G}', '', { pt: '2/2' });
const smash = written('Smashlet', 'Instant', '{R}', 'Destroy target artifact.');

const worn = () => {
  const t = playTable({ hands: [[smash], []], battlefield: [[husk, ox, elk], []] });
  t.activate(0, 'Husk', 2, (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: t.sc.id('Ox') }]] } : undefined));
  return t;
};

describe('a permanent sacrificed when its Equipment comes off (CR 701.3d)', () => {
  it('when it moves to another creature', () => {
    const t = worn();
  t.activate(0, 'Husk', 2, (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: t.sc.id('Elk') }]] } : undefined));
    expect([t.sc.find('Ox').zone, t.sc.find('Elk').zone]).toEqual(['graveyard', 'battlefield']);
  });

  it('when the Equipment is destroyed', () => {
    const t = worn();
    t.cast(0, 'Smashlet', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: t.sc.id('Husk') }]] } : undefined));
    expect(t.sc.find('Ox').zone).toBe('graveyard');
  });
});
