// The free table: a card can be attached to any permanent on the table, anyone's.
import { describe, expect, it } from 'vitest';
import { errors, expectRefused, handCard, me, ref, started } from './testkit.js';
import type { Game } from '../game.js';

const play = (game: Game, seat: number): string => {
  game.applyMessage(seat, { t: 'move', iid: handCard(game, seat).iid, to: 'battlefield' });
  return me(game.viewFor(seat)).zones.battlefield.at(-1)!.iid;
};
const card = (game: Game, seat: number, iid: string, viewer = 0) => me(game.viewFor(viewer), seat).zones.battlefield.find((c) => c.iid === iid)!;

function table() {
  const { game } = started();
  return { game, aura: play(game, 0), theirs: play(game, 1) };
}

describe('attaching on the free table', () => {
  it('puts your card on another player\'s permanent, seen by everyone, and takes it off again', () => {
    const { game, aura, theirs } = table();
    game.applyMessage(0, { t: 'attach', iid: aura, to: theirs });
    expect(errors(game, 0)).toEqual([]);
    expect(card(game, 0, aura).attachedTo).toBe(theirs);
    expect(card(game, 0, aura, 1).attachedTo).toBe(theirs);
    game.applyMessage(0, { t: 'attach', iid: aura, to: null });
    expect('attachedTo' in card(game, 0, aura)).toBe(false);
  });

  it('only moves your own card, and only onto a permanent', () => {
    const { game, aura, theirs } = table();
    expectRefused(game, 0, [
      { t: 'attach', iid: theirs, to: aura },
      { t: 'attach', iid: aura, to: aura },
      { t: 'attach', iid: aura, to: handCard(game, 0).iid },
      { t: 'attach', iid: aura, to: 'nothing' },
    ]);
  });

  it('comes off when either card leaves the battlefield, and stays off if it comes back', () => {
    for (const leaves of [0, 1]) {
      const { game, aura, theirs } = table();
      game.applyMessage(0, { t: 'attach', iid: aura, to: theirs });
      const iid = leaves === 0 ? aura : theirs;
      game.applyMessage(leaves, { t: 'move', iid, to: 'graveyard' });
      game.applyMessage(leaves, { t: 'move', iid, to: 'battlefield' });
      expect(card(game, 0, aura).attachedTo).toBeUndefined();
    }
  });

  it('comes off a token that leaves the battlefield, which is no card any more', () => {
    const { game, aura } = table();
    game.applyMessage(1, { t: 'token', ref: ref('Goblin Token') });
    const token = me(game.viewFor(0), 1).zones.battlefield.find((c) => c.token)!.iid;
    game.applyMessage(0, { t: 'attach', iid: aura, to: token });
    expect(card(game, 0, aura).attachedTo).toBe(token);
    game.applyMessage(1, { t: 'move', iid: token, to: 'graveyard' });
    expect(errors(game, 1)).toEqual([]);
    expect('attachedTo' in card(game, 0, aura)).toBe(false);
    expect('attachedTo' in card(game, 0, aura, 1)).toBe(false);
  });

  it('follows the host when it is turned face down', () => {
    const { game, aura, theirs } = table();
    game.applyMessage(0, { t: 'attach', iid: aura, to: theirs });
    game.applyMessage(1, { t: 'faceDown', iid: theirs, down: true });
    const now = me(game.viewFor(0), 1).zones.battlefield[0]!.iid;
    expect(now).not.toBe(theirs);
    expect(card(game, 0, aura).attachedTo).toBe(now);
  });
});
