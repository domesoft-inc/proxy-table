// Random token art: a new printing for each token, and every printing sent along with the deck.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { tokenRefFor } from '../ui/viewModel.js';
import { indexCard } from '../testing/tableKit.js';
import { RANDOM_ART, setTokenArt, tokenArtRefs } from './tokenArt.js';

const printings = [{ set: 'AAA', num: '1' }, { set: 'BBB', num: '2' }, { set: 'CCC', num: '3' }];
const card = { ...indexCard('Gremlin', 'Token Creature', '', '', {}), printings: printings.map((p) => ({ ...p, rarity: '' })) };

afterEach(() => {
  setTokenArt({});
  vi.restoreAllMocks();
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
