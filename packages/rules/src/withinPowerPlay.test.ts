import { describe, expect, it } from 'vitest';
import { written, playTable, fight } from './testing/play.js';

const lord = written('Lord', 'Creature — Dragon', '{W}', "Whenever this creature attacks, return target nonland permanent card with mana value X or less from your graveyard to the battlefield, where X is this creature's power.", { pt: '2/2' });
const small = written('Small', 'Artifact', '{2}', '');
const big = written('Big', 'Artifact', '{3}', '');

describe('a mana value no more than its power', () => {
  it('offers only what is small enough', () => {
    const t = playTable({ hands: [[], []], battlefield: [[lord], []], graveyards: [[big, small], []] });
    let legal: unknown[] = [];
    fight(t, [['Lord', 1]], [], (p) => { if (p.body.k === 'targets') legal = p.body.legal[0]!; return undefined; });
    expect(t.sc.find('Small').zone).toBe('battlefield');
    expect(t.sc.find('Big').zone).toBe('graveyard');
  });
});
