// The effects on all the cards an instruction has a player draw (CR 614.5, 614.11, 616.1): who says which
// comes first, and that the effects of two players cannot hand draws to each other without end.
import { describe, expect, it } from 'vitest';
import { playedWhole, readCard } from './testing/play.js';
import type { Chooser, PlayTable } from './testing/play.js';

const riddle = readCard('Test Riddle', 'Enchantment', '{U}', 'As long as you have one or fewer cards in hand, if you would draw one or more cards, you draw that many cards plus one instead.');
const alms = readCard('Test Alms', 'Creature — Spirit', '{W}', 'If an opponent would draw two or more cards, instead you and that player each draw a card.', '3/4');
const study = readCard('Test Study', 'Sorcery', '{U}', 'Draw two cards.');
const deck = (n: number) => Array.from({ length: n }, (_x, i) => readCard('Card ' + i, 'Artifact', '{9}', ''));
const held = (t: PlayTable): number[] => t.sc.state.players.map((p) => t.hand(p.seat).length);
const first = (words: RegExp, seen: string[][]): Chooser => (p) => {
  if (p.body.k !== 'replacement') return undefined;
  seen.push(p.body.options);
  return { k: 'replacement', choice: p.body.options.findIndex((o) => words.test(o)) };
};

describe('two effects on all the cards of one draw', () => {
  it('the player who draws says which comes first where the library is too small for the most', () => {
    const run = (words: RegExp, cards: number) => {
      const t = playedWhole({ hands: [[study]], battlefield: [[riddle], [alms]], libraries: [deck(cards), deck(9)] });
      const seen: string[][] = [];
      t.cast(0, 'Test Study', first(words, seen));
      return [held(t), seen.length, t.sc.state.players[0]?.status];
    };
    expect(run(/^Test Riddle/, 1)).toStrictEqual([[1, 1], 1, 'playing']);
    expect(run(/^Test Alms/, 1)).toStrictEqual([[0, 1], 1, 'lost']);
    // With cards enough more is plainly better, and nobody is asked.
    expect(run(/^Test Riddle/, 9)).toStrictEqual([[2, 1], 0, 'playing']);
  });
  it('the player who draws says which of two opponents draws the other card', () => {
    const t = playedWhole({ players: 3, hands: [[study]], battlefield: [[], [alms], [{ ...alms, card: { ...alms.card, name: 'Other Alms' } }]], libraries: [deck(9), deck(9), deck(9)] });
    const seen: string[][] = [];
    t.cast(0, 'Test Study', first(/^Other Alms/, seen));
    expect([held(t), seen.length]).toStrictEqual([[1, 0, 1], 1]);
  });
  it('each of them applies once to what came of one draw, whoever draws (CR 614.5)', () => {
    const always = readCard('Test Always', 'Enchantment', '{U}', 'If you would draw one or more cards, you draw that many cards plus one instead.');
    const t = playedWhole({ hands: [[study]], battlefield: [[always, alms], [always, alms]], libraries: [deck(9), deck(9)] });
    t.cast(0, 'Test Study');
    // Seat 0: one, and one more. Seat 1: one and one more shared again, so one; and seat 0 the other half of that.
    expect(held(t)).toStrictEqual([3, 1]);
  });
});
