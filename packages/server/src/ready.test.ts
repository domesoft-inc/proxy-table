// The game starts by vote: every seat has to be ready.
import { describe, expect, it } from 'vitest';
import { namedDeck, registry, sit, act } from './testkit.js';

function table() {
  const room = registry().reg.create('ABCD')!;
  const ann = sit(room, 'Ann');
  const bob = sit(room, 'Bob');
  act(room, ann, namedDeck('ann'));
  act(room, bob, namedDeck('bob'));
  const started = () => {
    room.broadcast();
    return ann.view().started;
  };
  return { room, ann, started };
}

describe('the ready vote', () => {
  it('deals once the last seat is in, and not before', () => {
    const { room, started } = table();
    room.voteReady(0, true);
    expect(started()).toBe(false);
    room.voteReady(1, true);
    expect(started()).toBe(true);
  });

  it('tells whoever presses Start who is still awaited, and nothing when it starts', () => {
    const { room, started } = table();
    const cat = sit(room, 'Cat');
    expect(room.pressStart(0)).toMatch(/waiting for: Bob, Cat$/);
    room.vacate(cat);
    expect(room.pressStart(0)).toMatch(/waiting for: Bob$/);
    expect(started()).toBe(false);
    expect(room.pressStart(1)).toBeNull();
    expect(started()).toBe(true);
    expect(room.pressStart(1)).toBe('The game has already started.');
  });

  it('leaves it to the game to say that a deck is missing', () => {
    const room = registry().reg.create('ABCD')!;
    const ann = sit(room, 'Ann');
    expect(room.pressStart(0)).toBeNull();
    room.broadcast();
    expect(ann.of('error')).toHaveLength(1);
  });

  it('lets a vote be taken back, and drops votes when asked to', () => {
    const { room, started } = table();
    room.voteReady(0, true);
    room.voteReady(0, false);
    room.voteReady(1, true);
    expect(started()).toBe(false);
    room.unready(null);
    room.voteReady(0, true);
    expect(started()).toBe(false);
    room.voteReady(1, true);
    expect(started()).toBe(true);
  });
});
