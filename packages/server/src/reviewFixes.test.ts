// Behaviour a code review found wrong in the room, one test each.
import { describe, expect, it } from 'vitest';
import { drain, newGame } from './game/testkit.js';
import { namedDeck, registry, sit, act, drop, MIN } from './testkit.js';

function table() {
  const room = registry().reg.create('ABCD')!;
  const ann = sit(room, 'Ann');
  const bob = sit(room, 'Bob');
  act(room, ann, namedDeck('ann'));
  act(room, bob, namedDeck('bob'));
  return { room, ann, bob };
}

describe('the ready vote', () => {
  it('starts the game when the only seat still unready is given up', () => {
    const { room, ann } = table();
    const cat = sit(room, 'Cat');
    room.voteReady(0, true);
    room.voteReady(1, true);
    room.vacate(cat);
    room.broadcast();
    expect(ann.view().started).toBe(true);
  });
});

describe('a seat that times out of the lobby', () => {
  it('does not start the game for whoever is left, and its player can come back', () => {
    const { reg, clock } = registry();
    const room = reg.create('ABCD')!;
    const ann = sit(room, 'Ann');
    const bob = sit(room, 'Bob');
    act(room, ann, namedDeck('ann'));
    act(room, bob, namedDeck('bob'));
    room.voteReady(0, true);
    room.broadcast();
    drop(room, bob);
    clock.advance(MIN + 1000);
    expect(ann.view().players.map((p) => p.name)).toEqual(['Ann']);
    expect(ann.view().started).toBe(false);
    // The table is not the one Ann agreed to: she is asked again.
    expect(ann.of('room').at(-1)!.ready).toEqual([]);
    expect('error' in room.game.join('Bob')).toBe(false);
  });

  it('nor at a table of three, when the one who dropped was the only one not ready', () => {
    const { reg, clock } = registry();
    const room = reg.create('ABCD')!;
    const [ann, bob, cat] = [sit(room, 'Ann'), sit(room, 'Bob'), sit(room, 'Cat')];
    for (const [p, tag] of [[ann, 'ann'], [bob, 'bob'], [cat, 'cat']] as const) act(room, p, namedDeck(tag));
    room.voteReady(0, true);
    room.voteReady(1, true);
    room.broadcast();
    drop(room, cat);
    clock.advance(MIN + 1000);
    expect(ann.view().players).toHaveLength(2);
    expect(ann.view().started).toBe(false);
    // One press each and they play.
    room.voteReady(0, true);
    room.voteReady(1, true);
    room.broadcast();
    expect(ann.view().started).toBe(true);
  });
});

describe('a start the room tries by itself', () => {
  it('blames nobody when it is refused', () => {
    const room = registry().reg.create('ABCD')!;
    const [ann, bob, cat] = [sit(room, 'Ann'), sit(room, 'Bob'), sit(room, 'Cat')];
    act(room, bob, namedDeck('bob'));
    room.voteReady(1, true);
    room.voteReady(2, true);
    room.broadcast();
    const told = bob.of('error').length;
    // The host leaves: everyone left is ready, but Cat has no deck. Bob, now the first seat, did nothing.
    room.vacate(ann);
    room.broadcast();
    expect(bob.view().started).toBe(false);
    expect(bob.of('error').slice(told)).toEqual([]);
    expect(cat.of('error')).toEqual([]);
    // Whoever presses for it is still told why not.
    room.voteReady(0, true);
    room.broadcast();
    expect(bob.of('error').slice(told).map((m) => m.text)).toEqual(['Waiting for decks from: Cat']);
  });
});

describe('a whisper', () => {
  it('is refused when its seat is now someone else’s', () => {
    const { room, ann, bob } = table();
    expect(room.whisper(0, 'Ann', ann, { to: 1, name: 'Cat', text: 'zz' })).not.toBeNull();
    expect(room.whisper(0, 'Ann', ann, { to: 1, name: 'Bob', text: 'zz' })).toBeNull();
    expect(bob).toBeDefined();
  });
});

describe('a shared deck', () => {
  const game = () => {
    const g = newGame();
    g.join('Ann');
    g.join('Bob');
    drain(g, 0);
    drain(g, 1);
    return g;
  };
  const deck = { name: 'N'.repeat(200), format: '', comments: 'one\ntwo', entries: [{ name: 'Zz Card', set: '', num: '', count: 700, zone: 'main', customZone: 'Z'.repeat(40) }] };

  it('keeps its counts, zone names, name and comments', () => {
    const g = game();
    g.applyMessage(0, { t: 'shareDeck', to: 1, name: 'Bob', deck } as never);
    expect(drain(g, 1).filter((m) => m.t === 'sharedDeck')).toEqual([{ t: 'sharedDeck', from: 'Ann', deck }]);
  });

  it('is refused when its seat is now someone else’s', () => {
    const g = game();
    g.applyMessage(0, { t: 'shareDeck', to: 1, name: 'Cat', deck } as never);
    expect(drain(g, 1).filter((m) => m.t === 'sharedDeck')).toEqual([]);
  });
});
