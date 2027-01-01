import { describe, expect, it } from 'vitest';
import { written, playTable } from './testing/play.js';
import { chars } from './characteristics.js';

const guide = written('Guide', 'Creature — Dragon', '{W}', "Backup 1 (When this creature enters, put a +1/+1 counter on target creature. If that's another creature, it gains the following abilities until end of turn.)\nFlying", { pt: '3/3' });
const ox = written('Ox', 'Creature — Ox', '{G}', '', { pt: '2/2' });

describe('backup (CR 702.165)', () => {
  it('counters another creature and lends it the rest', () => {
    const t = playTable({ hands: [[guide], []], battlefield: [[ox], []] });
    t.cast(0, 'Guide', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: t.sc.id('Ox') }]] } : undefined));
    const d = chars(t.sc.state, t.sc.lib, t.sc.id('Ox'));
    expect([t.sc.find('Ox').counters['+1/+1'], d.keywords.includes('flying')]).toEqual([1, true]);
  });
});
