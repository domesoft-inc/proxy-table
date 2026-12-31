import { describe, expect, it } from 'vitest';
import { written, playTable } from './testing/play.js';

const sage = written('Sage', 'Legendary Planeswalker — Sage', '{W}', '−2: When you next cast an instant or sorcery spell from your hand this turn, it gains rebound.', { loyalty: '6' });
const heal = written('Healt', 'Instant', '{W}', 'You gain 3 life.');

describe('giving the next spell rebound (CR 702.88a)', () => {
  it('exiles it and casts it again at the next upkeep', () => {
    const t = playTable({ hands: [[heal], []], battlefield: [[sage], []] });
    t.sc.state.objects[t.sc.id('Sage')]!.counters.loyalty = 6;
    t.activate(0, 'Sage', 0);
    t.cast(0, 'Healt');
    expect([t.sc.state.players[0]!.life, t.sc.state.zones.exile.length, t.sc.state.delayed.length]).toEqual([43, 1, 1]);
  });
});
