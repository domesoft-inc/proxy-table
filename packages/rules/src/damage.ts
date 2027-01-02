// Dealing damage (CR 120): one function for combat damage and for damage from effects, so that
// deathtouch, lifelink, infect, wither, toxic, protection, prevention, planeswalker loyalty and
// commander damage are the same wherever damage comes from.
import { enchantedPlayer } from './enchantPlayer.js';
import { conditionHolds, counted, isProtected, protectedByStatic } from './playerRules.js';
import { putCounters, putPlayerCounters } from './replaceTasks.js';
import { allChars } from './characteristics.js';
import { makePrompt } from './agenda.js';
import { emblemChars } from './emblems.js';
import { emit, eventsSince } from './events.js';
import type { Answer, Prompt } from './prompts.js';
import type { ShieldPlan } from './shields.js';
import type { Binding } from './state.js';
import type { EffectIR } from './ir.js';
import { effectText } from './text/explain.js';
import type { AtOnce } from './atOnce.js';
import { runAtOnce } from './atOnce.js';
import { ALL_OF_IT, amountShields, covers, fromChosen, plan, shieldLasts } from './shields.js';
import type { DamagePlan, OrderAsk } from './replace.js';
import { anyOrder, changeHit, changesBefore, damagePlan, describeEffect, excused, orderPrompt, redirectAim, redirectEffects, redirectsFrom, sourceFits, useShieldCounter } from './replace.js';
import { gainLife } from './replaceTasks.js';
import { hasDeathtouch, hasLifelink } from './keywords.js';
import { matchBody } from './layers.js';
import { libraryFacts, type CardLibrary } from './library.js';
import { lifeLostTo, countersForbidden, damageUnpreventable, damagedAsWither, damagedAsInfect, lifeLocked, rulesInForce } from './playerRules.js';
import { lethalSize, protectedFrom, ruleBoard } from './rules.js';
import { seatWord } from './turnOrder.js';
import type { DamageRedirect, Derived, GameObject, GameState, ObjId, PreventionShield, Seat, Target } from './state.js';
import { tokensAtOnce } from './zones.js';
import { commanderKeys } from './merged.js';
import { chosenFor } from './chosen.js';
import { MAX_BATTLEFIELD, apnapOrder, countersOn, findObject, hasType, howMany, isPlaying, turnLog } from './state.js';
import type { Share } from './swarm.js';
import { addShares, evenly, forEach, sumOf } from './swarm.js';

/** n damage from src (as it is, or last was) to a permanent or a player. */
export interface Hit { src: Derived; to: Target; n: number;
  /** src stands for so many (swarm.ts), which deal n between them: what is done to the damage of one source is done for each. */
  sources?: number;
  /** Each of a swarm deals n to itself: n is what one of them deals. */
  itself?: true;
  /** Where they divide their damage among several hits: which of them deal this one (the first at place at), and how much each. */
  at?: number; shares?: Share[];
  /** The effects that changed it already, by their keys (replace.ts). */
  changed?: string[];
  /** CR 615.12: this damage can't be prevented (prevention effects and protection do nothing to it). */
  unpreventable?: true;
  /** This is prevented damage being dealt back: it is not dealt back again, or two such shields would never end. */
  reflected?: true }

/** Less so much, off what the first of them deal. */
function offTheFirst(shares: readonly Share[], less: number): Share[] {
  let left = less;
  return shares.flatMap(([x, k]): Share[] => {
    if (left <= 0 || x <= 0) return [[x, k]];
    const gone = Math.min(k, Math.floor(left / x));
    left -= gone * x;
    const part = gone < k ? left : 0;
    left -= part;
    return ([[0, gone], [x - part, part > 0 ? 1 : 0], [x, k - gone - (part > 0 ? 1 : 0)]] as Share[]).filter(([, n]) => n > 0);
  });
}

/** The same, off what the last of them deal. */
const offTheLast = (shares: readonly Share[], less: number): Share[] => offTheFirst([...shares].reverse(), less).reverse();

/**
 * What each of the alike sources of a hit still deals of it. less: what was prevented of one that deals x; byShields: what shields that are used up stopped, which is what the first of them deal (CR 615.7); n: what is left.
 */
function sharesOf(hit: Hit, less: (x: number) => number, byShields: number, n: number): Share[] {
  const all = hit.sources ?? 1;
  if (all === 1) return [[n, 1]];
  const out = offTheFirst((hit.shares ?? evenly(hit.n, all)).map(([x, k]): Share => [Math.max(0, x - less(x)), k]), byShields);
  // Where a shield and another effect could have stopped the same.
  const over = n - sumOf(out);
  return over < 0 ? offTheFirst(out, -over) : over > 0 ? addShares(out, 0, [[Math.floor(over / all), all - (over % all)], [Math.floor(over / all) + 1, over % all]]) : out;
}

/** How much of x damage of one source is stopped, where not all of it is. "All but 1" first, then what else prevents some of it: the most its player can have prevented (CR 616.1). */
const stopsOf = (p: { stop: number; but?: number }, x: number): number => Math.min(x, p.stop + (p.but === undefined ? 0 : Math.max(0, x - p.but)));

/** The part of a hit that is n of its damage, and what is left of it: of several alike sources the first deal the one, the others the other. */
function partsOf(hit: Hit, n: number): [Hit, Hit] {
  const sources = hit.sources ?? 1;
  if (sources === 1) return [{ ...hit, n }, { ...hit, n: hit.n - n }];
  const all = hit.shares ?? evenly(hit.n, sources);
  const rest = offTheFirst(all, n);
  return [{ ...hit, n, shares: offTheLast(all, hit.n - n) }, { ...hit, n: hit.n - n, shares: rest }];
}

/** The n of each "toxic n" a source has, added up (CR 702.164b). */
function toxicOf(d: Derived): number {
  let n = 0;
  for (const a of d.abilities) if (a.ir.kind === 'keyword' && a.ir.kw === 'toxic') n += a.ir.n ?? 1;
  return n;
}

/**
 * How much of a hit is prevented by static abilities on the battlefield (CR 615) and by
 * protection (CR 702.16e). Prevention "shields" that are used up are not modelled: a static
 * "prevent N" applies to every hit.
 */
function prevented(state: GameState, lib: CardLibrary, board: readonly Derived[], hit: Hit, target: Derived | null, combat: boolean): number {
  const p = prevention(state, lib, board, hit, target, combat);
  // "All but 1" first, then what else prevents some of it: the most its player can have prevented (CR 616.1).
  return p.all ? hit.n : (hit.sources ?? 1) > 1 ? sumOf((hit.shares ?? evenly(hit.n, hit.sources as number)).map(([x, k]): Share => [stopsOf(p, x), k])) : stopsOf(p, hit.n);
}

/** The static abilities that prevent damage of this hit (CR 604.2, 615.1), and whose they are. */
interface Prevents { src: ObjId; you: Seat; n: number | 'all'; but?: number; countersOnIt?: string; thatMany?: true; takes?: { kind: string; n: 'one' | 'thatMany'; rads?: true }; gain?: true; then?: EffectIR; ofPrevented?: true; each?: true; name: string }
function staticPreventions(state: GameState, lib: CardLibrary, board: readonly Derived[], hit: Hit, target: Derived | null, combat: boolean): Prevents[] {
  const out: Prevents[] = [];
  for (const src of [...board, ...emblemChars(state, lib)]) {
    for (const entry of src.abilities) {
      const ir = entry.ir;
      if (ir.kind !== 'replacement' || ir.rep.event !== 'damage' || ir.rep.apply.k !== 'prevent' || ir.conf !== 'understood') continue;
      const m = ir.rep.match;
      if (m.combat !== undefined && m.combat !== combat) continue;
      if (m.source !== undefined && (m.source === 'self' ? hit.src.id !== src.id : !sourceFits(state, m.source, hit.src, src.controller, src.id, { lib }))) continue;
      if (m.recipient !== undefined && (m.recipient === 'player') !== ('player' in hit.to)) continue;
      if (m.theirSide && !('player' in hit.to ? hit.to.player !== src.controller : target !== null && target.controller !== src.controller)) continue;
      if (m.sideOf !== undefined && ('player' in hit.to ? hit.to.player : target?.controller) !== m.sideOf) continue;
      if (m.chosenSide) {
        const seat = chosenFor(state, src.id, src).player;
        if (seat === undefined || ('player' in hit.to ? hit.to.player : target?.controller) !== seat) continue;
      }
      // (Of several alike sources: what each of them deals.)
      const one = hit.n / (hit.sources ?? 1);
      if (one < (m.least ?? 0) || one > (m.most ?? one)) continue;
      const on = src.attachedTo !== null && 'obj' in src.attachedTo ? src.attachedTo.obj : null;
      if (m.toAttached && (target === null || on !== target.id)) continue;
      if (m.byAttached && on !== hit.src.id) continue;
      if (m.orYou && 'player' in hit.to) { if (hit.to.player !== src.controller) continue; }
      else if (m.what !== undefined) {
        if (!target) continue;
        if (m.what === 'self' ? target.id !== src.id : !matchBody(state, m.what, target, src.controller, src.id)) continue;
      }
      if (m.player !== undefined) {
        if (!('player' in hit.to)) continue;
        const seat = hit.to.player;
        if (m.player === 'you' ? seat !== src.controller : m.player === 'eachOpponent' ? seat === src.controller : m.player === 'enchantedPlayer' ? enchantedPlayer(state, src.id) !== seat : m.player !== 'eachPlayer') continue;
      }
      if (m.what === undefined && m.player === undefined && m.source === undefined && !m.theirSide && !m.toAttached && !m.byAttached) continue;
      if (excused(state, lib, ir.rep, src.controller, src.id)) continue;
      const { n, countersOnIt, half, takes, gain, then, ofPrevented, eachPrevented } = ir.rep.apply;
      const but = half ? Math.floor(one / 2) : ir.rep.apply.but;
      // "Prevent X of that damage, where X is ...": counted as it would be dealt.
      const some = n === 'all' ? n : counted(state, lib, n, src.controller, src.id, 0);
      if (some !== null) out.push({ src: src.id, you: src.controller, name: src.name, n: some === 'all' || m.what === 'self' || m.source === 'self' || countersOnIt !== undefined ? some : some * howMany(src), ...(then ? { then } : {}), ...(ofPrevented ? { ofPrevented } : {}), ...(m.source !== undefined ? { each: true as const } : {}), ...(but !== undefined ? { but } : {}), ...(takes ? { takes } : {}), ...(gain ? { gain } : {}), ...(countersOnIt !== undefined ? { countersOnIt } : {}),
        // "... and put that many counters on it", said of ~ or of what it is attached to; the others say "for each 1 damage prevented this way".
        ...(countersOnIt !== undefined && !eachPrevented && (m.toAttached || m.what === 'self') ? { thatMany: true as const } : {}) });
    }
  }
  return out;
}

/** The same, as what prevents: all of the damage whatever its amount, or up to stop of it. */
function prevention(state: GameState, lib: CardLibrary, board: readonly Derived[], hit: Hit, target: Derived | null, combat: boolean): { all: boolean; stop: number; but?: number; counter?: true } {
  const ALL = { all: true, stop: 0 };
  if (target && protectedFrom(state, target, hit.src)) return ALL;
  if ('player' in hit.to && (isProtected(state, hit.to.player, hit.src) || protectedByStatic(board, hit.to.player, hit.src, conditionHolds(state, lib)))) return ALL;
  let stop = 0;
  let but: number | undefined;
  for (const p of staticPreventions(state, lib, board, hit, target, combat)) {
    if (p.n === 'all' && p.but !== undefined) { but = Math.min(but ?? p.but, p.but); continue; }
    if (p.n === 'all') return ALL;
    stop += p.n;
  }
  // Effects that prevent all damage this turn (CR 615.1); a shield of another turn is over.
  if ((state.shields ?? []).some((s) => shieldCovers(state, board, s, hit, target, combat))) return ALL;
  // CR 122.1c: a shield counter, for what nothing else prevents all of.
  if (target && (findObject(state, target.id)?.counters.shield ?? 0) > 0) return { all: true, stop: 0, counter: true };
  return { all: false, stop, ...(but !== undefined ? { but } : {}) };
}

/** Whether a shield that prevents all damage this turn (CR 615.1) prevents this hit. */
function shieldCovers(state: GameState, board: readonly Derived[], s: PreventionShield, hit: Hit, target: Derived | null, combat: boolean): boolean {
    if (!shieldLasts(state, s) || (s.combat && !combat)) return false;
    if (s.left !== undefined) return false;   // a shield that is used up: shields.ts
    if (!fromChosen(state, s, hit.src)) return false;
    if (s.sources?.only !== undefined && s.sources.only !== hit.src.id) return false;
    if (s.sources && !matchBody(state, s.sources.filter, hit.src, s.sources.you, null, { all: board })) return false;
    if (s.seats) {
      if (s.avenge && target && hasType(target, 'planeswalker') && s.seats.includes(target.controller)) return true;
      if ('player' in hit.to && s.seats.includes(hit.to.player)) return true;
      // "to you and permanents you control": whoever controls it as the damage would be dealt (CR 615.1; shields.ts covers).
      return s.withPermanents !== undefined && target !== null && (s.withPermanents === true || hasType(target, s.withPermanents === 'creatures' ? 'creature' : 'planeswalker')) && s.seats.includes(target.controller);
    }
    const of = (d: Derived): boolean => s.objs === null || s.objs.includes(d.id) || (s.match !== undefined && s.you !== undefined && !s.except?.includes(d.id)
      && (s.matchSeat === undefined || s.matchSeat === d.controller) && matchBody(state, s.match, d, s.you, null, { all: board }));
    return s.objs === null || (s.side !== 'by' && target !== null && of(target)) || (s.side !== 'to' && of(hit.src));
}

/** The shield that deals back what it prevents of this hit, if one does (CR 615.5). */
function avenger(state: GameState, board: readonly Derived[], hit: Hit, target: Derived | null, combat: boolean): Derived | null {
  for (const s of state.shields ?? []) {
    if (!s.avenge || !s.seats || !shieldLasts(state, s) || (s.combat && !combat)) continue;
    if (s.sources?.only !== undefined && s.sources.only !== hit.src.id) continue;
    if (s.sources && !matchBody(state, s.sources.filter, hit.src, s.sources.you, null, { all: board })) continue;
    const on = 'player' in hit.to ? s.seats.includes(hit.to.player) : target !== null && hasType(target, 'planeswalker') && s.seats.includes(target.controller);
    if (on) return s.avenge;
  }
  return null;
}

/** "When damage is prevented this way", of a shield over a player that stops everything (CR 615.13). */
function tellShields(state: GameState, lib: CardLibrary, seat: Seat, n: number, combat: boolean): void {
  for (const s of state.shields ?? []) {
    if (s.left !== undefined || !s.id || !shieldLasts(state, s) || (s.combat && !combat) || !s.seats?.includes(seat)) continue;
    emit(state, 'public', { k: 'prevented', shield: s.id, to: { player: seat }, n });
    return;   // prevented once, so by one effect
  }
  if (libraryFacts(lib).heedsPrevented) emit(state, 'public', { k: 'prevented', shield: '', to: { player: seat }, n });
}

/**
 * The counters static preventions put on what they protect, each for the damage it prevented itself
 * (CR 615.5), and whose ability it is. stopped: how much of the hit was prevented by anything but the
 * shields that are used up; each effect takes its share of what the ones before it left, so no damage
 * counts twice. Where another effect could have prevented the same damage, its controller would choose
 * between them (CR 616.1): the ones with counters are taken, in the order of the battlefield.
 */
function preventionCounters(state: GameState, lib: CardLibrary, board: readonly Derived[], hit: Hit, target: Derived, combat: boolean, stopped: number): { kind: string; n: number; src: ObjId }[] {
  const out: { kind: string; n: number; src: ObjId }[] = [];
  let left = stopped;
  if (left <= 0) return out;
  for (const p of staticPreventions(state, lib, board, hit, target, combat)) {
    if (p.countersOnIt === undefined && !p.takes) continue;
    const n = p.n === 'all' ? left : Math.min(p.n * (hit.sources ?? 1), left);
    if (n <= 0) continue;
    if (p.countersOnIt !== undefined) out.push({ kind: p.countersOnIt, n, src: p.src });
    left -= n;
  }
  return out;
}

function shieldPlan(state: GameState, lib: CardLibrary, board: readonly Derived[], byId: ReadonlyMap<ObjId, Derived>, hits: readonly Hit[], combat: boolean, picks: readonly number[]): ShieldPlan | null {
  return plan(state, byId, hits, combat, picks, (i) => {
    const hit = hits[i] as Hit;
    return prevented(state, lib, board, hit, 'obj' in hit.to ? byId.get(hit.to.obj) ?? null : null, combat);
  });
}

/** The effects for the next damage only that still have some left this turn (CR 614.9). */
const nextRedirects = (state: GameState): (DamageRedirect & { next: NonNullable<DamageRedirect['next']> })[] =>
  (state.redirects ?? []).filter((r): r is DamageRedirect & { next: NonNullable<DamageRedirect['next']> } => r.next !== undefined && r.turn === state.turn.number && r.next.left > 0);

/** One effect that would have damage dealt elsewhere (CR 614.9), as it applies to a hit now. */
interface Elsewhere { key: string; to: Target; words: string; next?: DamageRedirect['next'];
  /** Two effects alike in this give the same result whichever comes first: nobody is asked. */
  like: string }

/**
 * What the effects that have damage dealt elsewhere make of these hits (CR 614.9): those for the next
 * damage each take as much of what they are about as they have left, the others all of it, each once
 * for any one part of it (CR 614.5) and asked again of where the damage goes now (CR 616.1f). Where two
 * or more apply, the player the damage would be dealt to, or the controller of the permanent, says which
 * is first (CR 616.1; picks, asked for as in replace.damagePlan). A hit may come apart: from says which
 * of the hits given each one is of. Damage that would all be prevented where it was stays there, as its
 * player would have it. An effect that changes how much it is ("double that damage") is among those to order where
 * it makes a difference: before one for the next 2 damage, or where the damage would go it would not apply, or before such a one.
 */
function movedElsewhere(state: GameState, lib: CardLibrary, board: readonly Derived[], byId: ReadonlyMap<ObjId, Derived>, given: readonly Hit[], combat: boolean, picks: readonly number[]): { hits: Hit[]; from: number[]; used: Map<string, number>; picked: number; ask: OrderAsk | null } {
  const next = nextRedirects(state);
  const auras = redirectEffects(state, lib, board);
  const out = { hits: [] as Hit[], from: [] as number[], used: new Map<string, number>(), picked: 0, ask: null as OrderAsk | null };
  if (next.length === 0 && (state.redirects ?? []).length === 0 && auras.length === 0) return { ...out, hits: [...given], from: given.map((_h, i) => i) };
  const changing = changesBefore(state, lib, board);
  const nameOf = (to: Target): string => ('player' in to ? seatWord(to.player) : byId.get(to.obj)?.name ?? 'something else');
  const applying = (hit: Hit, target: Derived | null, seen: readonly string[]): Elsewhere[] => {
    const list: Elsewhere[] = [];
    for (const x of next) {
      const left = x.next.left - (out.used.get(x.next.id) ?? 0);
      if (seen.includes(x.next.id) || left <= 0) continue;
      const to = byId.get(x.to);
      if (x.toSeat !== undefined ? !isPlaying(state, x.toSeat) || ('player' in hit.to && hit.to.player === x.toSeat)
        : !to || target?.id === x.to || !(hasType(to, 'creature') || hasType(to, 'planeswalker') || hasType(to, 'battle'))) continue;
      if (!covers(state, x.next, { ...hit, unpreventable: undefined }, target, combat)) continue;
      const dest: Target = x.toSeat !== undefined ? { player: x.toSeat } : { obj: x.to };
      const { id: _id, left: _left, ...rest } = x.next;
      list.push({ key: x.next.id, to: dest, next: x.next, like: JSON.stringify([dest, rest]), words: (x.next.nextTime || left > ALL_OF_IT / 2 ? 'all of it' : 'the next ' + left + ' damage') + ' is dealt to ' + nameOf(dest) + ' instead' });
    }
    (state.redirects ?? []).forEach((r, i) => {
      const key = 'all' + i;
      if (!seen.includes(key) && redirectedBy(state, byId, hit, r)) list.push({ key, to: { obj: r.to }, like: JSON.stringify([r.to, r.seat]), words: 'all damage to ' + seatWord(r.seat) + ' and their creatures is dealt to ' + nameOf({ obj: r.to }) + ' instead' });
    });
    for (const c of auras) {
      const to = seen.includes(c.key) || !redirectsFrom(state, c, hit, combat) ? null : redirectAim(state, byId, c, hit.to);
      if (to !== null) list.push({ key: c.key, to, like: c.key, words: c.name + ': it is dealt to ' + nameOf(to) + ' instead' });
    }
    return list;
  };
  interface Part { hit: Hit; i: number; seen: string[] }
  const queue = given.map((hit, i): Part => ({ hit, i, seen: [] }));
  const targetOf = (hit: Hit): Derived | null => ('obj' in hit.to ? byId.get(hit.to.obj) ?? null : null);
  const affected = (hit: Hit): Seat | undefined => ('player' in hit.to ? hit.to.player : targetOf(hit)?.controller);
  const optionsOf = ({ hit, seen }: Part): Elsewhere[] => {
    const target = targetOf(hit);
    return hit.n <= 0 || (!hit.unpreventable && prevention(state, lib, board, hit, target, combat).all) ? [] : applying(hit, target, seen);
  };
  const about = (hit: Hit): string => ' (' + hit.n + ' damage from ' + hit.src.name + ' to ' + ('player' in hit.to ? 'you' : nameOf(hit.to)) + ')';
  for (let part = queue.shift(); part !== undefined; part = queue.shift()) {
    const options = optionsOf(part);
    let r = options[0];
    if (!r) { out.hits.push(part.hit); out.from.push(part.i); continue; }
    const seat = affected(part.hit);
    const could = seat === undefined ? [] : changing(part.hit, targetOf(part.hit), combat);
    let changes = could.filter((c) => options.some((o) => (o.next && !o.next.nextTime && o.next.left <= ALL_OF_IT / 2)
      || !changing({ ...(part as Part).hit, to: o.to }, 'obj' in o.to ? byId.get(o.to.obj) ?? null : null, combat).some((x) => x.key === c.key)));
    // Double it, 1 more, then the redirect: what still applies there changes what an order before it comes to.
    for (let n = 0; n !== changes.length;) { n = changes.length; const kept = changes; changes = could.filter((c) => kept.some((k) => k === c || !anyOrder([k, c]))); }
    // (CR 616.1a: a self-replacement effect is no choice, and comes first.)
    let change = changes.find((c) => c.self);
    if (!change && seat !== undefined && (changes.length > 0 || options.some((o) => o.like !== options[0]?.like))) {
      const pick = picks[out.picked];
      if (pick === undefined || !Number.isInteger(pick) || pick < 0) {
        const what = about(part.hit);
        out.ask ??= { seat, options: [...options.map((o) => o.words), ...changes.map(describeEffect)].map((words) => words + what) };
      } else {
        const k = Math.min(pick, options.length + changes.length - 1);
        r = options[k] ?? r;
        change = changes[k - options.length];
      }
      out.picked += 1;
    }
    if (change) { queue.unshift({ ...part, hit: changeHit(part.hit, change) }); continue; }
    const spent = r.next ? out.used.get(r.next.id) ?? 0 : 0;
    // Damage from several sources at once, more than the effect has left: the same player says which of it goes elsewhere (CR 615.7, of shields).
    if (r.next && !r.next.nextTime && seat !== undefined) {
      const { key } = r;
      const rivals = queue.filter((p) => affected(p.hit) === seat && optionsOf(p).some((o) => o.key === key));
      const at = [part, ...rivals];
      if (rivals.length > 0 && at.reduce((n, p) => n + p.hit.n, 0) > r.next.left - spent) {
        const pick = picks[out.picked];
        out.picked += 1;
        const { words } = r;
        if (pick === undefined || !Number.isInteger(pick) || pick < 0) out.ask ??= { seat, title: 'choosing which damage is dealt elsewhere', options: at.map((p) => words + about(p.hit)) };
        else if (pick > 0) {
          const other = at[Math.min(pick, at.length - 1)] as Part;
          queue.splice(queue.indexOf(other), 1);
          queue.unshift(part);
          part = other;
        }
      }
    }
    const { hit, i, seen } = part;
    const n = !r.next || r.next.nextTime ? hit.n : Math.min(hit.n, r.next.left - spent);
    if (r.next) out.used.set(r.next.id, spent + n);
    const now = [...seen, r.key];
    const [moved, stays] = partsOf(hit, n);
    if (n < hit.n) queue.unshift({ hit: stays, i, seen: now });
    queue.unshift({ hit: { ...moved, to: r.to }, i, seen: now });
  }
  return out;
}

/** Whether "all damage that would be dealt to you and creatures you control" has this hit dealt to its creature: nothing changes when that is no longer a creature on the battlefield. */
function redirectedBy(state: GameState, byId: ReadonlyMap<ObjId, Derived>, hit: Hit, r: DamageRedirect): boolean {
  const target = 'obj' in hit.to ? byId.get(hit.to.obj) ?? null : null;
  const to = byId.get(r.to);
  if (r.next !== undefined || r.turn !== state.turn.number || !to || !hasType(to, 'creature') || target?.id === r.to) return false;
  return 'player' in hit.to ? hit.to.player === r.seat : target !== null && hasType(target, 'creature') && target.controller === r.seat;
}

/**
 * What the effects that change damage make of the hits ("that much damage plus 1", "double that
 * damage"; CR 614.1a), with what the affected players decided about their order (CR 616.1): the
 * hits with their new amounts, and the plan, whose 'after' is applied to what prevention leaves.
 */
function replaced(state: GameState, lib: CardLibrary, board: readonly Derived[], byId: ReadonlyMap<ObjId, Derived>, given: readonly Hit[], combat: boolean, picks: readonly number[]): { hits: Hit[]; plan: DamagePlan; from: number[]; used: Map<string, number> } {
  // CR 615.12: "damage can't be prevented".
  const sure = damageUnpreventable(state, lib, combat);
  const { hits, from, used, picked, ask } = movedElsewhere(state, lib, board, byId, given.map((h): Hit => (sure(h.src) ? { ...h, unpreventable: true } : h)), combat, picks);
  const p = damagePlan(state, lib, board, byId, hits, combat, picks.slice(picked), (i) => {
    const hit = hits[i] as Hit;
    const target = 'obj' in hit.to ? byId.get(hit.to.obj) ?? null : null;
    if (hit.unpreventable) return false;
    const some = prevention(state, lib, board, hit, target, combat);
    // Prevention of all of it gives nothing whatever the order: no choice to make.
    return !some.all && (some.stop > 0 || (some.but !== undefined && hit.n > some.but) || amountShields(state).some((s) => covers(state, s, hit, target, combat)));
  });
  return { hits: hits.map((h, i): Hit => (p.n[i] === h.n && !p.shares[i] ? h : { ...h, n: p.n[i] as number, ...(p.shares[i] ? { shares: p.shares[i] } : {}) })), plan: { ...p, used: p.used + picked, ask: ask ?? p.ask }, from, used };
}

/**
 * The decision the affected player still has to make about shields before these hits are dealt
 * (CR 615.7, 616.1), as a prompt; null when the picks settle everything. The caller asks, adds the
 * answer to picks, asks again, and passes the picks to dealDamage.
 */
export function shieldQuestion(state: GameState, lib: CardLibrary, hits: readonly Hit[], combat: boolean, picks: readonly number[]): Prompt | null {
  const board = allChars(state, lib, 'battlefield');
  const byId = new Map(board.map((d) => [d.id, d]));
  // First the order of the effects that change the damage (CR 616.1), then the shields.
  const r = replaced(state, lib, board, byId, hits, combat, picks);
  if (r.plan.ask) return orderPrompt(state, r.plan.ask);
  if (amountShields(state).length === 0) return null;
  const ask = shieldPlan(state, lib, board, byId, r.hits, combat, picks.slice(r.plan.used))?.ask ?? null;
  if (!ask) return null;
  return makePrompt(state, {
    seat: ask.seat, title: 'choosing which damage to prevent',
    body: { k: 'modes', min: 1, max: 1, texts: ask.texts }, default: { k: 'modes', modes: [0] },
  });
}

/** The pick a shield prompt's answer, or the answer about the order of replacement effects, stands for. */
export function shieldPick(answer: Answer | undefined): number {
  if (answer && answer.k === 'replacement') return answer.choice;
  return answer && answer.k === 'modes' && typeof answer.modes[0] === 'number' ? answer.modes[0] : 0;
}

/** Whether what follows a shield's prevention follows for damage of this source ("if damage from a red source is prevented this way"). */
const followsFrom = (state: GameState, board: readonly Derived[], s: PreventionShield, hit: Hit): boolean =>
  s.after?.from === undefined || matchBody(state, s.after.from, hit.src, s.after.you, null, { all: board });

/** Life to gain for prevented damage: each effect's own gain, by what it is the effect of (CR 615.5, 119.9). */
type Gains = Map<string, { seat: Seat; n: number }>;
const addGain = (gains: Gains, by: string, seat: Seat, n: number): void => { gains.set(by, { seat, n: (gains.get(by)?.n ?? 0) + n }); };

/** Uses the shields up and says what each prevented (CR 615.7; a 'prevented' event for "when damage is prevented this way", CR 615.13). */
function useShields(state: GameState, lib: CardLibrary, board: readonly Derived[], hits: readonly Hit[], p: ShieldPlan, life: Gains, back: Hit[]): void {
  for (const u of p.used) {
    const s = (state.shields ?? []).find((x) => x.id === u.shield);
    if (!s || s.left === undefined || u.n <= 0) continue;
    s.left = s.nextTime ? 0 : s.left - u.n;
    // What follows, at once (CR 615.5).
    const hit = hits[u.hit] as Hit;
    const after = followsFrom(state, board, s, hit) ? s.after : undefined;
    if (after && 'life' in after) addGain(life, 'shield/' + u.shield, after.you, u.n);
    else if (after && 'tokens' in after) tokensAtOnce(state, lib, after.you, after.tokens, u.n);
    else if (after && 'counters' in after) {
      if ('obj' in hit.to && findObject(state, hit.to.obj) && !countersForbidden(state, lib, hit.to, after.counters)) putCounters(state, lib, hit.to.obj, after.counters, u.n, after.you, 0, after.source ?? undefined);
    } else if (after) for (const to of after.strikes === 'sourceController' ? [{ player: hit.src.controller }] : after.strikes) back.push({ reflected: true, src: after.src, n: u.n, to });
    emit(state, 'public', { k: 'prevented', shield: u.shield, to: (hits[u.hit] as Hit).to, n: u.n });
  }
}

/**
 * CR 120.10: notes in the turn's log a permanent that is dealt excess damage: more than lethal
 * damage for a creature (what is already marked on it counts, and 1 is lethal from a source with
 * deathtouch, CR 120.4a, 702.2c), more than its loyalty for a planeswalker, more than its defense
 * for a battle. Called before the hit
 * is applied; before: what the hits dealt at the same time have dealt it already, and whether one
 * of their sources had deathtouch.
 */
function noteExcess(state: GameState, lib: CardLibrary, obj: GameObject, target: Derived, src: Derived, n: number, before: Map<ObjId, number>): void {
  // The sources that deal damage to it at once are taken together (CR 120.10): what they have dealt
  // so far with this hit, against what was enough before any of it.
  const total = (before.get(obj.id) ?? 0) + n;
  before.set(obj.id, total);
  const marked = before.get(obj.id + '/marked') ?? obj.damage;
  before.set(obj.id + '/marked', marked);
  // CR 702.2c: once a source with deathtouch has dealt it some, 1 was lethal.
  if (hasDeathtouch(src.keywords)) before.set(obj.id + '/deathtouch', 1);
  const lethal = hasType(target, 'creature') ? Math.max(0, lethalSize(state, ruleBoard(state, lib), target) - marked) : null;
  const forCreature = lethal === null ? null : before.has(obj.id + '/deathtouch') ? Math.min(lethal, 1) : lethal;
  const forWalker = hasType(target, 'planeswalker') ? before.get(obj.id + '/loyalty') ?? countersOn(obj, 'loyalty') : null;
  if (hasType(target, 'planeswalker') && !before.has(obj.id + '/loyalty')) before.set(obj.id + '/loyalty', countersOn(obj, 'loyalty'));
  // A battle: its defense as it was before any of the damage dealt at this time took counters off (CR 120.3h, 120.10).
  const forBattle = hasType(target, 'battle') ? before.get(obj.id + '/defense') ?? countersOn(obj, 'defense') : null;
  if (forBattle !== null) before.set(obj.id + '/defense', forBattle);
  const over = (forCreature !== null && total > forCreature) || (forWalker !== null && total > forWalker) || (forBattle !== null && total > forBattle);
  if (!over) return;
  before.set(obj.id + '/over', Math.max(...[forCreature, forWalker, forBattle].map((x) => (x === null ? 0 : total - x))));
  const list = (turnLog(state).excess ??= []);
  // One entry for a permanent and who controlled it. Dealt excess damage again as something more (a
  // creature that has become an artifact too), it is remembered as each of the types it was then.
  const noted = list.find((x) => x.obj === obj.id && x.controller === target.controller);
  if (!noted) list.push({ obj: obj.id, controller: target.controller, types: [...target.types] });
  else for (const t of target.types) if (!noted.types.includes(t)) noted.types.push(t);
}

/**
 * Deals every hit at once (CR 120.3, 510.2): life, poison, marked damage, -1/-1 counters,
 * loyalty; then lifelink for each source (CR 702.15b). Emits 'damage', 'life' and 'counters'
 * events. combat: this is combat damage (commander damage, CR 903.10a; toxic, CR 702.164c).
 * Returns what each hit really dealt, parallel to hits.
 */
export function dealDamage(state: GameState, lib: CardLibrary, asked: readonly Hit[], combat: boolean, picks: readonly number[] = []): number[] {
  const board = allChars(state, lib, 'battlefield');
  const byId = new Map(board.map((d) => [d.id, d]));
  // The effects that change the amounts, in the order the affected players chose (CR 614.1a, 616.1).
  const { hits, plan: changes, from, used } = replaced(state, lib, board, byId, asked, combat, picks);
  // Shields that are used up, with what the affected players decided about them (CR 615.7, 616.1).
  const shielded = shieldPlan(state, lib, board, byId, hits, combat, picks.slice(changes.used));
  for (const r of nextRedirects(state)) { const n = used.get(r.next.id); if (n !== undefined) r.next.left = r.next.nextTime ? 0 : r.next.left - n; }
  const dealt: number[] = [];
  /** What the hits before in this list dealt to each permanent, for excess damage (CR 120.10). */
  const sofar = new Map<ObjId, number>();
  const bySource = new Map<ObjId, { src: Derived; shares: Share[] }>();
  // CR 101.2, 119.7, 119.8: the rules about players and counters in force as the damage is dealt.
  const force = rulesInForce(state, lib);
  /** What a shield counter protected in this damage (CR 122.1c). */
  const guarded = new Set<ObjId>();
  /** The first event of the damage each source deals now ('damage'.with, events.ts). */
  const firstOf = new Map<ObjId, number>();
  const together = (src: ObjId): { with?: number } => {
    const first = firstOf.get(src);
    if (first !== undefined) return { with: first };
    firstOf.set(src, state.eventSeq);
    return {};
  };
  /** What prevention dealt back, once this damage is done. */
  const back: Hit[] = [];
  /**
   * What static preventions do once all the damage dealt at this time is prevented (CR 615.5): counters
   * taken off, life gained. Damage from several sources at once is prevented by one application of the
   * effect (it can be applied to several at a time, CR 615.13), so "remove a counter" is
   * done once. (Only an effect that prevents a stated amount applies to each source's damage apart, CR 615.10.)
   */
  const taken = new Map<string, { obj: ObjId; kind: string; n: number; rads?: { by: Seat; src: ObjId } }>();
  const gained: Gains = new Map();
  /** What effects do for the damage they prevented or took the place of, once the rest of it is dealt (CR 615.5, 614.6): one application for all the damage dealt at once, or for that of each source where the effect speaks of "a source". */
  const does = new Map<string, AtOnce>();
  const besides = (source: ObjId | null, by: Seat, name: string, then: EffectIR, hit: Hit, n: number, each: boolean): void => {
    const key = [source ?? '', JSON.stringify(then), JSON.stringify(hit.to), each ? hit.src.id : ''].join('/');
    const had = does.get(key);
    const amount = n + (had && 'n' in (had.bindings.amount as Binding) ? (had.bindings.amount as { n: number }).n : 0);
    const seat = 'player' in hit.to ? hit.to.player : byId.get(hit.to.obj)?.controller;
    does.set(key, { by, source, src: source === null ? null : byId.get(source) ?? null, steps: then.steps, text: name + ': ' + effectText(then),
      bindings: { amount: { n: amount }, ...(seat !== undefined ? { player: { player: seat } } : {}), ...('obj' in hit.to ? { it: { obj: hit.to.obj } } : {}), sourcePlayer: { player: hit.src.controller } } });
  };
  for (const t of changes.turned) { const hit = hits[t.hit] as Hit; if (t.by.rep.apply.k === 'change' && t.by.rep.apply.then) besides(t.by.source, t.by.controller, t.by.name, t.by.rep.apply.then, hit, t.n, t.by.rep.match.source !== undefined); }
  for (const hit of hits) {
    const target = 'obj' in hit.to ? byId.get(hit.to.obj) ?? null : null;
    let n = hit.n;
    if (n <= 0 || ('obj' in hit.to && !target) || ('player' in hit.to && !isPlaying(state, hit.to.player))) { dealt.push(0); continue; }   // CR 120.8
    if (target && !(hasType(target, 'creature') || hasType(target, 'planeswalker') || hasType(target, 'battle'))) { dealt.push(0); continue; }   // CR 120.1
    const whole = n;
    if (!hit.unpreventable) n -= shielded ? shielded.stop[dealt.length] ?? 0 : prevented(state, lib, board, hit, target, combat);
    // What a shield that is used up stopped is its own; the rest is one other effect's (CR 615.7).
    const byShields = (shielded?.used ?? []).reduce((sum, u) => (u.hit === dealt.length ? sum + u.n : sum), 0);
    // CR 122.1c, 615.12: the counter goes also where the damage can't be prevented; hits dealt at once take one between them.
    if (target && byShields < whole && (findObject(state, target.id)?.counters.shield ?? 0) > 0 && (hit.unpreventable || prevention(state, lib, board, hit, target, combat).counter)) guarded.add(target.id);
    let rest = whole - Math.max(0, n) - byShields;
    // Of several alike sources (Hit) those a shield stopped altogether deal nothing; anything else took the same from each.
    const less = rest <= 0 || (hit.sources ?? 1) === 1 ? null : prevention(state, lib, board, hit, target, combat);
    const shares = sharesOf(hit, (x) => (less === null ? 0 : less.all ? x : stopsOf(less, x)), byShields, Math.max(0, n));
    for (const rider of target && n < whole ? preventionCounters(state, lib, board, hit, target, combat, rest) : []) {
      rest -= rider.n;
      if (target && !countersForbidden(state, lib, { obj: target.id }, rider.kind, force)) putCounters(state, lib, target.id, rider.kind, rider.n, undefined, 0, rider.src);
    }
    // (Of damage that can't be prevented, "that many" is what is dealt, and nothing was "prevented this way", CR 615.12a.)
    const statics = n < whole || hit.unpreventable ? staticPreventions(state, lib, board, hit, target, combat) : [];
    const takeOff = (p: (typeof statics)[number], stopped: number): void => {
      if (!p.takes || !target || stopped <= 0) return;
      const key = p.src + p.takes.kind + p.takes.n;
      const t = taken.get(key) ?? { obj: target.id, kind: p.takes.kind, n: 0, ...(p.takes.rads ? { rads: { by: p.you, src: p.src } } : {}) };
      t.n = p.takes.n === 'one' ? 1 : t.n + stopped;
      taken.set(key, t);
    };
    for (const p of statics) {
      if (hit.unpreventable) takeOff(p, whole);
      // What was prevented is one effect's, the first that says something of it (CR 616.1); of damage that can't be, "that many" is what is dealt (CR 615.12a).
      const mine = p.n === 'all' ? rest : Math.min(p.n * (hit.sources ?? 1), rest);
      if (p.then && (hit.unpreventable ? !p.ofPrevented : mine > 0)) besides(p.src, p.you, p.name, p.then, hit, hit.unpreventable ? whole : mine, p.each === true);
      if (hit.unpreventable || mine <= 0 || !(p.then || p.gain)) continue;
      if (p.gain) addGain(gained, p.src, p.you, mine);
      takeOff(p, mine);
      rest -= mine;
    }
    // What a shield of this turn has follow the damage it prevented (CR 615.5); where another could have prevented it too, the affected player would take this one.
    const followed = rest > 0 && !hit.unpreventable ? (state.shields ?? []).findIndex((s) => s.after !== undefined && followsFrom(state, board, s, hit) && shieldCovers(state, board, s, hit, target, combat)) : -1;
    const follows = state.shields?.[followed]?.after;
    if (follows && 'life' in follows) addGain(gained, 'all/' + followed, follows.you, rest);
    else if (follows && 'tokens' in follows) tokensAtOnce(state, lib, follows.you, follows.tokens, rest);
    else if (follows && 'counters' in follows && target && !countersForbidden(state, lib, { obj: target.id }, follows.counters, force)) putCounters(state, lib, target.id, follows.counters, rest, follows.you, 0, follows.source ?? undefined);
    // What dealt it back, and "when damage is prevented this way", speak of the same rest: prevented once, so by one effect (CR 615.7).
    // A source that has left is what it was (CR 608.2h).
    const by = rest > 0 && !hit.reflected && !follows ? avenger(state, board, hit, target, combat) : null;
    if (by) back.push({ reflected: true, src: by, n: rest, to: hit.src.types.includes('creature') ? { obj: hit.src.id } : { player: hit.src.controller } });
    else if (rest > 0 && !follows && 'player' in hit.to) tellShields(state, lib, hit.to.player, rest, combat);
    else if (rest > 0 && 'player' in hit.to && libraryFacts(lib).heedsPrevented) emit(state, 'public', { k: 'prevented', shield: '', to: hit.to, n: rest });
    // What nothing that says more stopped was stopped by one that gives counters up for it, the first there is: no other loses any (CR 615.5, 616.1).
    if (!hit.unpreventable && !follows && !by) for (const p of statics) {
      if (!p.takes || p.then || p.gain) continue;
      const mine = p.n === 'all' ? rest : Math.min(p.n * (hit.sources ?? 1), rest);
      takeOff(p, mine);
      rest -= mine;
    }
    // Damage that can't be prevented: each such effect applies all the same, prevents nothing, and puts "that many"
    // counters (CR 615.12, 615.12a); what is said "for each 1 damage prevented this way" is nothing then.
    if (hit.unpreventable && target) {
      const riders = [
        ...staticPreventions(state, lib, board, hit, target, combat).flatMap((p) => (p.thatMany && p.countersOnIt !== undefined ? [{ kind: p.countersOnIt, by: undefined, src: p.src as ObjId | null }] : [])),
        ...(state.shields ?? []).flatMap((s) => (s.after && 'counters' in s.after && !s.after.eachPrevented && shieldCovers(state, board, s, hit, target, combat) ? [{ kind: s.after.counters, by: s.after.you as Seat | undefined, src: s.after.source }] : [])),
      ];
      for (const r of riders) if (!countersForbidden(state, lib, { obj: target.id }, r.kind, force)) putCounters(state, lib, target.id, r.kind, whole, r.by, 0, r.src ?? undefined);
    }
    if (n <= 0) { dealt.push(0); continue; }
    // The changes its affected player put after prevention apply to what is left (CR 616.1e).
    for (const c of changes.after[dealt.length] ?? []) {
      if (c.turned && n > 0 && c.turned.rep.apply.k === 'change' && c.turned.rep.apply.then) besides(c.turned.source, c.turned.controller, c.turned.name, c.turned.rep.apply.then, hit, n, c.turned.rep.match.source !== undefined);
      for (const s of shares) if (s[0] > 0 && s[0] >= (c.least ?? 0)) s[0] = Math.max(0, Math.floor(s[0] * c.times) + c.by);
      n = sumOf(shares);
    }
    if (n <= 0) { dealt.push(0); continue; }
    dealt.push(n);
    const src = hit.src;
    const tally = bySource.get(src.id) ?? { src, shares: [] };
    const each = howMany(src) > 1 ? { shares: addShares([], hit.at ?? 0, shares) } : {};
    // At once to several, each source gains once (CR 702.15e). Each of a swarm that is hit is dealt it (swarm.ts, CR 120.3f).
    tally.shares = addShares(tally.shares, hit.at ?? 0, shares.map(([x, k]): Share => (hit.itself ? [x, forEach(k, target)] : [forEach(x, target), k])));
    bySource.set(src.id, tally);
    const infect = src.keywords.includes('infect');
    if ('player' in hit.to) {
      const seat: Seat = hit.to.player;
      const p = state.players[seat];
      if (!p) continue;
      const srcObj = findObject(state, src.id);
      // Every commander among the cards of a merged permanent (CR 903.3c).
      const commanders = combat && srcObj ? commanderKeys(state, srcObj) : [];
      const card = commanders[0] ?? null;
      emit(state, 'public', { k: 'damage', src: src.id, to: { player: seat }, n, combat, commander: card, ...together(src.id), ...each });
      const noPoison = countersForbidden(state, lib, { player: seat }, 'poison', force);
      if (infect || damagedAsInfect(force, seat)) {
        // CR 702.90b, 120.3b: poison counters instead of life loss.
        if (!noPoison) putPlayerCounters(state, lib, seat, 'poison', n, src.controller, src.id);
      } else if (!lifeLocked(state, lib, seat, 'lose', combat ? 'combatDamage' : 'damage', force)) {
        const lost = lifeLostTo(force, seat, p.life, n);
        p.life -= lost;   // CR 120.3a
        if (lost > 0) emit(state, 'public', { k: 'life', seat, delta: -lost, cause: 'damage', ...(lost === n ? each : {}) });
      }
      for (const c of commanders) p.commanderDamage[c] = (p.commanderDamage[c] ?? 0) + n;   // CR 903.10a
      const toxic = combat ? toxicOf(src) * shares.reduce((sum, [x, k]) => sum + (x > 0 ? k : 0), 0) : 0;
      if (toxic > 0 && !noPoison) putPlayerCounters(state, lib, seat, 'poison', toxic, src.controller, src.id);   // CR 702.164c, 120.3g.
      continue;
    }
    const obj = findObject(state, hit.to.obj);
    if (!obj || !target) continue;
    noteExcess(state, lib, obj, target, src, n, sofar);
    emit(state, 'public', { k: 'damage', src: src.id, to: { obj: obj.id }, n, combat, commander: null, ...together(src.id), ...each, ...(howMany(obj) > 1 ? { many: howMany(obj) } : {}) });
    if (hasType(target, 'creature')) {
      // CR 702.80a wither, 702.90c infect, 120.3d: -1/-1 counters instead of marked damage.
      if (infect || src.keywords.includes('wither') || damagedAsWither(force)) { if (!countersForbidden(state, lib, { obj: obj.id }, '-1/-1', force)) putCounters(state, lib, obj.id, '-1/-1', n, src.controller, 0, src.id, true); }   // CR 120.3d: that player puts them there.
      else obj.damage += n;   // CR 120.3e
      if (hasDeathtouch(src.keywords)) obj.deathtouched = true;   // CR 702.2b, for sba.ts
    }
    if (hasType(target, 'battle')) {
      // CR 120.3, 310.6: that many defense counters are removed.
      const removed = Math.min(n, countersOn(obj, 'defense'));
      if (removed > 0) {
        const left = countersOn(obj, 'defense') - removed;
        if (left > 0) obj.counters.defense = left;
        else delete obj.counters.defense;
        emit(state, 'public', { k: 'counters', on: { obj: obj.id }, kind: 'defense', delta: -removed });
      }
    }
    if (hasType(target, 'planeswalker')) {
      // CR 120.3c: that many loyalty counters are removed.
      const removed = Math.min(n, countersOn(obj, 'loyalty'));
      if (removed > 0) {
        const left = countersOn(obj, 'loyalty') - removed;
        if (left > 0) obj.counters.loyalty = left;
        else delete obj.counters.loyalty;
        emit(state, 'public', { k: 'counters', on: { obj: obj.id }, kind: 'loyalty', delta: -removed });
      }
    }
  }
  // CR 120.10: once for each permanent, however many sources dealt it damage at this time.
  for (const [key, x] of sofar) if (key.endsWith('/over')) { const id = key.slice(0, -5); if (findObject(state, id)) emit(state, 'public', { k: 'acted', obj: id, act: 'dealtExcess', x, combat }); }
  if (shielded) useShields(state, lib, board, hits, shielded, gained, back);
  for (const id of guarded) useShieldCounter(state, id);
  for (const t of taken.values()) {
    const obj = findObject(state, t.obj);
    const off = obj ? Math.min(t.n, countersOn(obj, t.kind)) : 0;
    if (!obj || off <= 0) continue;
    if (countersOn(obj, t.kind) > off) obj.counters[t.kind] = countersOn(obj, t.kind) - off;
    else delete obj.counters[t.kind];
    emit(state, 'public', { k: 'counters', on: { obj: obj.id }, kind: t.kind, delta: -off });
    // As many as were really removed, in turn order (CR 101.4).
    if (t.rads) for (const seat of apnapOrder(state)) if (!countersForbidden(state, lib, { player: seat }, 'rad', force)) putPlayerCounters(state, lib, seat, 'rad', off, t.rads.by, t.rads.src);
  }
  for (const { seat, n } of gained.values()) if (!lifeLocked(state, lib, seat, 'gain', 'other', force)) gainLife(state, lib, seat, n);
  for (const a of does.values()) runAtOnce(state, lib, a);
  // CR 702.15b, 702.15e: each lifelink source is its own life gain.
  for (const { src, shares } of bySource.values()) {
    if (sumOf(shares) <= 0 || !hasLifelink(src.keywords)) continue;
    const p = state.players[src.controller];
    if (!p || !isPlaying(state, src.controller) || lifeLocked(state, lib, src.controller, 'gain', 'other', force)) continue;
    const before = state.eventSeq;
    // Each of a swarm gains what it dealt (swarm.ts): one by one where they are no more than single tokens may be, else told as one event that says so.
    const few = shares.reduce((n, [x, k]) => n + (x > 0 ? k : 0), 0) <= MAX_BATTLEFIELD;
    for (const [x, k] of shares) {
      if (!few) gainLife(state, lib, src.controller, x, k);
      else for (let i = 0; x > 0 && i < k; i++) gainLife(state, lib, src.controller, x);
    }
    for (const ev of eventsSince(state, before)) ev.source ??= src.id;
  }
  if (back.length > 0) dealDamage(state, lib, back, false);
  // Of a hit that came apart, what all its parts dealt.
  return asked.map((_h, i) => dealt.reduce((sum, n, k) => (from[k] === i ? sum + n : sum), 0));
}
