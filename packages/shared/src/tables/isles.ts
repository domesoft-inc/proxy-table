// Hearth & Harbour: settle the isles, trade for what you lack, and be the first with enough points.
// Ships and far shores belong to the map; cities with their works, guards and raiders, and the life of the
// harbour (fish, harbourmaster, a kinder robber) are add-ons, for any map.
import { LEVEL, int, range, shuffle, whole, who, type Random, type TableGame } from './game.js';
import { islesBot } from './islesBot.js';
import { ISLES_MAPS, PIPS, YIELDS, lay, shapeOf, type Ground, type IslesMap, type Shape } from './islesMap.js';

/** Timber, clay, wool, grain, ore; then what cities make: cloth, coin, paper. */
export type Goods = number[];
export const GOODS = ['timber', 'clay', 'wool', 'grain', 'ore', 'cloth', 'coin', 'paper'] as const;
const no = (): Goods => [0, 0, 0, 0, 0, 0, 0, 0];
const of = (...n: number[]): Goods => no().map((_, i) => n[i] ?? 0);
export const sum = (g: readonly number[]): number => g.reduce((a, b) => a + b, 0);
export const COST = { road: of(1, 1), ship: of(1, 0, 1), house: of(1, 1, 1, 1), city: of(0, 0, 0, 2, 3), card: of(0, 0, 1, 1, 1), guard: of(0, 0, 1, 0, 1), wake: of(0, 0, 0, 1), raise: of(0, 0, 1, 0, 1), wall: of(0, 2) } as const;
export const LIMIT = { road: 15, ship: 15, house: 5, city: 4, guard: 6, wall: 3 };
/** The cards of the plain game. */
export const CARDS = {
  captain: { name: 'Captain', does: 'Move the robber and take a card from somebody there.', many: 14 },
  roads: { name: 'Roadworks', does: 'Lay two roads or ships for free.', many: 2 },
  harvest: { name: 'Harvest', does: 'Take any two goods.', many: 2 },
  decree: { name: 'Decree', does: 'Name a good: everyone gives you all they have of it.', many: 2 },
  landmark: { name: 'Landmark', does: 'A point, kept secret until you win.', many: 5 },
} as const;
export type Card = keyof typeof CARDS;
/** The three works of a city, and the cards each of them brings. */
export const WORKS = [
  { name: 'Market', good: 5, colour: '#e8b92c', steps: ['Stalls', 'Market hall', 'Guild house', 'Bank', 'Great exchange'], gift: 'Trade cloth, coin and paper 2 for 1' },
  { name: 'Keep', good: 6, colour: '#3d7fe0', steps: ['Watch', 'Gatehouse', 'Barracks', 'Castle', 'High seat'], gift: 'Guards may reach the third rank' },
  { name: 'College', good: 7, colour: '#3fae5a', steps: ['Scribes', 'Library', 'Aqueduct', 'Theatre', 'Observatory'], gift: 'Take any good when a roll gives you nothing' },
] as const;
export const DEEDS = {
  levy: { deck: 0, many: 2, name: 'Levy', does: 'Name a good: everyone gives you up to two of it.' },
  toll: { deck: 0, many: 2, name: 'Toll gate', does: 'Name cloth, coin or paper: everyone gives you one.' },
  bazaar: { deck: 0, many: 2, name: 'Bazaar', does: 'Name a good: trade it 2 for 1 this turn.' },
  debts: { deck: 0, many: 2, name: 'Old debts', does: 'Take two cards from somebody with more points.' },
  stall: { deck: 0, many: 3, name: 'Merchant', does: 'Set the merchant on a land of yours: trade its good 2 for 1, and a point while he stays.' },
  feast: { deck: 0, many: 2, name: 'Harvest feast', does: 'Everyone gives you one card.' },
  herald: { deck: 1, many: 2, name: 'Herald', does: 'All your guards wake.' },
  turncoat: { deck: 1, many: 2, name: 'Turncoat', does: 'A guard of somebody else leaves, and brings you wool and ore.' },
  tithe: { deck: 1, many: 2, name: 'Tithe', does: 'Move the robber and take a card from everybody there.' },
  uprising: { deck: 1, many: 2, name: 'Uprising', does: 'Whoever has as many points as you or more loses half their cards.' },
  spy: { deck: 1, many: 3, name: 'Spy', does: 'Take a progress card from somebody.' },
  wedding: { deck: 1, many: 2, name: 'Royal wedding', does: 'Everyone with more points gives you two cards.' },
  charter: { deck: 1, many: 1, name: 'Charter', does: 'A point, at once.' },
  crane: { deck: 2, many: 2, name: 'Crane', does: 'Your next work this turn costs one less.' },
  mason: { deck: 2, many: 1, name: 'Mason', does: 'A wall for one of your cities, for free.' },
  plough: { deck: 2, many: 2, name: 'Plough', does: 'Two grain for each field you live by.' },
  mine: { deck: 2, many: 2, name: 'Deep mine', does: 'Two ore for each mountain you live by.' },
  physician: { deck: 2, many: 2, name: 'Physician', does: 'Your next city this turn costs only two ore and one grain.' },
  paving: { deck: 2, many: 2, name: 'Paving', does: 'Lay two roads or ships for free.' },
  smith: { deck: 2, many: 2, name: 'Smith', does: 'Raise up to two of your guards by a rank.' },
  press: { deck: 2, many: 1, name: 'Printing press', does: 'A point, at once.' },
} as const;
export type Deed = keyof typeof DEEDS;
/** What fish buy. */
export const CATCH = { chase: 2, pinch: 3, good: 4, road: 5, card: 7 } as const;
export const RAID_AT = 7;
export const ISLAND = 2;
const LAST_ROUND = 90;

export interface Town { seat: number; size: 1 | 2; wall?: boolean; /** The work whose great house stands here. */ great?: number }
export interface Way { seat: number; ship: boolean; turn: number }
export interface Guard { seat: number; at: number; rank: number; awake: boolean; /** Has woken or done something this turn. */ busy: boolean }
export type Todo = { kind: 'discard'; left: number[] } | { kind: 'gold'; seat: number; n: number } | { kind: 'robber'; seat: number; all?: boolean } | { kind: 'roads'; seat: number; n: number };
export interface IslesState extends Ground {
  map: IslesMap;
  large: boolean;
  add: string;
  goal: number;
  towns: (Town | null)[];
  ways: (Way | null)[];
  robber: number;
  pirate: number;
  hands: Goods[];
  bank: Goods;
  phase: 'setup' | 'roll' | 'main' | 'over';
  turn: number;
  round: number;
  setup: { order: number[]; house: number | null };
  todo: Todo[];
  dice: [number, number];
  /** The third die: a work's gate, or 3 for the raiders. */
  gate: number;
  rolls: number;
  /** With an even deck of rolls, what is left of it. */
  rolled: number[] | null;
  deck: Card[];
  cards: { kind: Card; turn: number }[][];
  played: boolean;
  captains: number[];
  longest: number | null;
  army: number | null;
  offer: { give: Goods; get: Goods; said: (boolean | null)[] } | null;
  offered: number;
  moved: boolean;
  /** Islands each has settled beyond the ones they began on. */
  islands: number[][];
  homes: number[][];
  works: number[][];
  great: (number | null)[];
  guards: Guard[];
  raid: number;
  raids: number;
  heroes: number[];
  deeds: Deed[][];
  deedDecks: Deed[][];
  honours: number[];
  stall: { seat: number; hex: number } | null;
  cheap: { work: boolean; city: boolean; good: number | null };
  fish: number[];
  master: number | null;
  count: number;
  /** What each got by the last roll, for the eye. */
  gained: Goods[];
  winners: number[] | null;
  level: number;
  said: string;
}
export const shape = (s: Pick<IslesState, 'map' | 'large'>): Shape => shapeOf(s.map, s.large);
export const hasCities = (s: Pick<IslesState, 'add'>): boolean => s.add === 'cities' || s.add === 'both';
export const hasFish = (s: Pick<IslesState, 'add'>): boolean => s.add === 'harbour' || s.add === 'both';
type Seen = Pick<IslesState, 'map' | 'large' | 'add' | 'land' | 'towns' | 'ways' | 'guards' | 'pirate' | 'turn' | 'round'>;
export const isLand = (t: string): boolean => t !== '.' && t !== '?';
const afford = (hand: Goods, cost: readonly number[]): boolean => cost.every((n, i) => hand[i]! >= n);
export { afford };

/** Whether somebody else holds a corner, so that no way of `seat` goes on through it. */
const held = (s: Seen, v: number, seat: number): boolean => (s.towns[v] !== null && s.towns[v]!.seat !== seat) || s.guards.some((g) => g.at === v && g.seat !== seat);
export function mayRoad(s: Seen, seat: number, e: number, ship: boolean): boolean {
  const { edges, corners } = shape(s);
  const edge = edges[e];
  if (!edge || s.ways[e]) return false;
  const beside = edge.hexes.map((h) => s.land[h]!);
  if (ship ? !ISLES_MAPS[s.map].sea || !beside.includes('.') || edge.hexes.includes(s.pirate) : !beside.some(isLand)) return false;
  if (s.ways.filter((w) => w?.seat === seat && w.ship === ship).length >= LIMIT[ship ? 'ship' : 'road']) return false;
  return [edge.a, edge.b].some((v) => s.towns[v]?.seat === seat || (!held(s, v, seat) && corners[v]!.edges.some((o) => o !== e && s.ways[o]?.seat === seat && s.ways[o]!.ship === ship)));
}
/** A corner where a house may stand as far as the ground and the neighbours go. */
export const openGround = (s: Pick<IslesState, 'map' | 'large' | 'land' | 'towns' | 'guards'>, v: number): boolean => {
  const { corners } = shape(s);
  return !!corners[v] && !s.towns[v] && !s.guards.some((g) => g.at === v) && corners[v]!.near.every((n) => !s.towns[n]) && corners[v]!.hexes.some((h) => isLand(s.land[h]!));
};
export const wallsLeft = (s: Pick<Seen, 'towns'>, seat: number): number => LIMIT.wall - s.towns.filter((t) => t?.seat === seat && t.wall).length;
export const mayHouse = (s: Seen, seat: number, v: number): boolean => openGround(s, v) && shape(s).corners[v]!.edges.some((e) => s.ways[e]?.seat === seat) && s.towns.filter((t) => t?.seat === seat && t.size === 1).length < LIMIT.house;
export const mayStart = (s: Seen, v: number): boolean => openGround(s, v) && shape(s).corners[v]!.hexes.some((h) => shape(s).hexes[h]!.code === 'm');
export const mayCity = (s: Seen, seat: number, v: number): boolean => s.towns[v]?.seat === seat && s.towns[v]!.size === 1 && s.towns.filter((t) => t?.seat === seat && t.size === 2).length < LIMIT.city;
/** Corners a guard of `seat` can stand on: touched by their own ways, and nobody's town. */
export const posts = (s: Seen, seat: number): number[] => range(s.towns.length).filter((v) => !s.towns[v] && !s.guards.some((g) => g.at === v) && shape(s).corners[v]!.edges.some((e) => s.ways[e]?.seat === seat));
/** Where a guard can march: along the ways of its own side, to a free corner or a weaker guard. */
export function marches(s: Seen, guard: Guard): number[] {
  const { corners, edges } = shape(s);
  const seen = new Set([guard.at]);
  const todo = [guard.at];
  const out: number[] = [];
  while (todo.length) {
    const at = todo.pop()!;
    for (const e of corners[at]!.edges) if (s.ways[e]?.seat === guard.seat) {
      const to = edges[e]!.a === at ? edges[e]!.b : edges[e]!.a;
      if (seen.has(to)) continue;
      seen.add(to);
      const there = s.guards.find((g) => g.at === to);
      if (!s.towns[to] && (!there || (there.seat !== guard.seat && there.rank < guard.rank))) out.push(to);
      if (!held(s, to, guard.seat)) todo.push(to);
    }
  }
  return out;
}
/** A ship that can sail elsewhere: its far end touches nothing of its owner's. */
export function loose(s: Seen, seat: number, e: number): boolean {
  const { corners, edges } = shape(s);
  const way = s.ways[e];
  if (!way?.ship || way.seat !== seat || way.turn === s.round || edges[e]!.hexes.includes(s.pirate)) return false;
  return [edges[e]!.a, edges[e]!.b].some((v) => s.towns[v]?.seat !== seat && !corners[v]!.edges.some((o) => o !== e && s.ways[o]?.seat === seat && s.ways[o]!.ship));
}
/** What the bank takes for one of each good. */
export function rates(s: Pick<IslesState, 'map' | 'large' | 'towns' | 'harbours' | 'works' | 'stall' | 'land' | 'cheap' | 'turn'>, seat: number): number[] {
  const { edges } = shape(s);
  const out = GOODS.map(() => 4);
  for (const { edge, kind } of s.harbours) if ([edges[edge]!.a, edges[edge]!.b].some((v) => s.towns[v]?.seat === seat)) {
    if (kind === 5) out.forEach((n, i) => (out[i] = Math.min(n, 3)));
    else out[kind] = 2;
  }
  if ((s.works[seat]?.[0] ?? 0) >= 3) for (const i of [5, 6, 7]) out[i] = 2;
  if (s.stall?.seat === seat && YIELDS.includes(s.land[s.stall.hex]!)) out[YIELDS.indexOf(s.land[s.stall.hex]!)] = 2;
  if (s.cheap.good !== null && s.turn === seat) out[s.cheap.good] = 2;
  return out;
}
/** The longest unbroken way of a player: each road and ship once, changing from one to the other only at a town. */
export function longestWay(s: Seen, seat: number): number {
  const { corners, edges } = shape(s);
  const own = range(edges.length).filter((e) => s.ways[e]?.seat === seat);
  const used = new Set<number>();
  let top = 0;
  const go = (v: number, ship: boolean | null, n: number): void => {
    top = Math.max(top, n);
    if (n && held(s, v, seat)) return;
    for (const e of corners[v]!.edges) {
      const way = s.ways[e];
      if (way?.seat !== seat || used.has(e) || (ship !== null && way.ship !== ship && s.towns[v]?.seat !== seat)) continue;
      used.add(e);
      go(edges[e]!.a === v ? edges[e]!.b : edges[e]!.a, way.ship, n + 1);
      used.delete(e);
    }
  };
  for (const v of new Set(own.flatMap((e) => [edges[e]!.a, edges[e]!.b]))) go(v, null, 0);
  return top;
}
/** Which lands hang together: for each land the number of its island, -1 for the sea. */
export function islandsOf(s: Pick<IslesState, 'map' | 'large' | 'land'>): number[] {
  const { hexes, edges } = shape(s);
  const out = hexes.map(() => -1);
  let n = 0;
  hexes.forEach((_, i) => {
    if (out[i]! >= 0 || !isLand(s.land[i]!)) return;
    const todo = [i];
    out[i] = n;
    while (todo.length) for (const e of hexes[todo.pop()!]!.edges) for (const h of edges[e]!.hexes) if (out[h]! < 0 && isLand(s.land[h]!)) {
      out[h] = n;
      todo.push(h);
    }
    n += 1;
  });
  return out;
}
/** Points anybody can count; `all` adds the landmarks a player keeps to themself. */
export function points(s: Pick<IslesState, 'towns' | 'longest' | 'army' | 'islands' | 'great' | 'heroes' | 'honours' | 'stall' | 'master' | 'cards'>, seat: number, all = false): number {
  const towns = s.towns.reduce((n, t) => n + (t?.seat === seat ? t.size : 0), 0);
  return towns + (s.longest === seat ? 2 : 0) + (s.army === seat ? 2 : 0) + s.islands[seat]!.length * ISLAND + s.great.filter((g) => g === seat).length * 2 + s.heroes[seat]! + s.honours[seat]! + (s.stall?.seat === seat ? 1 : 0) + (s.master === seat ? 2 : 0) + (all ? s.cards[seat]!.filter((c) => c.kind === 'landmark').length : 0);
}
export const keeps = (s: Pick<IslesState, 'towns'>, seat: number): number => 7 + 2 * s.towns.filter((t) => t?.seat === seat && t.wall).length;
/** The raiders' strength and what stands against them. */
export const strength = (s: Pick<IslesState, 'towns' | 'guards'>): [raiders: number, guards: number] => [s.towns.filter((t) => t?.size === 2).length, sum(s.guards.filter((g) => g.awake).map((g) => g.rank))];
/** Whom the robber or the pirate can rob on a land, and whether he may go there at all. */
export function victims(s: IslesState | Parameters<typeof points>[0] & Seen & Pick<IslesState, 'hands'> & { held?: number[] }, seat: number, hex: number): number[] {
  const { hexes } = shape(s);
  const size = (i: number): number => ('held' in s && s.held ? s.held[i]! : sum(s.hands[i]!));
  const there = s.land[hex] === '.' ? hexes[hex]!.edges.flatMap((e) => (s.ways[e]?.ship ? [s.ways[e]!.seat] : [])) : hexes[hex]!.corners.flatMap((v) => (s.towns[v] ? [s.towns[v]!.seat] : []));
  return [...new Set(there)].filter((i) => i !== seat && size(i) > 0);
}
export function mayRob(s: Parameters<typeof points>[0] & Seen & Pick<IslesState, 'robber'>, seat: number, hex: number): boolean {
  const { hexes } = shape(s);
  const t = s.land[hex];
  if (t === undefined || t === '?' || hex === s.robber || hex === s.pirate) return false;
  if (t === '.') return ISLES_MAPS[s.map].sea;
  // With the harbour add-on he leaves those alone who have hardly begun.
  return !hasFish(s) || hexes[hex]!.corners.every((v) => !s.towns[v] || s.towns[v]!.seat === seat || points(s, s.towns[v]!.seat) > 2);
}

const give = (s: IslesState, seat: number, goods: readonly number[]): Goods => {
  const got = goods.map((n, i) => Math.min(n, s.bank[i]!));
  got.forEach((n, i) => {
    s.bank[i]! -= n;
    s.hands[seat]![i]! += n;
  });
  return got;
};
const pay = (s: IslesState, seat: number, goods: readonly number[]): void => goods.forEach((n, i) => {
  s.hands[seat]![i]! -= n;
  s.bank[i]! += n;
});
function anyOf(hand: Goods, random: Random): number {
  let k = int(random, sum(hand));
  return hand.findIndex((n) => (k -= n) < 0);
}
function take(s: IslesState, from: number, to: number, n: number, random: Random): void {
  for (let i = 0; i < n && sum(s.hands[from]!) > 0; i++) {
    const g = anyOf(s.hands[from]!, random);
    s.hands[from]![g]! -= 1;
    s.hands[to]![g]! += 1;
  }
}
const lands = (s: IslesState, v: number): readonly number[] => shape(s).corners[v]!.hexes;
/** Seats from the one whose turn it is, round the table. */
const round = (s: IslesState): number[] => range(s.hands.length).map((i) => (s.turn + i) % s.hands.length);

function judge(s: IslesState): void {
  const n = s.hands.length;
  const long = range(n).map((i) => longestWay(s, i));
  const most = Math.max(...long);
  if (s.longest !== null && long[s.longest]! < Math.max(5, most)) s.longest = null;
  if (s.longest === null && most >= 5 && long.filter((l) => l === most).length === 1) s.longest = long.indexOf(most);
  const army = Math.max(...s.captains);
  if (army >= 3 && (s.army === null || s.captains[s.army]! < army)) s.army = s.captains.indexOf(army);
  if (hasFish(s)) {
    const { edges } = shape(s);
    const at = range(n).map((i) => sum(s.harbours.flatMap(({ edge }) => [edges[edge]!.a, edges[edge]!.b]).map((v) => (s.towns[v]?.seat === i ? s.towns[v]!.size : 0))));
    const top = Math.max(...at);
    if (top >= 3 && (s.master === null || at[s.master]! < top)) s.master = at.indexOf(top);
  }
  if (s.phase === 'main' && points(s, s.turn, true) >= s.goal) {
    s.winners = [s.turn];
    s.phase = 'over';
    s.todo = [];
    s.offer = null;
    s.said = `${who(s.turn)} wins with ${points(s, s.turn, true)} points`;
  }
}
/** Whatever lies in the dark by the corner `v` comes to light; who finds land gets some of it. */
function explore(s: IslesState, seat: number, v: number): void {
  for (const h of lands(s, v)) if (s.land[h] === '?') {
    const [t, n] = s.under[h]!;
    s.land[h] = t;
    s.num[h] = n;
    s.under[h] = null;
    if (t === '$') s.todo.push({ kind: 'gold', seat, n: 1 });
    else if (YIELDS.includes(t)) give(s, seat, of(...range(5).map((i) => (YIELDS[i] === t ? 1 : 0))));
    s.said = t === '.' ? `${who(seat)} finds open sea` : `${who(seat)} finds ${t === '$' ? 'gold' : 'new land'}`;
  }
}
function road(s: IslesState, seat: number, e: number, ship: boolean): void {
  s.ways[e] = { seat, ship, turn: s.round };
  s.count += 1;
  s.said = `${who(seat)} ${ship ? 'builds a ship' : 'lays a road'}`;
  const { a, b } = shape(s).edges[e]!;
  explore(s, seat, a);
  explore(s, seat, b);
}
function house(s: IslesState, seat: number, v: number): void {
  s.towns[v] = { seat, size: 1 };
  s.count += 1;
  s.said = `${who(seat)} builds a house`;
  const island = islandsOf(s);
  const here = lands(s, v).map((h) => island[h]!).filter((i) => i >= 0);
  // Islands are known by one land on them: in the dark they can grow together.
  const same = (hex: number): boolean => here.includes(island[hex]!);
  if (s.phase === 'setup') s.homes[seat]!.push(lands(s, v).find((h) => isLand(s.land[h]!))!);
  else if (ISLES_MAPS[s.map].sea && !s.homes[seat]!.some(same) && !s.islands[seat]!.some(same)) {
    s.islands[seat]!.push(lands(s, v).find((h) => isLand(s.land[h]!))!);
    s.said = `${who(seat)} settles a new island: ${ISLAND} points more`;
  }
}
function drawDeed(s: IslesState, seat: number, deck: number): void {
  if (s.deeds[seat]!.length >= 4 || !s.deedDecks[deck]!.length) return;
  const deed = s.deedDecks[deck]!.pop()!;
  if (deed === 'charter' || deed === 'press') {
    s.honours[seat]! += 1;
    s.said = `${who(seat)}: ${DEEDS[deed].name}, a point`;
  } else s.deeds[seat]!.push(deed);
}
function raid(s: IslesState, random: Random): void {
  const [raiders, guards] = strength(s);
  const each = s.hands.map((_, i) => sum(s.guards.filter((g) => g.seat === i && g.awake).map((g) => g.rank)));
  s.raids += 1;
  s.raid = 0;
  if (guards >= raiders) {
    const most = Math.max(...each);
    const best = range(each.length).filter((i) => each[i] === most && most > 0);
    if (best.length === 1) s.heroes[best[0]!]! += 1;
    else for (const i of best) drawDeed(s, i, int(random, 3));
    s.said = `The raiders are beaten off${best.length === 1 ? `: a point for ${who(best[0]!)}` : ''}`;
  } else {
    // Only who has a city to lose can lose one.
    const open = range(each.length).filter((i) => s.towns.some((t) => t?.seat === i && t.size === 2 && t.great === undefined));
    const least = Math.min(...open.map((i) => each[i]!));
    const hit = open.filter((i) => each[i] === least);
    for (const i of hit) {
      const mine = range(s.towns.length).filter((v) => s.towns[v]?.seat === i && s.towns[v]!.size === 2 && s.towns[v]!.great === undefined);
      const v = mine.sort((a, b) => sum(lands(s, a).map((h) => PIPS[s.num[h]!]!)) - sum(lands(s, b).map((h) => PIPS[s.num[h]!]!)))[0]!;
      s.towns[v] = { seat: i, size: 1 };
    }
    s.said = hit.length ? `The raiders burn a city of ${hit.map(who).join(' and ')}` : 'The raiders find nothing to burn';
  }
  for (const g of s.guards) g.awake = false;
}
function produce(s: IslesState, n: number): void {
  const { corners, edges } = shape(s);
  const due = s.hands.map(no);
  const gold = s.hands.map(() => 0);
  const fish = s.hands.map(() => 0);
  s.towns.forEach((t, v) => {
    if (!t) return;
    for (const h of corners[v]!.hexes) {
      if (h === s.robber) continue;
      const land = s.land[h]!;
      if (land === 'L' && [2, 3, 11, 12].includes(n)) fish[t.seat]! += t.size;
      if (s.num[h] !== n) continue;
      if (land === '$') gold[t.seat]! += t.size;
      const g = YIELDS.indexOf(land);
      if (g < 0) continue;
      const fine = hasCities(s) && t.size === 2 ? (g === 2 ? 5 : g === 4 ? 6 : g === 0 ? 7 : -1) : -1;
      due[t.seat]![g]! += fine < 0 ? t.size : 1;
      if (fine >= 0) due[t.seat]![fine]! += 1;
    }
  });
  for (const { edge, num } of s.shoals) if (num === n) for (const v of [edges[edge]!.a, edges[edge]!.b]) if (s.towns[v]) fish[s.towns[v]!.seat]! += s.towns[v]!.size;
  // Where the bank has too little for everybody, nobody gets any, unless only one is owed.
  GOODS.forEach((_, g) => {
    const owed = due.filter((d) => d[g]! > 0);
    if (owed.length > 1 && sum(due.map((d) => d[g]!)) > s.bank[g]!) owed.forEach((d) => (d[g] = 0));
  });
  s.gained = due.map((d, i) => give(s, i, d));
  fish.forEach((f, i) => (s.fish[i] = Math.min(12, s.fish[i]! + f)));
  for (const i of round(s)) {
    if (gold[i]) s.todo.push({ kind: 'gold', seat: i, n: gold[i]! });
    else if (hasCities(s) && s.works[i]![2]! >= 3 && sum(s.gained[i]!) === 0) s.todo.push({ kind: 'gold', seat: i, n: 1 });
  }
}
function roll(s: IslesState, random: Random): void {
  if (s.rolled) {
    if (s.rolled.length < 5) s.rolled = shuffle(range(36), random);
    const k = s.rolled.pop()!;
    s.dice = [1 + Math.floor(k / 6), 1 + (k % 6)];
  } else s.dice = [1 + int(random, 6), 1 + int(random, 6)];
  s.rolls += 1;
  s.phase = 'main';
  const n = s.dice[0] + s.dice[1];
  s.said = `${who(s.turn)} rolls ${n}`;
  s.gained = s.hands.map(no);
  if (hasCities(s)) {
    s.gate = Math.min(3, int(random, 6));
    if (s.gate === 3 && ++s.raid >= RAID_AT) raid(s, random);
    else if (s.gate < 3) for (const i of round(s)) if (s.works[i]![s.gate]! > 0 && s.dice[0] <= s.works[i]![s.gate]! + 1) drawDeed(s, i, s.gate);
  }
  if (n !== 7) return produce(s, n);
  const left = s.hands.map((h, i) => (sum(h) > keeps(s, i) ? Math.floor(sum(h) / 2) : 0));
  if (left.some(Boolean)) s.todo.push({ kind: 'discard', left });
  // Until the raiders have come once the robber sleeps.
  if (!hasCities(s) || s.raids > 0) s.todo.push({ kind: 'robber', seat: s.turn });
}
function next(s: IslesState): void {
  s.turn = (s.turn + 1) % s.hands.length;
  s.round += 1;
  s.phase = 'roll';
  s.played = s.moved = false;
  s.offer = null;
  s.offered = 0;
  s.cheap = { work: false, city: false, good: null };
  for (const g of s.guards) g.busy = false;
  if (s.round > LAST_ROUND * s.hands.length) {
    // Nobody has got there in a lifetime: who is nearest has it.
    const all = range(s.hands.length).map((i) => points(s, i, true));
    s.winners = range(all.length).filter((i) => all[i] === Math.max(...all));
    s.phase = 'over';
    s.said = `Winter comes, and ${s.winners.map(who).join(' and ')} ${s.winners.length > 1 ? 'have' : 'has'} the most`;
  }
}
const goodsOf = (v: unknown, kinds = 8): v is Goods => Array.isArray(v) && v.length === 8 && v.every((n, i) => whole(n, 0, i < kinds ? 40 : 0));

/** The moves of the one whose turn it is. */
function act(s: IslesState, seat: number, m: any, random: Random): string | void {
  const { corners } = shape(s);
  const hand = s.hands[seat]!;
  const buy = (what: keyof typeof COST, cost: readonly number[] = COST[what]): string | null => {
    if (!afford(hand, cost)) return 'You cannot pay for that yet.';
    pay(s, seat, cost);
    return null;
  };
  const guard = (v: unknown): Guard | undefined => s.guards.find((g) => g.at === v && g.seat === seat);
  const cities = hasCities(s);
  switch (m?.do) {
    case 'end':
      return next(s);
    case 'road':
    case 'ship': {
      const ship = m.do === 'ship';
      if (!whole(m.e, 0, s.ways.length - 1) || !mayRoad(s, seat, m.e, ship)) return ship ? 'No ship can go there.' : 'No road can go there.';
      const not = buy(m.do);
      if (not) return not;
      return road(s, seat, m.e, ship);
    }
    case 'shift':
      if (s.moved) return 'One ship a turn may sail elsewhere.';
      if (!whole(m.from, 0, s.ways.length - 1) || !loose(s, seat, m.from)) return 'That ship cannot sail.';
      {
        const was = s.ways[m.from]!;
        s.ways[m.from] = null;
        if (!whole(m.to, 0, s.ways.length - 1) || m.to === m.from || !mayRoad(s, seat, m.to, true)) {
          s.ways[m.from] = was;
          return 'It cannot sail there.';
        }
      }
      s.moved = true;
      road(s, seat, m.to, true);
      s.said = `${who(seat)}’s ship sails on`;
      return;
    case 'house': {
      if (!whole(m.v, 0, s.towns.length - 1) || !mayHouse(s, seat, m.v)) return 'No house can stand there.';
      const not = buy('house');
      if (not) return not;
      return house(s, seat, m.v);
    }
    case 'city': {
      if (!whole(m.v, 0, s.towns.length - 1) || !mayCity(s, seat, m.v)) return 'Only a house of yours can grow into a city.';
      const not = buy('city', s.cheap.city ? of(0, 0, 0, 1, 2) : COST.city);
      if (not) return not;
      s.cheap.city = false;
      s.towns[m.v]!.size = 2;
      s.count += 1;
      s.said = `${who(seat)} builds a city`;
      return;
    }
    case 'buy': {
      if (cities) return 'Here progress comes from your cities.';
      if (!s.deck.length) return 'There are no cards left.';
      const not = buy('card');
      if (not) return not;
      s.cards[seat]!.push({ kind: s.deck.pop()!, turn: s.round });
      s.said = `${who(seat)} buys a card`;
      return;
    }
    case 'bank': {
      if (!whole(m.give, 0, cities ? 7 : 4) || !whole(m.get, 0, cities ? 7 : 4) || m.give === m.get) return 'Trade one good for another.';
      const rate = rates(s, seat)[m.give]!;
      if (hand[m.give]! < rate) return `The bank wants ${rate} ${GOODS[m.give]}.`;
      if (!s.bank[m.get]) return 'The bank has none of that.';
      hand[m.give]! -= rate;
      s.bank[m.give]! += rate;
      give(s, seat, GOODS.map((_, i) => (i === m.get ? 1 : 0)));
      s.said = `${who(seat)} trades ${rate} ${GOODS[m.give]} for ${GOODS[m.get]}`;
      return;
    }
    case 'offer':
      if (!goodsOf(m.give) || !goodsOf(m.get) || !sum(m.give) || !sum(m.get) || m.give.some((n: number, i: number) => n && m.get[i])) return 'Say what you give and what you want.';
      if (!afford(hand, m.give)) return 'You do not have that.';
      if (s.offered >= 6) return 'That is enough haggling for one turn.';
      s.offered += 1;
      s.offer = { give: m.give, get: m.get, said: s.hands.map((h, i) => (i === seat || !afford(h, m.get) ? false : null)) };
      // That nobody has it would tell what they hold: it looks like a no.
      s.said = `${who(seat)} offers a trade`;
      return;
    case 'deal': {
      if (!s.offer || !whole(m.with, 0, s.hands.length - 1) || s.offer.said[m.with] !== true) return 'They have not said yes.';
      const { give: out, get } = s.offer;
      const other = s.hands[m.with]!;
      if (!afford(hand, out) || !afford(other, get)) return 'One of you cannot pay.';
      out.forEach((n, i) => {
        hand[i]! += get[i]! - n;
        other[i]! += n - get[i]!;
      });
      s.offer = null;
      s.said = `${who(seat)} and ${who(m.with)} trade`;
      return;
    }
    case 'nodeal':
      s.offer = null;
      return;
    case 'card': {
      const mine = s.cards[seat]!;
      const i = mine.findIndex((c) => c.kind === m.kind && c.turn < s.round);
      if (i < 0 || m.kind === 'landmark') return 'You cannot play that now.';
      if (s.played) return 'One card a turn.';
      if (m.kind === 'decree' && !whole(m.good, 0, 4)) return 'Name a good.';
      mine.splice(i, 1);
      s.played = true;
      s.count += 1;
      s.said = `${who(seat)} plays ${CARDS[m.kind as Card].name}`;
      if (m.kind === 'captain') {
        s.captains[seat]! += 1;
        s.todo.push({ kind: 'robber', seat });
      } else if (m.kind === 'roads') s.todo.push({ kind: 'roads', seat, n: 2 });
      else if (m.kind === 'harvest') s.todo.push({ kind: 'gold', seat, n: 2 });
      else s.hands.forEach((h, k) => {
        if (k === seat) return;
        hand[m.good]! += h[m.good]!;
        h[m.good] = 0;
      });
      return;
    }
    case 'fish': {
      if (!hasFish(s)) return 'There are no fish here.';
      const price = typeof m.what === 'string' && Object.hasOwn(CATCH, m.what) ? CATCH[m.what as keyof typeof CATCH] : undefined;
      if (!price || s.fish[seat]! < price) return 'You have too few fish.';
      if (m.what === 'chase') {
        // Off to the desert, or nowhere at all.
        s.robber = s.land.findIndex((t, i) => (t === 'D' || t === 'L') && i !== s.robber);
      } else if (m.what === 'pinch') {
        if (!whole(m.from, 0, s.hands.length - 1) || m.from === seat || !sum(s.hands[m.from]!)) return 'Whom from?';
        take(s, m.from, seat, 1, random);
      } else if (m.what === 'good') {
        if (!whole(m.good, 0, 4) || !s.bank[m.good]) return 'Which good?';
        give(s, seat, GOODS.map((_, i) => (i === m.good ? 1 : 0)));
      } else if (m.what === 'road') s.todo.push({ kind: 'roads', seat, n: 1 });
      else if (cities) {
        if (!whole(m.deck, 0, 2) || !s.deedDecks[m.deck]!.length || s.deeds[seat]!.length >= 4) return 'You cannot take a card from there.';
        drawDeed(s, seat, m.deck);
      } else {
        if (!s.deck.length) return 'There are no cards left.';
        s.cards[seat]!.push({ kind: s.deck.pop()!, turn: s.round });
      }
      s.fish[seat]! -= price;
      s.said = `${who(seat)} spends ${price} fish`;
      return;
    }
  }
  if (!cities) return 'That cannot be done.';
  switch (m?.do) {
    case 'improve': {
      if (!whole(m.work, 0, 2)) return 'Which work?';
      const at = s.works[seat]![m.work]!;
      const good = WORKS[m.work]!.good;
      const price = Math.max(0, at + 1 - (s.cheap.work ? 1 : 0));
      if (at >= 5) return 'It is finished.';
      if (!s.towns.some((t) => t?.seat === seat && t.size === 2)) return 'Only a city can build that.';
      const free = range(s.towns.length).find((v) => s.towns[v]?.seat === seat && s.towns[v]!.size === 2 && s.towns[v]!.great === undefined);
      const holder = s.great[m.work]!;
      const wins = at + 1 >= 4 && holder !== seat && (holder === null || (at + 1 === 5 && s.works[holder]![m.work]! < 5));
      if (wins && free === undefined) return 'You need another city for its great house.';
      if (hand[good]! < price) return `That takes ${price} ${GOODS[good]}.`;
      hand[good]! -= price;
      s.bank[good]! += price;
      s.cheap.work = false;
      s.works[seat]![m.work]! += 1;
      s.count += 1;
      s.said = `${who(seat)} builds: ${WORKS[m.work]!.steps[at]}`;
      if (wins) {
        for (const t of s.towns) if (t?.great === m.work) delete t!.great;
        s.great[m.work] = seat;
        s.towns[free!]!.great = m.work;
        s.said += ', and its great house: two points';
      }
      return;
    }
    case 'wall': {
      const t = s.towns[m.v];
      if (!whole(m.v, 0, s.towns.length - 1) || t?.seat !== seat || t.size !== 2 || t.wall) return 'A wall goes round a city of yours.';
      if (!wallsLeft(s, seat)) return 'You have no wall left.';
      const not = buy('wall');
      if (not) return not;
      t.wall = true;
      s.count += 1;
      s.said = `${who(seat)} builds a wall`;
      return;
    }
    case 'guard': {
      if (!posts(s, seat).includes(m.v)) return 'A guard stands by your own roads.';
      if (s.guards.filter((g) => g.seat === seat).length >= LIMIT.guard) return 'You have no guard left.';
      const not = buy('guard');
      if (not) return not;
      s.guards.push({ seat, at: m.v, rank: 1, awake: false, busy: false });
      s.count += 1;
      s.said = `${who(seat)} hires a guard`;
      return;
    }
    case 'wake': {
      const g = guard(m.v);
      if (!g || g.awake) return 'Which guard?';
      const not = buy('wake');
      if (not) return not;
      g.awake = g.busy = true;
      s.said = `${who(seat)}’s guard wakes`;
      return;
    }
    case 'raise': {
      const g = guard(m.v);
      if (!g || g.rank >= (s.works[seat]![1]! >= 3 ? 3 : 2)) return 'That guard cannot rise further.';
      const not = buy('raise');
      if (not) return not;
      g.rank += 1;
      s.said = `${who(seat)}’s guard rises to rank ${g.rank}`;
      return;
    }
    case 'march': {
      const g = guard(m.from);
      if (!g || !g.awake || g.busy) return 'Only a guard who woke before this turn can march.';
      if (!marches(s, g).includes(m.to)) return 'It cannot march there.';
      const there = s.guards.find((o) => o.at === m.to);
      g.at = m.to;
      g.awake = false;
      g.busy = true;
      s.count += 1;
      s.said = `${who(seat)}’s guard marches`;
      if (there) {
        // Driven off: to another place of their own, if there is one.
        there.at = -1;
        const to = posts(s, there.seat)[0];
        if (to === undefined) s.guards.splice(s.guards.indexOf(there), 1);
        else there.at = to;
        s.said = `${who(seat)}’s guard drives off ${who(there.seat)}’s`;
      }
      return;
    }
    case 'chase': {
      const g = guard(m.v);
      if (!g || !g.awake || g.busy) return 'Only a guard who woke before this turn can do that.';
      if (!corners[g.at]!.hexes.some((h) => h === s.robber || h === s.pirate) || !s.raids) return 'There is nobody to chase.';
      g.awake = false;
      g.busy = true;
      s.todo.push({ kind: 'robber', seat });
      s.said = `${who(seat)}’s guard chases the robber off`;
      return;
    }
    case 'deed':
      return deed(s, seat, m, random);
  }
  return 'That cannot be done.';
}
/** Whom a progress card can be played on. */
export function marks(s: Parameters<typeof points>[0] & { deeds?: Deed[][]; many?: number[]; hands: Goods[]; held?: number[] }, seat: number, kind: Deed): number[] {
  const size = (i: number): number => s.held?.[i] ?? sum(s.hands[i]!);
  return range(s.hands.length).filter((i) => i !== seat && (kind === 'spy' ? (s.many?.[i] ?? s.deeds![i]!.length) > 0 : kind === 'debts' ? points(s, i) > points(s, seat) && size(i) > 0 : true));
}
function deed(s: IslesState, seat: number, m: any, random: Random): string | void {
  const kind = m.kind as Deed;
  const at = s.deeds[seat]!.indexOf(kind);
  if (at < 0) return 'You do not have that card.';
  const others = range(s.hands.length).filter((i) => i !== seat);
  const { corners } = shape(s);
  const mine = range(s.towns.length).filter((v) => s.towns[v]?.seat === seat);
  const by = (t: string): number => new Set(mine.flatMap((v) => corners[v]!.hexes).filter((h) => s.land[h] === t)).size;
  const more = others.filter((i) => points(s, i) > points(s, seat));
  const gather = (g: number, most: number): void => others.forEach((i) => {
    const n = Math.min(most, s.hands[i]![g]!);
    s.hands[i]![g]! -= n;
    s.hands[seat]![g]! += n;
  });
  switch (kind) {
    case 'levy':
      if (!whole(m.good, 0, 4)) return 'Name a good.';
      gather(m.good, 2);
      break;
    case 'toll':
      if (!whole(m.good, 5, 7)) return 'Name cloth, coin or paper.';
      gather(m.good, 1);
      break;
    case 'bazaar':
      if (!whole(m.good, 0, 7)) return 'Name a good.';
      s.cheap.good = m.good;
      break;
    case 'debts':
      if (!marks(s, seat, kind).includes(m.from)) return 'Pick somebody with more points than you.';
      take(s, m.from, seat, 2, random);
      break;
    case 'stall':
      if (!whole(m.hex, 0, s.land.length - 1) || !YIELDS.includes(s.land[m.hex]!) || !mine.some((v) => corners[v]!.hexes.includes(m.hex))) return 'Pick a land you live by.';
      s.stall = { seat, hex: m.hex };
      break;
    case 'feast':
      others.forEach((i) => take(s, i, seat, 1, random));
      break;
    case 'herald':
      s.guards.forEach((g) => g.seat === seat && (g.awake = true));
      break;
    case 'turncoat': {
      const i = s.guards.findIndex((g) => g.at === m.v && g.seat !== seat);
      if (i < 0) return 'Pick a guard of somebody else.';
      s.guards.splice(i, 1);
      give(s, seat, COST.guard);
      break;
    }
    case 'tithe':
      s.todo.push({ kind: 'robber', seat, all: true });
      break;
    case 'uprising':
      others.filter((i) => points(s, i) >= points(s, seat)).forEach((i) => {
        for (let n = Math.floor(sum(s.hands[i]!) / 2); n > 0; n--) {
          const g = anyOf(s.hands[i]!, random);
          s.hands[i]![g]! -= 1;
          s.bank[g]! += 1;
        }
      });
      break;
    case 'spy': {
      if (!marks(s, seat, kind).includes(m.from)) return 'Pick somebody who has a card.';
      const theirs = s.deeds[m.from]!;
      s.deeds[seat]!.push(...theirs.splice(int(random, theirs.length), 1));
      break;
    }
    case 'wedding':
      more.forEach((i) => take(s, i, seat, 2, random));
      break;
    case 'crane':
      s.cheap.work = true;
      break;
    case 'mason': {
      const t = s.towns[m.v];
      if (!mine.includes(m.v) || t?.size !== 2 || t.wall) return 'Pick a city of yours without a wall.';
      if (!wallsLeft(s, seat)) return 'You have no wall left.';
      t.wall = true;
      break;
    }
    case 'plough':
      give(s, seat, of(0, 0, 0, by('G') * 2));
      break;
    case 'mine':
      give(s, seat, of(0, 0, 0, 0, by('O') * 2));
      break;
    case 'physician':
      s.cheap.city = true;
      break;
    case 'paving':
      s.todo.push({ kind: 'roads', seat, n: 2 });
      break;
    case 'smith':
      s.guards.filter((g) => g.seat === seat && g.rank < (s.works[seat]![1]! >= 3 ? 3 : 2)).sort((a, b) => Number(b.awake) - Number(a.awake)).slice(0, 2).forEach((g) => (g.rank += 1));
      break;
    default:
      return 'That cannot be played.';
  }
  s.deeds[seat]!.splice(s.deeds[seat]!.indexOf(kind), 1);
  s.deedDecks[DEEDS[kind].deck]!.unshift(kind);
  s.count += 1;
  s.said = `${who(seat)} plays ${DEEDS[kind].name}`;
}
/** What has to be settled before anything else. */
function settle(s: IslesState, seat: number, m: any, random: Random): string | void {
  const todo = s.todo[0]!;
  const done = (): void => void s.todo.splice(s.todo.indexOf(todo), 1);
  if (todo.kind === 'discard') {
    if (m?.do !== 'discard' || !goodsOf(m.goods) || sum(m.goods) !== todo.left[seat] || !afford(s.hands[seat]!, m.goods)) return `Give up ${todo.left[seat]} cards.`;
    pay(s, seat, m.goods);
    todo.left[seat] = 0;
    if (!todo.left.some(Boolean)) done();
    return;
  }
  if (todo.kind === 'gold') {
    const n = Math.min(todo.n, sum(s.bank.slice(0, 5)));
    if (m?.do !== 'gold' || !goodsOf(m.goods, 5) || sum(m.goods) !== n || !afford(s.bank, m.goods)) return `Pick ${n}.`;
    give(s, seat, m.goods);
    done();
    return;
  }
  if (todo.kind === 'roads') {
    if (m?.do === 'skip') return done();
    const ship = m?.do === 'ship';
    if ((m?.do !== 'road' && !ship) || !whole(m.e, 0, s.ways.length - 1) || !mayRoad(s, seat, m.e, ship)) return 'That way cannot go there.';
    if (--todo.n <= 0) done();
    return road(s, seat, m.e, ship);
  }
  if (m?.do !== 'rob' || !whole(m.hex, 0, s.land.length - 1) || !mayRob(s, seat, m.hex)) return 'He cannot go there.';
  const there = victims(s, seat, m.hex);
  if (there.length > 1 && !todo.all && !there.includes(m.from)) return 'Whom will he rob?';
  if (s.land[m.hex] === '.') s.pirate = m.hex;
  else s.robber = m.hex;
  const from = todo.all ? there : there.length ? [there.length === 1 ? there[0]! : (m.from as number)] : [];
  from.forEach((i) => take(s, i, seat, 1, random));
  s.count += 1;
  s.said = `${s.land[m.hex] === '.' ? 'The pirate' : 'The robber'} moves${from.length ? ` and robs ${from.map(who).join(' and ')}` : ''}`;
  done();
}

export const ISLES: TableGame<IslesState> = {
  kind: 'isles',
  name: 'Hearth & Harbour',
  seats: [2, 3, 4, 5, 6],
  options: [
    { id: 'map', label: 'Map', choices: Object.entries(ISLES_MAPS).map(([value, { name }]) => ({ value, label: name })) },
    { id: 'add', label: 'Add-ons', choices: [{ value: 'none', label: 'None' }, { value: 'cities', label: 'Cities and raiders' }, { value: 'harbour', label: 'Harbour life' }, { value: 'both', label: 'Both' }] },
    { id: 'dice', label: 'Dice', choices: [{ value: 'dice', label: 'Real dice' }, { value: 'even', label: 'Evened out' }] },
    LEVEL,
  ],
  deal(players, o, random) {
    const map = o.map as IslesMap;
    const large = players > 4;
    const add = String(o.add);
    const ground = lay(map, large, hasFish({ add }), random);
    const { hexes, corners, edges } = shapeOf(map, large);
    const first = int(random, players);
    const order = range(players).map((i) => (first + i) % players);
    const seats = range(players);
    const stock = large ? 24 : 19;
    return {
      ...ground, map, large, add, goal: ISLES_MAPS[map].goal + (add === 'cities' || add === 'both' ? 3 : 0) + (hasFish({ add }) ? 1 : 0), towns: corners.map(() => null), ways: edges.map(() => null),
      robber: ground.land.findIndex((t) => t === 'D' || t === 'L'), pirate: ISLES_MAPS[map].sea ? hexes.findIndex((h) => h.code === '.') : -1, hands: seats.map(no), bank: [stock, stock, stock, stock, stock, 12, 12, 12], phase: 'setup', turn: first, round: 0,
      setup: { order: [...order, ...[...order].reverse()], house: null }, todo: [], dice: [3, 4], gate: 0, rolls: 0, rolled: o.dice === 'even' ? shuffle(range(36), random) : null,
      deck: shuffle((Object.keys(CARDS) as Card[]).flatMap((c) => range(CARDS[c].many + (large ? (c === 'captain' ? 6 : 1) : 0)).map(() => c)), random), cards: seats.map(() => []), played: false, captains: seats.map(() => 0), longest: null, army: null,
      offer: null, offered: 0, moved: false, islands: seats.map(() => []), homes: seats.map(() => []), works: seats.map(() => [0, 0, 0]), great: [null, null, null], guards: [], raid: 0, raids: 0, heroes: seats.map(() => 0), deeds: seats.map(() => []),
      deedDecks: range(3).map((d) => shuffle((Object.keys(DEEDS) as Deed[]).filter((k) => DEEDS[k].deck === d).flatMap((k) => range(DEEDS[k].many).map(() => k)), random)), honours: seats.map(() => 0), stall: null, cheap: { work: false, city: false, good: null },
      fish: seats.map(() => 0), master: null, count: 0, gained: seats.map(no), winners: null, level: Number(o.level), said: 'Each places two houses, each with a road',
    };
  },
  turn(s) {
    if (s.phase === 'over') return [];
    if (s.phase === 'setup') return [s.setup.order[0]!];
    const todo = s.todo[0];
    if (todo) return todo.kind === 'discard' ? range(s.hands.length).filter((i) => todo.left[i]! > 0) : [todo.seat];
    if (s.offer && s.offer.said.includes(null)) return range(s.hands.length).filter((i) => s.offer!.said[i] === null);
    return [s.turn];
  },
  play(s, seat, m, random) {
    if (!this.turn(s).includes(seat)) return 'It is not your turn.';
    if (s.phase === 'setup') {
      if (s.setup.house === null) {
        if (m?.do !== 'house' || !whole(m.v, 0, s.towns.length - 1) || !mayStart(s, m.v)) return 'Pick a free corner, two steps from any house.';
        house(s, seat, m.v);
        const second = s.setup.order.length <= s.hands.length;
        if (second) {
          // The second one brings in its first harvest, and is a city where there are cities.
          if (hasCities(s)) s.towns[m.v]!.size = 2;
          for (const h of lands(s, m.v)) if (YIELDS.includes(s.land[h]!)) give(s, seat, GOODS.map((_, i) => (YIELDS[i] === s.land[h] ? 1 : 0)));
        }
        s.setup.house = m.v;
        return;
      }
      const { a, b } = shape(s).edges[m?.e] ?? { a: -1, b: -1 };
      const ship = m?.do === 'ship';
      if ((m?.do !== 'road' && !ship) || (a !== s.setup.house && b !== s.setup.house) || !mayRoad(s, seat, m.e, ship)) return 'Pick a way from your new house.';
      road(s, seat, m.e, ship);
      s.setup.house = null;
      s.setup.order.shift();
      if (!s.setup.order.length) {
        s.phase = 'roll';
        s.said = '';
      } else s.turn = s.setup.order[0]!;
      return;
    }
    if (s.todo.length) {
      const not = settle(s, seat, m, random);
      if (!not) judge(s);
      return not;
    }
    if (s.offer && seat !== s.turn) {
      if (typeof m?.yes !== 'boolean') return 'Yes or no?';
      s.offer.said[seat] = m.yes;
      if (s.offer.said.every((x) => x === false)) s.said = 'Nobody wants that trade';
      return;
    }
    if (s.phase === 'roll') {
      // A captain may ride before the dice are thrown.
      if (m?.do === 'card' && m.kind === 'captain') return act(s, seat, m, random);
      if (m?.do !== 'roll') return 'Roll the dice first.';
      roll(s, random);
      // A roll can bring a point too: a raid beaten off, or a card.
      return judge(s);
    }
    const not = act(s, seat, m, random);
    if (!not && s.winners === null) judge(s);
    return not;
  },
  bot: (s, seat, random) => islesBot(s, seat, random),
  see({ deck, rolled: _, under: __, level: ___, deedDecks, ...s }, seat) {
    const over = s.phase === 'over';
    return {
      ...s, deck: deck.length, deedDecks: deedDecks.map((d) => d.length), held: s.hands.map(sum), many: s.deeds.map((d) => d.length), bought: s.cards.map((c) => c.length),
      hands: s.hands.map((h, i) => (over || i === seat ? h : [])), cards: s.cards.map((c, i) => (over || i === seat ? c : [])), deeds: s.deeds.map((d, i) => (over || i === seat ? d : [])),
    };
  },
  over: (s) => s.winners,
  pace: 1150,
  clock: 90,
};
export type IslesView = Omit<IslesState, 'deck' | 'rolled' | 'under' | 'level' | 'deedDecks'> & { deck: number; deedDecks: number[]; held: number[]; many: number[]; bought: number[] };
