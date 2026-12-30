import { describe, expect, it } from 'vitest';
import { written, playTable } from './testing/play.js';

const twist = written('Twist', 'Instant', '{U}', "Exile target permanent you control. Return that card to the battlefield under its owner's control at the beginning of the next end step. If it enters as a creature, it enters with an additional +1/+1 counter on it.");
const bear = written('Bear', 'Creature — Bear', '{1}{G}', '', { pt: '2/2' });
const rock = written('Rock', 'Artifact', '{1}', '');

describe('a flicker that rewards only a creature (CR 603.7)', () => {
  it.each([['Bear', 1], ['Rock', 0]] as const)('%s comes back with %i counters', (name, counters) => {
    const t = playTable({ hands: [[twist], []], battlefield: [[bear, rock], []] });
    t.cast(0, 'Twist', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: t.sc.id(name) }]] } : undefined));
    expect(t.sc.find(name).zone).toBe('exile');
    t.d.run((s) => s.zones.battlefield.length === 2, 400);
    expect([t.sc.find(name).zone, t.sc.find(name).counters['+1/+1'] ?? 0]).toEqual(['battlefield', counters]);
  });
});
