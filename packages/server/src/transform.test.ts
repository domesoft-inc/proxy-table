import { describe, expect, it } from 'vitest';
import type { CardRef, CardView, ClientMsg, Zone } from '@proxytable/shared';
import type { Game } from './game.js';
import { drain, errors, handCard, me, ref, started } from './game/testkit.js';

const BACK: CardRef = { name: 'Night Side', set: 'TST', num: '1' };

/** Ann (seat 0) and Bob (seat 1) in a started game, with one of Ann's hand cards on her battlefield. */
function table(moveExtra: { faceDown?: boolean } = {}) {
  const { game } = started();
  const held = handCard(game, 0);
  game.applyMessage(0, { t: 'move', iid: held.iid, to: 'battlefield', ...moveExtra });
  drain(game, 0);
  drain(game, 1);
  return { game, front: held.ref!.name };
}

const onTable = (game: Game, viewer: number): CardView => game.viewFor(viewer).players[0]!.zones.battlefield[0]!;

function transform(game: Game, seat: number, face: unknown, iid = onTable(game, 0).iid): void {
  game.applyMessage(seat, { t: 'transform', iid, ref: face } as ClientMsg);
}

describe('transform', () => {
  it('shows the other face to everyone, keeping the card and its state', () => {
    const { game, front } = table();
    game.applyMessage(0, { t: 'tap', iid: onTable(game, 0).iid, tapped: true });
    game.applyMessage(0, { t: 'counter', iid: onTable(game, 0).iid, kind: '+1/+1', delta: 2 });
    const before = onTable(game, 1);
    transform(game, 0, BACK);
    for (const viewer of [0, 1]) {
      expect(onTable(game, viewer)).toMatchObject({ iid: before.iid, ref: BACK, transformed: true, tapped: true, counters: { '+1/+1': 2 } });
    }
    expect(game.viewFor(1).log.at(-1)).toBe(`Ann transforms ${front} into Night Side`);
    expect(errors(game, 0)).toEqual([]);
  });

  it('returns to the original face when asked for it by name, and is no longer marked transformed', () => {
    const { game, front } = table();
    const was = onTable(game, 0).ref!;
    transform(game, 0, BACK);
    transform(game, 0, was);
    expect(onTable(game, 1).ref!.name).toBe(front);
    expect(onTable(game, 1).transformed).toBeUndefined();
  });

  it('takes the original face\'s name with no printing as the way back to it', () => {
    const { game, front } = table();
    transform(game, 0, BACK);
    transform(game, 0, { name: front, set: '', num: '' });
    expect(onTable(game, 1).transformed).toBeUndefined();
    expect(onTable(game, 1).ref!.set).not.toBe('');
  });

  it('returns to the original face with a null ref', () => {
    const { game, front } = table();
    transform(game, 0, BACK);
    transform(game, 0, { name: 'Third Side', set: '', num: '' });
    transform(game, 0, null);
    expect(onTable(game, 1).ref).toEqual(ref(front));
    expect(onTable(game, 1).transformed).toBeUndefined();
    expect(game.viewFor(1).log.at(-1)).toBe(`Ann transforms Third Side into ${front}`);
  });

  it.each([
    ['the other face, already showing', true],
    ['the front, already showing', false],
  ])('to %s is no action: no log line, and the undo step is kept', (_, flipped) => {
    const { game, front } = table();
    if (flipped) transform(game, 0, BACK);
    game.applyMessage(0, { t: 'life', delta: -2 });
    const log = game.viewFor(1).log.length;
    transform(game, 0, flipped ? { ...BACK } : null);
    expect(game.viewFor(1).log).toHaveLength(log);
    game.applyMessage(0, { t: 'undo' });
    expect(errors(game, 0)).toEqual([]);
    expect(me(game.viewFor(0)).life).toBe(40);
    expect(onTable(game, 1).ref).toEqual(flipped ? BACK : ref(front));
  });

  it.each<Zone>(['graveyard', 'exile', 'command', 'hand', 'library'])('restores the original face when the card goes to the %s', (to) => {
    const { game, front } = table();
    transform(game, 0, BACK);
    game.applyMessage(0, { t: 'move', iid: onTable(game, 0).iid, to });
    if (to === 'library') game.applyMessage(0, { t: 'draw', n: 1 });
    const view = game.viewFor(0);
    const cards = to === 'hand' || to === 'library' ? view.hand : view.players[0]!.zones[to];
    expect(cards.at(-1)!.ref).toEqual(ref(front));
    expect(cards.at(-1)!.transformed).toBeUndefined();
    expect(JSON.stringify(view.players[0]!.zones)).not.toContain('Night Side');
  });

  it('keeps the other face while the card only moves around the battlefield', () => {
    const { game } = table();
    transform(game, 0, BACK);
    game.applyMessage(0, { t: 'move', iid: onTable(game, 0).iid, to: 'battlefield', pos: { x: 1, y: 2 } });
    expect(onTable(game, 1)).toMatchObject({ ref: BACK, transformed: true });
  });

  it('can be undone, both ways', () => {
    const { game, front } = table();
    transform(game, 0, BACK);
    game.applyMessage(0, { t: 'undo' });
    expect(onTable(game, 1).ref).toEqual(ref(front));
    expect(onTable(game, 1).transformed).toBeUndefined();
    transform(game, 0, BACK);
    transform(game, 0, null);
    game.applyMessage(0, { t: 'undo' });
    expect(onTable(game, 1)).toMatchObject({ ref: BACK, transformed: true });
  });

  it('is for the owner, on the battlefield, with a well-formed face', () => {
    const { game, front } = table();
    transform(game, 1, BACK);
    expect(errors(game, 1)).toEqual(['You can only act on your own cards.']);
    transform(game, 0, BACK, handCard(game, 0).iid);
    expect(errors(game, 0)).toEqual(['Only a card on your battlefield can transform.']);
    for (const face of [undefined, 'Night Side', { name: '  ' }, 7]) {
      transform(game, 0, face);
      expect(errors(game, 0)).toHaveLength(1);
    }
    expect(onTable(game, 1).ref).toEqual(ref(front));
    expect(JSON.stringify(game.viewFor(0))).not.toContain('Night Side');
  });

  it('leaks nothing about a face-down card', () => {
    const { game, front } = table({ faceDown: true });
    const before = JSON.stringify(game.viewFor(1));
    transform(game, 0, BACK);
    expect(onTable(game, 0)).toMatchObject({ ref: BACK, transformed: true, faceDown: true });
    // Bob's whole view (log included) is exactly what it was, and no message names either face.
    expect(JSON.stringify(game.viewFor(1))).toBe(before);
    expect(before).not.toContain(front);
    expect(JSON.stringify(drain(game, 1))).not.toMatch(/Night Side|transform/);
    transform(game, 0, null);
    expect(JSON.stringify(game.viewFor(1))).toBe(before);
  });

  it('shows the face it had after being turned face down and up again', () => {
    const { game } = table();
    transform(game, 0, BACK);
    game.applyMessage(0, { t: 'faceDown', iid: onTable(game, 0).iid, down: true });
    expect(onTable(game, 1)).toMatchObject({ ref: null, faceDown: true });
    expect(onTable(game, 1).transformed).toBeUndefined();
    game.applyMessage(0, { t: 'faceDown', iid: onTable(game, 0).iid, down: false });
    expect(onTable(game, 1)).toMatchObject({ ref: BACK, transformed: true });
  });
});
