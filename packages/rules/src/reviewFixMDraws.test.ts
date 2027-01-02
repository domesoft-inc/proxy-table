// The order of two effects on all the cards of one draw (CR 616.1) is asked also where an effect on each single card, which
// does not apply as the draw begins, may turn on with the cards drawn and take more than the library has (CR 704.5b).
import { describe, expect, it } from 'vitest';
import { playedWhole, readCard } from './testing/play.js';
import type { PlayTable } from './testing/play.js';

const always = readCard('Test Always', 'Enchantment', '{U}', 'If you would draw one or more cards, you draw that many cards plus one instead.');
const alms = readCard('Test Alms', 'Creature — Spirit', '{W}', 'If an opponent would draw two or more cards, instead you and that player each draw a card.', '3/4');
const taker = readCard('Test Taker', 'Enchantment', '{U}', 'If an opponent would draw a card, instead that player skips that draw and you draw a card.');
const hoard = readCard('Test Hoard', 'Enchantment', '{U}', 'If you would draw a card while you have a card in hand, draw three cards instead.');
const price = readCard('Test Price', 'Enchantment', '{U}', 'If you would draw a card while you have a card in hand, instead you draw three cards and you lose 1 life.');
const study = readCard('Test Study', 'Sorcery', '{U}', 'Draw two cards.');
const deck = (n: number) => Array.from({ length: n }, (_x, i) => readCard('Card ' + i, 'Artifact', '{9}', ''));
const held = (t: PlayTable): number[] => t.sc.state.players.map((p) => t.hand(p.seat).length);

/** An empty hand as the draw of two begins; the answer names the effect that is to come first. */
const run = (words: RegExp, cards: number, mine: typeof hoard[], theirs: typeof hoard[] = []) => {
  const t = playedWhole({ hands: [[study]], battlefield: [[always, ...mine], [alms, ...theirs]], libraries: [deck(cards), deck(12)] });
  let asked = 0;
  t.cast(0, 'Test Study', (p) => {
    if (p.body.k !== 'replacement') return undefined;
    asked += 1;
    return { k: 'replacement', choice: p.body.options.findIndex((o) => words.test(o)) };
  });
  return [held(t), asked, t.sc.state.players[0]?.status];
};

describe('the order of two effects on one draw, with a third that turns on during it', () => {
  it('is asked where the third would take more than the library has', () => {
    expect(run(/^Test Always/, 3, [hoard])).toStrictEqual([[1, 1], 1, 'playing']);
    expect(run(/^Test Alms/, 3, [hoard])).toStrictEqual([[0, 1], 1, 'lost']);
  });
  it('is not asked where the library has enough for all of it', () => {
    expect(run(/^Test Always/, 9, [hoard])).toStrictEqual([[4, 1], 0, 'playing']);
  });
  it('is asked where the third puts more draws in the place of one', () => {
    expect(run(/^Test Always/, 3, [price])).toStrictEqual([[1, 1], 1, 'playing']);
  });
  it('is asked where each draw goes to another player, for whom more is better', () => {
    expect(run(/^Test Always/, 9, [], [taker])).toStrictEqual([[0, 2], 1, 'playing']);
  });
});
