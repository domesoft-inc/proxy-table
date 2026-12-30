// Random token art: a new printing for each token, and every printing sent along with the deck.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { identicalCopies, pileKey, tokenRefFor } from '../ui/viewModel.js';
import { indexCard } from '../testing/tableKit.js';
import { RANDOM_ART, setTokenArt, tokenArtRefs, tokenPrintingsFrom } from './tokenArt.js';

const printings = [{ set: 'AAA', num: '1' }, { set: 'BBB', num: '2' }, { set: 'CCC', num: '3' }];
const card = { ...indexCard('Gremlin', 'Token Creature', '', '', {}), printings: printings.map((p) => ({ ...p, rarity: '' })) };

afterEach(() => {
  setTokenArt({});
  vi.restoreAllMocks();
  tokenPrintingsFrom(undefined);
});

describe('random token art', () => {
  it('picks among the printings each time a token is made', () => {
    setTokenArt({ Gremlin: { ...RANDOM_ART, any: printings } });
    const roll = vi.spyOn(Math, 'random');
    roll.mockReturnValue(0);
    expect(tokenRefFor(card)).toEqual({ name: 'Gremlin', set: 'AAA', num: '1' });
    roll.mockReturnValue(0.99);
    expect(tokenRefFor(card)).toEqual({ name: 'Gremlin', set: 'CCC', num: '3' });
  });

  it('sends every printing to a rules game, so that the server can deal them out', () => {
    setTokenArt({ Gremlin: { ...RANDOM_ART, any: printings }, Elf: { set: 'AAA', num: '9' } });
    expect(tokenArtRefs()).toEqual([...printings.map((p) => ({ name: 'Gremlin', ...p })), { name: 'Elf', set: 'AAA', num: '9' }]);
  });
});

describe('random token art sent with a deck', () => {
  it('uses the printings the card has now', () => {
    setTokenArt({ Gremlin: { ...RANDOM_ART, any: printings } });
    tokenPrintingsFrom(() => [{ set: 'DDD', num: '4' }]);
    expect(tokenArtRefs()).toEqual([{ name: 'Gremlin', set: 'DDD', num: '4' }]);
  });

  it('keeps a choice for every token when one has a great many printings', () => {
    const many = Array.from({ length: 500 }, (_, i) => ({ set: 'AAA', num: String(i) }));
    setTokenArt({ Gremlin: { ...RANDOM_ART, any: many }, Elf: { set: 'AAA', num: '9' } });
    const sent = tokenArtRefs();
    expect(sent).toHaveLength(400);
    expect(sent.filter((r) => r.name === 'Elf')).toHaveLength(1);
  });
});

describe('piles of tokens with one name', () => {
  const view = (set: string, iid: string) => ({ iid, ref: { name: 'Gremlin', set, num: set === 'AAA' ? '1' : '2' }, owner: 0, tapped: false, faceDown: false, counters: {}, token: true, commander: false });
  const data = (pt: string) => ({ ...card, pt });
  const index = (second: string) => ({ findCard: (ref: { set: string }) => data(ref.set === 'AAA' ? '1/1' : second), byName: new Map() }) as never;

  it('holds two arts of one token, and not two tokens that only share a name', () => {
    const [a, b] = [view('AAA', 'a'), view('BBB', 'b')];
    expect(pileKey(a, '', false, index('1/1'))).toBe(pileKey(b, '', false, index('1/1')));
    expect(pileKey(a, '', false, index('2/2'))).not.toBe(pileKey(b, '', false, index('2/2')));
    expect(identicalCopies(a, [a, b], {}, index('2/2'))).toEqual(['a']);
  });
});
