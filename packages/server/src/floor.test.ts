import { describe, expect, it } from 'vitest';
import { FLOOR_LOOK_MAX, LAST_BETS_MS, type FloorServerMsg } from '@proxytable/shared';
import { ManualClock } from './clock.js';
import { FloorHall, MAX_WALKERS } from './floor.js';

function floorWith(...names: string[]) {
  const hall = new FloorHall();
  const people = names.map((name) => {
    const got: FloorServerMsg[] = [];
    const conn = { send: (m: FloorServerMsg) => void got.push(structuredClone(m)) };
    return { conn, got, say: (m: object) => hall.handle(conn, { t: 'floor', ...m }), enter: () => hall.handle(conn, { t: 'floor', a: 'enter', name, x: 0, z: 14, yaw: 0 }) };
  });
  return { hall, people };
}

describe('the casino floor', () => {
  it('tells walkers of each other: who is there, where they go, what they play and when they leave', () => {
    const { hall, people: [ann, bo] } = floorWith('Ann', 'Bo');
    ann!.enter();
    expect(ann!.got).toEqual([{ t: 'floorIn', you: 1, walkers: [] }]);
    bo!.enter();
    expect(bo!.got[0]).toMatchObject({ t: 'floorIn', you: 2, walkers: [{ id: 1, name: 'Ann', x: 0, z: 14 }] });
    expect(ann!.got.at(-1)).toMatchObject({ t: 'floorAt', walker: { id: 2, name: 'Bo', game: null } });
    bo!.say({ a: 'at', x: -9, z: 5, yaw: 1.5, game: 'blackjack' });
    expect(ann!.got.at(-1)).toEqual({ t: 'floorAt', walker: { id: 2, name: 'Bo', x: -9, z: 5, yaw: 1.5, game: 'blackjack' } });
    // Nobody is told of their own steps.
    expect(bo!.got).toHaveLength(1);
    hall.close(bo!.conn);
    expect(ann!.got.at(-1)).toEqual({ t: 'floorOut', id: 2 });
  });

  it('passes on whose figure is whose, for as long as they are there, and nothing that is no number', () => {
    const { people: [ann, bo, cy] } = floorWith('Ann', 'Bo', 'Cy');
    ann!.say({ a: 'enter', name: 'Ann', look: 4_000_000_000, x: 0, z: 14, yaw: 0 });
    bo!.say({ a: 'enter', name: 'Bo', look: 'x', x: 0, z: 14, yaw: 0 });
    expect(bo!.got[0]).toMatchObject({ walkers: [{ name: 'Ann', look: 4_000_000_000 }] });
    expect((ann!.got.at(-1) as { walker: object }).walker).not.toHaveProperty('look');
    ann!.say({ a: 'at', look: 5, x: 1, z: 1, yaw: 0, game: null });
    expect(bo!.got.at(-1)).toMatchObject({ t: 'floorAt', walker: { look: 4_000_000_000 } });
    cy!.say({ a: 'enter', name: 'Cy', look: -1, x: 0, z: 14, yaw: 0 });
    expect((bo!.got.at(-1) as { walker: object }).walker).not.toHaveProperty('look');
  });

  it('passes on who has a chair of their own, until they get up', () => {
    const { people: [ann, bo] } = floorWith('Ann', 'Bo');
    for (const p of [ann, bo]) p!.say({ a: 'enter', name: 'A', x: 0, z: 14, yaw: 0 });
    const heard = (): unknown => (bo!.got.at(-1) as { walker: { place?: string } }).walker.place;
    ann!.say({ a: 'at', x: 1, z: 1, yaw: 0, game: 'chess', place: 'own' });
    expect(heard()).toBe('own');
    ann!.say({ a: 'at', x: 1, z: 1, yaw: 0, game: 'chess', place: 'mine' });
    expect(heard()).toBeUndefined();
    ann!.say({ a: 'at', x: 1, z: 1, yaw: 0, game: null, place: 'stands' });
    expect(heard()).toBeUndefined();
  });

  it('turns away what is not a message of its own', () => {
    const { people: [ann] } = floorWith('Ann');
    expect(ann!.say({ a: 'at', x: 0, z: 0, yaw: 0 })).toBe(false);
    expect(ann!.say({ a: 'enter', name: ' ', x: 0, z: 0, yaw: 0 })).toBe(false);
    ann!.enter();
    expect(ann!.enter()).toBe(false);
    expect(ann!.say({ a: 'at', x: Number.NaN, z: 0, yaw: 0 })).toBe(false);
    expect(ann!.say({ a: 'at', x: 1e9, z: 0, yaw: 0 })).toBe(false);
    expect(ann!.say({ a: 'at', x: 0, z: 0, yaw: 0, game: '<b>' })).toBe(false);
  });

  it('has two TVs for the whole hall, and tells those who come in how far the video is', () => {
    const clock = new ManualClock();
    const hall = new FloorHall(clock, Math.random, clock.now);
    const join = (name: string) => {
      const got: FloorServerMsg[] = [];
      const conn = { send: (m: FloorServerMsg) => void got.push(structuredClone(m)) };
      hall.handle(conn, { t: 'floor', a: 'enter', name, x: 0, z: 14, yaw: 0 });
      return { conn, got, say: (m: object) => hall.handle(conn, { t: 'floor', ...m }) };
    };
    const ann = join('Ann');
    expect(ann.say({ a: 'tv', video: { v: '"><script>', title: 'No' } })).toBe(false);
    expect(ann.say({ a: 'tv', video: { v: 'abcdefghijk', title: 'A cat' } })).toBe(true);
    expect(ann.got.at(-1)).toEqual({ t: 'floorTv', video: { v: 'abcdefghijk', title: 'A cat', by: 'Ann', s: 0 } });
    clock.advance(42_000);
    const bo = join('Bo');
    expect(bo.got.at(-1)).toEqual({ t: 'floorTv', video: { v: 'abcdefghijk', title: 'A cat', by: 'Ann', s: 42 } });
    // Late word of the end of a video that is no longer on turns nothing off.
    bo.say({ a: 'tv', video: { v: 'bbbbbbbbbbb', title: 'A dog' } });
    ann.say({ a: 'tvOff', v: 'abcdefghijk' });
    expect(ann.got.at(-1)).toMatchObject({ video: { v: 'bbbbbbbbbbb' } });
    ann.say({ a: 'tvOff', v: 'bbbbbbbbbbb' });
    expect(bo.got.at(-1)).toEqual({ t: 'floorTv', video: null });
    // The other TV has its own.
    ann.say({ a: 'tv', n: 1, video: { v: 'ccccccccccc', title: 'A bird' } });
    expect(bo.got.at(-1)).toMatchObject({ n: 1, video: { v: 'ccccccccccc' } });
    bo.say({ a: 'tvOff', v: 'ccccccccccc' });
    expect(join('Cy').got.at(-1)).toMatchObject({ n: 1, video: { title: 'A bird' } });
    expect(ann.say({ a: 'tv', n: 2, video: { v: 'ccccccccccc', title: 'A bird' } })).toBe(false);
  });

  it('shows the others what a machine shows, also to those who come in later', () => {
    const { hall, people: [ann, bo, cy] } = floorWith('Ann', 'Bo', 'Cy');
    const show = { station: 3, look: '{"side":9}' };
    expect(ann!.say({ a: 'show', show })).toBe(false);
    ann!.enter();
    bo!.enter();
    expect(ann!.say({ a: 'show', show })).toBe(true);
    expect(bo!.got.at(-1)).toEqual({ t: 'floorShow', id: 1, show });
    cy!.enter();
    expect(cy!.got.at(-1)).toEqual({ t: 'floorShow', id: 1, show });
    expect(ann!.say({ a: 'show', show: { station: 3, look: 'x'.repeat(FLOOR_LOOK_MAX + 1) } })).toBe(false);
    expect(ann!.say({ a: 'show', show: { station: 1.5, look: '' } })).toBe(false);
    ann!.say({ a: 'show', show: null });
    expect(bo!.got.at(-1)).toEqual({ t: 'floorShow', id: 1, show: null });
    // Gone with the one who played.
    ann!.say({ a: 'show', show });
    hall.close(ann!.conn);
    const late = floorWith('Dee').people[0]!;
    hall.handle(late.conn, { t: 'floor', a: 'enter', name: 'Dee', x: 0, z: 0, yaw: 0 });
    expect(late.got).toHaveLength(1);
  });

  it('passes on what each has scored, also to those who come in later, until they go', () => {
    const { hall, people: [ann, bo, cy] } = floorWith('Ann', 'Bo', 'Cy');
    expect(ann!.say({ a: 'scores', scores: { slots: 5 } })).toBe(false);
    ann!.enter();
    bo!.enter();
    ann!.say({ a: 'scores', scores: { slots: -500, chess: 2 } });
    expect(bo!.got.at(-1)).toEqual({ t: 'floorScores', id: 1, scores: { slots: -500, chess: 2 } });
    expect(ann!.say({ a: 'scores', scores: { slots: 'a lot' } })).toBe(false);
    hall.close(bo!.conn);
    cy!.enter();
    expect(cy!.got.at(-1)).toEqual({ t: 'floorScores', id: 1, scores: { slots: -500, chess: 2 } });
    hall.close(ann!.conn);
    bo!.got.length = 0;
    bo!.enter();
    expect(bo!.got.some((m) => m.t === 'floorScores')).toBe(false);
  });

  it('is full at some point', () => {
    const { people } = floorWith(...Array.from({ length: MAX_WALKERS + 1 }, (_, i) => `P${i}`));
    for (const p of people) p.enter();
    expect(people.at(-1)!.got).toEqual([{ t: 'floorError', text: 'The casino is full.' }]);
  });
});

describe('the roulette wheel on the floor', () => {
  it('spins at once for one, and gives two the same number after a moment for last bets', () => {
    const clock = new ManualClock();
    const hall = new FloorHall(clock, () => 0.5);
    const [ann, bo, cat] = ['Ann', 'Bo', 'Cat'].map((name) => {
      const got: FloorServerMsg[] = [];
      const conn = { send: (m: FloorServerMsg) => void got.push(structuredClone(m)) };
      const say = (m: object) => hall.handle(conn, { t: 'floor', ...m });
      say({ a: 'enter', name, x: 0, z: 14, yaw: 0 });
      return { got, say };
    });
    // Only from the table you sit at.
    expect(ann!.say({ a: 'spin', station: 4 })).toBe(false);
    ann!.say({ a: 'show', show: { station: 4, look: '{}' } });
    expect(ann!.say({ a: 'spin', station: 4 })).toBe(true);
    expect(ann!.got.at(-1)).toEqual({ t: 'floorSpun', station: 4, at: 18 });
    bo!.say({ a: 'show', show: { station: 4, look: '{}' } });
    bo!.say({ a: 'spin', station: 4 });
    ann!.say({ a: 'spin', station: 4 });
    expect(ann!.got.at(-1)).toEqual({ t: 'floorBets', station: 4, ms: LAST_BETS_MS });
    clock.advance(LAST_BETS_MS);
    for (const who of [ann!, bo!]) expect(who.got.filter((m) => m.t === 'floorSpun').at(-1)).toEqual({ t: 'floorSpun', station: 4, at: 18 });
    expect(ann!.got.filter((m) => m.t === 'floorSpun')).toHaveLength(2);
    expect(cat!.got.some((m) => m.t === 'floorSpun' || m.t === 'floorBets')).toBe(false);
  });
});
