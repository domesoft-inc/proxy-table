// The free table says that a library was put in another order, and that a search ended without a
// shuffle. It never says which card, and never refuses.
import { describe, expect, it } from 'vitest';
import { drain, errors, started } from './testkit.js';

const REARRANGES = 'Ann rearranges their library';
const UNSHUFFLED = 'Ann stops searching without shuffling';

/** A started game, and what Ann's messages added to the log as Ben reads it. */
function table() {
  const { game } = started();
  const said = (...messages: Parameters<typeof game.applyMessage>[1][]): string[] => {
    const before = game.viewFor(1).log.length;
    for (const m of messages) game.applyMessage(0, m);
    expect(errors(game, 0)).toEqual([]);
    return game.viewFor(1).log.slice(before);
  };
  return { game, said };
}

describe('what the log says of a library', () => {
  it('a searched card put on top, and the search closed: both are said, without the card or its place', () => {
    const { game, said } = table();
    expect(said({ t: 'look', n: 'all' })).toEqual([expect.stringContaining('searches their library')]);
    const pick = game.viewFor(0).looking[10]!;
    drain(game, 1);
    expect(said({ t: 'move', iid: pick.iid, to: 'library', index: 0 })).toEqual([REARRANGES]);
    expect(said({ t: 'closeLook' })).toEqual([UNSHUFFLED]);
    const sent = JSON.stringify(drain(game, 1));
    expect(sent).not.toMatch(new RegExp(`${pick.ref!.name}(?!\\d)`));
    expect(sent).not.toContain(pick.iid);
  });

  it('a card kept on top and one put on the bottom read the same, so the line does not tell which', () => {
    const { game, said } = table();
    said({ t: 'look', n: 2 });
    const [first, second] = game.viewFor(0).looking;
    expect(said({ t: 'move', iid: first!.iid, to: 'library', index: 0 }, { t: 'move', iid: second!.iid, to: 'library', index: -1 })).toEqual([REARRANGES, REARRANGES]);
  });

  it('closing a look at the top cards says nothing: nobody has to shuffle after one', () => {
    const { said } = table();
    said({ t: 'look', n: 'all' }, { t: 'shuffle' }, { t: 'look', n: 3 });
    expect(said({ t: 'closeLook' })).toEqual([]);
  });

  it('a search that ends in a shuffle is not said to end without one, and closing nothing says nothing', () => {
    const { said } = table();
    said({ t: 'look', n: 'all' });
    expect(said({ t: 'shuffle' }, { t: 'closeLook' })).toEqual(['Ann shuffles their library']);
  });

  it('a search that turns into a look at the top cards ended without a shuffle; searching again goes on', () => {
    const { said } = table();
    said({ t: 'look', n: 'all' });
    expect(said({ t: 'look', n: 'all' })).toEqual([expect.stringContaining('searches their library')]);
    expect(said({ t: 'look', n: 3 })).toEqual([UNSHUFFLED, expect.stringContaining('looks at the top 3 cards')]);
  });

  /** A game with a library of so many cards, the rest of it milled. */
  const small = (size: number) => {
    const { game, said } = table();
    const count = (): number => game.viewFor(0).players[0]!.libraryCount;
    while (count() > size) said({ t: 'mill', n: Math.min(count() - size, 20), to: 'graveyard' });
    return { game, said, next: () => game.viewFor(0).looking[0]!.iid };
  };

  it('a search ends, and is said to, when the last card looked at has been moved', () => {
    const { said, next } = small(2);
    said({ t: 'look', n: 'all' });
    expect(said({ t: 'move', iid: next(), to: 'library', index: -1 })).toEqual([REARRANGES]);
    expect(said({ t: 'move', iid: next(), to: 'library', index: -1 })).toEqual([REARRANGES, UNSHUFFLED]);
    expect(said({ t: 'closeLook' })).toEqual([]);
  });

  it('a search that takes the last card of the library leaves nothing to shuffle', () => {
    const { said, next } = small(1);
    said({ t: 'look', n: 'all' });
    expect(said({ t: 'move', iid: next(), to: 'hand' })).not.toContain(UNSHUFFLED);
  });

  it('a card moved from the hand into the library keeps its own line', () => {
    const { game, said } = table();
    expect(said({ t: 'move', iid: game.viewFor(0).hand[0]!.iid, to: 'library' })).toEqual(['Ann moves a card from hand to the top of their library']);
  });
});
