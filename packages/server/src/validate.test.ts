import { describe, expect, it } from 'vitest';
import type { CardRef, ClientMsg } from '@proxytable/shared';
import { Game } from './game.js';
import { cardRef, seatIn } from './validate.js';
import { rulesRegistry } from './game/rules/testkit.js';
import { sit } from './testkit.js';

/** One seated player whose game has started with the given deck. */
function solo(deck: CardRef[] = [], commanders: CardRef[] = []): Game {
  const game = new Game({ rng: () => 0, newSeatKey: () => 'key' });
  game.join('Ann');
  game.applyMessage(0, { t: 'deck', cards: deck, commanders });
  game.applyMessage(0, { t: 'start' });
  return game;
}

/** The message as the server receives it: through JSON, like the websocket. */
const wire = (m: ClientMsg): ClientMsg => JSON.parse(JSON.stringify(m)) as ClientMsg;

describe('a seat number from a client', () => {
  it('is one a table can have, or none at all', () => {
    expect([0, 1, 3].map(seatIn)).toEqual([0, 1, 3]);
    expect([4, -1, 1.5, NaN, '0', null, undefined, {}, [0], true].map(seatIn)).toEqual(Array(10).fill(null));
  });

  it('anything else rings, whispers to, changes and lays a mat for nobody', () => {
    const { reg } = rulesRegistry();
    const room = reg.create('JUNK', 'rules')!;
    const [ann, bob] = [sit(room, 'Ann'), sit(room, 'Bob')];
    expect(room.commandBot(0, { t: 'bot', op: 'add' })).toBeNull();
    const host = Object.assign(ann, { playmat: { wants: true, bucket: { take: () => true } } });
    for (const seat of [7, -1, 1.5, '1', '2', null, undefined, {}, [2]]) {
      room.ding(0, seat);
      expect(room.whisper(0, 'Ann', ann, { to: seat, text: 'psst' })).toBe('That player is not here to whisper to.');
      expect(room.commandBot(0, { t: 'bot', op: 'remove', seat })).toBe('There is no computer player in that seat.');
      expect(room.layBotMat(host as never, 0, { seat, mat: null })).not.toBeNull();
    }
    expect(bob.of('cue')).toEqual([]);
    expect(bob.of('whisper')).toEqual([]);
    // The seats themselves still work: Bob is in 1, the computer player in 2.
    room.ding(0, 1);
    expect(bob.of('cue')).toHaveLength(1);
    expect(room.whisper(0, 'Ann', ann, { to: 1, text: 'psst' })).toBeNull();
    expect(room.whisper(0, 'Ann', ann, { to: 2, text: 'psst' })).not.toBeNull();
    expect(room.layBotMat(host as never, 0, { seat: 2, mat: null })).toBeNull();
    expect(room.commandBot(0, { t: 'bot', op: 'remove', seat: 2 })).toBeNull();
    reg.dispose();
  });
});

describe('card names are kept as written', () => {
  // Cockatrice tells same-named tokens apart only by trailing spaces.
  it('round-trips a token name with trailing spaces', () => {
    const game = solo();
    for (const name of ['Angel Token', 'Angel Token ', 'Angel Token  ']) {
      game.applyMessage(0, wire({ t: 'token', ref: { name, set: '', num: '' } }));
    }
    const names = game.viewFor(0).players[0]!.zones.battlefield.map((c) => c.ref?.name);
    expect(names).toEqual(['Angel Token', 'Angel Token ', 'Angel Token  ']);
  });

  it('keeps trailing spaces on deck and commander names', () => {
    const game = solo([{ name: 'Sol Ring  ', set: '', num: '' }], [{ name: 'Captain ', set: '', num: '' }]);
    expect(game.viewFor(0).hand.map((c) => c.ref?.name)).toEqual(['Sol Ring  ']);
    expect(game.viewFor(0).players[0]!.zones.command.map((c) => c.ref?.name)).toEqual(['Captain ']);
  });

  it('still removes a commander from the library when the two lines differ only in spaces', () => {
    const game = solo([{ name: 'Captain ', set: '', num: '' }], [{ name: 'Captain', set: '', num: '' }]);
    const me = game.viewFor(0).players[0]!;
    expect([me.libraryCount, me.handCount]).toEqual([0, 0]);
  });

  it('still replaces control characters, rejects blank names and trims set and number', () => {
    expect(cardRef({ name: 'A\nB\u0000', set: ' TST ', num: ' 7 ' })).toEqual({ name: 'A B ', set: 'TST', num: '7' });
    for (const name of ['', '   ', '\n\t', 'x'.repeat(201), 5, undefined]) expect(cardRef({ name })).toBeNull();
  });
});
