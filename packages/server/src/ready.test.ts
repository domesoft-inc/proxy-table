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
