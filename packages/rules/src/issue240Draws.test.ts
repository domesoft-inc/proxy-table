// The order of two effects on all the cards of one draw (CR 616.1) is asked also where the effect on each single card is an
// ability some permanent is given only once a card is in hand (CR 121.2, 613.1f, 704.5b).
import { describe, expect, it } from 'vitest';
import { playedWhole, readCard } from './testing/play.js';
import type { CardSpec } from './testing/scenario.js';
import { creature } from './testing/scenario.js';

const always = readCard('Test Always', 'Enchantment', '{U}', 'If you would draw one or more cards, you draw that many cards plus one instead.');
const alms = readCard('Test Alms', 'Creature — Spirit', '{W}', 'If an opponent would draw two or more cards, instead you and that player each draw a card.', '3/4');
const study = readCard('Test Study', 'Sorcery', '{U}', 'Draw two cards.');
const ox = creature('Test Ox', '{1}', 2, 2);
const gift = (when: string): CardSpec => readCard('Test Gift', 'Enchantment', '{U}', when + 'creatures you control have "If you would draw a card, draw three cards instead."');
const deck = (n: number) => Array.from({ length: n }, (_x, i) => readCard('Card ' + i, 'Artifact', '{9}', ''));

/** An empty hand as the draw of two begins; the answer names the effect that is to come first. */
const run = (words: RegExp, cards: number, mine: CardSpec[]) => {
  const t = playedWhole({ hands: [[study]], battlefield: [[always, ...mine], [alms]], libraries: [deck(cards), deck(12)] });
  let asked = 0;
  t.cast(0, 'Test Study', (p) => {
    if (p.body.k !== 'replacement') return undefined;
    asked += 1;
    return { k: 'replacement', choice: p.body.options.findIndex((o) => words.test(o)) };
  });
  return [t.hand(0).length, asked, t.sc.state.players[0]?.status];
};

describe('the order of two effects on one draw, with an ability given during it', () => {
  const late = gift('As long as you have one or more cards in hand, ');
  it('is asked where that ability would take more than the library has', () => {
    expect(run(/^Test Always/, 3, [ox, late])).toStrictEqual([1, 1, 'playing']);
    expect(run(/^Test Alms/, 3, [ox, late])).toStrictEqual([0, 1, 'lost']);
  });
  it('is not asked where the library has enough for all of it', () => {
    expect(run(/^Test Always/, 9, [ox, late])).toStrictEqual([4, 0, 'playing']);
  });
});
