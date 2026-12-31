import { describe, expect, it } from 'vitest';
import { written, playTable } from './testing/play.js';

const spark = written('Spark', 'Legendary Planeswalker — Equipment', '{4}', 'As long as Spark is attached to a creature, Spark can\'t be attacked and has "Whenever equipped creature deals combat damage during your turn, put that many loyalty counters on Spark."\n+1: Attach Spark to up to one target creature you control. Put a +1/+1 counter on that creature.', { loyalty: '4' });
const ox = written('Ox', 'Creature — Ox', '{G}', '', { pt: '2/2' });

describe('a planeswalker that is equipment', () => {
  it('attaches and puts the counter on that creature', () => {
    const t = playTable({ hands: [[], []], battlefield: [[spark, ox], []] });
    t.sc.state.objects[t.sc.id('Spark')]!.counters.loyalty = 4;
    t.activate(0, 'Spark', 2, (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: t.sc.id('Ox') }]] } : undefined));
    t.settle();
    expect([t.sc.find('Spark').attachedTo, t.sc.find('Ox').counters['+1/+1'], t.sc.find('Spark').counters.loyalty]).toEqual([{ obj: t.sc.id('Ox') }, 1, 5]);
  });
});

describe('its static halves', () => {
  it('are both read', () => {
    expect(spark.extra.every((a) => a.conf === 'understood')).toBe(true);
  });
});
