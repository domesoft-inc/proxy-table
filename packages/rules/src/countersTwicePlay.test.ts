import { describe, expect, it } from 'vitest';
import { written, playTable } from './testing/play.js';

const doubler = written('Doubler', 'Creature — Phyrexian', '{G}', 'If you would put one or more counters on a permanent or player, put twice that many of each of those kinds of counters on that permanent or player instead.', { pt: '3/3' });
const halver = written('Halver', 'Creature — Phyrexian', '{G}', 'If an opponent would put one or more counters on a permanent or player, they put half that many of each of those kinds of counters on that permanent or player instead, rounded down.', { pt: '3/3' });
const grow = written('Grow', 'Sorcery', '{G}', 'Put three +1/+1 counters on target creature.');
const bear = written('Bear', 'Creature — Bear', '{1}{G}', '', { pt: '2/2' });

describe('counters doubled and halved (CR 122.6, 614.1a)', () => {
  const run = (mine: typeof doubler[], theirs: typeof doubler[]): number => {
    const t = playTable({ hands: [[grow], []], battlefield: [[bear, ...mine], theirs] });
    t.cast(0, 'Grow');
    t.settle((p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: t.sc.id('Bear') }]] } : undefined));
    return t.sc.find('Bear').counters['+1/+1'] ?? 0;
  };
  it('doubles your own', () => expect(run([doubler], [])).toBe(6));
  it("halves an opponent's, rounded down", () => expect(run([], [halver])).toBe(1));
});

describe('proliferating twice (CR 701.34)', () => {
  it('adds two counters', () => {
    const twice = written('Twice', 'Creature — Phyrexian', '{U}', 'If you would proliferate, proliferate, then proliferate instead.', { pt: '3/3' });
    const spread = written('Spread', 'Sorcery', '{G}', 'Proliferate.');
    const t = playTable({ hands: [[spread], []], battlefield: [[bear, twice], []] });
    t.sc.state.objects[t.sc.id('Bear')]!.counters['+1/+1'] = 1;
    t.cast(0, 'Spread', (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from } : undefined));
    expect(t.sc.find('Bear').counters['+1/+1']).toBe(3);
  });
});
