import { describe, expect, it } from 'vitest';
import { written, playTable } from './testing/play.js';

const mare = written('Mare', 'Creature — Horse', '{R}', 'Soulbond (You may pair this creature with another unpaired creature when either enters.)\nAs long as Mare is paired with another creature, each of those creatures has "Whenever an opponent casts a spell, put a +1/+1 counter on this creature."', { pt: '3/3' });
const ox = written('Ox', 'Creature — Ox', '{G}', '', { pt: '2/2' });
const page = written('Page', 'Instant', '{G}', 'You gain 1 life.');

describe('pairing two creatures (CR 702.95)', () => {
  it('pairs as the second enters, and both grow when an opponent casts', () => {
    const t = playTable({ hands: [[ox], [page]], battlefield: [[mare], []] });
    t.cast(0, 'Ox', (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.slice(0, 1) } : undefined));
    t.d.act(0, { t: 'pass' });
    t.cast(1, 'Page');
    expect([t.sc.find('Mare').counters['+1/+1'], t.sc.find('Ox').counters['+1/+1']]).toEqual([1, 1]);
  });
});
