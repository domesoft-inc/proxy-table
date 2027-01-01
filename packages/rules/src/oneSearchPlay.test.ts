// Two sentences that search the same library before it is shuffled are one search with one shuffle (CR 701.23h).
import { describe, expect, it } from 'vitest';
import { both, playedWhole, readCard, say } from './testing/play.js';
import type { Chooser } from './testing/play.js';
import { basic, creature } from './testing/scenario.js';

const WATCH = ['Whenever you shuffle your library, you gain 1 life.', 'Whenever you search your library, each opponent loses 1 life.'].map((text, i) => readCard('Test Watch ' + i, 'Enchantment', '{1}', text));
const TWO = 'Search your library for a basic land card and put it onto the battlefield tapped. Search your library and/or graveyard for a creature card, reveal it, put it into your hand, then shuffle.';
/** Takes whichever of these is offered. */
const take = (...names: string[]): Chooser => (p, t) => {
  if (p.body.k !== 'chooseObjects') return undefined;
  return { k: 'chooseObjects', objs: p.body.from.filter((id) => names.includes(t.names([id])[0] as string)).slice(0, 1) };
};
const play = (text: string, choose: Chooser) => {
  const t = playedWhole({ hands: [[readCard('Test Twice', 'Sorcery', '{0}', text)], []], battlefield: [WATCH, []],
    libraries: [[basic('Forest'), creature('Test Sage', '{1}', 1, 1), basic('Island'), creature('Ox A', '{1}', 2, 2)], [basic('Forest')]] });
  t.cast(0, 'Test Twice', choose);
  return t;
};

describe('one search, one shuffle', () => {
  it('of two sentences', () => {
    const t = play(TWO, both(take('Forest', 'Test Sage'), say(true)));
    expect([t.sc.find('Forest', { controller: 0 }).zone, t.names(t.hand(0)), t.life(0), t.life(1)]).toStrictEqual(['battlefield', ['Test Sage'], 41, 39]);
  });
  it('the library is shuffled also when its second half looks only elsewhere', () => {
    const t = play(TWO, both(take('Forest'), say(false)));
    expect([t.life(0), t.life(1)]).toStrictEqual([41, 39]);
  });
  it('two searches with a shuffle after each are two', () => {
    const t = play('Search your library for a basic land card, put it onto the battlefield tapped, then shuffle. Search your library for a creature card, reveal it, put it into your hand, then shuffle.', take('Forest', 'Test Sage'));
    expect([t.life(0), t.life(1)]).toStrictEqual([42, 38]);
  });
});
