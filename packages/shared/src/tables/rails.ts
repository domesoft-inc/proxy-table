// Steamways: gather carriages of one colour, lay track between cities, and join the ends of your tickets.
// Ferries want an engine for every one on them, tunnels may cost more than they look. Stations and
// travelling passengers are add-ons.
import { LEVEL, best, int, range, shuffle, whole, who, type Random, type TableGame } from './game.js';
import { RAIL_MAPS, type RailMap, type RailMapId, type Ticket } from './railMaps.js';

/** What a track is worth by its length. */
export const TRACK_POINTS = [0, 1, 2, 4, 7, 10, 15, 18, 21];
/** The joker among the carriages. */
export const ENGINE = 8;
const EACH = 12;
const ENGINES = 14;
export const CROWN = 10;
export const STATIONS = 3;
export const STATION_LEFT = 4;
/** How often each may send the passenger out. */
export const RIDES = 2;
export interface RailsState {
  map: RailMapId;
  add: string;
  /** Who owns each track. */
  owner: (number | null)[];
  trains: number[];
  hands: number[][];
  deck: number[];
  thrown: number[];
  open: number[];
  /** Tickets kept, by number. */
  kept: number[][];
  /** Tickets to choose from, and how many have to stay. */
  offer: number[][];
  least: number;
  pile: number[];
  phase: 'start' | 'turn' | 'second' | 'tickets' | 'tunnel' | 'over';
  turn: number;
  tunnel: { track: number; colour: number; engines: number; drawn: number[]; more: number } | null;
  /** Stations left, and where each player's stand. */
  stations: number[];
  built: { city: number; seat: number }[];
  /** Parcels that wait at the cities, for the passengers. */
  parcels: number[];
  rides: number[];
  parcelPoints: number[];
  points: number[];
  /** Turns left once somebody has hardly a train, null before. */
  last: number | null;
  ends: { tickets: number; done: boolean[]; crown: boolean; left: number; total: number; longest: number }[] | null;
  lately: { seat: number; track?: number; city?: number; path?: number[] } | null;
  count: number;
  level: number;
  said: string;
}
const mapOf = (s: Pick<RailsState, 'map'>): RailMap => RAIL_MAPS[s.map];
const COLOUR_NAMES = ['red', 'orange', 'yellow', 'green', 'blue', 'purple', 'white', 'black', 'engine'];
export { COLOUR_NAMES as CARRIAGES };

/** Ways to pay for `track`: each colour with enough of it and how many engines go with it, the fewest first. */
export function paysFor(s: Pick<RailsState, 'map' | 'hands'>, seat: number, track: number): { colour: number; engines: number }[] {
  const t = mapOf(s).tracks[track]!;
  const hand = s.hands[seat]!;
  // A ferry wants an engine for every three of its length.
  const must = t.kind === 'sea' ? Math.max(1, Math.floor(t.length / 3)) : 0;
  const out: { colour: number; engines: number }[] = [];
  for (let colour = 0; colour < 8; colour++) if (t.colour === ENGINE || t.colour === colour) {
    const engines = Math.max(must, t.length - hand[colour]!);
    if (engines <= hand[ENGINE]! && engines < t.length) out.push({ colour, engines });
  }
  if (hand[ENGINE]! >= t.length) out.push({ colour: ENGINE, engines: t.length });
  return out.sort((x, y) => x.engines - y.engines || hand[y.colour]! - hand[x.colour]!);
}
/** Why a track cannot be had at all, or null. */
export function closed(s: Pick<RailsState, 'map' | 'owner' | 'trains'>, seat: number, track: number): string | null {
  const t = mapOf(s).tracks[track];
  if (!t) return 'There is no such track.';
  if (s.owner[track] !== null) return 'That track is taken.';
  if (t.twin !== null && s.owner[t.twin] !== null && (s.owner[t.twin] === seat || s.trains.length < 4)) return s.owner[t.twin] === seat ? 'You have the track beside it.' : 'With fewer than four players only one of two tracks is laid.';
  if (s.trains[seat]! < t.length) return 'You have too few trains left.';
  return null;
}
/** The groups of cities joined by what `seat` owns, and by `also`. */
function joined(s: Pick<RailsState, 'map' | 'owner'>, seat: number, also: readonly number[] = []): (a: number, b: number) => boolean {
  const { cities, tracks } = mapOf(s);
  const up = range(cities.length);
  const top = (i: number): number => (up[i] === i ? i : (up[i] = top(up[i]!)));
  tracks.forEach((t, i) => {
    if (s.owner[i] === seat || also.includes(i)) up[top(t.a)] = top(t.b);
  });
  return (a, b) => top(a) === top(b);
}
/** Which of a player's tickets are done, the tracks their stations borrow chosen for the best. */
export function ticketsDone(s: Pick<RailsState, 'map' | 'owner' | 'built'>, seat: number, tickets: readonly number[]): boolean[] {
  const { tracks, tickets: all } = mapOf(s);
  const score = (done: readonly boolean[]): number => done.reduce((sum, d, i) => sum + (d ? 1 : -1) * all[tickets[i]!]!.points, 0);
  let top: boolean[] | null = null;
  const go = (left: readonly { city: number }[], also: number[]): void => {
    if (!left.length) {
      const on = joined(s, seat, also);
      const done = tickets.map((t) => on(all[t]!.a, all[t]!.b));
      if (!top || score(done) > score(top)) top = done;
      return;
    }
    const [{ city }, ...rest] = left as [{ city: number }, ...{ city: number }[]];
    const near = range(tracks.length).filter((i) => (tracks[i]!.a === city || tracks[i]!.b === city) && s.owner[i] !== null && s.owner[i] !== seat);
    if (!near.length) return go(rest, also);
    for (const i of near) go(rest, [...also, i]);
  };
  go(s.built.filter((b) => b.seat === seat), []);
  return top!;
}
/** The best walk over a player's own tracks, each used once: by length, or by what waits at its cities. */
export function bestWalk(s: Pick<RailsState, 'map' | 'owner' | 'parcels'>, seat: number, by: 'length' | 'parcels'): { worth: number; path: number[] } {
  const { cities, tracks } = mapOf(s);
  const near: { to: number; i: number; length: number }[][] = cities.map(() => []);
  tracks.forEach((t, i) => {
    if (s.owner[i] !== seat) return;
    near[t.a]!.push({ to: t.b, i, length: t.length });
    near[t.b]!.push({ to: t.a, i, length: t.length });
  });
  const used = new Set<number>();
  const seen = cities.map(() => 0);
  let out = { worth: 0, path: [] as number[] };
  // Nobody lays so much that this is not soon done; the bound is for a map where they might.
  let steps = 400_000;
  const path: number[] = [];
  const go = (city: number, worth: number): void => {
    path.push(city);
    const first = seen[city]!++ === 0;
    const now = worth + (by === 'parcels' && first ? s.parcels[city]! : 0);
    if (now > out.worth) out = { worth: now, path: [...path] };
    for (const n of near[city]!) if (!used.has(n.i) && steps-- > 0) {
      used.add(n.i);
      go(n.to, now + (by === 'length' ? n.length : 0));
      used.delete(n.i);
    }
    seen[city]! -= 1;
    path.pop();
  };
  cities.forEach((_, i) => near[i]!.length && go(i, 0));
  return out;
}

function draw(s: RailsState, random: Random): number | null {
  if (!s.deck.length) {
    s.deck = shuffle(s.thrown, random);
    s.thrown = [];
  }
  return s.deck.pop() ?? null;
}
/** Five lie open, and never three engines among them while there is something else. */
function fill(s: RailsState, random: Random): void {
  for (let again = 0; again < 6; again++) {
    while (s.open.length < 5) {
      const c = draw(s, random);
      if (c === null) break;
      s.open.push(c);
    }
    // After the last try the row stays as it is, rather than empty.
    if (again === 5 || s.open.filter((c) => c === ENGINE).length < 3 || [...s.open, ...s.deck, ...s.thrown].filter((c) => c !== ENGINE).length < 3) return;
    s.thrown.push(...s.open);
    s.open = [];
  }
}
function pay(s: RailsState, seat: number, colour: number, n: number, engines: number): void {
  s.hands[seat]![colour]! -= colour === ENGINE ? 0 : n - engines;
  s.hands[seat]![ENGINE]! -= engines;
  for (let i = 0; i < n; i++) s.thrown.push(i < engines ? ENGINE : colour);
}
function finish(s: RailsState): void {
  const { tickets } = mapOf(s);
  const ends = range(s.trains.length).map((seat) => {
    const done = ticketsDone(s, seat, s.kept[seat]!);
    const sum = done.reduce((t, d, i) => t + (d ? 1 : -1) * tickets[s.kept[seat]![i]!]!.points, 0);
    return { tickets: sum, done, crown: false, left: s.stations[seat]! * STATION_LEFT, total: 0, longest: bestWalk(s, seat, 'length').worth };
  });
  const most = Math.max(...ends.map((e) => e.longest));
  ends.forEach((e, i) => {
    e.crown = most > 0 && e.longest === most;
    e.total = s.points[i]! + s.parcelPoints[i]! + e.tickets + e.left + (e.crown ? CROWN : 0);
  });
  s.ends = ends;
  s.phase = 'over';
  s.said = `${winners(s).map(who).join(' and ')} ${winners(s).length > 1 ? 'win' : 'wins'} with ${Math.max(...ends.map((e) => e.total))}`;
}
function winners(s: RailsState): number[] {
  const worth = (i: number): number => s.ends![i]!.total * 1000 + s.ends![i]!.done.filter(Boolean).length * 10 + (s.ends![i]!.crown ? 1 : 0);
  const top = Math.max(...range(s.trains.length).map(worth));
  return range(s.trains.length).filter((i) => worth(i) === top);
}
function next(s: RailsState): void {
  if (s.last === null && s.trains[s.turn]! <= 2) {
    s.last = s.trains.length + 1;
    s.said += ` · ${who(s.turn)} is almost out of trains: one more turn each`;
  }
  if (s.last !== null && --s.last <= 0) return finish(s);
  s.turn = (s.turn + 1) % s.trains.length;
  s.phase = 'turn';
  s.tunnel = null;
  // Nothing to draw and nothing to lay would leave somebody stuck: they pass by looking at no tickets.
}
function lay(s: RailsState, seat: number, track: number): void {
  const map = mapOf(s);
  const t = map.tracks[track]!;
  s.owner[track] = seat;
  s.trains[seat]! -= t.length;
  s.points[seat]! += TRACK_POINTS[t.length]!;
  s.lately = { seat, track };
  s.count += 1;
  s.said = `${who(seat)}: ${map.cities[t.a]!.name} to ${map.cities[t.b]!.name}, ${TRACK_POINTS[t.length]} ${t.length === 1 ? 'point' : 'points'}`;
  next(s);
}
const anything = (s: RailsState, seat: number): boolean => s.open.length + s.deck.length + s.thrown.length > 0 || s.pile.length > 0 || range(s.owner.length).some((i) => !closed(s, seat, i) && paysFor(s, seat, i).length > 0);

/** The cheapest way from one city to another over what is free or one's own, as the tracks still to lay. */
function wayTo(s: RailsState, seat: number, from: number, to: number, taken: ReadonlySet<number>): number[] | null {
  const { cities, tracks } = mapOf(s);
  const cost = cities.map(() => Infinity);
  const by: (number | null)[] = cities.map(() => null);
  const done = new Set<number>();
  cost[from] = 0;
  for (;;) {
    let at = -1;
    for (let i = 0; i < cost.length; i++) if (!done.has(i) && cost[i]! < Infinity && (at < 0 || cost[i]! < cost[at]!)) at = i;
    if (at < 0) return null;
    if (at === to) break;
    done.add(at);
    tracks.forEach((t, i) => {
      if (t.a !== at && t.b !== at) return;
      const mine = s.owner[i] === seat;
      if (!mine && (s.owner[i] !== null || (t.twin !== null && s.owner[t.twin] !== null && (s.owner[t.twin] === seat || s.trains.length < 4)))) return;
      const other = t.a === at ? t.b : t.a;
      const price = mine || taken.has(i) ? 0 : t.length + (t.kind === 'land' ? 0 : 0.8) + (t.colour === ENGINE ? 0 : 0.3) - TRACK_POINTS[t.length]! * 0.06 - Math.min(t.length, t.colour === ENGINE ? 0 : s.hands[seat]![t.colour]!) * 0.15;
      if (cost[at]! + price < cost[other]!) {
        cost[other] = cost[at]! + price;
        by[other] = i;
      }
    });
  }
  const out: number[] = [];
  for (let at = to; at !== from;) {
    const i = by[at]!;
    if (s.owner[i] !== seat && !taken.has(i)) out.push(i);
    at = tracks[i]!.a === at ? tracks[i]!.b : tracks[i]!.a;
  }
  return out;
}
/** What the computer still means to lay for its tickets, the dearest ticket first. */
function plan(s: RailsState, seat: number, tickets: readonly number[]): { tracks: number[]; trains: number; lost: number } {
  const { tracks, tickets: all } = mapOf(s);
  const taken = new Set<number>();
  let lost = 0;
  for (const t of [...tickets].sort((x, y) => all[y]!.points - all[x]!.points)) {
    const way = wayTo(s, seat, all[t]!.a, all[t]!.b, taken);
    const trains = [...taken, ...(way ?? [])].reduce((sum, i) => sum + tracks[i]!.length, 0);
    if (!way || trains > s.trains[seat]!) lost += all[t]!.points;
    else way.forEach((i) => taken.add(i));
  }
  return { tracks: [...taken], trains: [...taken].reduce((sum, i) => sum + tracks[i]!.length, 0), lost };
}

export const RAILS: TableGame<RailsState> = {
  kind: 'rails',
  name: 'Steamways',
  seats: [2, 3, 4, 5],
  options: [
    { id: 'map', label: 'Map', choices: Object.entries(RAIL_MAPS).map(([value, { name }]) => ({ value, label: name })) },
    { id: 'add', label: 'Add-ons', choices: [{ value: 'none', label: 'None' }, { value: 'stations', label: 'Stations' }, { value: 'parcels', label: 'Passengers' }, { value: 'both', label: 'Stations and passengers' }] },
    LEVEL,
  ],
  deal(players, o, random) {
    const id = o.map as RailMapId;
    const map: RailMap = RAIL_MAPS[id];
    const add = String(o.add);
    const s: RailsState = {
      map: id, add, owner: map.tracks.map(() => null), trains: range(players).map(() => map.trains), hands: range(players).map(() => range(9).map(() => 0)),
      deck: shuffle(range(9).flatMap((c) => range(c === ENGINE ? ENGINES : EACH).map(() => c)), random), thrown: [], open: [], kept: range(players).map(() => []), offer: [], least: 2, pile: [],
      phase: 'start', turn: int(random, players), tunnel: null, stations: range(players).map(() => (add === 'stations' || add === 'both' ? STATIONS : 0)), built: [],
      parcels: map.cities.map(() => (add === 'parcels' || add === 'both' ? 1 + int(random, 4) : 0)), rides: range(players).map(() => (add === 'parcels' || add === 'both' ? RIDES : 0)),
      parcelPoints: range(players).map(() => 0), points: range(players).map(() => 0), last: null, ends: null, lately: null, count: 0, level: Number(o.level), said: 'Keep at least two of your tickets',
    };
    for (const hand of s.hands) for (let i = 0; i < 4; i++) hand[s.deck.pop()!]! += 1;
    const long = shuffle(range(map.tickets.length).filter((i) => map.tickets[i]!.long), random);
    s.pile = shuffle(range(map.tickets.length).filter((i) => !map.tickets[i]!.long), random);
    // Everyone is offered one long ticket and three others.
    s.offer = range(players).map(() => [long.pop()!, ...s.pile.splice(0, 3)]);
    fill(s, random);
    return s;
  },
  turn: (s) => (s.phase === 'over' ? [] : s.phase === 'start' ? range(s.trains.length).filter((i) => s.offer[i]!.length > 0) : [s.turn]),
  play(s, seat, m, random) {
    if (!this.turn(s).includes(seat)) return 'It is not your turn.';
    const map = mapOf(s);
    if (s.phase === 'start' || s.phase === 'tickets') {
      const keep: unknown = m?.keep;
      const offer = s.offer[seat]!;
      if (m?.do !== 'keep' || !Array.isArray(keep) || new Set(keep).size !== keep.length || !keep.every((t) => offer.includes(t))) return 'Pick the tickets you want to keep.';
      if (keep.length < Math.min(s.least, offer.length)) return `Keep at least ${s.least === 1 ? 'one' : 'two'}.`;
      s.kept[seat]!.push(...(keep as number[]));
      // The rest go under the pile, but a long one goes back in the box.
      s.pile.unshift(...offer.filter((t) => !keep.includes(t) && !map.tickets[t]!.long));
      s.offer[seat] = [];
      if (s.phase === 'start') {
        if (s.offer.some((o) => o.length)) return;
        s.phase = 'turn';
        s.least = 1;
        s.said = '';
        return;
      }
      s.said = `${who(seat)} keeps ${keep.length} ${keep.length === 1 ? 'ticket' : 'tickets'}`;
      return next(s);
    }
    if (s.phase === 'tunnel') {
      const { track, colour, engines, drawn, more } = s.tunnel!;
      const t = map.tracks[track]!;
      if (m?.do === 'back') {
        s.thrown.push(...drawn);
        s.said = `${who(seat)} leaves the tunnel alone`;
        return next(s);
      }
      if (m?.do !== 'on') return 'Pay for the tunnel, or leave it.';
      const have = s.hands[seat]!;
      const spare = colour === ENGINE ? 0 : Math.min(more, have[colour]! - (t.length - engines));
      if (spare + have[ENGINE]! - engines < more) return 'You cannot pay for that.';
      s.thrown.push(...drawn);
      pay(s, seat, colour, t.length, engines);
      pay(s, seat, colour === ENGINE ? ENGINE : colour, more, colour === ENGINE ? more : more - spare);
      return lay(s, seat, track);
    }
    if (m?.do === 'draw') {
      let c: number | null;
      if (m.open === undefined) c = draw(s, random);
      else {
        if (!whole(m.open, 0, s.open.length - 1)) return 'There is no such carriage.';
        c = s.open[m.open]!;
        if (c === ENGINE && s.phase === 'second') return 'An open engine counts as both your carriages: take another.';
        s.open.splice(m.open, 1);
        const into = draw(s, random);
        if (into !== null) s.open.splice(m.open, 0, into);
      }
      if (c === null) return 'There are no carriages left.';
      s.hands[seat]![c]! += 1;
      s.lately = null;
      fill(s, random);
      s.said = m.open === undefined ? `${who(seat)} draws from the pile` : `${who(seat)} takes ${c === ENGINE ? 'an engine' : `a ${COLOUR_NAMES[c]} carriage`}`;
      const more = s.deck.length + s.thrown.length > 0 || s.open.some((x) => x !== ENGINE);
      if (s.phase === 'second' || (m.open !== undefined && c === ENGINE) || !more) return next(s);
      s.phase = 'second';
      return;
    }
    if (s.phase === 'second') return 'Take your second carriage.';
    if (m?.do === 'tickets') {
      if (!s.pile.length) return 'There are no tickets left.';
      s.offer[seat] = s.pile.splice(-3);
      s.phase = 'tickets';
      s.said = `${who(seat)} looks at new tickets`;
      return;
    }
    if (m?.do === 'lay') {
      if (!whole(m.track, 0, map.tracks.length - 1)) return 'There is no such track.';
      const no = closed(s, seat, m.track);
      if (no) return no;
      const t = map.tracks[m.track]!;
      const ways = paysFor(s, seat, m.track);
      const way = m.colour === undefined ? ways[0] : ways.find((w) => w.colour === m.colour);
      if (!way) return t.kind === 'sea' && s.hands[seat]![ENGINE] === 0 ? 'A ferry wants an engine too.' : `You need ${t.length} ${t.colour === ENGINE ? 'of one colour' : COLOUR_NAMES[t.colour]}.`;
      if (t.kind === 'tunnel') {
        const drawn = range(3).map(() => draw(s, random)).filter((c): c is number => c !== null);
        const more = drawn.filter((c) => c === ENGINE || c === way.colour).length;
        if (more) {
          s.tunnel = { track: m.track, ...way, drawn, more };
          s.phase = 'tunnel';
          s.said = `The tunnel costs ${more} more`;
          return;
        }
        s.thrown.push(...drawn);
      }
      pay(s, seat, way.colour, t.length, way.engines);
      return lay(s, seat, m.track);
    }
    if (m?.do === 'station') {
      const n = STATIONS + 1 - s.stations[seat]!;
      if (!s.stations[seat]) return 'You have no station left.';
      if (!whole(m.city, 0, map.cities.length - 1)) return 'There is no such city.';
      if (s.built.some((b) => b.city === m.city)) return 'There is a station already.';
      const hand = s.hands[seat]!;
      const colour = range(8).filter((c) => hand[c]! + hand[ENGINE]! >= n).sort((x, y) => Math.min(n, hand[y]!) - Math.min(n, hand[x]!) || hand[x]! - hand[y]!)[0];
      if (colour === undefined) return `That station costs ${n} of one colour.`;
      pay(s, seat, colour, n, Math.max(0, n - hand[colour]!));
      s.stations[seat]! -= 1;
      s.built.push({ city: m.city, seat });
      s.lately = { seat, city: m.city };
      s.count += 1;
      s.said = `${who(seat)} builds a station in ${map.cities[m.city]!.name}`;
      return next(s);
    }
    if (m?.do === 'ride') {
      if (!s.rides[seat]) return 'Your passenger has travelled enough.';
      const { worth, path } = bestWalk(s, seat, 'parcels');
      if (!worth) return 'There is nothing for your passenger to fetch yet.';
      s.rides[seat]! -= 1;
      s.parcelPoints[seat]! += worth;
      for (const c of path) s.parcels[c] = 0;
      s.lately = { seat, path };
      s.count += 1;
      s.said = `${who(seat)}’s passenger brings home ${worth}`;
      return next(s);
    }
    if (m?.do === 'pass' && !anything(s, seat)) return next(s);
    return 'Take carriages, lay a track or look at tickets.';
  },
  bot(s, seat, random) {
    const map = mapOf(s);
    const { tracks, tickets } = map;
    const hand = s.hands[seat]!;
    if (s.phase === 'start' || s.phase === 'tickets') {
      // The set of tickets that brings the most for the trains it takes.
      const offer = s.offer[seat]!;
      const least = Math.min(s.least, offer.length);
      let top = { worth: -Infinity, keep: offer.slice(0, least) };
      for (let bits = 1; bits < 1 << offer.length; bits++) {
        const keep = offer.filter((_, i) => bits & (1 << i));
        if (keep.length < least) continue;
        const { trains, lost } = plan(s, seat, [...s.kept[seat]!, ...keep]);
        const sum = keep.reduce((t, k) => t + tickets[k]!.points, 0);
        const spare = s.trains[seat]! * [0, 0.85, 0.72, 0.62][s.level]! - trains;
        const worth = sum - lost * 2.2 - trains * 0.55 + Math.min(0, spare) * 2.5 + random() * [0, 16, 5, 0.5][s.level]!;
        if (worth > top.worth) top = { worth, keep };
      }
      return { do: 'keep', keep: top.keep };
    }
    if (s.phase === 'tunnel') {
      const { track, colour, engines, more } = s.tunnel!;
      const spare = colour === ENGINE ? 0 : Math.min(more, hand[colour]! - (tracks[track]!.length - engines));
      return spare + hand[ENGINE]! - engines >= more ? { do: 'on' } : { do: 'back' };
    }
    const goal = plan(s, seat, s.kept[seat]!);
    const may = (i: number): boolean => !closed(s, seat, i) && paysFor(s, seat, i).length > 0;
    const need = range(8).map(() => 0);
    for (const i of goal.tracks) {
      const t = tracks[i]!;
      const twin = t.twin !== null && s.owner[t.twin] === null ? t.twin : null;
      if (t.colour < ENGINE) need[t.colour]! += Math.max(0, t.length - hand[t.colour]!) + 0.5;
      if (twin !== null && tracks[twin]!.colour < ENGINE) need[tracks[twin]!.colour]! += 0.6;
    }
    // Grey tracks want whatever there is most of.
    const grey = goal.tracks.some((i) => tracks[i]!.colour === ENGINE);
    const rich = best(range(8), (c) => hand[c]!, random)!;
    if (grey || !goal.tracks.length) need[rich]! += 1.2;
    if (s.phase === 'turn') {
      const ending = s.last !== null || Math.min(...s.trains) < 8;
      if (s.rides[seat]! > 0) {
        const { worth } = bestWalk(s, seat, 'parcels');
        if (worth >= (ending ? 3 : s.rides[seat] === RIDES ? 13 : 16)) return { do: 'ride' };
      }
      const wanted = goal.tracks.flatMap((i) => [i, ...(tracks[i]!.twin !== null ? [tracks[i]!.twin!] : [])]).filter(may);
      if (wanted.length && random() < [0, 0.6, 0.9, 1][s.level]!) {
        // First what there is only one of, then what is long; never with many engines while there is time.
        const i = best(wanted, (k) => tracks[k]!.length * 1.2 + (tracks[k]!.twin === null ? 2 : 0) - paysFor(s, seat, k)[0]!.engines * (ending || tracks[k]!.kind === 'sea' ? 0 : 1.1), random)!;
        const { colour, engines } = paysFor(s, seat, i)[0]!;
        if (engines <= 2 || tracks[i]!.kind === 'sea' || ending || hand.reduce((x, y) => x + y) > 11) return { do: 'lay', track: i, colour };
      }
      if (goal.lost && s.stations[seat]! > 0 && ending) {
        // A station may save a ticket that can no longer be reached by track.
        const now = ticketsDone(s, seat, s.kept[seat]!).filter(Boolean).length;
        for (let city = 0; city < map.cities.length; city++) {
          if (s.built.some((b) => b.city === city)) continue;
          const then = ticketsDone({ ...s, built: [...s.built, { city, seat }] }, seat, s.kept[seat]!).filter(Boolean).length;
          const n = STATIONS + 1 - s.stations[seat]!;
          if (then > now && Math.max(...hand.slice(0, 8)) + hand[ENGINE]! >= n) return { do: 'station', city };
        }
      }
      if (!goal.tracks.length) {
        const done = ticketsDone(s, seat, s.kept[seat]!).every(Boolean);
        if (done && s.pile.length > 3 && Math.min(...s.trains) > map.trains * [0, 0.35, 0.5, 0.62][s.level]! && s.kept[seat]!.length < 5) return { do: 'tickets' };
        // All is done: the long tracks for their points.
        const long = range(tracks.length).filter((i) => may(i) && (ending || tracks[i]!.length >= (s.level > 2 ? 4 : 3) || s.trains[seat]! < 8));
        const i = best(long, (k) => TRACK_POINTS[tracks[k]!.length]! - paysFor(s, seat, k)[0]!.engines * 0.4, random);
        if (i !== undefined) return { do: 'lay', track: i, colour: paysFor(s, seat, i)[0]!.colour };
      }
    }
    const second = s.phase === 'second';
    const from = range(s.open.length).filter((i) => !second || s.open[i] !== ENGINE);
    const i = best(from, (k) => (s.open[k] === ENGINE ? (goal.tracks.some((t) => tracks[t]!.kind === 'sea') && hand[ENGINE]! < 2 ? 2.4 : 0.9) : need[s.open[k]!]!), random);
    if (i !== undefined && (need[s.open[i]!] ?? 1) >= 0.9 && (s.open[i] !== ENGINE || hand[ENGINE]! < 3)) return { do: 'draw', open: i };
    if (s.deck.length + s.thrown.length) return { do: 'draw' };
    if (from.length) return { do: 'draw', open: from[0] };
    const any = range(tracks.length).filter(may);
    if (any.length) return { do: 'lay', track: any[0] };
    return s.pile.length ? { do: 'tickets' } : { do: 'pass' };
  },
  see({ deck, pile, thrown: _, level: __, ...s }, seat) {
    const over = s.phase === 'over';
    return {
      ...s, deck: deck.length, pile: pile.length, held: s.hands.map((h) => h.reduce((a, b) => a + b, 0)), many: s.kept.map((k) => k.length), hands: s.hands.map((h, i) => (i === seat ? h : [])), kept: s.kept.map((k, i) => (over || i === seat ? k : [])),
      offer: s.offer.map((o, i) => (i === seat ? o : [])), waits: s.offer.map((o) => o.length > 0),
      done: seat === null || over ? [] : ticketsDone(s, seat, s.kept[seat]!), trip: seat === null || over || !s.rides[seat] ? 0 : bestWalk(s, seat, 'parcels').worth,
    };
  },
  over: (s) => (s.phase === 'over' ? winners(s) : null),
  pace: 1300,
  clock: 75,
};
export type RailsView = Omit<RailsState, 'deck' | 'pile' | 'thrown' | 'level'> & { deck: number; pile: number; held: number[]; many: number[]; waits: boolean[]; done: boolean[]; trip: number };
export type { Ticket };
