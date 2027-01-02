import { describe, expect, it, vi } from 'vitest';
import { BOARD } from '../games.js';
import { DOORWAY, HALL, PLOTS, APART, SOLID, STATIONS, facing, gapTo, placeFor, walk, type Placed, type Spot } from './plan.js';

vi.mock('../sound.js');

describe('the casino floor', () => {
  it('has every game on the board, and nothing the board does not', () => {
    const board = BOARD.flatMap((s) => s.games.map((g) => g.kind)).sort();
    expect([...new Set(STATIONS.map((s) => s.kind))].filter((k) => !['exit', 'tv', 'jukebox'].includes(k)).sort()).toEqual(board);
  });

  it('lets you walk from the door to every machine and use it', () => {
    // Everywhere that can be reached in half-metre steps.
    const key = (p: { x: number; z: number }): string => `${Math.round(p.x * 3)},${Math.round(p.z * 3)}`;
    const seen = new Set([key(DOORWAY)]);
    const queue: { x: number; z: number }[] = [{ ...DOORWAY }];
    const used = new Set<object>();
    for (let at = queue.pop(); at; at = queue.pop()) {
      for (let i = 0; i < 16; i++) {
        const station = facing({ ...at, yaw: (i / 8) * Math.PI });
        if (station) used.add(station);
      }
      for (const [dx, dz] of [[0.5, 0], [-0.5, 0], [0, 0.5], [0, -0.5]] as const) {
        const to = walk(at, dx, dz);
        if (seen.has(key(to))) continue;
        seen.add(key(to));
        queue.push(to);
      }
    }
    expect(STATIONS.filter((s) => !used.has(s))).toEqual([]);
  });

  it('stands nothing in anything else, the plots for new games among them', () => {
    const boxes = [...STATIONS, ...PLOTS].map((s) => (s.turn % 2 ? { s, x: s.x, z: s.z, hx: s.d / 2, hz: s.w / 2 } : { s, x: s.x, z: s.z, hx: s.w / 2, hz: s.d / 2 }));
    const clash = boxes.flatMap((a, i) => boxes.slice(i + 1).filter((b) => Math.abs(a.x - b.x) < a.hx + b.hx + 0.8 && Math.abs(a.z - b.z) < a.hz + b.hz + 0.8).map((b) => `${a.s.kind} and ${b.s.kind}`));
    expect(clash).toEqual([]);
  });

  /** Everyone works out their place in turn, again and again, as they do in the hall. */
  function settle(people: { id: number; places: Spot[]; own?: boolean; last?: number }[]): Map<number, Placed> {
    const now = new Map<number, Placed>();
    for (let round = 0; round < 6; round++) {
      // All at once, so that nobody has heard yet where the others go.
      const heard = [...now.values()];
      for (const p of people) {
        const it = p.own ? { at: 0, spot: p.places[0]! } : placeFor(p.places, heard.filter((o) => o.id !== p.id), p.id, p.last ?? null);
        p.last = it.at;
        now.set(p.id, { id: p.id, x: it.spot.x, z: it.spot.z, own: !!p.own });
      }
    }
    return now;
  }
  const apart = (now: Map<number, Placed>): number => {
    const all = [...now.values()];
    return Math.min(...all.flatMap((a, i) => all.slice(i + 1).map((b) => Math.hypot(a.x - b.x, a.z - b.z))));
  };
  const row = (n: number): Spot[] => Array.from({ length: n }, (_, i) => ({ x: i * 1.3, z: 14, yaw: 0 }));

  it('puts nobody inside another, also when all sit down at once', () => {
    for (const many of [2, 4, 6]) {
      for (const places of [1, 4]) {
        const people = Array.from({ length: many }, (_, i) => ({ id: i + 1, places: row(places) }));
        expect(apart(settle(people)), `${many} at ${places}`).toBeGreaterThanOrEqual(APART);
      }
    }
  });

  it('leaves a chair to whom the game gave it, whoever came first', () => {
    const now = settle([{ id: 1, places: row(4) }, { id: 2, places: [row(1)[0]!], own: true }]);
    expect(now.get(2)).toMatchObject({ x: 0, z: 14 });
    expect(now.get(1)).toMatchObject({ x: 1.3, z: 14 });
  });

  it('keeps your place when another leaves, and gives a chair to one who stands', () => {
    const [first, second]: Placed[] = [{ id: 1, x: 0, z: 14, own: false }, { id: 2, x: 1.3, z: 14, own: false }];
    expect(placeFor(row(3), [second!], 3, 2).at).toBe(2);
    expect(placeFor(row(2), [first!, second!], 3, null).at).toBeGreaterThan(1);
    expect(placeFor(row(2), [second!], 3, 2).at).toBe(0);
  });

  it('stops at walls and machines, however large the step', () => {
    expect(walk({ x: 0, z: 14 }, 500, 0).x).toBeLessThan(HALL.width / 2);
    // Pushed out of something at the wall, nobody lands beyond it.
    for (let x = -43; x <= 43; x += 0.25) for (const z of [-18, 18]) {
      let to = { x, z };
      for (let i = 0; i < 6; i++) to = walk(to, 0, 0);
      expect(Math.abs(to.x), `from ${x}, ${z}`).toBeLessThan(HALL.width / 2 - 0.31);
      expect(Math.abs(to.z), `from ${x}, ${z}`).toBeLessThan(HALL.depth / 2 - 0.31);
      expect(SOLID.filter((b) => gapTo(b, to.x, to.z) < 0.31), `from ${x}, ${z}`).toEqual([]);
      const still = walk(to, 0, 0);
      expect(Math.hypot(still.x - to.x, still.z - to.z), `from ${x}, ${z}`).toBeLessThan(0.001);
      // Free to go somewhere: nobody is stuck inside a machine.
      expect([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dz]) => { const went = walk(to, dx! * 0.3, dz! * 0.3); return Math.hypot(went.x - to.x, went.z - to.z) > 0.2; }), `from ${x}, ${z}`).toBe(true);
    }
    // Straight ahead from the door is the statue.
    expect(walk(DOORWAY, 0, -100).z).toBeGreaterThan(2);
  });

  it('lets you walk straight past the tables, along every aisle and round every corner', () => {
    // Held to one key, from one end of an aisle to the other: whatever stands at its edge is slid along.
    for (const x of [-37, -30.65, -24.1, 24.1, 30.65, 37]) {
      let at = { x, z: -14 };
      let took = 0;
      for (; at.z < 14 && took < 400; took++) at = walk(at, took % 2 ? 0.012 : -0.01, 0.12);
      expect(took, `down the aisle at ${x}`).toBeLessThan(330);
    }
    // Walking at the middle of a round table from a little to one side, you go round it.
    const table = STATIONS.find((s) => s.kind === 'quiz')!;
    let at = { x: table.x + 0.25, z: table.z + 3 };
    for (let i = 0; i < 200; i++) at = walk(at, 0, -0.06);
    expect(at.z).toBeLessThan(table.z);
  });

  it('offers nothing behind your back', () => {
    const at = { x: -39.6, z: 8.4 };
    expect(facing({ ...at, yaw: Math.PI / 2 })?.kind).toBe('slots');
    expect(facing({ ...at, yaw: -Math.PI / 2 })).toBeNull();
  });
});
