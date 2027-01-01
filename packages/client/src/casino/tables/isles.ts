// Hearth & Harbour: the isles in the middle of the table, what you hold and what it costs at their sides.
import * as THREE from 'three';
import {
  CARDS, CATCH, COST, DEEDS, GOODS, ISLAND, ISLES_MAPS, LIMIT, RAID_AT, WORKS, YIELDS, afford, hasCities, hasFish, layIsles, loose, marches, marks, mayCity, mayHouse, mayRoad, mayRob, mayStart, points, posts, rates, shape, strength, sum, victims, wallsLeft,
  type Card, type Deed, type Goods, type IslesView,
} from '@proxytable/shared/tables';
import { button, make } from '../../progress/ui.js';
import { glow } from '../floor/kit.js';
import { bell, clack, explosion, flip, plop, register, rise, strike, tick, uncover, zing } from '../sound.js';
import { PATH, SEA, TILE, board, city, costs, deedColour, gain, gateDie, goodCard, guard, house, measure, nameCard, raidStrip, road, robber, ship, signs, stall, worksSheet, type Plan } from './islesLook.js';
import type { Thing, V3 } from './pieces.js';
import { around, boxFrom, fromAbove, fromSeat, onLevel, ring, tag, type Part, type Seen, type TableSet } from './set.js';
import { TOP, die, dieTurn, group3, roundTable } from './wares.js';

const SEATS = ['#e0342c', '#2f78f0', '#ffcf2e', '#b25cf0', '#ff8a24', '#22c8c0'] as const;
const DECK = TOP + 0.018;
const R = 1.27;
const place = around(1.76);
/** What the player is about to do on the board. */
type Mode = 'road' | 'ship' | 'shift' | 'house' | 'city' | 'wall' | 'guard' | 'wake' | 'raise' | 'march' | 'chase' | 'deed';
interface Ui { mode?: Mode | null; from?: number | null; trade?: { give: Goods; get: Goods } | null; pick?: Goods; due?: string; hex?: number | null; card?: Card | Deed | null; fish?: boolean }
const ui = (s: Seen<IslesView>): Ui => s.ui as Ui;
const none = (): Goods => GOODS.map(() => 0);
const yawOf = (s: Seen<IslesView> | null): number => (s ? place(s.seat ?? 0, s.n || 2).yaw : 0);
const seeded = (seed: number) => (): number => (seed = (seed * 48271) % 2147483647) / 2147483647;
/** What lies there while nobody plays. */
const SHOW: Plan = { map: 'isle', large: false, ...layIsles('isle', false, false, seeded(20)) };
const planOf = (v: IslesView): Plan => ({ map: v.map, large: v.large, land: v.land, num: v.num, harbours: v.harbours, shoals: v.shoals });

/** Where something on the board is, by its measures in sides of a land. */
function at(s: Seen<IslesView>, x: number, y: number, up: number): V3 {
  const { u } = measure(s.v.map, s.v.large);
  const p = ring(yawOf(s), y * u, x * u);
  return [p.x, DECK + up * u, p.z];
}
const beside = (yaw: number, side: number, r: number, up = 0.006): V3 => {
  const p = ring(yaw, r, side);
  return [p.x, TOP + up, p.z];
};
const middle = (v: IslesView, e: number): { x: number; y: number; angle: number } => {
  const { corners, edges } = shape(v);
  const [a, b] = [corners[edges[e]!.a]!, corners[edges[e]!.b]!];
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, angle: Math.atan2(b.y - a.y, b.x - a.x) };
};
type Spot = { kind: 'v' | 'e' | 'h'; i: number; act(): void };
const list = (n: number, f: (i: number) => boolean): number[] => Array.from({ length: n }, (_, i) => i).filter(f);
/** What a card that is played on the board can be played on. */
const ONBOARD: readonly Deed[] = ['stall', 'turncoat', 'mason'];

/** All that can be clicked on the board now. */
function spots(s: Seen<IslesView>): Spot[] {
  const { v, seat } = s;
  if (!s.mine || seat === null || s.phase !== 'playing') return [];
  const u = ui(s);
  const corners = v.towns.length;
  const vs = (may: (i: number) => boolean, act: (i: number) => void): Spot[] => list(corners, may).map((i) => ({ kind: 'v', i, act: () => act(i) }));
  const es = (may: (i: number) => boolean, act: (i: number) => void): Spot[] => list(v.ways.length, may).map((i) => ({ kind: 'e', i, act: () => act(i) }));
  const lay = (own: number | null): Spot[] => {
    const { edges } = shape(v);
    const may = (e: number, ship: boolean): boolean => (own === null || edges[e]!.a === own || edges[e]!.b === own) && mayRoad(v, seat, e, ship);
    // Where a coast takes both, the one that was asked for.
    const ships = u.mode === 'ship';
    return es((e) => may(e, false) || may(e, true), (e) => s.play({ do: (may(e, ships) ? ships : !ships) ? 'ship' : 'road', e }));
  };
  if (v.phase === 'setup') return v.setup.house === null ? vs((i) => mayStart(v, i), (i) => s.play({ do: 'house', v: i })) : lay(v.setup.house);
  const todo = v.todo[0];
  if (todo?.kind === 'robber') return list(v.land.length, (h) => mayRob(v, seat, h)).map((h) => ({ kind: 'h', i: h, act: () => {
    const there = victims(v, seat, h);
    if (there.length < 2 || todo.all) return s.play({ do: 'rob', hex: h });
    u.hex = h;
    tick();
    s.again();
  } }));
  if (todo?.kind === 'roads') return lay(null);
  if (todo || v.phase !== 'main' || v.offer) return [];
  const own = (i: number): (typeof v.guards)[number] | undefined => v.guards.find((g) => g.at === i && g.seat === seat);
  const from = u.from ?? null;
  const first = (i: number): void => {
    u.from = i;
    tick();
    s.again();
  };
  switch (u.mode) {
    case 'road':
    case 'ship':
      return es((e) => mayRoad(v, seat, e, u.mode === 'ship'), (e) => s.play({ do: u.mode, e }));
    case 'shift': {
      if (from === null) return es((e) => loose(v, seat, e), first);
      const without = { ...v, ways: v.ways.map((w, e) => (e === from ? null : w)) };
      return es((e) => e !== from && mayRoad(without, seat, e, true), (e) => s.play({ do: 'shift', from, to: e }));
    }
    case 'house':
      return vs((i) => mayHouse(v, seat, i), (i) => s.play({ do: 'house', v: i }));
    case 'city':
      return vs((i) => mayCity(v, seat, i), (i) => s.play({ do: 'city', v: i }));
    case 'wall':
      return vs((i) => v.towns[i]?.seat === seat && v.towns[i]!.size === 2 && !v.towns[i]!.wall, (i) => s.play({ do: 'wall', v: i }));
    case 'guard': {
      const free = posts(v, seat);
      return vs((i) => free.includes(i), (i) => s.play({ do: 'guard', v: i }));
    }
    case 'wake':
      return vs((i) => own(i)?.awake === false, (i) => s.play({ do: 'wake', v: i }));
    case 'raise':
      return vs((i) => !!own(i) && own(i)!.rank < top(v, seat), (i) => s.play({ do: 'raise', v: i }));
    case 'chase':
      return vs((i) => chasers(v, seat).includes(i), (i) => s.play({ do: 'chase', v: i }));
    case 'march': {
      if (from === null || !own(from)) return vs((i) => ready(v, seat).includes(i), first);
      const to = marches(v, own(from)!);
      return vs((i) => to.includes(i), (i) => s.play({ do: 'march', from, to: i }));
    }
    case 'deed': {
      const { corners: cs } = shape(v);
      const play = (more: object): void => s.play({ do: 'deed', kind: u.card, ...more });
      if (u.card === 'stall') return list(v.land.length, (h) => YIELDS.includes(v.land[h]!) && shape(v).hexes[h]!.corners.some((c) => v.towns[c]?.seat === seat)).map((h) => ({ kind: 'h', i: h, act: () => play({ hex: h }) }));
      if (u.card === 'turncoat') return vs((i) => v.guards.some((g) => g.at === i && g.seat !== seat), (i) => play({ v: i }));
      return vs((i) => !!cs[i] && wallsLeft(v, seat) > 0 && v.towns[i]?.seat === seat && v.towns[i]!.size === 2 && !v.towns[i]!.wall, (i) => play({ v: i }));
    }
    default:
      return [];
  }
}
const top = (v: IslesView, seat: number): number => (v.works[seat]![1]! >= 3 ? 3 : 2);
/** Guards that woke before this turn and have done nothing since. */
const ready = (v: IslesView, seat: number): number[] => v.guards.filter((g) => g.seat === seat && g.awake && !g.busy && marches(v, g).length).map((g) => g.at);
const chasers = (v: IslesView, seat: number): number[] => (v.raids ? v.guards.filter((g) => g.seat === seat && g.awake && !g.busy && shape(v).corners[g.at]!.hexes.some((h) => h === v.robber || h === v.pirate)).map((g) => g.at) : []);

// ---- buttons
const sign = (i: number, n = 1): HTMLElement => {
  const el = make('i', `ct-g ct-g${i}`, n > 1 ? String(n) : '');
  el.title = GOODS[i]!;
  return el;
};
function priced(words: string, cost: readonly number[], go: () => void, on = false): HTMLButtonElement {
  const it = button('st-btn ct-cost', words, go);
  if (on) it.setAttribute('aria-pressed', 'true');
  cost.forEach((n, i) => n && it.append(sign(i, n)));
  return it;
}
/** Goods to click on, and how many of each have been picked. */
function goodsRow(s: Seen<IslesView>, label: string, picked: Goods, kinds: number, most: (i: number) => number, room = Infinity): HTMLElement {
  const row = make('span', 'ct-goods');
  if (label) row.append(make('small', '', label));
  for (let i = 0; i < kinds; i++) {
    const it = button('st-btn ct-good', '', () => {
      if (picked[i]! < most(i) && sum(picked) < room) picked[i]! += 1;
      else if (picked[i]) picked[i] = 0;
      tick();
      s.again();
    });
    it.append(sign(i), make('b', '', String(picked[i])));
    it.setAttribute('aria-label', `${GOODS[i]}, ${picked[i]} picked`);
    it.setAttribute('aria-pressed', String(picked[i]! > 0));
    it.disabled = most(i) <= 0;
    row.append(it);
  }
  return row;
}
/** What has been picked for what is due now: begun afresh for each. */
function picking(s: Seen<IslesView>, due: string): Goods {
  const u = ui(s);
  if (u.due !== due) Object.assign(u, { due, pick: none() });
  return u.pick!;
}
const wide = (...rows: HTMLElement[]): HTMLElement => {
  const el = make('div', 'ct-wide');
  el.append(...rows);
  return el;
};
const row = (...parts: (HTMLElement | null)[]): HTMLElement => {
  const el = make('div', 'ct-bar');
  el.append(...parts.filter((p): p is HTMLElement => p !== null));
  return el;
};
const has = (s: Seen<IslesView>, cost: readonly number[]): boolean => afford(s.v.hands[s.seat!]!, cost);
function aim(s: Seen<IslesView>, mode: Mode | null, more: Partial<Ui> = {}): void {
  const u = ui(s);
  Object.assign(u, { mode: u.mode === mode && !more.card ? null : mode, from: null, trade: null, card: null, hex: null, fish: false }, more);
  tick();
  s.again();
}
function trading(s: Seen<IslesView>): Part[] {
  const { v } = s;
  const { give, get } = ui(s).trade!;
  const kinds = hasCities(v) ? 8 : 5;
  const rate = rates(v, s.seat!);
  const hand = v.hands[s.seat!]!;
  const out = give.findIndex((n) => n > 0);
  const into = get.findIndex((n) => n > 0);
  const fair = sum(give) > 0 && sum(get) === 1 && give[out] === sum(give) && give[out] === rate[out] && out !== into;
  const bank = button('ct-go', 'Trade with the bank', () => {
    s.play({ do: 'bank', give: out, get: into });
    ui(s).trade = { give: none(), get: none() };
  });
  bank.disabled = !fair || !v.bank[into];
  const ask = button('st-btn', 'Offer it to the players', () => {
    s.play({ do: 'offer', give, get });
    ui(s).trade = null;
  });
  ask.disabled = !sum(give) || !sum(get) || give.some((n, i) => n > 0 && get[i]! > 0) || v.offered >= 6;
  const price = make('span', 'ct-goods');
  price.append(make('small', '', 'Bank takes'), ...rate.slice(0, kinds).map((n, i) => sign(i, n)));
  return [wide(goodsRow(s, 'You give', give, kinds, (i) => hand[i]!), goodsRow(s, 'You get', get, kinds, () => 9), row(bank, ask, button('st-btn', 'Close', () => aim(s, null)), price))];
}
/** What a card still wants to know before it is played. */
function playing(s: Seen<IslesView>, kind: Card | Deed): Part[] {
  const { v, seat } = s;
  const plain = kind in CARDS;
  const what = plain ? CARDS[kind as Card] : DEEDS[kind as Deed];
  const note = make('span', 'ct-note', `${what.name}: ${what.does}`);
  const shut = button('st-btn', 'Not now', () => aim(s, null));
  const send = (more: object = {}): void => {
    ui(s).card = null;
    s.play({ do: plain ? 'card' : 'deed', kind, ...more });
  };
  if (kind === 'landmark') return [note, shut];
  if (plain) {
    const now = v.cards[seat!]!.some((c) => c.kind === kind && c.turn < v.round) && !v.played;
    if (!now) return [note, make('span', 'ct-note', v.played ? 'One card a turn.' : 'You can play it from your next turn on.'), shut];
  }
  const good = (from: number, to: number): HTMLElement[] => GOODS.slice(from, to).map((name, i) => {
    const it = button('st-btn ct-cost', name, () => send({ good: from + i }));
    it.append(sign(from + i));
    return it;
  });
  if (kind === 'decree' || kind === 'levy') return [note, ...good(0, 5), shut];
  if (kind === 'toll') return [note, ...good(5, 8), shut];
  if (kind === 'bazaar') return [note, ...good(0, 8), shut];
  if (kind === 'debts' || kind === 'spy') {
    const on = marks(v, seat!, kind);
    return [note, ...(on.length ? on.map((i) => button('ct-go', s.name(i), () => send({ from: i }))) : [make('span', 'ct-note', 'There is nobody to play it on.')]), shut];
  }
  if (ONBOARD.includes(kind as Deed)) return [note, make('span', 'ct-note', spots(s).length ? 'Click where on the board.' : 'There is no place for it now.'), shut];
  return [note, button('ct-go', `Play ${what.name}`, () => send()), shut];
}
function choose(s: Seen<IslesView>, kind: Card | Deed): void {
  aim(s, ONBOARD.includes(kind as Deed) ? 'deed' : null, { card: ui(s).card === kind ? null : kind });
}

// ---- the sides of the board
/** Where the columns beside the board are, and how big what lies in them is: bigger beside a narrow map. */
function columns(v: Pick<IslesView, 'map' | 'large'>): { k: number; left: number; right: number; outer: number; high: number } {
  const { w, h } = measure(v.map, v.large);
  const k = Math.max(1, Math.min(1.4, 1.4 - ((w - 0.55) / 0.27) * 0.4));
  const right = w + 0.045 + 0.07 * k;
  return { k, left: -(w + 0.045 + 0.12 * k), right, outer: right + 0.158 * k, high: -h };
}

export const ISLES_SET: TableSet<IslesView> = {
  kind: 'isles',
  colours: SEATS,
  keeps: true,
  build: (kit) => roundTable(kit, R, '#16384a', 6),
  make(shape) {
    if (shape.startsWith('tag:')) return tag(shape);
    if (shape.startsWith('~board:')) return board(JSON.parse(shape.slice(7)) as Plan);
    const [what, a = '', b = '', c = '', d = ''] = shape.split(':');
    const colour = SEATS[Number(a)]!;
    switch (what) {
      case 'road': return road(colour);
      case 'ship': return ship(colour);
      case 'house': return house(colour);
      case 'city': return city(colour, b === '1', Number(c));
      case 'guard': return guard(colour, Number(b), c === '1');
      case 'robber': return robber();
      case 'pirate': return ship('#8a1420', true);
      case 'stall': return stall();
      case 'good': return goodCard(Number(a), Number(b));
      case '~gain': return gain(a.split(',').map(Number), 0);
      case 'card': return nameCard(a, b, Number(c), d === '1');
      case 'costs': return costs(a === '1', b === '1', c === '1');
      case 'works': return worksSheet(a.split(',').map(Number));
      case '~raid': return raidStrip(Number(a), Number(b), Number(c));
      case 'die': return new THREE.Group().add(die(0.07, a, b));
      case 'gate': return gateDie(Number(a));
      // Lights on the board: round a corner, along an edge, round a land.
      case 'corner': return group3((kit) => void (kit.mesh(new THREE.TorusGeometry(0.19, 0.04, 8, 26), glow(a, 1.1), 0, 0.05, 0).rotation.x = Math.PI / 2));
      case 'edge': return group3((kit) => void kit.mesh(new THREE.CapsuleGeometry(0.055, 0.44, 4, 10), glow(a, 1.1), 0, 0.07, 0).rotateZ(Math.PI / 2));
      default: return group3((kit) => {
        const it = kit.mesh(new THREE.TorusGeometry(0.89, 0.04, 6, 6), glow(a, 1.1), 0, 0.02, 0);
        it.rotation.set(Math.PI / 2, 0, Math.PI / 2);
        it.castShadow = false;
      });
    }
  },
  things(s) {
    const yaw = yawOf(s);
    const turn: V3 = [0, yaw, 0];
    const plan = s ? planOf(s.v) : SHOW;
    const { u } = measure(plan.map, plan.large);
    const out: Thing[] = [{ id: 'board', shape: `~board:${JSON.stringify(plan)}`, at: [0, DECK, 0], turn, size: u }];
    if (!s) return out;
    const { v, seat } = s;
    const { hexes, corners } = shape(v);
    const { k: big, left, right, outer, high } = columns(v);
    const from = (i: number): V3 => {
      const p = ring(place(i, s.n).yaw, 1.02);
      return [p.x, TOP + 0.1, p.z];
    };
    v.ways.forEach((w, e) => {
      if (!w) return;
      const { x, y, angle } = middle(v, e);
      out.push({ id: `w${e}`, shape: `${w.ship ? 'ship' : 'road'}:${w.seat}`, at: at(s, x, y, w.ship ? SEA : PATH), turn: [0, yaw - angle, 0], size: u, from: from(w.seat), hop: 0.14 });
    });
    v.towns.forEach((t, i) => {
      if (!t) return;
      const c = corners[i]!;
      out.push({ id: `t${i}`, shape: t.size === 1 ? `house:${t.seat}` : `city:${t.seat}:${t.wall ? 1 : 0}:${t.great ?? -1}`, at: at(s, c.x, c.y, PATH), turn, size: u * (t.size === 1 ? 1.12 : 1.06), from: from(t.seat), hop: 0.18 });
    });
    const nth = s.chairs.map(() => 0);
    for (const g of v.guards) {
      const c = corners[g.at]!;
      out.push({ id: `g${g.seat}-${(nth[g.seat] = (nth[g.seat] ?? 0) + 1)}`, shape: `guard:${g.seat}:${g.rank}:${g.awake ? 1 : 0}`, at: at(s, c.x, c.y, PATH), turn, size: u * 1.1, from: from(g.seat), hop: 0.12 });
    }
    const stands = (h: number, dx: number, dy: number, up: number): V3 => at(s, hexes[h]!.x + dx, hexes[h]!.y + dy, up);
    if (v.robber >= 0) out.push({ id: 'robber', shape: 'robber', at: stands(v.robber, 0.44, 0.02, TILE), turn, size: u * 1.15, hop: 0.2, slow: 1 });
    if (v.pirate >= 0) out.push({ id: 'pirate', shape: 'pirate', at: stands(v.pirate, 0, 0, SEA), turn: [0, yaw + 0.5, 0], size: u * 1.35, slow: 1.4, hop: 0.02 });
    if (v.stall) out.push({ id: 'stall', shape: 'stall', at: stands(v.stall.hex, -0.46, 0.05, TILE), turn, size: u * 1.1, hop: 0.16 });
    // The lands that the last roll spoke of.
    const rolled = v.dice[0] + v.dice[1];
    const shown = v.phase === 'main' && v.rolls > 0;
    if (shown && !v.todo.length && !ui(s).mode) v.num.forEach((n, h) => {
      if (n === rolled && h !== v.robber && v.land[h] !== '?') out.push({ id: `l${h}`, shape: 'land:#fff2a0', at: stands(h, 0, 0, TILE), turn, size: u, quick: true });
    });
    // The dice, thrown from the side of whoever throws.
    const jig = (k: number): number => (((v.rolls * 37 + k * 53) % 17) / 17 - 0.5) * 0.5;
    const diceAt = (k: number): V3 => beside(yaw, right - 0.02 + k * 0.1, high + 0.03, 0.036);
    v.dice.forEach((n, k) => out.push({ id: `d${k}-${v.rolls}`, shape: k ? 'die:#fff6e0:#1a1420' : 'die:#c81e2a:#fff6e0', at: diceAt(k), turn: dieTurn(n, yaw + jig(k)), from: [0, TOP + 0.3, 0], hop: 0.16, slow: 0.75 + k * 0.08, whirl: 2 }));
    if (hasCities(v)) out.push({ id: `dg-${v.rolls}`, shape: `gate:${v.gate}`, at: diceAt(2), turn: [0, yaw + jig(3), 0], from: [0, TOP + 0.3, 0], hop: 0.2, slow: 0.9, whirl: 3 });
    const gains = (i: number): number => (shown ? sum(v.gained[i]!) : 0);
    for (let i = 0; i < s.n; i++) if (i !== seat) {
      const others = seat === null ? s.n : s.n - 1;
      const k = seat === null ? i : (i - seat - 1 + s.n) % s.n;
      const gap = others > 4 ? 0.37 : 0.42;
      const p = ring(yaw, high - 0.085, ((others - 1) / 2 - k) * gap);
      const now = s.turn.includes(i) && s.phase === 'playing';
      const more = hasCities(v) ? v.many[i]! : v.bought[i]!;
      out.push({ id: `n${i}`, shape: `tag:${s.name(i)}|${points(v, i)} ${points(v, i) === 1 ? 'point' : 'points'}, ${v.held[i]! + more} ${v.held[i]! + more === 1 ? 'card' : 'cards'}|${now ? '#ffd23f' : SEATS[i]}|${others > 4 ? 0.33 : 0.36}${now ? '|now' : ''}`, at: [p.x, TOP + 0.05, p.z] });
      if (gains(i)) {
        const q = ring(yaw, high + 0.01, ((others - 1) / 2 - k) * gap);
        out.push({ id: `b${v.rolls}-${i}`, shape: `~gain:${v.gained[i]!.join()}`, at: [q.x, TOP + 0.075, q.z], turn, from: [0, TOP + 0.12, 0], wait: 0.9, slow: 0.8, hop: 0.05 });
      }
    }
    // What can be clicked.
    for (const { kind, i } of spots(s)) {
      const hot = '#7dffa8';
      if (kind === 'v') out.push({ id: `sv${i}`, shape: `corner:${hot}`, at: at(s, corners[i]!.x, corners[i]!.y, PATH), turn, size: u, quick: true });
      else if (kind === 'e') {
        const { x, y, angle } = middle(v, i);
        out.push({ id: `se${i}`, shape: `edge:${hot}`, at: at(s, x, y, v.ways[i] ? 0.5 : PATH), turn: [0, yaw - angle, 0], size: u, quick: true });
      } else if (v.todo[0]?.kind !== 'robber' || victims(v, seat!, i).length) out.push({ id: `sh${i}`, shape: `land:${ui(s).hex === i ? '#ffffff' : v.todo[0] ? '#ff6a5a' : hot}`, at: stands(i, 0, 0, v.land[i] === '.' ? SEA : TILE), turn, size: u, quick: true });
    }
    const cities = hasCities(v);
    const sheet = 0.24 * big * ((70 + ((cities ? 7 : 4) + (ISLES_MAPS[v.map].sea ? 1 : 0) + (hasFish(v) ? 1 : 0)) * 62) / 480);
    out.push({ id: 'costs', shape: `costs:${cities ? 1 : 0}:${ISLES_MAPS[v.map].sea ? 1 : 0}:${hasFish(v) ? 1 : 0}`, at: beside(yaw, left, high + sheet / 2 - 0.02), turn, size: big });
    if (cities) {
      out.push({ id: 'works', shape: `works:${(v.works[seat ?? 0] ?? [0, 0, 0]).join()}`, at: beside(yaw, left, high + sheet + 0.085 * big - 0.01), turn, size: big });
      const [raiders, guards] = strength(v);
      const r = high + sheet + 0.219 * big;
      out.push({ id: 'raid', shape: `~raid:${v.raid}:${raiders}:${guards}`, at: beside(yaw, left, r), turn, size: big });
      out.push({ id: 'raider', shape: 'pirate', at: beside(yaw, left + (((38 + v.raid * 57) / 480) * 0.24 - 0.12) * big, r - 0.018 * big, 0.012), turn, size: 0.075 * big, slow: 0.9, hop: 0.01 });
    }
    if (seat === null) return out;
    const hand = v.hands[seat]!;
    const kinds = hand.flatMap((n, i) => (n ? [i] : []));
    kinds.forEach((i, k) => out.push({ id: `h${i}`, shape: `good:${i}:${hand[i]}`, at: beside(yaw, right, high + 0.09 + 0.05 * big + k * Math.min(0.1 * big, (-high * 2 - 0.14) / kinds.length), 0.01 + k * 0.0006), turn, size: big, from: [0, TOP + 0.16, 0], wait: v.phase === 'main' ? 0.7 : 0 }));
    const own: (Card | Deed)[] = cities ? v.deeds[seat]! : v.cards[seat]!.map((c) => c.kind);
    [...new Set(own)].forEach((kind, k) => {
      const plain = kind in CARDS;
      out.push({
        id: `c${kind}`, shape: `card:${plain ? CARDS[kind as Card].name : DEEDS[kind as Deed].name}:${plain ? '#7a4ac0' : deedColour(kind as Deed)}:${own.filter((o) => o === kind).length}:${ui(s).card === kind ? 1 : 0}`, at: beside(yaw, outer, high + 0.09 + 0.05 * big + k * 0.094 * big, 0.01), turn, size: big, from: [0, TOP + 0.2, 0],
        ...(s.phase === 'playing' ? { press: () => choose(s, kind) } : {}),
      });
    });
    return out;
  },
  hit(s, ray) {
    const all = spots(s);
    const p = all.length ? onLevel(ray, DECK + 0.012) : null;
    if (!p) return null;
    const yaw = yawOf(s);
    const { u } = measure(s.v.map, s.v.large);
    const x = (p.x * Math.cos(yaw) - p.z * Math.sin(yaw)) / u;
    const y = (p.x * Math.sin(yaw) + p.z * Math.cos(yaw)) / u;
    const { corners, hexes } = shape(s.v);
    let near: { far: number; spot: Spot | null } = { far: Infinity, spot: null };
    for (const spot of all) {
      const q = spot.kind === 'v' ? corners[spot.i]! : spot.kind === 'h' ? hexes[spot.i]! : middle(s.v, spot.i);
      const far = Math.hypot(q.x - x, q.y - y);
      if (far < near.far && far < (spot.kind === 'h' ? 0.86 : 0.48)) near = { far, spot };
    }
    return near.spot && { key: `${near.spot.kind}${near.spot.i}`, act: near.spot.act };
  },
  bar(s) {
    signs();
    const { v, seat } = s;
    if (seat === null || s.phase !== 'playing') return [];
    const u = ui(s);
    const todo = v.todo[0];
    if (v.offer && seat !== v.turn) {
      if (!s.mine) return [];
      const { give, get } = v.offer;
      const words = make('span', 'ct-goods');
      words.append(make('b', '', `${s.name(v.turn)} gives you`), ...give.flatMap((n, i) => (n ? [sign(i, n)] : [])), make('b', '', 'for'), ...get.flatMap((n, i) => (n ? [sign(i, n)] : [])));
      return [words, button('ct-go', 'Yes', () => s.play({ yes: true })), button('st-btn', 'No', () => s.play({ yes: false }))];
    }
    if (!s.mine) return [];
    if (todo?.kind === 'discard' || todo?.kind === 'gold') {
      const lose = todo.kind === 'discard';
      const n = lose ? todo.left[seat]! : Math.min(todo.n, sum(v.bank.slice(0, 5)));
      const picked = picking(s, `${todo.kind}${v.rolls}${v.round}${n}${v.todo.length}`);
      const go = button('ct-go', lose ? `Give up ${sum(picked)} of ${n}` : `Take ${sum(picked)} of ${n}`, () => s.play({ do: todo.kind, goods: [...picked] }));
      go.disabled = sum(picked) !== n;
      return [goodsRow(s, lose ? 'Give up' : 'Take', picked, lose && hasCities(v) ? 8 : 5, (i) => (lose ? v.hands[seat]![i]! : v.bank[i]!), n), go];
    }
    if (todo?.kind === 'robber') {
      const there = u.hex === undefined || u.hex === null ? [] : victims(v, seat, u.hex);
      return there.length > 1 ? [make('span', 'ct-note', 'Whom will he rob?'), ...there.map((i) => button('ct-go', `${s.name(i)} (${v.held[i]} cards)`, () => s.play({ do: 'rob', hex: u.hex, from: i })))] : [];
    }
    const sea = ISLES_MAPS[v.map].sea;
    const which = (): Part[] => (sea ? (['road', 'ship'] as const).map((m) => {
      const it = button('st-btn', m === 'road' ? 'Road' : 'Ship', () => {
        u.mode = m;
        s.again();
      });
      it.setAttribute('aria-pressed', String((u.mode ?? 'road') === m));
      return it;
    }) : []);
    if (v.phase === 'setup') return v.setup.house === null ? [] : which();
    if (todo?.kind === 'roads') return [...which(), button('st-btn', 'Enough', () => s.play({ do: 'skip' }))];
    if (v.phase === 'roll') {
      const ride = v.cards[seat]!.some((c) => c.kind === 'captain' && c.turn < v.round) && !v.played;
      return [button('ct-go', 'Roll the dice', () => s.play({ do: 'roll' })), ...(ride ? [button('st-btn', 'Captain first', () => s.play({ do: 'card', kind: 'captain' }))] : [])];
    }
    if (v.offer) {
      const yes = v.offer.said.flatMap((x, i) => (x ? [i] : []));
      return [...(yes.length ? yes.map((i) => button('ct-go', `Trade with ${s.name(i)}`, () => s.play({ do: 'deal', with: i }))) : [make('span', 'ct-note', 'Nobody wants that trade.')]), button('st-btn', yes.length ? 'Never mind' : 'All right', () => s.play({ do: 'nodeal' }))];
    }
    if (u.trade) return trading(s);
    if (u.card && (v.cards[seat]!.some((c) => c.kind === u.card) || v.deeds[seat]!.includes(u.card as Deed))) return playing(s, u.card);
    const cities = hasCities(v);
    const any = (n: number, f: (i: number) => boolean): boolean => list(n, f).length > 0;
    const build: HTMLElement[] = [];
    const can = (mode: Mode, words: string, cost: readonly number[], room: () => boolean): void => {
      if (u.mode === mode || (has(s, cost) && room())) build.push(priced(words, cost, () => aim(s, mode), u.mode === mode));
    };
    const [V, E] = [v.towns.length, v.ways.length];
    const own = v.guards.filter((g) => g.seat === seat);
    can('road', 'Road', COST.road, () => any(E, (e) => mayRoad(v, seat, e, false)));
    if (sea) can('ship', 'Ship', COST.ship, () => any(E, (e) => mayRoad(v, seat, e, true)));
    can('house', 'House', COST.house, () => any(V, (i) => mayHouse(v, seat, i)));
    can('city', 'City', v.cheap.city ? [0, 0, 0, 1, 2] : COST.city, () => any(V, (i) => mayCity(v, seat, i)));
    if (!cities && v.deck && has(s, COST.card)) build.push(priced('Card', COST.card, () => s.play({ do: 'buy' })));
    if (cities) {
      can('wall', 'Wall', COST.wall, () => v.towns.filter((t) => t?.seat === seat && t.wall).length < LIMIT.wall && v.towns.some((t) => t?.seat === seat && t.size === 2 && !t.wall));
      can('guard', 'Guard', COST.guard, () => own.length < LIMIT.guard && posts(v, seat).length > 0);
      can('wake', 'Wake a guard', COST.wake, () => own.some((g) => !g.awake));
      can('raise', 'Raise a guard', COST.raise, () => own.some((g) => g.rank < top(v, seat)));
      can('march', 'March', [], () => ready(v, seat).length > 0);
      can('chase', 'Chase the robber', [], () => chasers(v, seat).length > 0);
      WORKS.forEach((w, k) => {
        const now = v.works[seat]![k]!;
        const price = Math.max(0, now + 1 - (v.cheap.work ? 1 : 0));
        if (now < 5 && v.hands[seat]![w.good]! >= price && v.towns.some((t) => t?.seat === seat && t.size === 2)) build.push(priced(w.steps[now]!, GOODS.map((_, i) => (i === w.good ? price : 0)), () => s.play({ do: 'improve', work: k })));
      });
    }
    if (!v.moved && any(E, (e) => loose(v, seat, e))) can('shift', 'Move a ship', [], () => true);
    const trade = button('st-btn', 'Trade', () => aim(s, null, { trade: { give: none(), get: none() } }));
    trade.disabled = !sum(v.hands[seat]!);
    const fish = v.fish[seat]!;
    const net = hasFish(v) && fish >= 2 ? button('st-btn', `Fish (${fish})`, () => aim(s, null, { fish: !u.fish })) : null;
    const main = row(...build, trade, net, button('ct-go', 'End turn', () => s.play({ do: 'end' })));
    if (!u.fish) return [main];
    const buy = (what: keyof typeof CATCH, words: string, more: object = {}): HTMLElement | null => (fish >= CATCH[what] ? button('st-btn', `${words} (${CATCH[what]})`, () => s.play({ do: 'fish', what, ...more })) : null);
    return [wide(row(
      buy('chase', 'Send the robber away'), ...v.held.map((n, i) => (i !== seat && n ? buy('pinch', `A card from ${s.name(i)}`, { from: i }) : null)),
      ...GOODS.slice(0, 5).map((g, i) => buy('good', g, { good: i })), buy('road', 'A road'), ...(cities ? WORKS.map((w, deck) => buy('card', `${w.name} card`, { deck })) : [buy('card', 'A card')]),
    ), main)];
  },
  score(s, i) {
    const { v } = s;
    return [`${points(v, i, i === s.seat || s.phase === 'over')} of ${v.goal}`, v.longest === i ? 'longest road' : '', v.army === i ? 'most captains' : '', v.master === i ? 'harbourmaster' : '', hasFish(v) ? `${v.fish[i]} fish` : ''].filter(Boolean).join(', ');
  },
  words(s) {
    const { v } = s;
    const todo = v.todo[0];
    if (!s.mine) return v.offer ? 'The others think it over' : `${s.turn.map(s.name).join(' and ')} to play`;
    if (v.phase === 'setup') return v.setup.house === null ? 'Click a corner for your house' : 'Now a road from it';
    if (v.offer && s.seat !== v.turn) return 'Will you trade?';
    if (todo?.kind === 'discard') return 'Your hand is too full';
    if (todo?.kind === 'gold') return todo.n > 1 ? `Take any ${todo.n} goods` : 'Take any good';
    if (todo?.kind === 'robber') return 'Click where the robber goes';
    if (todo?.kind === 'roads') return `Lay ${todo.n} for free`;
    if (v.phase === 'roll') return 'Roll the dice';
    const u = ui(s);
    if (u.mode && !u.card) return ({ road: 'Click where the road goes', ship: 'Click where the ship goes', shift: u.from == null ? 'Click the ship that sails' : 'Click where it sails to', house: 'Click a corner', city: 'Click the house that grows', wall: 'Click a city', guard: 'Click where the guard stands', wake: 'Click a sleeping guard', raise: 'Click a guard', march: u.from == null ? 'Click a guard' : 'Click where it marches', chase: 'Click the guard that does it', deed: '' })[u.mode];
    return 'Your turn';
  },
  view(s) {
    const yaw = yawOf(s);
    const { k, left, outer, high } = columns(s.v ?? SHOW);
    const pts = boxFrom(yaw, left - 0.122 * k, outer + 0.082 * k, TOP, DECK, high - 0.07, 0.03 - high);
    return s.angle === 'top' ? fromAbove(yaw, pts) : s.angle === 'near' ? fromSeat(yaw, 1.05, boxFrom(yaw, -0.6, 0.6, TOP, DECK, high, 0.42), 1.72) : fromSeat(yaw, 1.5, pts, 2.1);
  },
  angles: ['top', 'seat', 'near'],
  place,
  rules: [
    'Houses stand on the corners of the lands, at least two steps apart, and roads on their edges. When the dice show the number of a land, everyone with a house on it gets one of its good, and two for a city.',
    'On your turn: roll, then trade and build as much as you can pay for. The sheet on the left says what everything costs. Pick what to build below the board, then click one of the lights.',
    `A house is one point and a city two. The longest unbroken road of five or more is two points, and so are the most captains, from three on. Who has enough points on their own turn wins: ${Object.values(ISLES_MAPS).map((m) => `${m.goal} on ${m.name}`).join(', ')}; three more with cities and raiders, one more with harbour life.`,
    'A seven moves the robber: the land he stands on brings nothing, and he takes a card from somebody there. Whoever holds more than seven cards gives up half.',
    'The bank takes four of a good for any other one, and less if you have a house at a harbour. You can offer the other players whatever you like.',
    'Cards (not with cities and raiders) are played one a turn, from the turn after you buy them. A landmark is a secret point.',
    `Ships go where the water is, from a house of yours. The end of a line can sail elsewhere, one ship a turn. A first house on a new island is ${ISLAND} points more. Gold brings any good you like. Clouds hide what nobody has seen: sail up to them and find out.`,
    'Cities and raiders add-on: forests, pastures and mountains also bring your cities paper, cloth and coin, which pay for the works of your cities. Each step makes it likelier that the third die brings you a progress card, the third step has a gift, and the fourth a great house for two points.',
    `The black side of the third die brings the raiders a step nearer. After ${RAID_AT} they land: as strong as there are cities. If the waking guards are as strong, whoever gave most gets a point; if not, whoever gave least loses a city. Guards cost wool and ore, and a grain to wake. They can also march, drive weaker guards off and chase the robber.`,
    'Harbour life add-on: houses by the shoals and the lake catch fish, which buy all sorts of things. The most houses at harbours, from three on, make you harbourmaster: two points. The robber leaves those alone who have only two points.',
  ],
  sound(was, now) {
    const { v } = now;
    const before = was.v;
    if (v.turn !== before.turn || v.phase !== before.phase || v.todo.length !== before.todo.length) Object.assign(now.ui, { mode: null, from: null, trade: null, card: null, hex: null, fish: false });
    else if (v.count !== before.count) Object.assign(now.ui, { from: null, card: null, ...(now.ui.mode === 'deed' || !spots(now).length ? { mode: null } : {}) });
    // What can no longer be paid for is not aimed at either.
    const price = now.ui.mode ? (COST as Record<string, readonly number[]>)[now.ui.mode === 'city' && v.cheap.city ? 'none' : now.ui.mode] : undefined;
    if (price && now.seat !== null && v.phase === 'main' && !v.todo.length && !afford(v.hands[now.seat] ?? none(), price)) now.ui.mode = null;
    if (v.phase === 'over') return register();
    if (v.rolls !== before.rolls) {
      for (let i = 0; i < 4; i++) setTimeout(() => clack(), 120 + i * 130);
      if (v.raids !== before.raids) setTimeout(() => explosion(), 800);
      else if (now.seat !== null && sum(v.gained[now.seat]!) > 0) setTimeout(() => rise(sum(v.gained[now.seat!]!)), 950);
      return;
    }
    if (v.robber !== before.robber || v.pirate !== before.pirate) zing();
    else if (v.land.join() !== before.land.join()) uncover(5);
    else if (v.towns.filter(Boolean).length !== before.towns.filter(Boolean).length || v.towns.some((t, i) => t?.size !== before.towns[i]?.size)) {
      strike(0.3);
      setTimeout(() => rise(3), 160);
    } else if (v.ways.filter(Boolean).length !== before.ways.filter(Boolean).length) strike(0.16);
    else if (v.offer && !before.offer) now.mine ? bell() : flip();
    else if (v.bought.join() !== before.bought.join() || v.many.join() !== before.many.join()) flip();
    else if (v.count !== before.count) strike(0.2);
    else plop();
  },
  keys: ['Space', 'Enter'],
  key(s, code) {
    if (s.mine && s.v.phase === 'roll' && !s.v.todo.length && (code === 'Space' || code === 'Enter')) s.play({ do: 'roll' });
  },
};
