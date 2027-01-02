import { describe, expect, it } from 'vitest';
import { ACROSS, COST, DEEDS, GOODS, ISLES_MAPS, PIPS, TABLE_GAMES, cleanOptions, islandsOf, keeps, loose, longestWay, mayHouse, mayRoad, mayStart, points, shape, shapeOf, strength, sum, victims, type Deed, type IslesMap, type IslesState } from './index.js';

const seeded = (seed: number) => (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
const game = TABLE_GAMES.isles;
const MAPS = Object.keys(ISLES_MAPS) as IslesMap[];
const deal = (players: number, options: Record<string, string | number>, seed = 5): IslesState => game.deal(players, cleanOptions(game, options)!, seeded(seed)) as IslesState;
/** Plays on with the computers until `until`, looking over the state after each move. */
function run(s: IslesState, seed: number, until: (s: IslesState) => boolean = () => false, look?: (s: IslesState) => void): number {
  const random = seeded(seed);
  let n = 0;
  for (; n < 20_000 && !game.over(s) && !until(s); n++) {
    const seat = game.turn(s)[0]!;
    const move = game.bot(s, seat, random);
    expect(game.play(s, seat, move, random), `${s.map} ${s.add} ${s.phase} ${JSON.stringify(move)} ${JSON.stringify(s.todo[0])}`).toBeUndefined();
    look?.(s);
  }
  return n;
}
/** A game past its beginning, seat 0 to move with the dice thrown and nothing to settle. */
function begun(options: Record<string, string | number> = {}, players = 3): IslesState {
  const s = deal(players, options);
  run(s, 3, (t) => t.phase === 'roll');
  s.turn = 0;
  s.phase = 'main';
  return s;
}
const give = (s: IslesState, seat: number, ...n: number[]): void => void (s.hands[seat] = GOODS.map((_, i) => n[i] ?? 0));

describe('the maps of the isles', () => {
  it('fit together, with no two best numbers side by side and the harbours apart', () => {
    for (const map of MAPS) for (const large of [false, true]) for (let seed = 1; seed < 9; seed++) {
      const s = deal(large ? 6 : 4, { map, add: seed % 2 ? 'harbour' : 'none' }, seed);
      const { hexes, edges, corners } = shapeOf(map, large);
      expect(hexes.every((h) => h.corners.length === 6 && h.edges.length === 6)).toBe(true);
      expect(edges.every((e) => e.hexes.length <= 2)).toBe(true);
      expect(corners.every((c) => c.hexes.length <= 3 && c.near.length <= 3)).toBe(true);
      for (const e of edges) {
        const [a, b] = [corners[e.a]!, corners[e.b]!];
        expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeCloseTo(1, 5);
        if (e.hexes.length === 2) expect(e.hexes.every((h) => PIPS[s.num[h]!] === 5)).toBe(false);
      }
      expect(s.harbours.length, `${map} ${large} ${seed}`).toBeGreaterThanOrEqual(large ? 9 : 8);
      for (let k = 0; k < 5; k++) expect(s.harbours.some((h) => h.kind === k)).toBe(true);
      expect(corners.filter((_, v) => mayStart(s, v)).length).toBeGreaterThan(30);
      if (map !== 'isle') expect(Math.max(...islandsOf(s))).toBeGreaterThanOrEqual(map === 'fog' ? 0 : 2);
    }
    expect(ACROSS).toBeCloseTo(0.866, 3);
  });
});

describe('Hearth & Harbour', () => {
  for (const map of MAPS) it(`is played to the end with every add-on: ${map}`, () => {
    for (const [add, players] of [['none', 4], ['cities', 3], ['harbour', 2], ['both', 6]] as const) {
      const s = deal(players, { map, add, dice: players % 2 ? 'even' : 'dice' }, 11 + players);
      const all = s.bank.map((n, i) => n + sum(s.hands.map((h) => h[i]!)));
      run(s, 17, undefined, (t) => {
        // No card is ever made or lost, and nobody owes any.
        GOODS.forEach((_, i) => expect(t.bank[i]! + sum(t.hands.map((h) => h[i]!))).toBe(all[i]));
        expect(t.hands.every((h) => h.every((n) => n >= 0)) && t.bank.every((n) => n >= 0)).toBe(true);
      });
      expect(s.winners, `${map} ${add}`).toHaveLength(1);
      expect(points(s, s.winners![0]!, true)).toBeGreaterThanOrEqual(s.goal);
      expect(new Set(s.guards.map((g) => g.at)).size).toBe(s.guards.length);
    }
  }, 60_000);
  it('asks for two steps between houses, and for a way to each', () => {
    const s = begun();
    const v = s.towns.findIndex((t) => t?.seat === 0);
    for (const n of shape(s).corners[v]!.near) expect(mayHouse(s, 0, n)).toBe(false);
    give(s, 0, 9, 9, 9, 9);
    const free = s.towns.findIndex((_, i) => mayStart(s, i) && !mayHouse(s, 0, i));
    expect(game.play(s, 0, { do: 'house', v: free }, seeded(1))).toBeTypeOf('string');
    expect(game.play(s, 0, { do: 'road', e: s.ways.findIndex((w) => w?.seat === 1) }, seeded(1))).toBeTypeOf('string');
    const e = s.ways.findIndex((_, i) => mayRoad(s, 0, i, false));
    expect(game.play(s, 0, { do: 'road', e }, seeded(1))).toBeUndefined();
    expect(s.hands[0]).toEqual([8, 8, 9, 9, 0, 0, 0, 0]);
  });
  it('counts the longest way without using a road twice, and breaks it at a strange house', () => {
    const s = begun();
    s.towns.fill(null);
    s.ways.fill(null);
    const { hexes, corners } = shape(s);
    const h = hexes[8]!;
    h.edges.forEach((e) => (s.ways[e] = { seat: 0, ship: false, turn: 0 }));
    expect(longestWay(s, 0)).toBe(6);
    const out = corners[h.corners[0]!]!.edges.find((e) => !h.edges.includes(e))!;
    s.ways[out] = { seat: 0, ship: false, turn: 0 };
    expect(longestWay(s, 0)).toBe(7);
    s.towns[h.corners[0]!] = { seat: 1, size: 1 };
    expect(longestWay(s, 0)).toBe(6);
    s.towns[h.corners[3]!] = { seat: 1, size: 1 };
    expect(longestWay(s, 0)).toBe(3);
  });
  it('changes from road to ship only at a house of one’s own, and lets a loose ship sail on', () => {
    const s = begun({ map: 'shores' });
    s.towns.fill(null);
    s.ways.fill(null);
    s.pirate = -1;
    const { edges, corners } = shape(s);
    const coast = corners.findIndex((c) => c.hexes.length === 3 && c.hexes.filter((h) => s.land[h] === '.').length === 1 && c.hexes.every((h) => s.land[h] !== '?'));
    s.towns[coast] = { seat: 0, size: 1 };
    const sail = corners[coast]!.edges.find((e) => mayRoad(s, 0, e, true))!;
    give(s, 0, 9, 9, 9, 9);
    expect(game.play(s, 0, { do: 'ship', e: sail }, seeded(1))).toBeUndefined();
    const far = edges[sail]!.a === coast ? edges[sail]!.b : edges[sail]!.a;
    for (const e of corners[far]!.edges) expect(mayRoad(s, 0, e, false)).toBe(false);
    expect(loose(s, 0, sail)).toBe(false);
    s.ways[sail]!.turn = -1;
    expect(loose(s, 0, sail)).toBe(true);
    const other = corners[coast]!.edges.find((e) => e !== sail && mayRoad(s, 0, e, true))!;
    expect(game.play(s, 0, { do: 'shift', from: sail, to: other }, seeded(1))).toBeUndefined();
    expect(s.ways[sail]).toBeNull();
    expect(s.ways[other]).toMatchObject({ seat: 0, ship: true });
    expect(game.play(s, 0, { do: 'shift', from: other, to: sail }, seeded(1))).toBeTypeOf('string');
  });
  it('trades at four for one, three at a harbour, and with who says yes', () => {
    const s = begun();
    s.harbours = [];
    give(s, 0, 4, 0, 1);
    give(s, 1, 0, 2);
    give(s, 2);
    expect(game.play(s, 0, { do: 'bank', give: 0, get: 4 }, seeded(1))).toBeUndefined();
    expect(s.hands[0]).toEqual([0, 0, 1, 0, 1, 0, 0, 0]);
    expect(game.play(s, 0, { do: 'offer', give: [0, 0, 1, 0, 0, 0, 0, 0], get: [0, 1, 0, 0, 0, 0, 0, 0] }, seeded(1))).toBeUndefined();
    expect(game.turn(s)).toEqual([1]);
    expect(game.play(s, 1, { yes: true }, seeded(1))).toBeUndefined();
    expect(game.play(s, 0, { do: 'deal', with: 2 }, seeded(1))).toBeTypeOf('string');
    expect(game.play(s, 0, { do: 'deal', with: 1 }, seeded(1))).toBeUndefined();
    expect([s.hands[0]!.slice(0, 5), s.hands[1]!.slice(0, 5)]).toEqual([[0, 1, 0, 0, 1], [0, 1, 1, 0, 0]]);
  });
  it('takes half of too full a hand on a seven, and a wall saves two more', () => {
    const s = begun({ add: 'cities' });
    s.phase = 'roll';
    give(s, 0, 4, 5);
    give(s, 1, 3, 3, 1);
    give(s, 2, 8);
    s.towns.find((t) => t?.seat === 2 && t.size === 2)!.wall = true;
    expect(keeps(s, 2)).toBe(9);
    // The dice ask for two numbers of the generator: 3 and 4.
    const fixed = [0.4, 0.55, 0.9];
    expect(game.play(s, 0, { do: 'roll' }, () => fixed.shift() ?? 0.9)).toBeUndefined();
    expect(s.dice[0] + s.dice[1]).toBe(7);
    expect(s.todo[0]).toEqual({ kind: 'discard', left: [4, 0, 0] });
    expect(game.play(s, 0, { do: 'discard', goods: [4, 0, 0, 0, 0, 0, 0, 0] }, seeded(1))).toBeUndefined();
    // Until the raiders have been, the robber stays where he is.
    expect(s.todo).toEqual([]);
  });
  it('sends raiders against the cities, and rewards who kept most guards', () => {
    for (const ranks of [[3, 1], [1, 0]]) {
      const s = begun({ add: 'cities' });
      const [raiders] = strength(s);
      expect(raiders).toBe(3);
      s.raid = 6;
      s.phase = 'roll';
      s.guards = ranks.flatMap((rank, seat) => (rank ? [{ seat, at: -1 - seat, rank, awake: true, busy: false }] : []));
      const fixed = [0, 0, 0.99];
      expect(game.play(s, 0, { do: 'roll' }, () => fixed.shift() ?? 0.5)).toBeUndefined();
      expect(s.raids).toBe(1);
      expect(s.guards.every((g) => !g.awake)).toBe(true);
      if (ranks[0] === 3) expect(s.heroes).toEqual([1, 0, 0]);
      else expect([0, 1, 2].map((i) => s.towns.filter((t) => t?.seat === i && t.size === 2).length)).toEqual([1, 0, 0]);
    }
  });
  it('raises works, and hands the great house over only to who finishes first', () => {
    const s = begun({ add: 'cities' });
    for (let i = 0; i < 4; i++) {
      give(s, 0, 0, 0, 0, 0, 0, i + 1);
      expect(game.play(s, 0, { do: 'improve', work: 0 }, seeded(1))).toBeUndefined();
    }
    expect([s.great[0], points(s, 0)]).toEqual([0, 5]);
    s.works[1] = [3, 0, 0];
    s.turn = 1;
    for (const [n, holder] of [[4, 0], [5, 1]] as const) {
      give(s, 1, 0, 0, 0, 0, 0, n);
      expect(game.play(s, 1, { do: 'improve', work: 0 }, seeded(1))).toBeUndefined();
      expect(s.great[0]).toBe(holder);
    }
    expect(s.towns.filter((t) => t?.great === 0)).toHaveLength(1);
  });
  it('lets every progress card be played', () => {
    const random = seeded(8);
    for (const kind of (Object.keys(DEEDS) as Deed[]).filter((k) => k !== 'charter' && k !== 'press')) {
      const s = begun({ add: 'cities' });
      s.deeds = [[kind], ['herald'], []];
      s.goal = 99;
      s.honours[1] = 3;
      give(s, 1, 2, 2, 2, 2, 2, 1, 1, 1);
      s.guards = [{ seat: 1, at: 0, rank: 1, awake: false, busy: false }, { seat: 0, at: 1, rank: 1, awake: false, busy: false }];
      const city = s.towns.findIndex((t) => t?.seat === 0 && t.size === 2);
      const move = { do: 'deed', kind, good: kind === 'toll' ? 6 : 1, from: 1, v: kind === 'mason' ? city : 0, hex: shape(s).corners[city]!.hexes.find((h) => 'TCWGO'.includes(s.land[h]!)) };
      expect(game.play(s, 0, move, random), kind).toBeUndefined();
      if (kind !== 'spy') expect(s.deeds[0], kind).toEqual([]);
    }
  });
  it('shows nobody the hands, cards, dark lands or decks of others', () => {
    const s = begun({ map: 'fog', add: 'cities' });
    s.deeds[1] = ['uprising'];
    s.cards[1] = [{ kind: 'landmark', turn: 0 }];
    give(s, 1, 3);
    const seen = game.see(s, 0) as any;
    const text = JSON.stringify(seen);
    for (const word of ['uprising', 'landmark', 'captain', 'under', 'rolled']) expect(text).not.toContain(word + '"');
    expect([seen.hands[1], seen.held[1], seen.many[1], seen.bought[1]]).toEqual([[], 3, 1, 1]);
    expect(seen.land).toContain('?');
    // The robber can be aimed with what is seen.
    for (let h = 0; h < s.land.length; h++) expect(victims(seen, 0, h)).toEqual(victims(s, 0, h));
  });
  it('is played better by a better computer', () => {
    let won = 0;
    // Of 24 games, three seats in turn: eight would be chance. Once ten are won the rest cannot change that.
    for (let k = 0; k < 24 && won < 10; k++) {
      const random = seeded(k + 1);
      const s = game.deal(3, cleanOptions(game, { map: MAPS[k % 4]!, add: k % 3 ? 'none' : 'cities' })!, random) as IslesState;
      for (let i = 0; !game.over(s) && i < 20_000; i++) {
        const seat = game.turn(s)[0]!;
        s.level = seat === k % 3 ? 3 : 1;
        expect(game.play(s, seat, game.bot(s, seat, random), random)).toBeUndefined();
      }
      if (s.winners?.[0] === k % 3) won++;
    }
    expect(won).toBeGreaterThan(9);
  }, 60_000);
});
