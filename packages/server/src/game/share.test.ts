// Passing a deck list to another player: only the one named is sent it.
import { describe, expect, it } from 'vitest';
import { drain, errors, newGame } from './testkit.js';

const deck = { name: 'Zz Deck', format: 'commander', comments: '', entries: [{ name: 'Zz Card', set: 'ZZ', num: '7', count: 3, zone: 'main' as const }] };

describe('sending a deck to a player', () => {
  const room = () => {
    const game = newGame();
    for (const who of ['Ann', 'Bea', 'Cal']) game.join(who);
    for (const seat of [0, 1, 2]) drain(game, seat);
    return game;
  };

  it('reaches that player alone, with its printings', () => {
    const game = room();
    game.applyMessage(0, { t: 'shareDeck', to: 1, deck });
    expect(drain(game, 1).filter((m) => m.t === 'sharedDeck')).toEqual([{ t: 'sharedDeck', from: 'Ann', deck }]);
    expect(drain(game, 2).filter((m) => m.t === 'sharedDeck')).toEqual([]);
  });

  it('refuses yourself, an empty seat and a list that does not read', () => {
    const game = room();
    game.applyMessage(0, { t: 'shareDeck', to: 0, deck });
    game.applyMessage(0, { t: 'shareDeck', to: 3, deck });
    game.applyMessage(0, { t: 'shareDeck', to: 1, deck: { ...deck, entries: [{ ...deck.entries[0]!, count: 0 }] } });
    expect(errors(game, 0).length).toBe(3);
    expect(drain(game, 1).filter((m) => m.t === 'sharedDeck')).toEqual([]);
  });
});
