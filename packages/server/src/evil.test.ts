// How evil a deck is, as its player says: kept by the connection, told to the room, and taken back.
import { expect, it } from 'vitest';
import { registry, sit } from './testkit.js';

it('tells the room the scores that are shared, moves them with the seats, and drops them when taken back', () => {
  const room = registry().reg.create('ABCD')!;
  const ann = sit(room, 'Ann');
  const bob = sit(room, 'Bob');
  const told = () => {
    room.broadcast();
    return (bob.of('room').at(-1) as { evil?: unknown }).evil;
  };
  expect(told()).toEqual([]);
  expect(room.setEvil(1, 63.4249)).toBe(true);
  expect(room.setEvil(1, 63.42)).toBe(false);
  expect(told()).toEqual([[1, 63.42]]);
  room.vacate(ann);
  expect(told()).toEqual([[0, 63.42]]);
  for (const bad of ['99', NaN, -1, 101, undefined, {}]) {
    room.setEvil(0, 5);
    expect(room.setEvil(0, bad)).toBe(true);
    expect(told()).toEqual([]);
  }
});
