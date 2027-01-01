import { describe, expect, it } from 'vitest';
import { written, playTable } from './testing/play.js';

const call = written('Call', 'Instant', '{W}', 'Choose any number of target opponents. Create X 1/1 white Human Soldier creature tokens, where X is the number of creatures those opponents control.');
const ox = (tag: string) => written(tag, 'Creature — Ox', '{G}', '', { pt: '2/2' });

describe('as many soldiers as the chosen opponents have creatures', () => {
  it('counts every chosen opponent', () => {
    const t = playTable({ players: 3, hands: [[call], [], []], battlefield: [[], [ox('A'), ox('B')], [ox('C')]] });
    t.cast(0, 'Call', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ player: 1 }, { player: 2 }]] } : undefined));
    expect(t.sc.all('Human Soldier')).toHaveLength(3);
  });
});
