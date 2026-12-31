import { describe, expect, it } from 'vitest';
import { written, playTable } from './testing/play.js';

const thief = written('Thief', 'Creature — Vampire', '{B}', 'As this creature enters, remove all counters from all permanents. This creature enters with a +1/+1 counter on it for each counter removed this way.', { pt: '1/1' });
const bear = written('Bear', 'Creature — Bear', '{1}{G}', '', { pt: '2/2' });

describe('a creature that takes every counter as it enters (CR 614.1c)', () => {
  it('moves them onto itself', () => {
    const t = playTable({ hands: [[thief], []], battlefield: [[bear], [written('Ox', 'Creature — Ox', '{G}', '', { pt: '3/3' })]] });
    t.sc.find('Bear').counters['+1/+1'] = 2;
    t.sc.find('Ox').counters.charge = 3;
    t.cast(0, 'Thief');
    expect([t.sc.find('Thief').counters['+1/+1'], t.sc.find('Bear').counters['+1/+1'] ?? 0, t.sc.find('Ox').counters.charge ?? 0]).toEqual([5, 0, 0]);
  });
});
