import { expect, it } from 'vitest';
import { tokenNames } from './tokenNames.js';

// The counts the rules reader takes before a token's name: digits and every number word it knows.
it.each([
  ['Create 2 Lucky Coin tokens.', ['Lucky Coin']],
  ['Create 12 tapped Lucky Coin tokens.', ['Lucky Coin']],
  ['Create eleven Lucky Coin tokens.', ['Lucky Coin']],
  ['Create twelve Lucky Coin tokens.', ['Lucky Coin']],
  ['Create thirty Lucky Coin tokens.', ['Lucky Coin']],
  ['Create ninety-nine Lucky Coin tokens.', ['Lucky Coin']],
  ['Create a 2/2 Lucky Coin token.', []],
  ['Create 2 1/1 red Goblin creature tokens.', []],
])('%s', (text, names) => { expect(tokenNames(text)).toStrictEqual(names); });
