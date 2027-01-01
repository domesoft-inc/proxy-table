import { describe, expect, it } from 'vitest';
import { written, playTable } from './testing/play.js';

const call = written('Call', 'Sorcery', '{G}', 'You may cast this spell as though it had flash if you pay {2} more to cast it.\nYou gain 3 life.');

describe('paying more to cast early (CR 601.3c)', () => {
  const spent = (step: 'main' | 'upkeep') => {
    const t = playTable({ hands: [[call], []], battlefield: [[], []], pools: ['GGGG', ''] });
    if (step === 'upkeep') t.sc.state.turn.step = 'upkeep';
    t.cast(0, 'Call', () => undefined);
    return 4 - t.sc.state.players[0]!.pool.length;
  };

  it('costs its own price in a main phase and two more outside it', () => {
    expect([spent('main'), spent('upkeep')]).toEqual([1, 3]);
  });
});
