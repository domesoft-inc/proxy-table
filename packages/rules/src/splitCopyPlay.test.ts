import { describe, expect, it } from 'vitest';
import { written, playTable } from './testing/play.js';

const ooze = written('Ooze', 'Creature — Ooze', '{G}', "Split — When this creature dies, if it had two or more +1/+1 counters on it, create a token that's a copy of it at the beginning of the next end step. The token enters with half that many +1/+1 counters on it, rounded down.", { pt: '1/1' });
const snip = written('Snip', 'Instant', '{B}', 'Destroy target creature.');

describe('leaving a smaller copy (CR 603.4, 608.2h)', () => {
  it('copies at the end step with half the counters', () => {
    const t = playTable({ hands: [[snip], []], battlefield: [[ooze], []] });
    t.sc.state.objects[t.sc.id('Ooze')]!.counters['+1/+1'] = 5;
    const dead = t.sc.id('Ooze');
    t.cast(0, 'Snip', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: dead }]] } : undefined));
    for (let i = 0; i < 20 && t.sc.state.turn.step !== 'end'; i++) t.d.pass(t.sc.state.turn.priority!);
    t.settle();
    const tokens = t.sc.state.zones.battlefield.map((id) => t.sc.state.objects[id]!);
    expect(tokens.map((o) => [o.kind, o.counters['+1/+1']])).toEqual([['token', 2]]);
  });
});
