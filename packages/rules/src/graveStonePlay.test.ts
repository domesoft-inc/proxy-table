import { describe, expect, it } from 'vitest';
import { written, playTable } from './testing/play.js';

const stone = written('Grave Stone', 'Artifact', '{2}', 'If a nontoken creature an opponent controls would die, instead exile it and you gain 2 life.\n{T}: Put target creature card exiled with this artifact onto the battlefield tapped under your control with two additional +1/+1 counters on it.');
const bear = written('Bear', 'Creature — Bear', '{1}{G}', '', { pt: '2/2' });
const slay = written('Slaylet', 'Instant', '{B}', 'Destroy target creature.');

describe('a creature exiled instead of dying, and called back (CR 614.6, 607.2a)', () => {
  it('gains life, then returns under the other control with the counters', () => {
    const t = playTable({ hands: [[slay], []], battlefield: [[stone], [bear]] });
    t.cast(0, 'Slaylet', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: t.sc.id('Bear') }]] } : undefined));
    expect(t.sc.find('Bear').zone).toBe('exile');
    expect(t.life(0)).toBe(42);
    t.activate(0, 'Grave Stone', 1, (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: t.sc.id('Bear') }]] } : undefined));
    t.settle();
    const back = t.sc.find('Bear');
    expect([back.zone, back.controller, back.status.tapped, back.counters['+1/+1']]).toEqual(['battlefield', 0, true, 2]);
  });
});
