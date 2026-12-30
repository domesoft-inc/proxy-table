import { describe, expect, it } from 'vitest';
import { written, playTable } from './testing/play.js';

const giver = written('Giver', 'Sorcery', '{G}', 'Choose a player. They put two +1/+1 counters on a creature they control. Choose a second player to draw a card. Then choose a third player to create two Treasure tokens.');
const ox = written('Ox', 'Creature — Ox', '{G}', '', { pt: '2/2' });
const fill = Array.from({ length: 4 }, (_x, i) => written('F' + i, 'Sorcery', '{9}', ''));

describe('three different players in turn', () => {
  it('counters, a card, then Treasures', () => {
    const t = playTable({ players: 3, hands: [[giver], [], []], battlefield: [[], [ox], []], libraries: [[], [], fill] });
    const order = [1, 2, 0];
    let n = 0;
    t.cast(0, 'Giver', (p) => (p.body.k === 'choosePlayer' ? { k: 'choosePlayer', seat: order[n++]! } : undefined));
    expect([t.sc.find('Ox').counters['+1/+1'], t.sc.state.zones.hand[2]!.length, t.sc.state.zones.battlefield.length]).toEqual([2, 1, 3]);
  });
});
