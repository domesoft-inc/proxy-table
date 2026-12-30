// The bell: everyone at the table hears who dinged whom, and one player cannot keep ringing it.
import { describe, expect, it } from 'vitest';
import { DING_COOLDOWN_MS } from './rooms.js';
import { registry, sit, spectate } from './testkit.js';

function table() {
  const { reg, clock } = registry();
  const room = reg.create('ABCD')!;
  const ann = sit(room, 'Ann');
  const bob = sit(room, 'Bob');
  const watcher = spectate(room);
  const rung = (p: { got: unknown[] }) => (p.got as { t: string; cue?: string }[]).filter((m) => m.cue === 'ding');
  return { room, clock, ann, bob, watcher, rung };
}

describe('the bell', () => {
  it('tells the players and watchers who dinged whom', () => {
    const { room, ann, bob, watcher, rung } = table();
    room.ding(0, 1);
    for (const p of [ann, bob, watcher]) expect(rung(p)).toEqual([{ t: 'cue', cue: 'ding', from: 0, to: 1 }]);
  });

  it('ignores a second ring until the wait is over, per player', () => {
    const { room, clock, ann, rung } = table();
    room.ding(0, 1);
    room.ding(0, 1);
    room.ding(1, 0);
    expect(rung(ann)).toHaveLength(2);
    clock.advance(DING_COOLDOWN_MS);
    room.ding(0, 1);
    expect(rung(ann)).toHaveLength(3);
  });

  it('keeps each player their own wait when the seats move up', () => {
    const { reg } = registry();
    const room = reg.create('ABCD')!;
    const [ann, bob, cat] = [sit(room, 'Ann'), sit(room, 'Bob'), sit(room, 'Cat')];
    const rings = () => ann.of('cue').map((m) => (m.cue === 'ding' ? m.from : -1));
    room.ding(1, 0);
    room.vacate(bob);
    // Cat, now in Bob's seat, has rung nobody yet.
    room.ding(room.seatOf(cat), 0);
    expect(rings()).toEqual([1, 1]);
    room.ding(room.seatOf(cat), 0);
    expect(rings()).toHaveLength(2);
  });

  it('nor does moving up a seat end the wait of whoever rang', () => {
    const { reg } = registry();
    const room = reg.create('ABCD')!;
    const [ann, bob, cat] = [sit(room, 'Ann'), sit(room, 'Bob'), sit(room, 'Cat')];
    room.ding(room.seatOf(cat), 0);
    room.vacate(bob);
    room.ding(room.seatOf(cat), 0);
    expect(ann.of('cue')).toHaveLength(1);
  });

  it('rings nobody for yourself or an empty seat', () => {
    const { room, ann, rung } = table();
    room.ding(0, 0);
    room.ding(0, 3);
    expect(rung(ann)).toEqual([]);
  });
});
