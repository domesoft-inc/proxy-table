import { describe, expect, it } from 'vitest';
import { written, playTable } from './testing/play.js';

const gate = written('Arch', 'Land', '', '{T}: Choose a player with the most life or tied for most life. That player loses 1 life.');

describe('a player with the most life is chosen', () => {
  it('offers only them', () => {
    const t = playTable({ players: 3, hands: [[], [], []], battlefield: [[gate], [], []] });
    t.sc.state.players[0]!.life = 10;
    t.sc.state.players[1]!.life = 30;
    t.activate(0, 'Arch', 0);
    expect([t.life(0), t.life(1), t.life(2)]).toEqual([10, 30, 39]);
  });
});
