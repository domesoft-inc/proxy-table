// The isles of Hearth & Harbour: six-sided lands, the corners where houses stand and the edges where roads
// and ships go. A map is drawn in rows of letters: `.` sea, `m` land to begin on, `i` land further out,
// `$` gold, `?` nobody knows yet. Rows are centred, so that neighbours differ by an odd number.
import { pick, range, shuffle, type Random } from './game.js';

export interface Shape {
  hexes: readonly { x: number; y: number; code: string; corners: readonly number[]; edges: readonly number[] }[];
  corners: readonly { x: number; y: number; hexes: readonly number[]; edges: readonly number[]; near: readonly number[] }[];
  edges: readonly { a: number; b: number; hexes: readonly number[] }[];
  wide: number;
  high: number;
}
const DRAWN = {
  isle: ['.... .mmm. .mmmm. .mmmmm. .mmmm. .mmm. ....', '...... .mmmmm. .mmmmmm. .mmmmmmm. .mmmmmm. .mmmmm. ......'],
  shores: ['........... ..mmm..ii. ..mmmm..$i. .mmmmm.... ..mmmm..i.. ..mmm..i$. ...........', '............. ..mmmm..ii.. ..mmmmm..$i.. .mmmmmm..... ..mmmmm..i... ..mmmm..i$i. .............'],
  fog: ['........... ..mm.????. .mmmm.????. .mmm.????. .mmmm.????. ..mm.????. ...........', '............. ..mmm.?????. .mmmmm.?????. .mmmm.?????. .mmmmm.?????. ..mmm.?????. .............'],
  many: ['........... .mm..mm.m. .mmm..m..m. ..m..m..m. .m..mm..mm. .mm.mm..m. ...........', '............. .mmm.mmm.mm. .mm...mm..mm. ..m.m.m.m.m. .mm..mm...mm. .mm.mmm.mmm. .............'],
} as const;
export type IslesMap = keyof typeof DRAWN;
export const ISLES_MAPS: Readonly<Record<IslesMap, { name: string; about: string; goal: number; sea: boolean }>> = {
  isle: { name: 'The island', about: 'One island, no ships', goal: 10, sea: false },
  shores: { name: 'New shores', about: 'Ships, gold and small islands', goal: 13, sea: true },
  fog: { name: 'Hidden isles', about: 'Sail out and see what is there', goal: 12, sea: true },
  many: { name: 'Scattered isles', about: 'Many islands, begin anywhere', goal: 13, sea: true },
};
/** Six sides out to half a unit's measure: across in halves of a hex, down in quarters of its height. */
export const ACROSS = Math.sqrt(3) / 2;
export const DOWN = 0.5;
const made = new Map<string, Shape>();
export function shapeOf(map: IslesMap, large: boolean): Shape {
  const key = `${map}${large}`;
  let out = made.get(key);
  if (out) return out;
  const rows = DRAWN[map][large ? 1 : 0].split(' ');
  const corners: { x: number; y: number; hexes: number[]; edges: number[]; near: number[] }[] = [];
  const edges: { a: number; b: number; hexes: number[] }[] = [];
  const byPlace = new Map<string, number>();
  const byEnds = new Map<string, number>();
  const hexes: { x: number; y: number; code: string; corners: number[]; edges: number[] }[] = [];
  rows.forEach((row, r) => [...row].forEach((code, i) => {
    const [cx, cy] = [2 * i - (row.length - 1), 3 * r - (rows.length - 1) * 1.5];
    const at = hexes.length;
    const own = ([[0, -2], [1, -1], [1, 1], [0, 2], [-1, 1], [-1, -1]] as const).map(([dx, dy]) => {
      const place = `${cx + dx},${cy + dy}`;
      let c = byPlace.get(place);
      if (c === undefined) {
        byPlace.set(place, (c = corners.length));
        corners.push({ x: (cx + dx) * ACROSS, y: (cy + dy) * DOWN, hexes: [], edges: [], near: [] });
      }
      corners[c]!.hexes.push(at);
      return c;
    });
    const sides = own.map((a, k) => {
      const b = own[(k + 1) % 6]!;
      const ends = a < b ? `${a},${b}` : `${b},${a}`;
      let e = byEnds.get(ends);
      if (e === undefined) {
        byEnds.set(ends, (e = edges.length));
        edges.push({ a, b, hexes: [] });
        corners[a]!.edges.push(e);
        corners[b]!.edges.push(e);
        corners[a]!.near.push(b);
        corners[b]!.near.push(a);
      }
      edges[e]!.hexes.push(at);
      return e;
    });
    hexes.push({ x: cx * ACROSS, y: cy * DOWN, code, corners: own, edges: sides });
  }));
  out = { hexes, corners, edges, wide: Math.max(...rows.map((r) => r.length)) * ACROSS * 2, high: rows.length * 1.5 + 0.5 };
  made.set(key, out);
  return out;
}
/** What a land is: T timber, C clay, W wool, G grain, O ore, D desert, L lake; `.` sea, `$` gold, `?` unknown. */
export const YIELDS = 'TCWGO';
export interface Ground { land: string[]; num: number[]; under: (readonly [string, number] | null)[]; harbours: { edge: number; kind: number }[]; shoals: { edge: number; num: number }[] }
export const PIPS = [0, 0, 1, 2, 3, 4, 5, 0, 5, 4, 3, 2, 1];

export function lay(map: IslesMap, large: boolean, lake: boolean, random: Random): Ground {
  const shape = shapeOf(map, large);
  const { hexes, edges, corners } = shape;
  const grounds = (n: number, deserts: number): string[] => {
    const out: string[] = range(deserts).map(() => (lake ? 'L' : 'D'));
    const order = 'TGWCOTGWTGWCOTGWCO';
    for (let i = 0; out.length < n; i++) out.push(order[i % order.length]!);
    return shuffle(out, random);
  };
  const land = hexes.map((h) => (h.code === 'm' || h.code === 'i' ? '' : h.code));
  const start = range(hexes.length).filter((i) => hexes[i]!.code === 'm');
  const out = range(hexes.length).filter((i) => hexes[i]!.code === 'i');
  grounds(start.length, start.length > 24 ? 2 : 1).forEach((g, k) => (land[start[k]!] = g));
  grounds(out.length, 0).forEach((g, k) => (land[out[k]!] = g));
  const want = range(hexes.length).filter((i) => YIELDS.includes(land[i]!) || land[i] === '$');
  const beside = (i: number): number[] => [...new Set(hexes[i]!.corners.flatMap((c) => corners[c]!.hexes))].filter((k) => k !== i);
  const all = [5, 9, 6, 10, 4, 8, 3, 11, 5, 9, 6, 10, 4, 8, 3, 11, 2, 12];
  let num = hexes.map(() => 0);
  // No two of the best numbers side by side, and none of them on gold.
  for (let tries = 0; tries < 400; tries++) {
    num = hexes.map(() => 0);
    const mixed = shuffle(range(want.length).map((i) => all[i % all.length]!), random);
    want.forEach((i, k) => (num[i] = mixed[k]!));
    if (want.every((i) => PIPS[num[i]!] !== 5 || (land[i] !== '$' && beside(i).every((k) => PIPS[num[k]!] !== 5)))) break;
  }
  // What lies in the unknown: a good half of it is land.
  const dark = range(hexes.length).filter((i) => land[i] === '?');
  const hidden = shuffle([...grounds(Math.round(dark.length * 0.58), 0), '$', '$', ...range(dark.length).map(() => '.')].slice(0, dark.length), random);
  const under = hexes.map((): readonly [string, number] | null => null);
  dark.forEach((i, k) => (under[i] = [hidden[k]!, hidden[k] === '.' ? 0 : pick([3, 4, 5, 6, 8, 9, 10, 11], random)]));
  // Harbours along the coast, none at the next corner to another.
  const coast = shuffle(range(edges.length).filter((e) => {
    const h = edges[e]!.hexes.map((i) => land[i]!);
    return h.length === 2 && h.filter((t) => t === '.').length === 1 && h.some((t) => YIELDS.includes(t) || t === 'D' || t === 'L') && edges[e]!.hexes.some((i) => hexes[i]!.code === 'm');
  }), random);
  const many = large ? 11 : 9;
  const near = (e: number, f: number): boolean => {
    const ends = [edges[e]!.a, edges[e]!.b];
    return [edges[f]!.a, edges[f]!.b].some((v) => ends.includes(v) || corners[v]!.near.some((n) => ends.includes(n)));
  };
  let places: number[] = [];
  for (let tries = 0; tries < 60 && places.length < many; tries++) {
    const now: number[] = [];
    for (const e of shuffle(coast, random)) if (now.length < many && !now.some((f) => near(e, f))) now.push(e);
    if (now.length > places.length) places = now;
  }
  const kinds = shuffle([0, 1, 2, 3, 4, ...range(Math.max(0, places.length - 5)).map(() => 5)], random);
  const harbours = places.map((edge, k) => ({ edge, kind: kinds[k]! }));
  const shoals: { edge: number; num: number }[] = [];
  if (lake) for (const e of coast) if (shoals.length < 6 && !places.some((f) => f === e || [edges[f]!.a, edges[f]!.b].some((v) => v === edges[e]!.a || v === edges[e]!.b)) && !shoals.some((o) => near(o.edge, e))) shoals.push({ edge: e, num: [4, 10, 5, 9, 6, 8][shoals.length]! });

  return { land, num, under, harbours, shoals };
}
