// How the computer settles the isles: it looks for the corners that yield most, saves for the best thing it
// can build next, and trades for what it lacks.
import { best, pick, range, type Random } from './game.js';
import { CATCH, COST, GOODS, RAID_AT, WORKS, afford, hasCities, hasFish, longestWay, marks, mayCity, mayHouse, mayRoad, mayRob, mayStart, openGround, points, posts, rates, shape, strength, sum, victims, wallsLeft, type Deed, type Goods, type IslesState } from './isles.js';
import { ISLES_MAPS, PIPS, YIELDS } from './islesMap.js';

const none = (): Goods => GOODS.map(() => 0);
/** What a corner is worth to a player: how often its lands yield, and what they lack. */
function worthOf(s: IslesState, seat: number, v: number): number {
  const { corners, edges } = shape(s);
  const has = new Set(range(s.towns.length).filter((t) => s.towns[t]?.seat === seat).flatMap((t) => corners[t]!.hexes).map((h) => s.land[h]!));
  const here = new Set<string>();
  let worth = 0;
  for (const h of corners[v]!.hexes) {
    const t = s.land[h]!;
    if (!YIELDS.includes(t) && t !== '$') {
      if (t === 'L') worth += 2.4;
      continue;
    }
    worth += PIPS[s.num[h]!]! * (t === '$' ? 1.3 : t === 'O' || t === 'G' ? 1.08 : 1) + (has.has(t) || here.has(t) ? 0 : 1.7);
    here.add(t);
  }
  for (const { edge, kind } of s.harbours) if (edges[edge]!.a === v || edges[edge]!.b === v) worth += kind === 5 ? 1.1 : has.has(YIELDS[kind]!) || here.has(YIELDS[kind]!) ? 1.6 : 0.5;
  for (const { edge, num } of s.shoals) if (edges[edge]!.a === v || edges[edge]!.b === v) worth += PIPS[num]! * 0.5;
  return worth;
}
/** The best corner to build towards, and the first step there. */
function towards(s: IslesState, seat: number): { e: number; ship: boolean; worth: number; far: number } | null {
  const { corners, edges } = shape(s);
  const sea = ISLES_MAPS[s.map].sea;
  let top: { e: number; ship: boolean; worth: number; far: number } | null = null;
  const settled = new Set([...s.homes[seat]!, ...s.islands[seat]!]);
  for (let first = 0; first < edges.length; first++) for (const ship of sea ? [false, true] : [false]) {
    if (!mayRoad(s, seat, first, ship)) continue;
    const from = [edges[first]!.a, edges[first]!.b].filter((v) => !s.towns[v] && !corners[v]!.edges.some((e) => s.ways[e]?.seat === seat));
    for (const start of from.length ? from : [edges[first]!.b]) {
      let ring = [start];
      const seen = new Set(ring);
      for (let far = 1; far <= (ship ? 5 : 4) && ring.length; far++) {
        const next: number[] = [];
        for (const v of ring) {
          const dark = corners[v]!.hexes.filter((h) => s.land[h] === '?').length;
          const fresh = sea && corners[v]!.hexes.some((h) => YIELDS.includes(s.land[h]!) || s.land[h] === '$') && ![...settled].some((h) => near(s, h, corners[v]!.hexes));
          if (openGround(s, v) || dark) {
            const worth = ((dark ? 5 + dark * 2 : worthOf(s, seat, v)) + (fresh ? 5 : 0)) / (1 + far * 0.55);
            if (!top || worth > top.worth) top = { e: first, ship, worth, far };
          }
          for (const e of corners[v]!.edges) {
            if (s.ways[e] || (s.towns[v] && s.towns[v]!.seat !== seat)) continue;
            const beside = edges[e]!.hexes.map((h) => s.land[h]!);
            if (ship ? !beside.includes('.') && !beside.includes('?') : !beside.some((t) => t !== '.' && t !== '?')) continue;
            const to = edges[e]!.a === v ? edges[e]!.b : edges[e]!.a;
            if (!seen.has(to)) {
              seen.add(to);
              next.push(to);
            }
          }
        }
        ring = next;
      }
    }
  }
  return top;
}
/** Whether a land lies on the same island as one of `hexes`, near enough: they touch, or a land between does. */
function near(s: IslesState, hex: number, hexes: readonly number[]): boolean {
  const { hexes: all, edges } = shape(s);
  const seen = new Set([hex]);
  const todo = [hex];
  while (todo.length) {
    const h = todo.pop()!;
    if (hexes.includes(h)) return true;
    for (const e of all[h]!.edges) for (const o of edges[e]!.hexes) if (!seen.has(o) && s.land[o] !== '.' && s.land[o] !== '?') {
      seen.add(o);
      todo.push(o);
    }
  }
  return false;
}
interface Aim { move: any; cost: readonly number[]; worth: number }
/** What could be built next, the best first. */
function aims(s: IslesState, seat: number, random: Random): Aim[] {
  const out: Aim[] = [];
  const all = range(s.towns.length);
  const cities = hasCities(s);
  const mine = all.filter((v) => s.towns[v]?.seat === seat);
  const spots = all.filter((v) => mayHouse(s, seat, v));
  const spot = best(spots, (v) => worthOf(s, seat, v), random);
  if (spot !== undefined) out.push({ move: { do: 'house', v: spot }, cost: COST.house, worth: 10 + worthOf(s, seat, spot) * 0.35 });
  const grow = best(all.filter((v) => mayCity(s, seat, v)), (v) => worthOf(s, seat, v), random);
  if (grow !== undefined) out.push({ move: { do: 'city', v: grow }, cost: s.cheap.city ? [0, 0, 0, 1, 2, 0, 0, 0] : COST.city, worth: 9.5 + worthOf(s, seat, grow) * 0.3 });
  const way = towards(s, seat);
  const long = longestWay(s, seat);
  if (way) out.push({ move: { do: way.ship ? 'ship' : 'road', e: way.e }, cost: way.ship ? COST.ship : COST.road, worth: (spot === undefined ? 6.5 : 1.5) + way.worth * 0.45 });
  else if (s.longest !== seat && long >= 3) {
    const e = range(s.ways.length).find((i) => mayRoad(s, seat, i, false));
    if (e !== undefined) out.push({ move: { do: 'road', e }, cost: COST.road, worth: 4 });
  }
  if (!cities) {
    if (s.deck.length) out.push({ move: { do: 'buy' }, cost: COST.card, worth: 5.5 + (s.captains[seat]! >= 1 ? 1 : 0) + (mine.length >= 4 ? 2 : 0) });
    return out;
  }
  const owns = mine.filter((v) => s.towns[v]!.size === 2);
  const [raiders, guards] = strength(s);
  const own = s.guards.filter((g) => g.seat === seat);
  const awake = sum(own.filter((g) => g.awake).map((g) => g.rank));
  const fear = owns.length && guards < raiders ? s.raid / RAID_AT : 0;
  const asleep = own.filter((g) => !g.awake).sort((a, b) => b.rank - a.rank)[0];
  if (asleep) out.push({ move: { do: 'wake', v: asleep.at }, cost: COST.wake, worth: 3 + fear * 14 });
  const post = posts(s, seat);
  if (post.length && own.length < 4) out.push({ move: { do: 'guard', v: pick(post, random) }, cost: COST.guard, worth: (own.length ? 3 : 8) + fear * 7 - own.length });
  const rise = own.find((g) => g.rank < (s.works[seat]![1]! >= 3 ? 3 : 2));
  if (rise) out.push({ move: { do: 'raise', v: rise.at }, cost: COST.raise, worth: 3.5 + fear * 5 + (awake ? 1 : 0) });
  if (owns.length) for (const work of [0, 1, 2]) {
    const at = s.works[seat]![work]!;
    if (at >= 5 || (at >= 3 && s.great[work] !== seat && !owns.some((v) => s.towns[v]!.great === undefined))) continue;
    const cost = none();
    cost[WORKS[work]!.good] = Math.max(0, at + 1 - (s.cheap.work ? 1 : 0));
    out.push({ move: { do: 'improve', work }, cost, worth: 7 + at * 1.4 + (at === 3 && s.great[work] === null ? 8 : 0) });
  }
  const bare = owns.find((v) => !s.towns[v]!.wall);
  if (bare !== undefined && mine.filter((v) => s.towns[v]!.wall).length < 3) out.push({ move: { do: 'wall', v: bare }, cost: COST.wall, worth: sum(s.hands[seat]!) > 6 ? 5 : 2 });
  return out;
}
const lacks = (hand: Goods, cost: readonly number[]): Goods => cost.map((n, i) => Math.max(0, n - hand[i]!));
/** How much a player can do without each good, seen from what they aim for. */
const spare = (hand: Goods, cost: readonly number[]): Goods => hand.map((n, i) => n - (cost[i] ?? 0));
function robbery(s: IslesState, seat: number, random: Random): object {
  const { hexes } = shape(s);
  const hex = best(range(s.land.length).filter((h) => mayRob(s, seat, h)), (h) => {
    let worth = s.land[h] === '.' ? -3 : 0;
    for (const v of hexes[h]!.corners) {
      const t = s.towns[v];
      if (t && s.land[h] !== '.') worth += (t.seat === seat ? -3 : 1 + points(s, t.seat) * 0.22) * t.size * PIPS[s.num[h]!]!;
    }
    return worth + (victims(s, seat, h).length ? 3 : 0);
  }, random)!;
  return { do: 'rob', hex, from: best(victims(s, seat, hex), (i) => points(s, i) * 2 + sum(s.hands[i]!), random) };
}
function playDeed(s: IslesState, seat: number, random: Random): object | null {
  const hand = s.hands[seat]!;
  const { corners } = shape(s);
  const mine = range(s.towns.length).filter((v) => s.towns[v]?.seat === seat);
  const by = (t: string): boolean => mine.some((v) => corners[v]!.hexes.some((h) => s.land[h] === t));
  const aim = [...aims(s, seat, random)].sort((a, b) => b.worth - a.worth)[0];
  const need = aim ? lacks(hand, aim.cost) : none();
  const wish = Math.max(0, need.slice(0, 5).indexOf(Math.max(...need.slice(0, 5))));
  for (const kind of s.deeds[seat]! as Deed[]) {
    const on = marks(s, seat, kind);
    const victim = best(on, (i) => points(s, i) + sum(s.hands[i]!) * 0.2, random);
    const asks = { do: 'deed', kind };
    if (kind === 'levy') return { ...asks, good: wish };
    if (kind === 'toll') return { ...asks, good: 5 + Math.floor(random() * 3) };
    if (kind === 'bazaar') {
      const rich = hand.findIndex((n) => n >= 4);
      if (rich >= 0) return { ...asks, good: rich };
    } else if (kind === 'debts' || kind === 'spy') {
      if (victim !== undefined) return { ...asks, from: victim };
    } else if (kind === 'stall') {
      const hex = mine.flatMap((v) => corners[v]!.hexes).find((h) => YIELDS.includes(s.land[h]!));
      if (hex !== undefined && s.stall?.seat !== seat) return { ...asks, hex };
    } else if (kind === 'turncoat') {
      const g = s.guards.find((o) => o.seat !== seat);
      if (g) return { ...asks, v: g.at };
    } else if (kind === 'herald') {
      if (s.guards.some((g) => g.seat === seat && !g.awake) && s.raid >= 3) return asks;
    } else if (kind === 'mason') {
      const v = !wallsLeft(s, seat) ? undefined : mine.find((o) => s.towns[o]!.size === 2 && !s.towns[o]!.wall);
      if (v !== undefined) return { ...asks, v };
    } else if (kind === 'plough' ? by('G') : kind === 'mine' ? by('O') : kind === 'physician' ? hand[4]! >= 2 && hand[3]! >= 1 && mine.some((v) => mayCity(s, seat, v)) : kind === 'crane' ? [0, 1, 2].some((w) => hand[WORKS[w]!.good]! >= s.works[seat]![w]! && s.works[seat]![w]! < 5) && mine.some((v) => s.towns[v]!.size === 2) : kind === 'smith' ? s.guards.some((g) => g.seat === seat && g.rank < 2) : kind === 'uprising' ? range(s.hands.length).some((i) => i !== seat && points(s, i) >= points(s, seat) && sum(s.hands[i]!) > 5) : kind === 'wedding' ? range(s.hands.length).some((i) => points(s, i) > points(s, seat)) : kind === 'tithe' ? s.raids > 0 : true) return asks;
  }
  return null;
}

export function islesBot(s: IslesState, seat: number, random: Random): object {
  const hand = s.hands[seat]!;
  const { corners, edges } = shape(s);
  const noise = [0, 4, 1.4, 0.2][s.level]!;
  const todo = s.todo[0];
  if (s.phase === 'setup') {
    if (s.setup.house === null) return { do: 'house', v: best(range(s.towns.length).filter((v) => mayStart(s, v)), (v) => worthOf(s, seat, v) + random() * noise, random) };
    const from = s.setup.house;
    const options = corners[from]!.edges.flatMap((e) => [false, true].filter((ship) => mayRoad(s, seat, e, ship)).map((ship) => ({ e, ship })));
    // Towards the best free corner two steps off.
    const way = best(options, ({ e, ship }) => {
      const to = edges[e]!.a === from ? edges[e]!.b : edges[e]!.a;
      return Math.max(0, ...corners[to]!.near.filter((v) => v !== from && openGround(s, v)).map((v) => worthOf(s, seat, v))) - (ship ? 3 : 0);
    }, random)!;
    return { do: way.ship ? 'ship' : 'road', e: way.e };
  }
  const goals = aims(s, seat, random).map((a) => ({ ...a, worth: a.worth + random() * noise, lack: lacks(hand, a.cost) })).sort((a, b) => b.worth - sum(b.lack) * 1.5 - (a.worth - sum(a.lack) * 1.5));
  const aim = goals[0];
  if (todo?.kind === 'discard') {
    const goods = none();
    const left = [...hand];
    for (let n = todo.left[seat]!; n > 0; n--) {
      const over = spare(left, aim?.cost ?? []);
      const i = best(range(8).filter((k) => left[k]! > 0), (k) => over[k]! - (k > 4 ? 0.5 : 0), random)!;
      left[i]! -= 1;
      goods[i]! += 1;
    }
    return { do: 'discard', goods };
  }
  if (todo?.kind === 'gold') {
    const goods = none();
    const now = [...hand];
    for (let n = Math.min(todo.n, sum(s.bank.slice(0, 5))); n > 0; n--) {
      const need = lacks(now, aim?.cost ?? []);
      const i = best(range(5).filter((k) => s.bank[k]! > goods[k]!), (k) => need[k]! * 3 - now[k]! * 0.3, random)!;
      goods[i]! += 1;
      now[i]! += 1;
    }
    return { do: 'gold', goods };
  }
  if (todo?.kind === 'robber') return robbery(s, seat, random);
  if (todo?.kind === 'roads') {
    const way = towards(s, seat);
    if (way) return { do: way.ship ? 'ship' : 'road', e: way.e };
    const e = range(s.ways.length).find((i) => mayRoad(s, seat, i, false));
    return e === undefined ? { do: 'skip' } : { do: 'road', e };
  }
  if (s.offer && seat !== s.turn) {
    // A trade is good that brings nearer what is aimed for, and not with someone about to win.
    const { give, get } = s.offer;
    const after = hand.map((n, i) => n + give[i]! - get[i]!);
    const gain = goals.slice(0, 3).reduce((n, a) => n + sum(lacks(hand, a.cost)) - sum(lacks(after, a.cost)), 0) + (sum(give) - sum(get)) * 0.8;
    return { yes: gain > 0.4 && points(s, s.turn) < s.goal - 2 };
  }
  const captain = s.cards[seat]!.some((c) => c.kind === 'captain' && c.turn < s.round) && !s.played;
  const sore = s.robber >= 0 && shape(s).hexes[s.robber]!.corners.some((v) => s.towns[v]?.seat === seat);
  if (s.phase === 'roll') return captain && sore ? { do: 'card', kind: 'captain' } : { do: 'roll' };
  if (s.offer) {
    const yes = range(s.hands.length).filter((i) => s.offer!.said[i] === true);
    const other = best(yes, (i) => -points(s, i), random);
    return other === undefined ? { do: 'nodeal' } : { do: 'deal', with: other };
  }
  if (captain && (s.captains[seat]! >= 2 || random() < 0.5)) return { do: 'card', kind: 'captain' };
  if (!s.played) for (const { kind, turn } of s.cards[seat]!) if (turn < s.round) {
    if (kind === 'roads' && towards(s, seat)) return { do: 'card', kind };
    if (kind === 'harvest') return { do: 'card', kind };
    if (kind === 'decree') {
      const good = best(range(5), (g) => sum(s.hands.map((h, i) => (i === seat ? 0 : h[g]!))) * (s.level > 2 ? 1 : 0.2) + (aim?.lack[g] ?? 0) * 1.5, random)!;
      return { do: 'card', kind, good };
    }
  }
  if (hasCities(s) && s.deeds[seat]!.length) {
    const deed = playDeed(s, seat, random);
    if (deed) return deed;
  }
  for (const a of goals) if (afford(hand, a.cost) && (a.worth > 4 || sum(hand) > 6)) {
    // Not what is needed for something much better that is nearly paid for.
    const better = goals.find((b) => b !== a && b.worth > a.worth + 1.5 && sum(b.lack) <= 1 && a.cost.some((n, i) => n > 0 && hand[i]! - n < (b.cost[i] ?? 0)));
    if (!better || sum(hand) > 7) return a.move;
  }
  if (hasFish(s)) {
    const fish = s.fish[seat]!;
    if (fish >= CATCH.card && !hasCities(s) && s.deck.length) return { do: 'fish', what: 'card' };
    if (fish >= CATCH.good && aim) {
      const good = aim.lack.findIndex((n, i) => n > 0 && i < 5 && s.bank[i]! > 0);
      if (good >= 0) return { do: 'fish', what: 'good', good };
    }
  }
  const price = rates(s, seat);
  for (const a of goals.slice(0, s.level > 1 ? 3 : 1)) {
    const want = a.lack.findIndex((n, i) => n > 0 && s.bank[i]! > 0);
    if (want < 0) continue;
    const over = spare(hand, a.cost);
    const rich = best(range(8).filter((i) => i !== want && over[i]! >= price[i]!), (i) => over[i]! - price[i]! * 2, random);
    if (rich !== undefined && (sum(a.lack) <= 2 || sum(hand) > 7)) return { do: 'bank', give: rich, get: want };
  }
  if (aim && s.offered < (s.level > 1 ? 1 : 0) && sum(aim.lack) === 1 && random() < 0.6) {
    const want = aim.lack.findIndex((n) => n > 0);
    const over = spare(hand, aim.cost);
    const rich = best(range(8).filter((i) => i !== want && over[i]! > 0), (i) => over[i]!, random);
    if (rich !== undefined) return { do: 'offer', give: none().map((_, i) => (i === rich ? 1 : 0)), get: none().map((_, i) => (i === want ? 1 : 0)) };
  }
  return { do: 'end' };
}
