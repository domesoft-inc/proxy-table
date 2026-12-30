import { describe, expect, it } from 'vitest';
import { engineReader } from './reading.js';
import { card, setFile } from './testKit.js';

describe('how the game reads a card', () => {
  const flyer = card('Alpha Ox', { text: 'Flying' });
  const odd = card('Beta Imp', { text: 'Everyone swaps chairs and hums a tune.' });
  const read = engineReader(setFile(flyer, odd));

  it('says which it does itself and which are left to the players', () => {
    expect(read(flyer)?.group).toBe('auto');
    expect(read(odd)?.group).toBe('hand');
    expect(read(odd)?.report.abilities[0]).toMatchObject({ conf: 'none', reads: null });
  });
});
