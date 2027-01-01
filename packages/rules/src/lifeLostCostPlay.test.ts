import { describe, expect, it } from 'vitest';
import { written, playTable } from './testing/play.js';

const zap = written('Zaplet', 'Instant', '{R}', 'Zaplet deals 3 damage to any target.');
const late = written('Late', 'Sorcery', '{4}{B}', 'This spell costs {1} less to cast for each 1 life your opponents have lost this turn.\nDraw a card.');

describe("a spell made cheaper by what the opponents have lost (CR 601.2f)", () => {
  it('counts every point lost this turn', () => {
    const t = playTable({ hands: [[zap, late], []], libraries: [[written('Rock', 'Artifact', '{1}', '')], []], pools: ['RBR', ''] });
    t.cast(0, 'Zaplet', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ player: 1 }]] } : undefined));
    t.cast(0, 'Late');
    expect(t.hand(0)).toHaveLength(1);
  });
});
