import { describe, expect, it } from 'vitest';
import { written, playTable } from './testing/play.js';

const bear = written('Bear', 'Creature — Bear', '{G}', '', { pt: '2/2' });
const libs = [[bear, bear, bear, bear, bear], [bear, bear, bear, bear, bear]];

describe('discards that are counted player by player', () => {
  it('each discards a hand and draws one fewer', () => {
    const deal = written('Deal', 'Sorcery', '{B}', 'Each player discards all the cards in their hand, then draws that many cards minus one.');
    const t = playTable({ hands: [[deal, bear, bear], [bear, bear, bear]], libraries: libs });
    t.cast(0, 'Deal');
    expect([t.sc.state.zones.hand[0]!.length, t.sc.state.zones.hand[1]!.length]).toEqual([1, 2]);
  });

  it('draws for, and drains, only the opponents who had nothing to discard (CR 608.2c)', () => {
    const tax = written('Tax', 'Sorcery', '{B}', "Each opponent discards a card. For each opponent who can't, you draw a card.");
    const wake = written('Wake', 'Sorcery', '{B}', "Each player discards a card. Each opponent who can't loses 3 life.");
    for (const [theirs, drawn, life] of [[[], 1, 37], [[bear], 0, 40]] as const) {
      const t = playTable({ hands: [[tax], [...theirs]], libraries: libs });
      t.cast(0, 'Tax');
      expect(t.sc.state.zones.hand[0]).toHaveLength(drawn);
      const u = playTable({ hands: [[wake], [...theirs]], libraries: libs });
      u.cast(0, 'Wake');
      expect(u.life(1)).toBe(life);
    }
  });

  it('asks the monarch\'s higher price only of the monarch\'s opponents', () => {
    const court = written('Court', 'Sorcery', '{B}', "Each opponent loses 3 life unless they discard a card. If you're the monarch, instead each opponent loses 6 life unless they discard two cards.");
    const t = playTable({ hands: [[court], []] });
    t.cast(0, 'Court');
    expect(t.life(1)).toBe(37);
  });

  it('takes away the opponents\' poison', () => {
    const wash = written('Wash', 'Sorcery', '{B}', 'Each opponent loses all counters.');
    const t = playTable({ hands: [[wash], []] });
    t.sc.state.players[1]!.poison = 4;
    t.cast(0, 'Wash');
    expect(t.sc.state.players[1]!.poison).toBe(0);
  });
});
