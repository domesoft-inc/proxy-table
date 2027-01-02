// A message that fails half way leaves the table as it was, whichever kind of room it is. The copy
// this is put back from shares the decks with the table and nothing else (state.ts snapshot).
import { describe, expect, it } from 'vitest';
import type { AnyClientMsg } from '@proxytable/shared';
import { Game } from '../game.js';
import type { RulesHost } from './rulesApi.js';
import { snapshot, type GameState } from './state.js';
import { deckFor, errors, joined, keys, started } from './testkit.js';

const stateOf = (game: Game): GameState => (game as unknown as { g: GameState }).g;
const FAILED = ['That action could not be applied.'];

/** Changes every part of the table there is, the decks included. */
function wreck(g: GameState): void {
  const [first, second] = g.table.players;
  g.table.started = !g.table.started;
  g.table.turn = { activeSeat: 1, phase: 'Draw', number: 99 };
  g.table.monarch = 1;
  first!.life = -5;
  first!.counters.poison = 3;
  first!.looking.push('x1');
  first!.revealed.push('x1');
  first!.zones.hand.push({ iid: 'x1', ref: { name: 'Stray', set: '', num: '' }, owner: 0, tapped: false, faceDown: false, counters: {}, token: false, commander: false });
  for (const card of first!.zones.library) card.tapped = true;
  first!.deck = null;
  second!.deck = { cards: [], commanders: [] };
  g.table.players.pop();
}

describe('a message that fails half way', () => {
  it('leaves a free table as it was: a start whose shuffling fails', () => {
    let left = Infinity;
    const game = new Game({
      rng: () => {
        if (left-- <= 0) throw new Error('no more numbers');
        return 0.5;
      },
      newSeatKey: keys(),
    });
    for (const [seat, name] of ['Ann', 'Bob'].entries()) {
      joined(game, name);
      game.applyMessage(seat, deckFor(seat));
    }
    errors(game, 0);
    const before = structuredClone(stateOf(game).table);
    // Ann's library is made and shuffled by then, and Bob's is half way: zones are filled before it fails.
    left = 350;
    game.applyMessage(0, { t: 'start' });
    expect(errors(game, 0)).toEqual(FAILED);
    expect(stateOf(game).table).toEqual(before);
    left = Infinity;
    game.applyMessage(0, { t: 'start' });
    expect(game.started).toBe(true);
  });

  it.each<AnyClientMsg['t']>(['rules', 'rulesOutside', 'rulesActFor', 'rulesWhy', 'rulesCards', 'undo', 'start', 'deck'])('leaves a rules room as it was: %s', (t) => {
    let g!: GameState;
    let failing = false;
    const act = (): void => {
      if (!failing) return;
      wreck(g);
      throw new Error('broken');
    };
    const host: Partial<RulesHost> = { act, outside: act, actFor: act, why: act, cards: act, undo: act, start: act, checkDeck: act, deckChanged: () => {} };
    const game = new Game({ mode: 'rules', rng: () => 0.5, newSeatKey: keys(), rulesHost: (state) => ((g = state), host as RulesHost) });
    for (const [seat, name] of ['Ann', 'Bob'].entries()) {
      joined(game, name);
      game.applyMessage(seat, deckFor(seat));
    }
    errors(game, 0);
    const before = structuredClone(g.table);
    expect(before.players.map((p) => p.deck?.cards.length)).toEqual([60, 60]);
    failing = true;
    for (let i = 0; i < 2; i++) {
      game.applyMessage(0, { t } as AnyClientMsg);
      expect(errors(game, 0)).toEqual(FAILED);
      expect(g.table).toEqual(before);
    }
  });
});

describe('a copy of the table', () => {
  it('is the same as the table and stays so whatever is changed after it', () => {
    const g = stateOf(started().game);
    const full = structuredClone(g.table);
    const copy = snapshot(g.table);
    expect(JSON.stringify(copy)).toBe(JSON.stringify(full));
    wreck(g);
    expect(copy).toEqual(full);
  });
});
