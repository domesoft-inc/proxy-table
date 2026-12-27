// Which seats the table marks as playing with an open hand.
import { describe, expect, it } from 'vitest';
import { openSeats } from './openHand.js';

describe('the open hand tag', () => {
  const room = { t: 'room', id: 'ABCD', name: 'Room', mode: 'rules', spectators: 0 } as const;

  it('marks the computer players whose hand watchers may see', () => {
    expect(openSeats({ ...room, bots: [{ seat: 1, level: 'steady', quiet: false, open: true }, { seat: 3, level: 'gentle', quiet: true, open: false }] })).toEqual([1]);
  });

  it('marks nobody at a table without one, or on a server that cannot show a hand', () => {
    expect(openSeats(room)).toEqual([]);
    expect(openSeats({ ...room, bots: [{ seat: 1, level: 'steady', quiet: false }] })).toEqual([]);
  });

  it('forgets the last room when another is entered, and leaves other messages alone', () => {
    expect(openSeats({ t: 'seat', seatKey: 'k', seat: 0, room: 'ABCD' })).toEqual([]);
    expect(openSeats({ t: 'spectator' })).toEqual([]);
    expect(openSeats({ t: 'log', text: 'hello' })).toBeNull();
  });
});
