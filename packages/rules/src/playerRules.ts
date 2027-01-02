// Rules about players, and the "can't" rules about objects that go with them (CR 101.2, 613.11,
// 614.17): can't gain life, can't draw, can't search, can't get counters, can't cast or activate,
// can't lose or win, can't be targeted, sacrificed or countered, life totals that can't change,
// and the cost changes that count something (CR 601.2f, 118.7).
//
// This file answers questions (and draws cards as far as the rules allow). Each action asks where it happens (CR 101.2: "can't" beats
// "can"): casting.ts and mana.ts before a cast, an activation or a land, the executors in effects/
// before they act, damage.ts and costs.ts for life, sba.ts for losing. A fix asks nothing here,
// so no rule ever stops a correction.
//
// The rules in force come from three places: static abilities of permanents (rules.ruleBoard,
// with their conditions), static abilities of spells that work on the stack (CR 113.6), and
// rules a resolved effect made for a while (GameState.playerRules).
import { enchantedPlayer, eventPlayerIs } from './enchantPlayer.js';
import { linkedValues } from './linked.js';
import { couldSay, libraryFacts } from './library.js';
import { wasKicked } from './kicker.js';
import type { Color, CostSymbol } from '@proxytable/shared';
import { allChars, chars, countedChars } from './characteristics.js';
import { chosenFits, chosenFor, chosenOf } from './chosen.js';
import type { Chosen } from './chosen.js';
import { landsMaking } from './couldProduce.js';
import { clone } from './clone.js';
import { countedSort, sorceryNow } from './costs.js';
import type { GameEvent } from './events.js';
import { emit } from './events.js';
import type { AbilityIR, AbilityOf, ConditionIR, CostPart, ObjectFilter, Quantity, RuleModIR } from './ir.js';
import { applyFaceDown, matchBody, matchesObjectFilter } from './layers.js';
import { countersOf, kindOnStack, mostOfOpponent, statFor } from './filterMore.js';
import type { CardLibrary } from './library.js';
import { affects as affectedBy, ruleBoard } from './rules.js';
import type { Derived, GameObject, GameState, ObjId, Seat, Target, ZoneName } from './state.js';
import { sameTarget, findObject, happened, phaseOf, playerOf, zoneList, hasKeyword, objectsIn, opponentsOf, howMany, readTurnLog, tally, MAX_POOL } from './state.js';
import { condition, matchesFilter, quantity } from './triggers.js';
import * as zones from './zones.js';
import { forEach } from './swarm.js';

type Rule<K extends RuleModIR['k']> = Extract<RuleModIR, { k: K }>;

/** One rule in force: who made it, from what, and (for a rule a resolved effect made) the players it names. */
/** At most so many of a stack offer the same for life, each a line of the question (spellCostChanges). */
const MAX_OFFERS = 20;

export interface InForce { rule: RuleModIR; controller: Seat; source: ObjId | null; name: string; seats: Seat[] | null; /** Of a swarm (swarm.ts): how many have it. */ many?: number }

const MINE: readonly string[] = ['loyaltyTwice', 'loyaltyAgain', 'loyaltyAnyTime', 'playerCant', 'objectCant', 'payBan', 'cantCauseSacrifice', 'cantCauseDiscard', 'searchTop', 'cantCauseSearch', 'lifeCantChange', 'damageAsInfect', 'damageAsWither', 'damageUnpreventable', 'costChange', 'extraLandDrops', 'keepsMana', 'leastCost'];

/** Every rule of this file's kinds in force right now. */
export function rulesInForce(state: GameState, lib: CardLibrary): InForce[] {
  const out: InForce[] = [];
  for (const m of ruleBoard(state, lib).mods) {
    if (MINE.includes(m.rule.k)) out.push({ rule: m.rule, controller: m.src.controller, source: m.src.id, name: m.src.name, seats: null, ...(howMany(m.src) > 1 ? { many: howMany(m.src) } : {}) });
  }
  // CR 113.6: a spell's ability that says it works on the stack ("as long as ~ is on the stack").
  for (const o of objectsIn(state, 'stack')) {
    if (o.stack?.kind !== 'spell') continue;
    const d = chars(state, lib, o.id);
    for (const a of d.abilities) {
      if (a.ir.kind !== 'static' || a.ir.zone !== 'stack') continue;
      if (a.ir.cond && condition(state, lib, a.ir.cond, { controller: o.controller, source: o.id }) !== true) continue;
      for (const mod of a.ir.mods) if ('rule' in mod && MINE.includes(mod.rule.k)) out.push({ rule: mod.rule, controller: o.controller, source: o.id, name: d.name, seats: null });
    }
  }
  for (const e of state.playerRules ?? []) {
    // "For as long as you control ~": over once the source has gone.
    if (e.duration === 'whileSource' && (e.source === null || findObject(state, e.source)?.zone !== 'battlefield')) continue;
    const d = e.duration;
    if (e.thatTurnOnly && !(typeof d === 'object' && 'untilTurnOf' in d && state.turn.active === d.untilTurnOf && state.turn.number > d.after)) continue;
    out.push({ rule: e.rule, controller: e.controller, source: e.source, name: e.sourceName, seats: e.seats });
  }
  return out;
}

/** Whether a rule about players is about this seat. */
function names(f: InForce, who: string, seat: Seat, state?: GameState): boolean {
  if (f.seats !== null) return f.seats.includes(seat);
  if (who === 'you') return f.controller === seat;
  if (who === 'eachOpponent') return f.controller !== seat;
  if (who === 'defendingPlayer') return state?.turn.combat?.attackers.find((a) => a.id === f.source)?.defender === seat;   // CR 508.5
  if (who === 'hostController') return state !== undefined && eventPlayerIs(state, 'attachedController', seat, f.source);   // CR 303.4m
  if (who === 'enchantedPlayer') return state !== undefined && enchantedPlayer(state, f.source) === seat;
  return who === 'eachPlayer';
}

function cants(state: GameState, lib: CardLibrary, seat: Seat, what: Rule<'playerCant'>['what'], force: InForce[] = rulesInForce(state, lib)): { f: InForce; rule: Rule<'playerCant'> }[] {
  const out: { f: InForce; rule: Rule<'playerCant'> }[] = [];
  for (const f of force) {
    if (f.rule.k !== 'playerCant' || f.rule.what !== what || !names(f, f.rule.who, seat, state)) continue;
    // "... during their main phases" (CR 505.1).
    if (f.rule.during === 'ownMain' && !(state.turn.active === seat && (state.turn.step === 'main1' || state.turn.step === 'main2'))) continue;
    if (f.rule.during === 'combat' && phaseOf(state.turn.step) !== 'combat') continue;
    if (f.rule.during === 'othersTurns' && state.turn.active === seat) continue;
    if (f.rule.during === 'offSorcery' && sorceryNow(state, seat, state.casting?.obj ?? '')) continue;
    if (f.rule.did && (f.rule.did === 'attackedYours' ? !(readTurnLog(state)?.attackedSeats?.[seat] ?? []).includes(f.controller) : happened(state, f.rule.did, 'you', seat) === 0)) continue;
    out.push({ f, rule: f.rule });
  }
  return out;
}

/** A filter about spells or sources, wherever the object is: the zone a filter names is not asked. */
function fits(state: GameState, filter: ObjectFilter | undefined, d: Derived, f: InForce, lib?: CardLibrary): boolean {
  if (filter === undefined) return true;
  const { zone: _zone, ...rest } = filter;
  return matchesFilter(state, rest, d, { controller: f.controller, source: f.source }, lib);
}

/** Whether a rule about objects is about d (as rules.ts reads "affected"). */
function affects(state: GameState, f: InForce, rule: Rule<'objectCant'>, d: Derived): boolean {
  const a = rule.affected;
  if ('filter' in a) {
    if (d.zone !== 'battlefield') return fits(state, a.filter, d, f);
    return matchesObjectFilter(state, a.filter, d, f.controller, f.source);
  }
  if (a.t === 'self') return d.id === f.source;
  if (a.t === 'enchanted' || a.t === 'equipped') {
    const src = f.source === null ? undefined : findObject(state, f.source);
    return src !== undefined && src.attachedTo !== null && 'obj' in src.attachedTo && src.attachedTo.obj === d.id;
  }
  return false;
}

const says = (f: InForce): string => (f.name === '' ? 'An effect' : f.name);

// ---------------------------------------------------------------------------------------------
// Casting, activating, playing lands (CR 601.3, 602.5, 305.2)
// ---------------------------------------------------------------------------------------------

/** Spells the seat cast this turn that a limit counts: all of them, or creature or noncreature ones; null when the log cannot tell. */
export function castThisTurn(state: GameState, seat: Seat, filter: ObjectFilter | undefined): number | null {
  const log = readTurnLog(state);
  const all = log?.spells[seat] ?? 0;
  const non = log?.noncreatureSpells[seat] ?? 0;
  if (filter === undefined || Object.keys(filter).length === 0) return all;
  const key = JSON.stringify(filter);
  if (key === '{"types":["creature"]}') return all - non;
  if (key === '{"not":{"types":["creature"]}}') return non;
  // Any other description: of the spells as they were cast.
  return (log?.asCast ?? []).filter((d) => d.controller === seat && matchBody(state, { ...filter, controller: 'any' }, d, seat, null)).length;
}

/** Whether d is what a resolved "the next spell you cast this turn ..." is about: the spell of seat's that would be the nth of its kind (CR 611.2). */
export function nextSpellGets(state: GameState, seat: Seat, d: Derived, gets: Rule<'nextSpell'>['gets']): boolean {
  return (state.playerRules ?? []).some(({ rule, seats, source }) => rule.k === 'nextSpell' && rule.gets === gets && seats.includes(seat) && matchBody(state, { ...rule.spells, controller: 'any' }, d, seat, source)
    && castThisTurn(state, seat, rule.spells) === (rule.nth ?? 0) - 1);
}

/**
 * Why nobody may cast a spell or activate an ability that is no mana ability while a spell with
 * split second is on the stack (CR 702.61a), or null. The spell being cast itself is not on it in
 * that sense yet: it is asked about before it is put there.
 */
function splitSecond(state: GameState, lib: CardLibrary): string | null {
  for (const id of state.zones.stack) {
    if (id === state.casting?.obj) continue;
    const o = findObject(state, id);
    if (o?.stack?.kind !== 'spell') continue;
    const d = chars(state, lib, id);
    // "If this spell was kicked, it has split second."
    if (hasKeyword(d, 'splitSecond') && (wasKicked(o) || d.abilities.some((a) => a.ir.kind === 'keyword' && a.ir.kw === 'splitSecond' && a.ir.arg !== 'kicked'))) return d.name + ' has split second: while it is on the stack only mana abilities can be activated, and no spell can be cast.';
  }
  return null;
}

/** Whether what a rule forbids turns on the mana value, which the X chosen for a spell is part of (CR 202.3e). */
const asksValue = (f: ObjectFilter | undefined): boolean => f !== undefined && (f.manaValueIs !== undefined || f.manaValue !== undefined || asksValue(f.not) || (f.anyOf ?? []).some(asksValue));

/**
 * The values of X up to max that a rule about mana values leaves for this spell, or null when no such rule speaks of it
 * ("can't cast spells with even mana values", CR 601.3a). d is the spell with no X counted in.
 */
export function xAllowed(state: GameState, lib: CardLibrary, seat: Seat, d: Derived, from: ZoneName, max: number): number[] | null {
  const xs = d.manaCost.filter((s) => s.kind === 'x').length;
  if (xs === 0 || !cants(state, lib, seat, 'cast').some(({ rule }) => asksValue(rule.filter) || rule.overLands)) return null;
  return Array.from({ length: max + 1 }, (_, x) => x).filter((x) => forbiddenAs(state, lib, seat, { ...d, manaValue: d.manaValue + x * xs }, from) === null);
}

/** The X looked at before a spell is begun: enough to meet any parity and any number of lands. */
const X_LOOKED_AT = 20;

/** Why a rule stops the seat from casting this spell (d: the card as the face it would be cast as) from that zone, or null (CR 601.3, 101.2). */
export function castForbidden(state: GameState, lib: CardLibrary, seat: Seat, d: Derived, from: ZoneName): string | null {
  const why = forbiddenAs(state, lib, seat, d, from);
  // CR 601.3a: an X that takes it out of what the rule forbids may still be chosen.
  return why !== null && (xAllowed(state, lib, seat, d, from, X_LOOKED_AT)?.length ?? 0) > 0 ? null : why;
}

function forbiddenAs(state: GameState, lib: CardLibrary, seat: Seat, d: Derived, from: ZoneName): string | null {
  const split = splitSecond(state, lib);
  if (split !== null) return split;
  for (const { f, rule } of cants(state, lib, seat, 'cast')) {
    if (rule.from && !rule.from.includes(from)) continue;
    if (rule.limitPerTurn !== undefined) {
      const n = castThisTurn(state, seat, rule.filter);
      if (!fits(state, rule.filter, d, f) || n === null || n < rule.limitPerTurn) continue;
      return says(f) + ' says you can\'t cast more than ' + rule.limitPerTurn + (rule.limitPerTurn === 1 ? ' spell' : ' spells') + ' of that kind each turn.';
    }
    if (!fits(state, rule.filter, d, f, lib)) continue;
    if (rule.overLands && d.manaValue <= tally(allChars(state, lib, 'battlefield').filter((o) => o.controller === seat && o.types.includes('land')))) continue;
    return says(f) + ' says you can\'t cast that now.';
  }
  return null;
}

/** Whether any card of the game says abilities can't be activated: the battlefield is only derived for that when one does. */
function someCardForbids(lib: CardLibrary): boolean {
  return libraryFacts(lib).cantActivate;
}

/** Why a rule stops the seat from activating an ability of this source, or null. mana: it is a mana ability, which is an activated ability too (CR 602.5, 605.1a). */
export function activateForbidden(state: GameState, lib: CardLibrary, seat: Seat, source: Derived, mana = false, loyalty = false, ir?: AbilityOf<'activated'>): string | null {
  // CR 701.35a: a detained permanent's activated abilities can't be activated (a rule a resolved effect made, state.ruleEffects).
  const split = mana ? null : splitSecond(state, lib);
  if (split !== null) return split;
  const board = someCardForbids(lib) ? ruleBoard(state, lib) : null;
  if (board?.mods.some((m) => m.rule.k === 'cantActivate' && !(mana && m.rule.exceptMana) && !(m.rule.tapping && ir && ir.cost.tap !== true) && affectedBy(state, m.rule, m.src, source, board.all))) return 'Something says the activated abilities of ' + source.name + " can't be activated.";
  if (state.ruleEffects.some((e) => e.rule === 'cantActivate' && e.objs.includes(source.id))) return 'The activated abilities of ' + source.name + " can't be activated for now.";
  // A rule a resolved effect made is in state.playerRules; any other is some ability's.
  if ((state.playerRules ?? []).length === 0 && !couldSay(state, lib, 'playerCantActivate')) return null;
  for (const { f, rule } of cants(state, lib, seat, 'activate')) {
    if (mana && rule.exceptMana) continue;
    if (loyalty && rule.exceptLoyalty) continue;
    if (rule.loyalty && !loyalty) continue;   // CR 606.1
    if (rule.cycling && !(ir && countedSort(ir) === 'cycling')) continue;   // CR 702.29a
    if (rule.from && !rule.from.includes(source.zone)) continue;
    if (fits(state, rule.filter, source, f)) return says(f) + ' says you can\'t activate that.';
  }
  return null;
}

/** Why a rule stops the seat from playing a land from that zone, or null. */
export function playLandForbidden(state: GameState, lib: CardLibrary, seat: Seat, from: ZoneName, land?: Derived): string | null {
  for (const { f, rule } of cants(state, lib, seat, 'playLand')) {
    // "Lands with the chosen name" (CR 201.4).
    if (rule.filter && (land === undefined || !fits(state, rule.filter, land, f, lib))) continue;
    if (!rule.from || rule.from.includes(from)) return says(f) + (rule.from ? ' says you can\'t play a land from there.' : ' says you can\'t play lands.');
  }
  return null;
}

/** Extra lands the seat may play this turn by resolved effects (CR 305.2); those of static abilities are in rules.extraLandDrops. */
export function landDropsFromEffects(state: GameState, seat: Seat): number {
  let n = 0;
  for (const e of state.playerRules ?? []) if (e.rule.k === 'extraLandDrops' && e.seats.includes(seat)) n += e.rule.n;
  return n;
}

// ---------------------------------------------------------------------------------------------
// Life (CR 119.7, 119.8), drawing (CR 121.3), searching, counters
// ---------------------------------------------------------------------------------------------

/**
 * Whether the seat's life total can't go that way now: "can't gain life", "life total can't
 * change" (CR 119.7, 119.8). cause: what would change it; force: the rules, when the caller has gathered them.
 */
export function lifeLocked(state: GameState, lib: CardLibrary, seat: Seat, dir: 'gain' | 'lose', cause: 'combatDamage' | 'damage' | 'payment' | 'other' = 'other', force: InForce[] = rulesInForce(state, lib)): boolean {
  for (const f of force) {
    const r = f.rule;
    if (r.k === 'playerCant' && r.what === 'gainLife' && dir === 'gain' && names(f, r.who, seat, state)) return true;
    if (r.k !== 'lifeCantChange' || r.floor !== undefined || !names(f, r.who, seat, state)) continue;
    if (r.only !== undefined && r.only !== dir) continue;
    // "Can't be reduced by sources other than combat damage": combat damage gets through, and a
    // cost paid in life is its player's own doing, not a source's.
    if (r.exceptCombatDamage && dir === 'lose' && (cause === 'combatDamage' || cause === 'payment')) continue;
    if (r.damageOnly && cause !== 'damage' && cause !== 'combatDamage') continue;
    return true;
  }
  return false;
}

/** How much of n damage really comes off the seat's life total: none of it below what "reduces it to 1 instead" says. */
export function lifeLostTo(force: InForce[], seat: Seat, life: number, n: number): number {
  const floors = force.flatMap((f) => (f.rule.k === 'lifeCantChange' && f.rule.floor !== undefined && names(f, f.rule.who, seat) ? [f.rule.floor] : []));
  const floor = Math.max(...floors);
  return floors.length === 0 || life - n >= floor ? n : Math.max(0, life - floor);
}

/** Whether mana the seat would lose becomes colorless instead (CR 614.1a, 106.4). */
export const manaTurnsColorless = (force: InForce[], seat: Seat): Color | 'C' | null => {
  for (const f of force) if (f.rule.k === 'keepsMana' && (f.rule.colorless || f.rule.into) && names(f, f.rule.who, seat)) return f.rule.into ?? 'C';
  return null;
};

/** Whether mana of this type stays in the seat's pool as a step or phase ends (CR 500.5, 106.4). */
export function keepsMana(force: InForce[], seat: Seat, type: string): boolean {
  return force.some((f) => f.rule.k === 'keepsMana' && !f.rule.colorless && !f.rule.into && names(f, f.rule.who, seat) && (f.rule.color === undefined || f.rule.color === type));
}

/** Whether damage to the seat is dealt as though its source had infect (CR 702.90b). */
export const damagedAsWither = (force: InForce[]): boolean => force.some((f) => f.rule.k === 'damageAsWither');
/** Which damage can't be prevented now (CR 615.12): asked of what would deal it, and whether it is combat damage. */
export function damageUnpreventable(state: GameState, lib: CardLibrary, combat: boolean): (src: Derived) => boolean {
  const said = rulesInForce(state, lib).flatMap((f) => (f.rule.k === 'damageUnpreventable' && (!f.rule.combat || combat) ? [{ f, source: f.rule.source }] : []));
  return (src) => said.some(({ f, source }) => source === undefined || (source === 'self' ? f.source === src.id : matchBody(state, source, src, f.controller, f.source)));
}
export const damagedAsInfect = (force: InForce[], seat: Seat): boolean => force.some((f) => f.rule.k === 'damageAsInfect' && names(f, f.rule.who, seat));

/**
 * Cards the seat drew this turn, counted from the turn's events (every draw says how many).
 * state.events is a ring: in a turn longer than the ring the oldest draws are no longer counted.
 */
function drawnThisTurn(state: GameState, seat: Seat): number {
  const turn = state.turn.number;
  const start = state.events.findIndex((ev) => ev.e.k === 'step' && ev.e.turn === turn);
  let n = 0;
  for (let i = Math.max(0, start); i < state.events.length; i++) {
    const e = (state.events[i] as GameEvent).e;
    if (e.k === 'draw' && e.seat === seat) n += e.n;
  }
  return n;
}

/** How many of n cards the seat may draw now (CR 121.3, 101.2): none under "can't draw cards", up to a limit for the turn. */
export function drawsAllowed(state: GameState, lib: CardLibrary, seat: Seat, n: number): number {
  let allowed = n;
  for (const { rule } of cants(state, lib, seat, 'drawCards')) {
    if (rule.limitPerTurn === undefined) return 0;
    const drawn = drawnThisTurn(state, seat);
    allowed = Math.min(allowed, Math.max(0, rule.limitPerTurn - drawn));
  }
  return allowed;
}

/**
 * A player draws n cards by the draw step or an effect, as far as the rules in force allow
 * (CR 121.3). A draw that is not allowed is not attempted, so an empty library costs nothing
 * (CR 704.5b speaks of a player who attempted to draw). A fix draws through zones.draw and is
 * never stopped.
 */
export function drawCards(state: GameState, lib: CardLibrary, seat: Seat, n: number): ObjId[] {
  if (n <= 0) return [];
  const allowed = drawsAllowed(state, lib, seat, n);
  if (allowed < n) emit(state, 'public', { k: 'note', text: 'Seat ' + (seat + 1) + " can't draw " + (allowed === 0 ? 'cards' : 'more cards this turn') + ': a rule in force stops it.' });
  if (allowed <= 0) return [];
  return zones.draw(state, lib, seat, allowed);
}

/** Why the seat can't become the monarch now (CR 726.1, 101.2), or null. */
export function cantBecomeMonarch(state: GameState, lib: CardLibrary, seat: Seat): string | null {
  const f = cants(state, lib, seat, 'becomeMonarch')[0]?.f;
  return f ? says(f) + ' says so.' : null;
}

/** Whether a rule stops the seat from searching libraries (CR 701.23, 101.2). */
export function searchForbidden(state: GameState, lib: CardLibrary, seat: Seat, /** Who controls the spell or ability that says so, where it is their own library. */ by?: Seat): boolean {
  return cants(state, lib, seat, 'search').length > 0
    || (by === seat && rulesInForce(state, lib).some((f) => f.rule.k === 'cantCauseSearch' && f.controller !== seat));
}

/** The cards of owner's library that seat looks through as they search it: all, or only the top ones where a rule says so (CR 701.23, 614.1a). */
export function searchedCards(state: GameState, lib: CardLibrary, seat: Seat, owner: Seat): ObjId[] {
  const all = zoneList(state, 'library', owner);
  const tops = rulesInForce(state, lib).flatMap((f) => (f.rule.k === 'searchTop' && f.controller !== seat ? [f.rule.n] : []));
  return tops.length === 0 ? [...all] : all.slice(Math.max(0, all.length - Math.min(...tops))).reverse();
}

/** Whether counters of that kind can't be put on the player or the object now (CR 614.17, 122.1). */
export function countersForbidden(state: GameState, lib: CardLibrary, on: Target, kind: string, force: InForce[] = rulesInForce(state, lib)): boolean {
  if ('player' in on) return cants(state, lib, on.player, 'getCounters', force).some(({ rule }) => rule.counterKind === undefined || rule.counterKind === kind);
  const obj = findObject(state, on.obj);
  if (!obj) return false;
  const d = chars(state, lib, on.obj);
  return force.some((f) => f.rule.k === 'objectCant' && f.rule.what === 'getCounters'
    && (f.rule.counterKind === undefined || f.rule.counterKind === kind) && affects(state, f, f.rule, d));
}

/** How many more counters of that kind a permanent can have by what it says itself ("can't have more than seven dream counters on it", CR 101.2). */
export function counterRoom(d: Derived, kind: string, has: number): number {
  const caps = d.abilities.flatMap((a) => (a.ir.kind === 'static' ? a.ir.mods.flatMap((m) => ('rule' in m && m.rule.k === 'counterCap' && m.rule.kind === kind ? [m.rule.n] : [])) : []));
  return Math.max(0, Math.min(Infinity, ...caps) - has);
}

/**
 * The same of a permanent that is about to enter with such a counter (CR 122.6, 614.12): as it will be on the
 * battlefield. state: without it and what enters beside it; own: what it says itself counts only where it speaks
 * of itself alone (CR 614.17d).
 */
export function enteringCountersForbidden(state: GameState, lib: CardLibrary, as: () => Derived, own: readonly AbilityIR[]): (kind: string) => boolean {
  const of = (rule: RuleModIR): rule is Rule<'objectCant'> => rule.k === 'objectCant' && rule.what === 'getCounters';
  const said = own.flatMap((a) => (a.kind === 'static' && !a.cond ? a.mods.flatMap((m) => ('rule' in m && of(m.rule) && 't' in m.rule.affected && m.rule.affected.t === 'self' ? [m.rule] : [])) : []));
  // Only what it still says once it is there: it may have lost its abilities (CR 614.12).
  const itself = said.length === 0 ? [] : said.filter((r) => as().abilities.some((a) => a.ir.kind === 'static' && a.ir.mods.some((m) => 'rule' in m && JSON.stringify(m.rule) === JSON.stringify(r))));
  const force = rulesInForce(state, lib).filter((f) => of(f.rule));
  const there = force.length === 0 ? [] : force.filter((f) => of(f.rule) && affects(state, f, f.rule, as()));
  return (kind) => [...itself, ...there.map((f) => f.rule as Rule<'objectCant'>)].some((r) => r.counterKind === undefined || r.counterKind === kind);
}

// ---------------------------------------------------------------------------------------------
// Sacrificing, countering, targeting, control (CR 701.21, 701.6, 115, 702.11, 702.18)
// ---------------------------------------------------------------------------------------------

/** Whether a rule of some object keeps this permanent from being transformed, turned face up, equipped, untapped, enchanted or tapped to crew (CR 101.2); but: a rule of this one does not count ("other Auras"). */
export function objectCant(state: GameState, lib: CardLibrary, id: ObjId, what: 'transform' | 'beTurnedUp' | 'beEquipped' | 'becomeUntapped' | 'beEnchanted' | 'crewVehicles' | 'becomeSuspected', but?: ObjId): boolean {
  // A stun counter that can't be removed keeps it tapped (CR 122.1d, 101.2).
  if (what === 'becomeUntapped' && (findObject(state, id)?.counters.stun ?? 0) > 0 && counterStays(state, lib, id, 'stun')) return true;
  const force = rulesInForce(state, lib).filter((f) => f.rule.k === 'objectCant' && f.rule.what === what && (but === undefined || f.source !== but));
  if (force.length === 0 || findObject(state, id)?.zone !== 'battlefield') return false;
  const d = chars(state, lib, id);
  return force.some((f) => f.rule.k === 'objectCant' && affects(state, f, f.rule, d));
}

/** Whether counters of that kind can't be removed from the permanent now (CR 122.1, 101.2). */
export function counterStays(state: GameState, lib: CardLibrary, id: ObjId, kind: string): boolean {
  const force = rulesInForce(state, lib).filter((f) => f.rule.k === 'objectCant' && f.rule.what === 'loseCounters' && (f.rule.counterKind ?? kind) === kind);
  if (force.length === 0 || findObject(state, id)?.zone !== 'battlefield') return false;
  const d = chars(state, lib, id);
  return force.some((f) => f.rule.k === 'objectCant' && affects(state, f, f.rule, d));
}

/** Whether a rule says this permanent can't be sacrificed (CR 701.21, 614.17b: nor as a cost). */
export function cantBeSacrificed(state: GameState, lib: CardLibrary, id: ObjId): boolean {
  const obj = findObject(state, id);
  if (!obj || obj.zone !== 'battlefield') return false;
  const d = chars(state, lib, id);
  if (state.ruleEffects.some((e) => e.rule === 'cantBeSacrificed' && e.objs.includes(id))) return true;
  return rulesInForce(state, lib).some((f) => f.rule.k === 'objectCant' && f.rule.what === 'beSacrificed' && affects(state, f, f.rule, d));
}

/** Whether a rule keeps players from paying life to cast spells or activate abilities (CR 601.2h, 602.2b); no life at all can always be paid (CR 119.4b). */
export const lifeBarred = (state: GameState, lib: CardLibrary, /** For a mana ability. */ mana = false): boolean => rulesInForce(state, lib).some((f) => f.rule.k === 'payBan' && !(mana && f.rule.notMana));

/** Whether a rule keeps this permanent from being sacrificed to cast a spell or activate an ability. */
export function sacrificeBarred(state: GameState, lib: CardLibrary, id: ObjId): boolean {
  const force = rulesInForce(state, lib).filter((f) => f.rule.k === 'payBan');
  if (force.length === 0 || findObject(state, id)?.zone !== 'battlefield') return false;
  const d = chars(state, lib, id);
  return force.some((f) => f.rule.k === 'payBan' && f.rule.sacrifice !== undefined && matchesObjectFilter(state, f.rule.sacrifice, d, f.controller, f.source));
}

/** The same for an effect that would have it sacrificed: also "spells and abilities your opponents control can't cause you to sacrifice permanents", said of what resolves now (CR 101.2). */
export function cantBeMadeToSacrifice(state: GameState, lib: CardLibrary, id: ObjId): boolean {
  if (cantBeSacrificed(state, lib, id)) return true;
  const by = findObject(state, state.zones.stack[state.zones.stack.length - 1] ?? '')?.controller;
  if (by === undefined || findObject(state, id)?.zone !== 'battlefield') return false;
  const d = chars(state, lib, id);
  return (by !== d.controller && rulesInForce(state, lib).some((f) => f.rule.k === 'cantCauseSacrifice' && !f.rule.yourTriggers && f.controller === d.controller && matchesObjectFilter(state, f.rule.what, d, f.controller, f.source)))
    || keptFromOwnTriggers(state, lib, id);
}

/** "Triggered abilities you control can't cause you to sacrifice or exile creature tokens you control" (CR 101.2), said of the ability that resolves now. */
export function keptFromOwnTriggers(state: GameState, lib: CardLibrary, id: ObjId): boolean {
  const top = findObject(state, state.zones.stack[state.zones.stack.length - 1] ?? '');
  if (top?.stack?.kind !== 'triggered' || top.stack.atOnce !== undefined || findObject(state, id)?.zone !== 'battlefield') return false;
  const force = rulesInForce(state, lib).filter((f) => f.rule.k === 'cantCauseSacrifice' && f.rule.yourTriggers && f.controller === top.controller);
  if (force.length === 0) return false;
  const d = chars(state, lib, id);
  return d.controller === top.controller && force.some((f) => f.rule.k === 'cantCauseSacrifice' && matchesObjectFilter(state, f.rule.what, d, f.controller, f.source));
}

/** "Spells and abilities your opponents control can't cause you to discard cards" (CR 101.2), of what this player controls and is carried out now. */
export const keepsTheirHand = (state: GameState, lib: CardLibrary, seat: Seat, by: Seat): boolean =>
  seat !== by && rulesInForce(state, lib).some((f) => f.rule.k === 'cantCauseDiscard' && f.controller === seat);

/** Whether a rule says this object can't be put onto the battlefield under that player's control from the zone it is in (CR 614.17a). */
export function enterForbidden(state: GameState, lib: CardLibrary, obj: GameObject, under: Seat, faceDown = false): boolean {
  const force = rulesInForce(state, lib).filter((f) => f.rule.k === 'objectCant' && f.rule.what === 'enter');
  if (force.length === 0) return false;
  const d = { ...chars(state, lib, obj.id), controller: under };
  if (faceDown) applyFaceDown(d);
  return force.some((f) => f.rule.k === 'objectCant' && (f.rule.from === undefined || f.rule.from.includes(obj.zone)) && affects(state, f, f.rule, d));
}

/** Whether a rule says this Equipment can't become unattached from the permanent it is on, which is still on the battlefield (CR 101.2, 701.3). */
export function heldOn(state: GameState, lib: CardLibrary, obj: GameObject): boolean {
  const to = obj.attachedTo;
  if (!to || !('obj' in to) || findObject(state, to.obj)?.zone !== 'battlefield') return false;
  const d = chars(state, lib, obj.id);
  if (!d.abilities.some((a) => a.ir.kind === 'static')) return false;
  return rulesInForce(state, lib).some((f) => f.rule.k === 'objectCant' && f.rule.what === 'becomeUnattached' && affects(state, f, f.rule, d));
}

/** Whether a rule of another object says this spell can't be countered ("spells can't be countered", CR 101.2). */
export function ruledUncounterable(state: GameState, lib: CardLibrary, id: ObjId, by: Derived | null = null): boolean {
  const obj = findObject(state, id);
  if (!obj) return false;
  const d = chars(state, lib, id);
  return rulesInForce(state, lib).some((f) => f.rule.k === 'objectCant' && f.rule.what === 'beCountered'
    && (f.rule.bySpells === undefined || (by !== null && by.zone === 'stack' && fits(state, f.rule.bySpells, by, f, lib)))
    && (!('filter' in f.rule.affected) || kindOnStack(state, f.rule.affected.filter, d)) && affects(state, f, f.rule, d));
}

/** What a stack object is or comes from: a spell itself, the source of an ability as it is or last was (CR 113.7a, 608.2h). */
function sourceOf(state: GameState, lib: CardLibrary, by: GameObject): Derived | null | undefined {
  const st = by.stack;
  if (!st || st.kind === 'spell') return chars(state, lib, by.id);
  return st.source !== null && findObject(state, st.source) ? chars(state, lib, st.source) : st.sourceLki;
}

/**
 * Whether a rule says target can't be the target of the stack object by (CR 115, 101.2): a player
 * with hexproof or shroud (CR 702.11d, 702.18), a permanent that "can't be the target of ...
 * spells your opponents control".
 */
export function targetForbidden(state: GameState, lib: CardLibrary, target: Target, by: GameObject): boolean {
  if ('player' in target) {
    if (isProtected(state, target.player)) return true;
    // CR 702.16b: an ability is what its source is, as it is or last was.
    const source = by.stack && by.stack.kind !== 'spell' ? by.stack.source : by.id;
    const what = source !== null && findObject(state, source) ? chars(state, lib, source) : by.stack?.sourceLki ?? null;
    if (cants(state, lib, target.player, 'protected').some(({ f, rule }) => qualityFits(rule.filter, what, f.controller, chosenFor(state, f.source)))) return true;
    return cants(state, lib, target.player, 'beTargeted').some(({ rule }) =>
      (rule.by !== 'opponents' || (by.controller !== target.player && !ignoresHexproof(state, lib, by.controller, target.player))) && (rule.colors === undefined || rule.colors.some((c) => sourceOf(state, lib, by)?.colors.includes(c))));
  }
  const it = findObject(state, target.obj);
  if (!it || it.zone !== 'battlefield') return false;
  const d = chars(state, lib, target.obj);
  for (const f of rulesInForce(state, lib)) {
    const r = f.rule;
    if (r.k !== 'objectCant' || r.what !== 'beTargeted' || !affects(state, f, r, d)) continue;
    if (r.by?.who !== 'anyone' && by.controller === d.controller) continue;
    if (r.by?.colors !== undefined) {
      // An ability has its source's colors, as it last was (CR 113.7a, 608.2h).
      const source = sourceOf(state, lib, by);
      if (!r.by.colors.some((c) => source?.colors.includes(c))) continue;
    }
    if (r.by?.only === 'abilities' && (!by.stack || by.stack.kind === 'spell')) continue;
    if (r.by?.sources !== undefined) {
      const what = sourceOf(state, lib, by);
      if (!what || !fits(state, r.by.sources, what, f)) continue;
    }
    if (r.by?.spells !== undefined) {
      if (by.stack?.kind !== 'spell' || !fits(state, r.by.spells, chars(state, lib, by.id), f)) continue;
    }
    return true;
  }
  return false;
}

/** Whether a source is what a player has protection from: a card type, one player's or any opponent's (CR 702.16k), the card name chosen for what gives it. No filter: everything is asked by isProtected. */
function qualityFits(f: ObjectFilter | undefined, src: Derived | null, you: Seat, chosen: Chosen): boolean {
  if (f?.ofSeat !== undefined) return src?.controller === f.ofSeat;
  if (!f || !src || !(f.types || f.controller === 'opponent' || f.chosenName)) return false;
  return (f.types === undefined || f.types.some((type) => src.types.includes(type))) && (f.controller !== 'opponent' || src.controller !== you) && chosenFits({ ...(f.chosenName ? { chosenName: true as const } : {}) }, src, chosen);
}

/** Whether the player has protection from everything, by an effect that gave it for a time (CR 702.16j), or from what src is ("from that player", CR 702.16k). */
export const isProtected = (state: GameState, seat: Seat, src: Derived | null = null): boolean =>
  (state.playerRules ?? []).some((e) => e.rule.k === 'playerCant' && e.rule.what === 'protected' && e.seats.includes(seat) && (e.rule.filter === undefined || qualityFits(e.rule.filter, src, e.controller, {})));

/**
 * Whether an ability on the battlefield gives the player protection from what the source is (CR 702.16e). An ability with
 * a condition (a Class's level) counts only while holds says that it is true (conditionHolds).
 */
export const protectedByStatic = (board: readonly Derived[], seat: Seat, src: Derived | null, holds?: (cond: ConditionIR, d: Derived) => boolean): boolean => board.some((d) => d.controller === seat && d.abilities.some(({ ir }) =>
  ir.kind === 'static' && (ir.cond === undefined || holds?.(ir.cond, d) === true) && ir.mods.some((m) => 'rule' in m && m.rule.k === 'playerCant' && m.rule.what === 'protected' && qualityFits(m.rule.filter, src, d.controller, chosenOf(d)))));

/** Whether the condition of a permanent's static ability is true now (CR 611.3a). */
export const conditionHolds = (state: GameState, lib: CardLibrary) => (cond: ConditionIR, d: Derived): boolean => condition(state, lib, cond, { controller: d.controller, source: d.id }) === true;

/** Whether a rule stops the seat from gaining control of this permanent ("opponents can't gain control of permanents you own"). A spell is no permanent (CR 110.1). */
export function controlForbidden(state: GameState, lib: CardLibrary, obj: GameObject, to: Seat): boolean {
  return obj.zone !== 'stack' && cants(state, lib, to, 'gainControl').some(({ f, rule }) => !rule.owned || obj.owner === f.controller);
}

// ---------------------------------------------------------------------------------------------
// Losing and winning (CR 104.2b, 104.3, 101.2)
// ---------------------------------------------------------------------------------------------

/** Whether a rule says the seat can't lose the game: no state-based loss, no loss by an effect (conceding is never stopped, CR 104.3a). */
export function cantLose(state: GameState, lib: CardLibrary, seat: Seat): boolean {
  return cants(state, lib, seat, 'loseGame').length > 0;
}

/** The names of what makes the seat start over in place of losing (CR 614.1a). */
export function startsOver(state: GameState, lib: CardLibrary, seat: Seat): string[] {
  return cants(state, lib, seat, 'startOver').map(({ f }) => f.name);
}

/** Whether the seat may target hexproof things as though they had none. */
export function ignoresHexproof(state: GameState, lib: CardLibrary, seat: Seat, whose: Derived | Seat): boolean {
  return cants(state, lib, seat, 'ignoreHexproof').some(({ f, rule }) => (typeof whose === 'number' ? rule.players === true && whose !== f.controller : rule.filter === undefined || matchBody(state, rule.filter, whose, f.controller, f.source)));
}

/** Whether a rule says the seat doesn't lose for having 0 or less life (CR 704.5a); it still loses to everything else. */
export function cantLoseToLife(state: GameState, lib: CardLibrary, seat: Seat): boolean {
  return cants(state, lib, seat, 'loseToLife').length > 0;
}

/** What is keeping the seat from losing the game at 0 or less life, by name, for the table to show; null when nothing is. */
export function loseStoppedBy(state: GameState, lib: CardLibrary, seat: Seat): string | null {
  const held = cants(state, lib, seat, 'loseGame')[0] ?? cants(state, lib, seat, 'loseToLife')[0];
  return held ? says(held.f) : null;
}

/** Whether a rule says the seat can't win the game by an effect (being the last player left always wins, CR 104.2a). */
export function cantWin(state: GameState, lib: CardLibrary, seat: Seat): boolean {
  return cants(state, lib, seat, 'winGame').length > 0;
}

// ---------------------------------------------------------------------------------------------
// Cost changes (CR 601.2f, 118.7, 113.6d)
// ---------------------------------------------------------------------------------------------

/** A number a cost change counts, worked out now; null when it cannot be. */
export function counted(state: GameState, lib: CardLibrary, q: Quantity, controller: Seat, source: ObjId | null, targets: number): number | null {
  if (typeof q === 'number') return q;
  if ('targets' in q) return q.targets === 'all' ? targets : Math.max(0, targets - 1);
  // CR 702.125a-b: the opponents still in the game.
  if ('players' in q) return q.players === 'opponents' ? opponentsOf(state, controller).length : null;
  const ctx = { controller, source, lib };
  if ('count' in q) {
    const zone = q.count.zone ?? 'battlefield';
    const found = countedChars(state, lib, zone).filter((d) => matchesFilter(state, q.count, d, ctx));
    // "Differently named lands you control": each name once (CR 201.2a).
    return q.distinct ? new Set(found.map((d) => d.name.toLowerCase()).filter((n) => n !== '')).size : tally(found);
  }
  if ('total' in q) {
    // "Among creatures you control and creature cards in your graveyard": of both groups.
    const each = [q.of, ...(q.also ? [q.also] : [])].flatMap((of) => countedChars(state, lib, of.zone ?? 'battlefield').filter((d) => matchesFilter(state, of, d, ctx)));
    return q.greatest ? each.reduce((n, d) => Math.max(n, statFor(d, q.total)), 0) : each.reduce((n, d) => n + forEach(statFor(d, q.total), d), 0);
  }
  if ('landsMaking' in q) return landsMaking(state, lib, controller, q.landsMaking);
  if ('allCounters' in q) return [...allChars(state, lib, 'battlefield').map((d) => d.counters), ...state.players.filter((p) => p.status === 'playing').map((p) => p.counters)]
    .reduce((n, c) => n + Object.values(c).reduce((a, b) => a + b, 0), 0);
  if ('mostOfOpponent' in q) return mostOfOpponent(state, controller, allChars(state, lib, 'battlefield').filter((d) => matchesFilter(state, q.mostOfOpponent, d, ctx)), q.all, q.fewest);
  if ('colorsAmong' in q) return new Set(countedChars(state, lib, q.colorsAmong.zone ?? 'battlefield').filter((d) => matchesFilter(state, q.colorsAmong, d, ctx)).flatMap((d) => d.colors)).size;
  if ('countersOn' in q) {
    const src = q.countersOn.t === 'self' && source !== null ? findObject(state, source) : undefined;
    return src ? countersOf(src.counters, q.kind) : null;
  }
  if ('turnEvents' in q) return null;
  if ('happened' in q) return (q.who === 'thatPlayer' || q.who === 'enchantedPlayer') ? null : happened(state, q.happened, q.who, controller);
  if ('times' in q) {
    const n = counted(state, lib, q.of, controller, source, targets);
    return n === null ? null : n * q.times;
  }
  if ('cards' in q) return q.of === 'you' ? state.zones[q.cards][controller]?.length ?? 0 : null;
  if ('lifeOf' in q) return q.lifeOf === 'you' ? state.players[controller]?.life ?? null : null;
  if ('minus' in q) {
    const [a, b] = q.minus.map((x) => counted(state, lib, x, controller, source, targets));
    return a == null || b == null ? null : q.greater ? Math.max(a, b) : q.abs ? Math.abs(a - b) : a - b;
  }
  // The rest as a trigger's condition works it out: devotion, kinds, what entered this turn.
  return quantity(state, lib, q, ctx);
}

/** Whether the player chosen for source (chosen.ts) is among the targets of the spell. No choice, or no targets yet: no. */
function targetsChosen(state: GameState, spell: ObjId, source: ObjId | null): boolean {
  const seat = chosenFor(state, source).player;
  const targets = findObject(state, spell)?.stack?.targets ?? [];
  return seat !== undefined && targets.some((list) => list.some((t) => 'player' in t && t.player === seat));
}

/**
 * The players chosen for the cost reductions in force that ask a spell to target the chosen player
 * (CR 601.2f, 614.12): what casting asks before the targets are chosen, to say how large X may be.
 */
export function reductionAims(state: GameState, lib: CardLibrary): Seat[] {
  const out: Seat[] = [];
  for (const f of rulesInForce(state, lib)) {
    if (f.rule.k !== 'costChange' || !f.rule.reduce || !f.rule.targetsChosenPlayer) continue;
    const seat = chosenFor(state, f.source).player;
    if (seat !== undefined && !out.includes(seat)) out.push(seat);
  }
  return out;
}

/** With how many creatures a player may block in one combat ("can't block with more than one creature"). */
export const blockersAllowed = (state: GameState, lib: CardLibrary, seat: Seat): number => Math.min(Infinity, ...cants(state, lib, seat, 'blockMany').map(({ rule }) => rule.limitPerTurn ?? 0));

/** What the reductions in force, and the spell's own, ask it to target on the battlefield: asked before the targets are chosen, to say how large X may be. */
export function reductionTargets(state: GameState, lib: CardLibrary, spell: Derived, caster: Seat): ((x: Derived) => boolean)[] {
  const out: ((x: Derived) => boolean)[] = [];
  const add = (rule: Rule<'costChange'>, controller: Seat, source: ObjId | null): void => {
    const want = rule.reduce ? rule.targets : undefined;
    if (want) out.push((x) => x.zone === 'battlefield' && matchesFilter(state, want, x, { controller, source }));
  };
  for (const f of rulesInForce(state, lib)) if (f.rule.k === 'costChange' && !f.rule.self) add(f.rule, f.controller, f.source);
  for (const a of spell.abilities) if (a.ir.kind === 'static') for (const m of a.ir.mods) if ('rule' in m && m.rule.k === 'costChange' && m.rule.self) add(m.rule, caster, spell.id);
  return out;
}

/** What a cost change counts of the spell itself, or of who casts it (Quantity ofSpell). */
function ofSpell(state: GameState, lib: CardLibrary, q: Extract<Quantity, { ofSpell: unknown }>, d: Derived, caster: Seat, source: ObjId | null): number {
  if (q.ofSpell === 'named') return (state.zones.graveyard[caster] ?? []).filter((id) => d.name !== '' && chars(state, lib, id).name === d.name).length;
  if (q.ofSpell === 'casters') return tally(allChars(state, lib, 'battlefield').filter((x) => x.controller === caster && matchesFilter(state, q.filter, x, { controller: caster, source })));
  if (q.ofSpell === 'targets') {
    const fit = (x: Derived): boolean => x.zone === 'battlefield' && matchesFilter(state, q.filter, x, { controller: caster, source });
    const aims = findObject(state, d.id)?.stack?.targets;
    if (aims) return new Set(aims.flat().flatMap((t) => ('obj' in t && findObject(state, t.obj) && fit(chars(state, lib, t.obj)) ? [t.obj] : []))).size;
    // Before it is cast nobody knows what it will target: as many as it could, and there are (CR 601.2c, 601.2f).
    const room = d.abilities.reduce((n, a) => n + (a.ir.kind === 'spell' ? [...JSON.stringify(a.ir.effect).matchAll(/"t":"target","i":(\d+)/g)].reduce((s, m) => s.add(m[1] as string), new Set<string>()).size : 0), 0);
    return Math.min(room, tally(allChars(state, lib, 'battlefield').filter(fit)));
  }
  const seen = source === null ? [] : (linkedValues(state, lib, source, { linkedTo: 'exiled', zone: 'exile' }) ?? []).flatMap((v) => v.types);
  return new Set(d.types.filter((t) => seen.includes(t))).size;
}

/** A symbol so many times: a stack can make a spell cost millions of {G} more, and as many less (costs.ts counts them, and never writes them out). */
export interface Repeated { s: CostSymbol; times: number }
/** What changes the cost of a spell: the mana added, the mana taken off, each in the order it applies, and each change in words for the pay prompt. */
export interface CostChanges { add: Repeated[]; reduce: Repeated[]; notes: string[];
  /** Additional costs that are not mana ("cost an additional 3 life to cast"). */
  parts?: CostPart[];
  /** Reductions that take off colored mana only ("this effect reduces only the amount of colored mana you pay"). */
  colored?: Repeated[];
  /** What its caster may still take for life, before saying so (lifeForLess.ts). */
  offers?: { /** Which offer of which permanent it is: what StackData.lifeFor names. */ key: string; source: ObjId; name: string; life: number; less: string }[];
  /** The least mana the spell costs, once everything else is counted. */
  least?: number }

const symbolWords = (s: CostSymbol): string =>
  s.kind === 'generic' ? '{' + s.n + '}' : s.kind === 'color' ? '{' + s.c + '}' : s.kind === 'colorless' ? '{C}' : s.kind === 'snow' ? '{S}' : s.kind === 'x' ? '{X}' : 'mana';

/**
 * The cost changes that apply to a spell as its total cost is worked out (CR 601.2f): static
 * abilities of permanents (with their conditions), the spell's own ("~ costs {1} less to cast for
 * each ...", CR 113.6d) and those a resolved effect made for the turn. d: the spell (or the card
 * about to be cast, for the question whether it could be paid); caster: who casts it; targets:
 * how many targets it has ("for each target beyond the first").
 */
export function spellCostChanges(state: GameState, lib: CardLibrary, d: Derived, caster: Seat, targets: number): CostChanges {
  const found: CostChanges = { add: [], reduce: [], notes: [] };
  /** How often an offer with these words came from this permanent already: one with the same ability twice makes two offers. */
  const before = new Map<string, number>();
  const take = (rule: Rule<'costChange'>, controller: Seat, source: ObjId | null, name: string, many = 1): void => {
    let times = many;
    if (rule.per !== undefined) {
      const n = typeof rule.per === 'object' && 'happened' in rule.per && rule.per.who === 'thatPlayer' ? happened(state, rule.per.happened, 'you', caster)
        : typeof rule.per === 'object' && 'ofSpell' in rule.per ? ofSpell(state, lib, rule.per, d, caster, source) : counted(state, lib, rule.per, controller, source, targets);
      // An amount the engine cannot work out changes nothing, and says so: never a guess.
      if (n === null) { found.notes.push('A cost change of ' + name + ' could not be worked out: adjust the payment with a fix.'); return; }
      times = Math.min(rule.most ?? Infinity, Math.max(0, Math.floor(n))) * many;
    }
    if (times === 0) return;
    if (rule.forLife !== undefined) {
      // Each of a stack is an offer of its own, for its own life.
      const one = times / many;
      if (source === null) return;
      const said = findObject(state, d.id)?.stack?.lifeFor;
      const words = source + '/' + JSON.stringify(rule);
      before.set(words, (before.get(words) ?? 0) + 1);
      const key = words + '#' + before.get(words);
      const taken = (said ?? []).filter((k) => k === key).length;
      if (said !== undefined && taken === 0) return;
      // Before its caster has said, it could be cast for less if the life is there (CR 119.4).
      if (said === undefined && (playerOf(state, caster).life < rule.forLife || lifeLocked(state, lib, caster, 'lose', 'payment') || lifeBarred(state, lib))) return;
      const open = Math.min(many, MAX_OFFERS, rule.forLife > 0 ? Math.floor(playerOf(state, caster).life / rule.forLife) : many);
      if (said === undefined) for (let i = 0; i < open; i++) (found.offers ??= []).push({ key, source, name, life: rule.forLife, less: rule.delta.map(symbolWords).join('') });
      else (found.parts ??= []).push({ k: 'life', n: rule.forLife * taken });
      times = one * (said === undefined ? open : taken);
    }
    if (rule.life !== undefined) {
      (found.parts ??= []).push({ k: 'life', n: rule.life * times });
      found.notes.push(rule.life * times + ' life more' + (name === '' ? '' : ' (' + name + ')'));
      return;
    }
    const into = rule.reduce ? (rule.coloredOnly ? (found.colored ??= []) : found.reduce) : found.add;
    let generic = 0;
    for (const s of rule.delta) {
      if (s.kind === 'generic') generic += s.n * times;
      else into.push({ s: clone(s), times });
    }
    if (generic > 0) into.push({ s: { kind: 'generic', n: generic }, times: 1 });
    const words = (generic > 0 ? '{' + generic + '}' : '') + rule.delta.filter((s) => s.kind !== 'generic').map((s) => symbolWords(s).repeat(Math.min(times, MAX_POOL))).join('');
    found.notes.push(words + (rule.reduce ? ' less' : ' more') + (rule.coloredOnly ? ', colored mana only' : '') + (name === '' ? '' : ' (' + name + ')'));
  };
  /** The two narrowings that look at the spell itself: where it is cast from, and what it targets. */
  const narrowed = (rule: Rule<'costChange'>, controller: Seat, source: ObjId | null): boolean => {
    const o = findObject(state, d.id);
    if (rule.notOwnTurn && caster === state.turn.active) return false;
    if (rule.by && o?.stack?.way?.tag !== rule.by) return false;
    if (rule.from && !(o && rule.from.includes(o.stack?.castFrom ?? o.zone))) return false;
    if (!rule.targets) return true;
    // Before it is cast nobody knows what it will target: it could be paid for if a target that makes it cheaper is there (CR 601.2c, 601.2f).
    const zone = rule.targets.zone === 'stack' ? 'stack' : 'battlefield';
    if (!o?.stack) return rule.reduce && /"t":"target"/.test(JSON.stringify(d.abilities.map((a) => a.ir))) && allChars(state, lib, zone).some((x) => matchesFilter(state, rule.targets as ObjectFilter, x, { controller, source }, lib));
    return o.stack.targets.some((list) => list.some((t) => {
      const x = 'obj' in t && findObject(state, t.obj) ? chars(state, lib, t.obj) : null;
      return x !== null && x.zone === zone && matchesFilter(state, rule.targets as ObjectFilter, x, { controller, source }, lib);
    }));
  };
  for (const f of rulesInForce(state, lib)) {
    const rule = f.rule;
    if (rule.k === 'leastCost' && rule.n > (found.least ?? 0)) { found.least = rule.n; found.notes.push('no less than {' + rule.n + '} (' + f.name + ')'); }
    if (rule.k !== 'costChange' || rule.self) continue;
    const who = f.seats !== null ? f.seats.includes(caster) : rule.who === 'you' ? caster === f.controller : rule.who === 'eachOpponent' ? caster !== f.controller : rule.who === 'eachPlayer';
    if (!who || !fits(state, rule.spells, { ...d, controller: caster }, f, lib)) continue;
    // "Spells you cast that target the chosen player": the player chosen for the source is among the spell's targets (CR 601.2c, 614.12).
    if (rule.targetsChosenPlayer && !targetsChosen(state, d.id, f.source)) continue;
    // "Spells that target ~": the source of the rule is among the spell's targets.
    if (rule.targetsSelf && !(f.source !== null && (findObject(state, d.id)?.stack?.targets ?? []).some((list) => list.some((t) => 'obj' in t && t.obj === f.source)))) continue;
    if (rule.targetsAttached) {
      const on = f.source === null ? null : findObject(state, f.source)?.attachedTo ?? null;
      if (!on || !(findObject(state, d.id)?.stack?.targets ?? []).some((list) => list.some((t) => sameTarget(t, on)))) continue;
    }
    if (rule.targetsYours && !(findObject(state, d.id)?.stack?.targets ?? []).some((list) => list.some((t) => ('player' in t ? t.player === f.controller
      : allChars(state, lib, 'battlefield').some((x) => x.id === t.obj && x.controller === f.controller))))) continue;
    if (!narrowed(rule, f.controller, f.source)) continue;
    if (rule.targetsA && !(findObject(state, d.id)?.stack?.targets ?? []).some((list) => list.some((t) => 'obj' in t && findObject(state, t.obj)?.zone === 'battlefield' && fits(state, rule.targetsA, chars(state, lib, t.obj), f)))) continue;
    if (rule.nth !== undefined) {
      const before = castThisTurn(state, caster, rule.spells);
      if (before === null || before !== rule.nth - 1) continue;
    }
    take(rule, f.controller, f.source, f.name, rule.targetsSelf ? 1 : f.many);
  }
  // CR 113.6d: what the spell says of its own cost.
  for (const a of d.abilities) {
    if (a.ir.kind !== 'static') continue;
    if (a.ir.cond && condition(state, lib, a.ir.cond, { controller: caster, source: d.id }) !== true) continue;
    for (const mod of a.ir.mods) if ('rule' in mod && mod.rule.k === 'costChange' && mod.rule.self && narrowed(mod.rule, caster, d.id)) take(mod.rule, caster, d.id, '');
  }
  return found;
}
