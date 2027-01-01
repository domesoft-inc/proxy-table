// An effect on all the cards of one draw has had its say in whatever one of those draws becomes (CR 614.5).
import { describe, expect, it } from 'vitest';
import { playedWhole, readCard } from './testing/play.js';

const always = readCard('Test Always', 'Enchantment', '{U}', 'If you would draw one or more cards, you draw that many cards plus one instead.');
const price = readCard('Test Price', 'Enchantment', '{U}', 'If you would draw a card while you have no cards in hand, instead you draw two cards and you lose 1 life.');
const ward = readCard('Test Ward', 'Enchantment', '{U}', 'If you would draw a card, you may put a study counter on ~ instead.');
const study = readCard('Test Study', 'Sorcery', '{U}', 'Draw a card.');
const deck = Array.from({ length: 12 }, (_x, i) => readCard('Card ' + i, 'Artifact', '{9}', ''));

describe('"that many cards plus one" with another effect on each card drawn', () => {
  const drawn = (field: typeof deck) => {
    const t = playedWhole({ hands: [[study]], battlefield: [field], libraries: [deck] });
    t.cast(0, 'Test Study');
    return [t.hand(0).length, t.life(0) - (t.sc.state.players[1]?.life ?? 0)];
  };
  it('is not added again to the cards drawn in the place of one', () => {
    expect(drawn([price])).toStrictEqual([2, -1]);
    // Two draws: the first, with an empty hand, is two cards; the second is one.
    expect(drawn([always, price])).toStrictEqual([3, -1]);
  });
  it('is not added again where another effect is declined', () => {
    expect(drawn([ward])).toStrictEqual([1, 0]);
    expect(drawn([always, ward])).toStrictEqual([2, 0]);
  });
});
