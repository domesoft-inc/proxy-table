// The room settings a player can change in the lobby.
import { describe, expect, it } from 'vitest';
import type { ClientMsg, GameSettings } from '@proxytable/shared';
import type { Game } from './game.js';
import { deckFor, drain, errors, joined, newGame } from './game/testkit.js';

function room(...names: string[]): Game {
  const game = newGame();
  for (const name of names) joined(game, name);
  return game;
}

const change = (game: Game, seat: number, settings: unknown) => game.applyMessage(seat, { t: 'settings', ...(settings as object) } as ClientMsg);
const settings = (game: Game, seat = 0): GameSettings => game.viewFor(seat).settings;
const DEFAULTS = { startingLife: 40, autoUntap: true, autoDraw: true, skipFirstDraw: true };

function start(game: Game): void {
  for (let seat = 0; seat < game.seatStatus().length; seat++) game.applyMessage(seat, deckFor(seat));
  game.applyMessage(0, { t: 'start' });
}

describe('room settings in the lobby', () => {
  it('can be changed by any seated player, and everyone sees the new values', () => {
    const game = room('Ann', 'Bob');
    change(game, 1, { startingLife: 20 });
    expect(errors(game, 1)).toEqual([]);
    for (const seat of [0, 1]) {
      expect(settings(game, seat)).toEqual({ ...DEFAULTS, startingLife: 20 });
    }
    expect(game.viewFor(0).players.map((p) => p.life)).toEqual([20, 20]);
    expect(game.viewFor(0).log.at(-1)).toBe('Bob changed the settings: starting life 20');
  });

  it('let the host alone choose how many can play, never fewer than are seated', () => {
    const game = room('Ann', 'Bob', 'Cat', 'Dan');
    expect(game.join('Eve')).toEqual({ error: 'The room is full.' });
    change(game, 1, { maxPlayers: 8 });
    expect(errors(game, 1)).toEqual(['Only the host (the first seat) can change how many can play.']);
    change(game, 0, { maxPlayers: 8 });
    expect(settings(game, 3).maxPlayers).toBe(8);
    expect(game.viewFor(0).log.at(-1)).toBe('Ann changed the settings: up to 8 players');
    for (const name of ['Eve', 'Fay', 'Gus', 'Hal']) joined(game, name);
    expect(game.join('Ida')).toEqual({ error: 'The room is full.' });
    for (const bad of [1, 9, 2.5, '4', null]) change(game, 0, { maxPlayers: bad });
    expect(errors(game, 0)).toEqual(Array(5).fill('Malformed settings.'));
    change(game, 0, { maxPlayers: 6 });
    expect(errors(game, 0)).toEqual(['8 players are already seated.']);
    expect(settings(game).maxPlayers).toBe(8);
    start(game);
    expect(game.viewFor(7).players.map((p) => p.handCount)).toEqual(Array(8).fill(7));
  });

  it('changes only what is named, and logs only what really changed', () => {
    const game = room('Ann', 'Bob');
    change(game, 0, { startingLife: 30 });
    change(game, 0, { autoDraw: false });
    expect(settings(game)).toEqual({ ...DEFAULTS, startingLife: 30, autoDraw: false });
    expect(game.viewFor(0).log.at(-1)).toBe('Ann changed the settings: automatic draw off');
    const lines = game.viewFor(0).log.length;
    change(game, 0, { startingLife: 30, autoUntap: true });
    expect(game.viewFor(0).log).toHaveLength(lines);
  });

  it('are what the started game is played with', () => {
    const game = room('Ann', 'Bob');
    change(game, 0, { startingLife: 20, autoDraw: false, autoUntap: false, skipFirstDraw: false });
    start(game);
    expect(game.viewFor(0).players.map((p) => p.life)).toEqual([20, 20]);
    const first = game.viewFor(0).turn!.activeSeat;
    game.applyMessage(first, { t: 'passTurn' });
    expect(game.viewFor(1 - first).hand).toHaveLength(7); // no automatic draw
    expect(settings(game)).toEqual({ startingLife: 20, autoUntap: false, autoDraw: false, skipFirstDraw: false });
  });

  it('are refused once the game has started', () => {
    const game = room('Ann', 'Bob');
    start(game);
    drain(game, 0);
    change(game, 0, { startingLife: 20 });
    expect(errors(game, 0)).toEqual(['Settings can only be changed before the game starts.']);
    expect(settings(game).startingLife).toBe(40);
    expect(game.viewFor(0).players[0]!.life).toBe(40);
  });

  it.each([
    { startingLife: 0 },
    { startingLife: 1001 },
    { startingLife: 1.5 },
    { startingLife: '20' },
    { autoUntap: 'no' },
    { autoDraw: 0 },
    { skipFirstDraw: null },
    { startingLife: 20, autoDraw: 'off' },
    {},
  ])('are refused, changing nothing, when malformed: %j', (bad) => {
    const game = room('Ann', 'Bob');
    drain(game, 0);
    change(game, 0, bad);
    expect(errors(game, 0)).toEqual(['Malformed settings.']);
    expect(settings(game)).toEqual(DEFAULTS);
  });

  it('come from nobody without a seat', () => {
    const game = room('Ann');
    change(game, 3, { startingLife: 20 });
    expect(settings(game).startingLife).toBe(40);
  });
});

describe('the first player skipping the first draw', () => {
  it('is on for any number of players, unless someone chose otherwise', () => {
    const game = room();
    const skips = ['Ann', 'Bob', 'Cat', 'Dee'].map((name) => {
      joined(game, name);
      return settings(game).skipFirstDraw;
    });
    expect(skips).toEqual([true, true, true, true]);
    game.removeSeat(3);
    game.removeSeat(2);
    expect(settings(game).skipFirstDraw).toBe(true);
  });

  it('keeps an explicit choice whatever the number of players', () => {
    const on = room('Ann', 'Bob', 'Cat');
    change(on, 0, { skipFirstDraw: false });
    change(on, 0, { skipFirstDraw: true });
    on.join('Dee');
    expect(settings(on).skipFirstDraw).toBe(true);
    expect(on.viewFor(0).log).toContain('Ann changed the settings: first player skips the first draw');

    const off = room('Ann', 'Bob');
    change(off, 0, { skipFirstDraw: false });
    off.join('Cat');
    off.removeSeat(2);
    expect(settings(off).skipFirstDraw).toBe(false);
    expect(off.viewFor(0).log).toContain('Ann changed the settings: first player draws on the first turn');
  });
});
