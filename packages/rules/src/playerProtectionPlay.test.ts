import { describe, expect, it } from 'vitest';
import { written, playTable } from './testing/play.js';

const veil = written('Veil', 'Instant', '{W}', "Until your next turn, your life total can't change and you gain protection from everything. All permanents you control phase out.");
const zap = written('Zaplet', 'Instant', '{R}', 'Zaplet deals 3 damage to any target.');
const drain = written('Drain', 'Sorcery', '{B}', 'Each opponent loses 5 life.');
const ox = written('Ox', 'Creature — Ox', '{G}', '', { pt: '2/2' });

describe('protection from everything for a player (CR 702.16j)', () => {
  it('cannot be targeted or lose life, and permanents are gone', () => {
    const t = playTable({ hands: [[veil], [zap, drain]], battlefield: [[ox], []] });
    t.cast(0, 'Veil');
    expect(t.sc.state.players[0]!.life).toBe(40);
    expect(t.sc.state.phased ?? []).toHaveLength(1);
    let legal: unknown[] = [];
    t.d.act(0, { t: 'pass' });
    t.cast(1, 'Zaplet', (p) => { if (p.body.k !== 'targets') return undefined; legal = p.body.legal[0]!; return { k: 'targets', chosen: [[{ player: 1 }]] }; });
    expect(legal).not.toContainEqual({ player: 0 });
    t.sc.state.turn.active = 1;
    t.sc.state.turn.priority = 1;
    t.cast(1, 'Drain');
    expect(t.life(0)).toBe(40);
  });
});
