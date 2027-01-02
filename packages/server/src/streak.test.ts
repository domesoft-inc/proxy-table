// How many games in a row a player has won, as their app says: told to the whole room, and gone with a loss.
import { expect, it } from 'vitest';
import { registry, sit } from './testkit.js';

it('tells the room each win streak, moves it with the seats, and drops it when it ends', () => {
  const room = registry().reg.create('ABCD')!;
  const ann = sit(room, 'Ann');
  const bob = sit(room, 'Bob');
  const told = () => {
    room.broadcast();
    return (bob.of('room').at(-1) as { streaks?: unknown }).streaks;
  };
  expect(told()).toEqual([]);
  expect(room.setStreak(0, 0)).toBe(false);
  expect(room.setStreak(1, 4)).toBe(true);
  expect(room.setStreak(1, 4)).toBe(false);
  expect(told()).toEqual([[1, 4]]);
  room.vacate(ann);
  expect(told()).toEqual([[0, 4]]);
  for (const none of [0, '9', NaN, -1, undefined, {}]) {
    room.setStreak(0, 5);
    expect(room.setStreak(0, none)).toBe(true);
    expect(told()).toEqual([]);
  }
});
