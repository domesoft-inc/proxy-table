import { expect, it } from 'vitest';
import { tokenNames } from './tokenNames.js';

// How a token comes onto the battlefield is no part of its name, wherever the text says it.
it.each([
  ['Create a Lucky Coin token.', ['Lucky Coin']],
  ['Create a tapped Lucky Coin token.', ['Lucky Coin']],
  ['Create a tapped and attacking Lucky Coin token.', ['Lucky Coin']],
  ['Create two tapped and attacking Lucky Coin tokens.', ['Lucky Coin']],
  ['Create a Lucky Coin token that\'s tapped and attacking.', ['Lucky Coin']],
  ['Create a tapped and attacking 1/1 red Goblin creature token.', []],
])('%s', (text, names) => { expect(tokenNames(text)).toStrictEqual(names); });
