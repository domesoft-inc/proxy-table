import { describe, expect, it } from 'vitest';
import { aimAt, both, written, playTable, fight } from './testing/play.js';

const lord = written('Lord', 'Creature — Dragon', '{W}', "Whenever this creature attacks, return target nonland permanent card with mana value X or less from your graveyard to the battlefield, where X is this creature's power.", { pt: '2/2' });
const small = written('Small', 'Artifact', '{2}', '');
const tiny = written('Tiny', 'Artifact', '{1}', '');
const big = written('Big', 'Artifact', '{3}', '');

describe('a mana value no more than its power', () => {
  it('offers only what is small enough', () => {
    const t = playTable({ hands: [[], []], battlefield: [[lord], []], graveyards: [[big, small, tiny], []] });
    let legal: string[] = [];
    fight(t, [['Lord', 1]], [], both((p) => { if (p.body.k === 'targets') legal = t.names(p.body.legal[0]!.flatMap((x) => ('obj' in x ? [x.obj] : []))); return undefined; }, aimAt(['Small'])));
    expect([...legal].sort()).toStrictEqual(['Small', 'Tiny']);
    expect(t.sc.find('Small').zone).toBe('battlefield');
    expect(t.sc.find('Big').zone).toBe('graveyard');
  });
});
