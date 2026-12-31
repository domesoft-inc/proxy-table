import { describe, expect, it } from 'vitest';
import { written, playTable } from './testing/play.js';

const turn = written('Test Swerve', 'Instant', '{R}', 'As an additional cost to cast this spell, pay 5 life or pay {2}.\nChange the target of target spell or ability with a single target.');
const zap = written('Zaplet', 'Instant', '{R}', 'Zaplet deals 3 damage to any target.');

describe('changing where a spell points, for life or mana (CR 115.7a)', () => {
  it('pays one of the two and moves the damage', () => {
    const t = playTable({ hands: [[turn], [zap]], battlefield: [[], []] });
    t.d.act(0, { t: 'pass' });
    t.put(1, 'Zaplet', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ player: 0 }]] } : undefined));
    const answer = (p: import('./prompts.js').Prompt): import('./prompts.js').Answer | undefined => {
      if (p.body.k === 'targets') return { k: 'targets', chosen: [[p.body.legal[0]!.find((x) => 'obj' in x) ?? { player: 1 }]] };
      return p.body.k === 'modes' ? { k: 'modes', modes: [0] } : undefined;
    };
    t.d.act(1, { t: 'pass' });
    const before = t.sc.state.players[0]!.pool.length;
    t.cast(0, 'Test Swerve', answer);
    t.settle(answer);
    expect(t.sc.state.players.map((p) => p.life)).toEqual([35, 37]);
    expect(before - t.sc.state.players[0]!.pool.length).toBe(1);
  });
});
