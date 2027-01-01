import { describe, expect, it } from 'vitest';
import { written, playTable } from './testing/play.js';

const glass = written('Glass', 'Artifact', '{5}', 'If you would lose the game, instead shuffle your hand, your graveyard, and all permanents you own into your library, then draw seven cards and your life total becomes 20.');
const zap = written('Zaplet', 'Instant', '{R}', 'Target player loses 5 life.');
const fill = Array.from({ length: 10 }, (_x, i) => written('F' + i, 'Sorcery', '{9}', ''));

describe('starting over instead of losing (CR 614.1a)', () => {
  it('draws seven at twenty life', () => {
    const t = playTable({ hands: [[zap], []], battlefield: [[], [glass]], libraries: [[], fill] });
    t.sc.state.players[1]!.life = 3;
    t.cast(0, 'Zaplet', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ player: 1 }]] } : undefined));
    expect([t.sc.state.players[1]!.status, t.life(1), t.sc.state.zones.hand[1]!.length, t.sc.state.zones.battlefield.length]).toEqual(['playing', 20, 7, 0]);
  });
});
