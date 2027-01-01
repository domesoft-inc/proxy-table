import { describe, expect, it } from 'vitest';
import { written, playTable } from './testing/play.js';

const speaker = written('Speaker', 'Creature — Shaman', '{2}{G}', "{T}: Each player's life total becomes the number of creatures they control.", { pt: '2/3' });
const bear = written('Bear', 'Creature — Bear', '{1}{G}', '', { pt: '2/2' });

describe('life totals become creature counts (CR 119.5)', () => {
  it('sets every player', () => {
    const t = playTable({ hands: [[], []], battlefield: [[speaker, bear], [bear]] });
    t.activate(0, 'Speaker', 0);
    expect([t.life(0), t.life(1)]).toEqual([2, 1]);
  });
});
