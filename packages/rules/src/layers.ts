// The layer system (CR 613): continuous effects applied to derived characteristics.
//
// Stage 1 scope: the stored effects in GameState.effects (resolved spells and abilities, and fixes).
// Statics derived from permanents arrive in Stage 5 and plug in at planEffects(). Supported:
// layer 1 copy and face-down (CR 613.2), 2 control, 4 types, 5 colors, 6 abilities, 7a-7d power and
// toughness with counters. Layer 3 (text changes) has no Modification and is skipped.
//
// Dependency (CR 613.8): within a layer an effect waits for the effects it depends on, where
// applying one would change which objects the other applies to, or (layer 6) would remove the
// static ability the other comes from (orderLayer). A loop of such effects is applied in
// timestamp order (CR 613.8b) and the objects it touches get Derived.partial = true ("check
// this"), as do the few orders the engine does not keep (a keyword counter against "loses all
// abilities"). An effect that changes WHAT another does (an amount counted from the board) is
// not looked for: statics.ts counts from copiable values.
import { once } from './asking.js';
import type { Color } from '@proxytable/shared';
import type { LayersModule } from './contracts.js';
import type { AbilityIR, Comparison, KeywordId, ObjectFilter, Quantity } from './ir.js';
import { BASIC_LAND_MANA, keywordAbility, LAND_SUBTYPES, OTHER_SUBTYPES, subtypeStays, tapForMana } from './ir.js';
import { clone } from './clone.js';
import { laterEnds } from './later.js';
import type { CardLibrary } from './library.js';
import { copiedValues, manaValueOf, ownDoors } from './library.js';
import type { ContinuousEffect, CopiableValues, Derived, DerivedAbility, GameObject, GameState, Layer, Modification, ObjId, Seat } from './state.js';
import { findObject, hasSubtype, LAYERS, STEPS, tally } from './state.js';
import type { StaticInfo } from './statics.js';
import { grantedStaticEffects, staticEffects, staticInfo } from './statics.js';
import type { FilterEnv } from './filterMore.js';
import { countersAmong, hasMore, matchesMore, kindOnStack } from './filterMore.js';
import { chosenFor, chosenOf } from './chosen.js';
import { linkedValues } from './linked.js';
import { countsParty, partySize } from './kinds.js';
import { creatureTypesOf, everyCreatureType, shareCreatureType } from './creatureTypes.js';
import { expandKeywords } from './builtin.js';
import { applyBestow } from './bestow.js';
import { givenPartWorks } from './effects/automatic.js';
import { keywordCounterAbilities } from './keywordCounters.js';

// ---------------------------------------------------------------------------------------------
// Building blocks shared with characteristics.ts
// ---------------------------------------------------------------------------------------------

const COLOR_ORDER: readonly Color[] = ['W', 'U', 'B', 'R', 'G'];
export const sortColors = (colors: readonly Color[]): Color[] => COLOR_ORDER.filter((c) => colors.includes(c));

function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const key of Object.keys(value)) deepFreeze((value as Record<string, unknown>)[key]);
  }
  return value;
}

/** The intrinsic mana ability of each basic land type (CR 305.6), built once and frozen: derived abilities share them. */
const INTRINSIC: Readonly<Record<string, DerivedAbility>> = deepFreeze(Object.fromEntries(
  Object.entries(BASIC_LAND_MANA).map(([subtype, color]) => [subtype, { ir: tapForMana(color), origin: { k: 'intrinsic', subtype } } as DerivedAbility]),
));

/** The intrinsic abilities of a land's basic land types, once each, in subtype order (CR 305.6). */
export function intrinsicAbilities(d: Pick<Derived, 'types' | 'subtypes'>): DerivedAbility[] {
  if (!d.types.includes('land')) return [];
  const out: DerivedAbility[] = [];
  for (const subtype of d.subtypes) {
    const ability = Object.hasOwn(INTRINSIC, subtype) ? INTRINSIC[subtype] : undefined;
    if (ability && !out.includes(ability)) out.push(ability);
  }
  return out;
}

/** The keywords among a list of abilities, once each, in order. */
export function keywordsOf(abilities: readonly DerivedAbility[]): KeywordId[] {
  const out: KeywordId[] = [];
  for (const a of abilities) if (a.ir.kind === 'keyword' && !out.includes(a.ir.kw)) out.push(a.ir.kw);
  return out;
}

/**
 * Sets the copiable characteristics of d from values (CR 707.2): name, cost, colors, types,
 * printed power, toughness and loyalty, and the abilities: printed, then the intrinsic ones.
 * Never changes the arrays it is given; the arrays it stores are new.
 */
export function setCopiable(d: Derived, v: CopiableValues): void {
  d.name = v.name;
  d.manaCost = v.manaCost.slice();
  if (v.zeroCost) d.zeroCost = true; else delete d.zeroCost;
  d.manaValue = manaValueOf(v.manaCost);
  d.colors = v.colors.slice();
  d.supertypes = v.supertypes.slice();
  d.types = v.types.slice();
  d.subtypes = v.subtypes.slice();
  d.power = v.power?.n ?? null;
  d.toughness = v.toughness?.n ?? null;
  d.basePower = d.power;
  d.baseToughness = d.toughness;
  d.loyalty = v.loyalty?.n ?? null;
  d.abilities = [...v.abilities.map((ir, index): DerivedAbility => ({ ir, origin: { k: 'printed', index } })), ...intrinsicAbilities(d)];
  d.keywords = keywordsOf(d.abilities);
}

/** A face-down permanent or spell has only the characteristics of CR 708.2: a colorless, nameless 2/2 creature. */
export function applyFaceDown(d: Derived, as?: GameObject['downAs']): void {
  d.name = '';
  d.manaCost = [];
  delete d.zeroCost;
  d.manaValue = 0;
  d.colors = [];
  d.supertypes = [];
  d.types = [...(as?.types ?? []), ...(as?.noCreature ? [] : ['creature' as const])];
  d.subtypes = [...(as?.subtypes ?? [])];
  d.power = d.basePower = as?.noCreature ? null : as?.power ?? 2;
  d.toughness = d.baseToughness = as?.noCreature ? null : as?.toughness ?? 2;
  d.loyalty = null;
  d.abilities = intrinsicAbilities(d);   // of a basic land type (CR 305.6)
  d.keywords = [];
}

// ---------------------------------------------------------------------------------------------
// Which effects apply: durations (CR 611.2) and sets (CR 611.2c)
// ---------------------------------------------------------------------------------------------

/**
 * Whether a stored effect still applies right now. Only data is read: the turn, the step, the
 * creator's last turn and whether the source still exists (an object that changed zones has a new
 * id, so "the same object" is "the same id", CR 400.7). The modules that end effects (turn.ts
 * at cleanup, zones.ts) may also remove them; this makes a late removal harmless.
 */
export function effectActive(state: GameState, e: ContinuousEffect): boolean {
  const dur = e.duration;
  if (typeof dur === 'object') {
    // A later turn of one player (later.ts); turn.ts ends it at the moment itself.
    if ('untilTurnOf' in dur) return !laterEnds(state, dur);
    // CR 500.4: ends as that step of that turn ends.
    if (state.turn.number !== dur.turn) return state.turn.number < dur.turn;
    return STEPS.indexOf(state.turn.step) <= STEPS.indexOf(dur.untilStep);
  }
  switch (dur) {
    case 'permanent': return true;
    // CR 514.2: it lasts through the turn it was created on.
    case 'untilEOT': return state.turn.number <= e.createdTurn;
    // CR 800.4m: until the controller's next turn begins; lastTurn is the number of their latest turn.
    case 'untilYourNextTurn': return (state.players[e.controller]?.lastTurn ?? 0) <= e.createdTurn;
    // CR 611.2b: no source, no effect.
    case 'whileSource': return e.source !== null && findObject(state, e.source) !== undefined;
    case 'whileAttached': {
      const source = e.source === null ? undefined : findObject(state, e.source);
      const to = source?.attachedTo;
      if (!to) return false;
      return !('locked' in e.affected) || ('obj' in to && e.affected.locked.includes(to.obj));
    }
  }
}

const compare = (cmp: Comparison, a: number, b: number): boolean => {
  switch (cmp) {
    case '<': return a < b;
    case '<=': return a <= b;
    case '=': return a === b;
    case '>=': return a >= b;
    case '>': return a > b;
    case '!=': return a !== b;
  }
};

/**
 * Whether a derived object matches a filter (every field given must hold). controller is who the
 * filter's "you" is; source is the object "other" and "nameIsSelf" refer to. Reads d as it is NOW,
 * which is why layers re-evaluate filters at each effect (CR 613.5). Zone defaults to the battlefield.
 */
export function matchesObjectFilter(state: GameState, f: ObjectFilter, d: Derived, controller: Seat, source: ObjId | null, env?: FilterEnv): boolean {
  if (d.zone !== (f.zone ?? 'battlefield')) return false;
  if (d.zone === 'stack' && !kindOnStack(state, f, d)) return false;
  return matchBody(state, f, d, controller, source, env);
}

/** matchesObjectFilter without the zone: for objects that are judged as they would be elsewhere (a spell, a card entering). */
export function matchBody(state: GameState, f: ObjectFilter, d: Derived, controller: Seat, source: ObjId | null, env?: FilterEnv): boolean {
  if (f.types && !f.types.some((t) => d.types.includes(t))) return false;
  if (f.allTypes && !f.allTypes.every((t) => d.types.includes(t))) return false;
  if (f.allSubtypes && !f.allSubtypes.every((s) => hasSubtype(d, s))) return false;
  if (f.subtypes && !f.subtypes.some((s) => hasSubtype(d, s))) return false;
  if (f.supertypes && !f.supertypes.some((s) => d.supertypes.includes(s))) return false;
  if (f.colors && !f.colors.some((c) => d.colors.includes(c))) return false;
  if (f.colorless && d.colors.length > 0) return false;
  if (f.controller === 'you' && d.controller !== controller) return false;
  if (f.controller === 'opponent' && d.controller === controller) return false;
  // Only a spell or ability on the stack knows who "defending player" and "that player" are (casting.ts, effects.ts).
  if (f.controller === 'defendingPlayer' || f.controller === 'thatPlayer' || f.controller === 'controllerOfIt') return false;
  if (f.ofSeat !== undefined && d.controller !== f.ofSeat) return false;
  if (f.tapped !== undefined && d.tapped !== f.tapped) return false;
  if (f.other && d.id === source) return false;
  if (f.nameIsSelf && d.id !== source) return false;
  if (f.token !== undefined && (d.kind === 'token') !== f.token) return false;
  if (f.commander !== undefined && d.commander !== f.commander) return false;
  if (f.owner === 'you' && (state.objects[d.id]?.owner ?? d.owner) !== controller) return false;
  if (f.owner === 'thatPlayer' && (state.objects[d.id]?.owner ?? d.owner) !== env?.that?.()) return false;
  if (f.keyword && !d.keywords.includes(f.keyword)) return false;
  if (f.power && (d.power === null || !compare(f.power[0], d.power, f.power[1]))) return false;
  if (f.toughness && (d.toughness === null || !compare(f.toughness[0], d.toughness, f.toughness[1]))) return false;
  if (f.manaValue && !compare(f.manaValue[0], d.manaValue, f.manaValue[1])) return false;
  if (f.name !== undefined && d.name.toLowerCase() !== f.name.toLowerCase()) return false;
  // Of what has left the battlefield: whether it was attacking as it left (CR 608.2h).
  if (f.attacking !== undefined && (d.leftAttacking === true || (state.turn.combat?.attackers.some((a) => a.id === d.id) ?? false)) !== f.attacking) return false;
  if (f.blocking !== undefined && (d.leftBlocking === true || (state.turn.combat?.blockers.some((b) => b.id === d.id) ?? false)) !== f.blocking) return false;
  if (f.blocked !== undefined && state.turn.combat?.attackers.find((a) => a.id === d.id)?.blocked !== f.blocked) return false;
  if (f.plain && d.abilities.length > 0) return false;
  if (f.not && matchBody(state, f.not, d, controller, source, env)) return false;
  // Counters, damage, attachments, combat and comparisons with another object (filterMore.ts).
  if (hasMore(f) && !matchesMore(state, f, d, source, env, (g, o = d) => matchBody(state, g, o, controller, source, env), controller)) return false;
  return true;
}

// ---------------------------------------------------------------------------------------------
// Dependency (CR 613.8): what an effect reads and writes
// ---------------------------------------------------------------------------------------------

const TYPES = 1, SUBTYPES = 2, SUPERTYPES = 4, COLORS = 8, ABILITIES = 16, POWER = 32, TOUGHNESS = 64, CONTROLLER = 128, NAME = 256, VALUE = 512;

/** "Equipment attached to creatures you control": what the host is, or whose, decides (CR 301.5, 303.4). */
const asksHost = (f: ObjectFilter): boolean => f.attachedTo === 'yourCreature' || f.attachedTo === 'yourPermanent' || f.attachedTo === 'creature' || f.attachedTo === 'land';
/** The characteristics a filter looks at. */
function readsOf(f: ObjectFilter): number {
  let m = 0;
  if (f.types) m |= TYPES;
  if (f.subtypes) m |= SUBTYPES;
  if (f.supertypes) m |= SUPERTYPES;
  if (f.colors || f.colorless) m |= COLORS;
  if (f.controller === 'you' || f.controller === 'opponent') m |= CONTROLLER;
  if (f.keyword || f.plain) m |= ABILITIES;
  if (f.power) m |= POWER;
  if (f.toughness) m |= TOUGHNESS;
  if (f.manaValue) m |= VALUE;
  if (f.name !== undefined) m |= NAME;
  if (f.colorCount) m |= COLORS;
  if (f.powerVs) m |= POWER | TOUGHNESS;
  if (f.sameNameAsSource) m |= NAME;
  if (f.loneName || f.unlikeYourAuras) m |= NAME | CONTROLLER;
  // (What it is attached to is asked for its types and its controller.)
  if (asksHost(f)) m |= TYPES | (f.attachedTo === 'yourCreature' || f.attachedTo === 'yourPermanent' ? CONTROLLER : 0);
  if (f.kinOf) m |= f.kinOf.reduce((n, g) => n | readsOf(g), TYPES | SUBTYPES);
  for (const g of f.anyOf ?? []) m |= readsOf(g);
  if (f.not) m |= readsOf(f.not);
  return m;
}
/** Whether a filter looks at other permanents than the one it judges: "that doesn't have the same name as another permanent you control", "attached to a creature you control". */
const asksOthers = (f: ObjectFilter): boolean => asksHost(f) || f.loneName === true || f.unlikeYourAuras === true || f.kinOf !== undefined || (f.anyOf ?? []).some(asksOthers) || (f.not !== undefined && asksOthers(f.not));
const readsAffected = (a: ContinuousEffect['affected']): number => ('filter' in a ? readsOf(a.filter) | (a.fits ? readsOf(a.fits) : 0) : 0);

/** "For each other creature that shares a creature type with it", "for each Equipment attached to it": counted anew for each permanent (Quantity ofEach). "For each creature in your party": of what the creatures are once the layers of types are done (CR 613.4, 700.8). */
const countsBoard = (q: Quantity | null): boolean => typeof q === 'object' && q !== null && (countsParty(q) || ('ofEach' in q ? q.ofEach === 'kin' || q.ofEach === 'attached' || q.ofEach === 'others' : 'times' in q && countsBoard(q.of)));
const asksBoard = (m: Modification): m is Extract<Modification, { k: 'addPT' | 'setPT' }> => (m.k === 'addPT' || m.k === 'setPT') && (countsBoard(m.power) || countsBoard(m.toughness));
function boardCount(pass: Pass, e: ContinuousEffect, d: Derived, q: Quantity): Quantity {
  if (typeof q !== 'object') return q;
  if ('party' in q) return partySize(pass.bf.filter((x) => x.controller === e.controller && x.types.includes('creature')));
  if ('times' in q) return countsBoard(q) ? { ...q, of: boardCount(pass, e, d, q.of) } : q;
  if (!('ofEach' in q) || (q.ofEach !== 'kin' && q.ofEach !== 'attached' && q.ofEach !== 'others')) return q;
  const mine = q.ofEach === 'kin' ? (x: Derived) => x.id !== d.id && shareCreatureType(x, d) : q.ofEach === 'others' ? (x: Derived) => x.id !== d.id : (x: Derived) => x.attachedTo !== null && 'obj' in x.attachedTo && x.attachedTo.obj === d.id;
  const found = pass.bf.filter((x) => mine(x) && matchesObjectFilter(pass.state, q.filter, x, e.controller, e.source, pass.env));
  const kind = q.ofEach === 'others' ? q.counters : undefined;
  return kind === undefined ? tally(found) : countersAmong(found.flatMap((x) => pass.state.objects[x.id] ?? []), kind);
}

/** The characteristics a modification changes. */
function writesOf(m: Modification): number {
  switch (m.k) {
    case 'copy': return TYPES | SUBTYPES | SUPERTYPES | COLORS | ABILITIES | POWER | TOUGHNESS | NAME | VALUE;
    case 'control': return CONTROLLER;
    case 'setName': return NAME;
    case 'setTypes': return (m.types ? TYPES | SUBTYPES : 0) | (m.subtypes ? SUBTYPES : 0) | (m.supertypes ? SUPERTYPES : 0);
    case 'everyCreatureType': return SUBTYPES;
    case 'asLastExiled': return m.what === 'size' ? POWER | TOUGHNESS : SUBTYPES;
    case 'addTypes': return (m.types.length ? TYPES : 0) | (m.subtypes.length || m.chosen ? SUBTYPES : 0) | (m.supertypes.length ? SUPERTYPES : 0);
    case 'removeTypes': return (m.types.length ? TYPES : 0) | (m.subtypes.length ? SUBTYPES : 0) | (m.supertypes.length ? SUPERTYPES : 0);
    case 'setColors':
    case 'addColors': return COLORS;
    case 'addLinkedActivated':
    case 'addActivatedOf':
    case 'addKeywordsOf':
    case 'addAbilities':
    case 'removeAbilities': return ABILITIES;
    case 'noManaCost': return 0;
    case 'setPT': return (m.power !== null ? POWER : 0) | (m.toughness !== null ? TOUGHNESS : 0);
    case 'addPT':
    case 'noIncrease':
    case 'switchPT': return POWER | TOUGHNESS;
  }
}

interface Prepared {
  e: ContinuousEffect;
  reads: number;
  writes: number;
  /** From a static ability: which one of its source, and the first layer it works in (statics.ts). */
  from: StaticInfo | null;
  /** The locked list for looking up, made when it is first asked of a long one. */
  ids?: Set<ObjId>;
  /**
   * One effect with parts in several places ("each noncreature artifact is a 2/2 artifact creature"), whose description
   * those parts may change: the same words for all of its parts. What it began to apply to, the later parts go on with (CR 613.6).
   */
  one?: string;
}

/** The active effects by layer (index in LAYERS), and what the layers must know to order them. */
interface Plan {
  lists: Prepared[][];
  /** Layers in which the order may not be timestamp order: an effect there may depend on another (CR 613.8). */
  ordered: boolean[];
  /**
   * The answer for one permanent needs the others: the order of dependent effects is one order
   * for the whole battlefield, and whether a static ability still exists is a fact about its source.
   */
  whole: boolean;
}

/** "Has all activated abilities of ...": it depends on every effect that gives or takes abilities (CR 613.8a), so it waits for them. */
const waitsForAll = (m: Modification): boolean => m.k === 'addActivatedOf';
/** What such an effect gives now: the activated abilities of the permanents it names, as the layer has left them, and those its keywords stand for (crew, level up: made for good only after the layers, builtin.ts). */
function activatedNow(pass: Pass, e: ContinuousEffect, d: Derived): Modification {
  const m = e.modify;
  if (m.k !== 'addActivatedOf' || m.of === 'topCard') return m;
  const of = m.of;
  const theirs = pass.bf.filter((x) => x.id !== d.id && matchesObjectFilter(pass.state, of, x, e.controller, e.source, pass.env)).flatMap((x) => { const whole = { ...x }; expandKeywords(whole); return whole.abilities.map((a) => a.ir); });
  return { k: 'addAbilities', abilities: theirs.filter((a) => a.kind === 'activated' && (m.only === undefined || a.loyalty !== undefined || a.loyaltyX !== undefined) && !(m.except === 'mana' && a.mana) && !(m.except === 'loyalty' && (a.loyalty !== undefined || a.loyaltyX !== undefined))) };
}

const asksQuality = (m: Modification): boolean => m.k === 'addAbilities' && m.abilities.some((a) => a.kind === 'keyword' && a.quality !== undefined);
/** "Protection from each of its colors": what is given to d, with the quality as it is now (KeywordQuality). Colors are settled before layer 6 (CR 613.1e-f). */
function withQualities(pass: Pass, e: ContinuousEffect, d: Derived): Modification {
  if (e.modify.k !== 'addAbilities') return e.modify;
  const among = (f: ObjectFilter): Derived[] => pass.bf.filter((x) => matchesObjectFilter(pass.state, f, x, e.controller, e.source, pass.env));
  return { k: 'addAbilities', abilities: e.modify.abilities.flatMap((a): AbilityIR[] => {
    if (a.kind !== 'keyword' || a.quality === undefined) return [a];
    const { quality: q, ...plain } = a;
    const from = (...filters: ObjectFilter[]): AbilityIR[] => filters.map((filter) => ({ ...plain, filter }));
    const colors = (cs: readonly Color[]): AbilityIR[] => (cs.length === 0 ? [] : from({ colors: [...new Set(cs)] }));
    switch (q.k) {
      case 'itsColors': return colors(d.colors);
      case 'colorsAmong': return colors(among(q.of).flatMap((x) => x.colors));
      case 'manaValuesAmong': return from(...[...new Set(among(q.of).map((x) => x.manaValue))].map((n) => ({ manaValue: ['=', n] as [Comparison, number] })));
      case 'exiledTypes': {
        const types = [...new Set((e.source === null ? null : linkedValues(pass.state, pass.env.lib, e.source, { zone: 'exile', linkedTo: 'exiled' }))?.flatMap((v) => v.types) ?? [])];
        return types.length === 0 ? [] : from({ types });
      }
      case 'chosenPlayer': { const seat = chosenFor(pass.state, e.source).player; return seat === undefined ? [] : from({ ofSeat: seat }); }
    }
  }) };
}

/** CR 613.3: characteristic-defining abilities first, then timestamp order (CR 613.7), ties by id. */
const byTimestamp = (a: Prepared, b: Prepared): number =>
  Number(waitsForAll(a.e.modify)) - Number(waitsForAll(b.e.modify)) ||
  Number(b.e.cda) - Number(a.e.cda) || a.e.timestamp - b.e.timestamp || (a.e.id < b.e.id ? -1 : a.e.id > b.e.id ? 1 : 0);

const LAYER_6 = LAYERS.indexOf('6');
const removesAll = (m: Modification): boolean => m.k === 'removeAbilities' && m.which === 'all';
/** A static ability that changes characteristics (CR 613.1), as opposed to one that changes rules (CR 613.11). */
const changesCharacteristics = (a: AbilityIR): boolean =>
  a.kind === 'static' && (a.zone === undefined || a.zone === 'battlefield') && a.mods.some((m) => !('rule' in m));
/** Whether the engine applies such an ability when a permanent is given it (applyGranted): each part of it is one it can. */
const grantedStaticApplies = (a: AbilityIR): boolean => a.kind !== 'static' || a.mods.every(givenPartWorks);

/**
 * The active effects by layer (index in LAYERS): those from characteristic-defining abilities
 * first (ContinuousEffect.cda, CR 613.3), then timestamp order (CR 613.7), ties broken by id so
 * the order never depends on how effects are stored. A setPT with cda is filed under layer 7a
 * whatever its layer field says (CR 613.4a).
 *
 * ordered: a layer where an effect's filter reads a characteristic that another effect of the
 * layer writes, or (layer 6) where abilities are removed while static abilities make effects
 * there. Only in such a layer is dependency looked for (orderLayer); elsewhere timestamp order
 * is the order.
 */
function planEffects(state: GameState, lib: CardLibrary, derived: readonly ContinuousEffect[]): Plan {
  const lists: Prepared[][] = LAYERS.map(() => []);
  let grants = false;
  let removes = false;
  let statics = false;
  let gathers = false;
  for (const e of [...state.effects, ...derived]) {
    if (e.origin !== 'static' && !effectActive(state, e)) continue;
    const layer: Layer = e.cda && e.modify.k === 'setPT' ? '7a' : e.layer;
    const list = lists[LAYERS.indexOf(layer)];
    if (!list) continue;
    const from = e.origin === 'static' ? staticInfo(e) : null;
    // CR 731.2a: what merged with a permanent after it became a copy is there besides: worked out for each such permanent.
    const merged = e.modify.k === 'copy' && 'locked' in e.affected ? e.affected.locked.filter((id) => findObject(state, id)?.copiedAt?.[e.id] !== undefined) : [];
    if (merged.length > 0 && e.modify.k === 'copy' && 'locked' in e.affected) {
      const { values } = e.modify;
      for (const id of merged) list.push({ e: { ...e, affected: { locked: [id] }, modify: { k: 'copy', values: copiedValues(state, lib, findObject(state, id)!, e.id, values) } }, reads: 0, writes: writesOf(e.modify), from });
      const others = e.affected.locked.filter((id) => !merged.includes(id));
      if (others.length > 0) list.push({ e: { ...e, affected: { locked: others } }, reads: 0, writes: writesOf(e.modify), from });
      continue;
    }
    // A copy of a Room has the doors it has unlocked itself (CR 709.5, 707.2).
    const target = e.modify.k === 'copy' && e.modify.values.room !== undefined && 'locked' in e.affected ? findObject(state, e.affected.locked[0]!) : undefined;
    const shown = target && e.modify.k === 'copy' ? { ...e, modify: { k: 'copy' as const, values: ownDoors(lib, target, e.modify.values) } } : e;
    list.push({ e: shown, reads: readsAffected(e.affected), writes: writesOf(e.modify), from });
    if (e.modify.k === 'addAbilities' && e.modify.abilities.some(changesCharacteristics)) grants = true;
    if (removesAll(e.modify)) removes = true;
    if (waitsForAll(e.modify) || asksQuality(e.modify) || asksBoard(e.modify) || ('filter' in e.affected && asksOthers(e.affected.filter)) || (e.affected.fits && asksOthers(e.affected.fits))) gathers = true;
    if (from !== null && from.first >= LAYER_6) statics = true;
  }
  const parts = new Map<string, Prepared[]>();
  for (const p of lists.flat()) {
    if (p.reads === 0 || p.from === null || p.from.index === null || !('filter' in p.e.affected)) continue;
    const key = p.e.source + '/' + p.from.index + '/' + JSON.stringify(p.e.affected.filter);
    const had = parts.get(key);
    if (had) had.push(p); else parts.set(key, [p]);
  }
  for (const [key, all] of parts) if (all.length > 1) for (const p of all) p.one = key;
  const ordered = lists.map((list, index) => {
    list.sort(byTimestamp);
    if (index === LAYER_6 && removes && list.some((p) => p.from !== null && p.from.first >= LAYER_6)) return true;
    return list.some((p) => p.reads !== 0 && list.some((q) => q !== p && (p.reads & q.writes) !== 0));
  });
  return { lists, ordered, whole: gathers || grants || (removes && statics) || ordered.some((x) => x) };
}

// ---------------------------------------------------------------------------------------------
// Applying one modification
// ---------------------------------------------------------------------------------------------

const union = <T>(a: readonly T[], b: readonly T[]): T[] => [...a, ...b.filter((x, i) => !a.includes(x) && b.indexOf(x) === i)];
const without = <T>(a: readonly T[], b: readonly T[]): T[] => a.filter((x) => !b.includes(x));
const unique = <T>(a: readonly T[]): T[] => a.filter((x, i) => a.indexOf(x) === i);

/** A number from a Quantity. Stage 1 stores fixed numbers only (CR 611.2d); anything else counts as 0 and flags the object. */
function number_(q: Quantity, d: Derived): number {
  if (typeof q === 'number') return q;
  // "Each equal to its mana value": the affected permanent's own.
  if ('stat' in q && q.stat === 'manaValue' && q.of.t === 'self') return d.manaValue;
  // "For each time it has attacked this turn": worked out by statics.ts for every permanent.
  if (('timesAttacked' in q || 'ofEach' in q) && 'now' in q && q.now) return q.now[d.id] ?? 0;
  if ('ofEach' in q && q.ofEach === 'colors') return d.colors.length;
  if ('ofEach' in q && q.ofEach === 'bushido') return d.abilities.reduce((n, a) => n + (a.ir.kind === 'keyword' && a.ir.kw === 'bushido' ? a.ir.n ?? 0 : 0), 0);
  if ('ofEach' in q && q.ofEach === 'symbols') return d.manaCost.filter((s) => ('c' in s && s.c === q.color) || ('options' in s && s.options?.includes(q.color))).length;
  if ('ofEach' in q && q.ofEach === 'manaValue') return d.manaValue;
  if ('ofEach' in q && q.ofEach === 'creatureTypes') return Math.min(q.max, everyCreatureType(d) ? q.max : creatureTypesOf(d).length);
  if ('times' in q) return q.times * number_(q.of, d);
  d.partial = true;
  return 0;
}

function applyMod(e: ContinuousEffect, d: Derived, abilitiesAtLayer4: Set<ObjId>, held: Set<ObjId> = new Set()): void {
  const m = e.modify;
  switch (m.k) {
    case 'copy': {
      // CR 702.103b: that a bestowed permanent is an Aura is no part of what is copied over (CR 613.2a): it stays one.
      const aura = d.abilities.some((a) => a.origin.k === 'rule' && a.origin.rule === 'bestow');
      setCopiable(d, m.values);
      if (aura) applyBestow(d);
      break;
    }
    case 'control': d.controller = m.to; break;
    case 'setName': d.name = m.name; break;
    case 'setTypes':
      if (m.supertypes) d.supertypes = unique(m.supertypes);
      if (m.types) d.types = unique(m.types);
      // CR 205.1a: of a card type it no longer has the subtypes go too, where the effect names none of its own.
      if (m.types && !m.subtypes) d.subtypes = d.subtypes.filter((s) => subtypeStays(s.toLowerCase(), d.types));
      if (m.subtypes) {
        // CR 205.1a: "becomes a Frog" replaces the creature types; the subtypes of its other card types stay.
        d.subtypes = unique(m.landTypes ? [...d.subtypes.filter((s) => !LAND_SUBTYPES.has(s.toLowerCase())), ...m.subtypes] : m.creatureTypes ? [...d.subtypes.filter((s) => OTHER_SUBTYPES.has(s.toLowerCase())), ...m.subtypes] : m.subtypes);
        // CR 305.7: a land set to a basic land type loses the abilities of its rules text.
        if (d.types.includes('land') && d.subtypes.some((s) => Object.hasOwn(BASIC_LAND_MANA, s))) { d.abilities = []; d.keywords = []; }
      }
      abilitiesAtLayer4.add(d.id);
      break;
    case 'everyCreatureType':
      d.everyCreatureType = true;
      abilitiesAtLayer4.add(d.id);
      break;
    case 'addTypes':
      d.supertypes = union(d.supertypes, m.supertypes);
      d.types = union(d.types, m.types);
      // "~ is the chosen type in addition to its other types": what was chosen as it entered (chosen.ts).
      d.subtypes = union(d.subtypes, m.chosen ? [...m.subtypes, ...(chosenOf(d).types ?? [])] : m.subtypes);
      abilitiesAtLayer4.add(d.id);
      break;
    case 'removeTypes':
      d.supertypes = without(d.supertypes, m.supertypes);
      d.types = without(d.types, m.types);
      d.subtypes = without(d.subtypes, m.subtypes);
      abilitiesAtLayer4.add(d.id);
      break;
    case 'setColors': d.colors = sortColors(m.colors); break;
    case 'addColors': d.colors = sortColors([...d.colors, ...m.colors]); break;
    case 'noManaCost': d.manaCost = []; delete d.zeroCost; d.manaValue = 0; break;
    case 'addAbilities':
      d.abilities = [...d.abilities, ...m.abilities.map((ir: AbilityIR): DerivedAbility => ({ ir, origin: { k: 'effect', effect: e.id } }))];
      d.keywords = keywordsOf(d.abilities);
      break;
    case 'removeAbilities':
      d.abilities = m.which === 'all' ? (m.exceptMana ? d.abilities.filter((a) => (a.ir.kind === 'activated' || a.ir.kind === 'triggered') && 'mana' in a.ir && a.ir.mana === true) : []) : d.abilities.filter((a) => !(a.ir.kind === 'keyword' && m.which.includes(a.ir.kw)));
      d.keywords = keywordsOf(d.abilities);
      break;
    case 'setPT':
      if (m.power !== null) d.power = number_(m.power, d);
      if (m.toughness !== null) d.toughness = number_(m.toughness, d);
      break;
    case 'addPT': {
      // "Can't have its power or toughness increased": an effect that came later only takes away.
      const [p, t] = [number_(m.power, d), number_(m.toughness, d)];
      d.power = (d.power ?? 0) + (held.has(d.id) ? Math.min(0, p) : p);
      d.toughness = (d.toughness ?? 0) + (held.has(d.id) ? Math.min(0, t) : t);
      break;
    }
    case 'noIncrease': held.add(d.id); break;
    case 'switchPT': {
      const p = d.power;
      d.power = d.toughness;
      d.toughness = p;
      break;
    }
    // statics.ts writes these as the changes they come to; none reaches this place.
    case 'addLinkedActivated': case 'asLastExiled': case 'addActivatedOf': case 'addKeywordsOf': break;
  }
}


/** A counter named like "+1/+1" or "-2/-1" changes power and toughness (CR 613.4c, 122.1a). */
const PT_COUNTER = /^([+-]\d+)\/([+-]\d+)$/;

// ---------------------------------------------------------------------------------------------
// The pipeline
// ---------------------------------------------------------------------------------------------

/**
 * Applies the stored continuous effects to the battlefield objects of base, layer by layer (CR
 * 613.1), each layer in timestamp order (613.7) but for dependency (613.8, orderLayer). Other
 * objects are left as they are, except that a face-down spell gets its face-down values. An
 * effect's affected set is a locked list (CR 611.2c) or a filter, read again at each effect
 * against the object as the earlier effects left it (613.5). Changes d in place. Counters (+N/+N)
 * are applied at the start of 7c (613.4c); P/T of a noncreature permanent is null and of a
 * creature never null (208.3, 208.5).
 */
export const applyLayers: LayersModule['applyLayers'] = (state, lib, base) => applyLayersAmong(state, lib, base, null);

/** The keywords of a spell that say something about the damage it deals (CR 702.2, 702.15, 702.80, 702.90). */
const ON_DAMAGE: readonly KeywordId[] = ['lifelink', 'deathtouch', 'infect', 'wither'];

/**
 * applyLayers for a base that does not hold the whole battlefield (chars of one object). rest
 * gives the starting Derived of the other permanents; it is asked only when the answer for one
 * permanent depends on the others (Plan.whole), and they are worked out too, then dropped.
 */
export function applyLayersAmong(state: GameState, lib: CardLibrary, base: Record<ObjId, Derived>, rest: (() => Derived[]) | null): void {
  let bf: Derived[] = [];
  for (const id of Object.keys(base)) {
    const d = base[id];
    if (!d) continue;
    if (d.zone === 'battlefield') bf.push(d);
    else if (d.zone === 'stack') {
      if (d.faceDown) applyFaceDown(d);
      // "Target spell becomes white" (CR 105.3, 613.1e), "that spell gains lifelink" (CR 613.1f): of all effects only those that were made
      // for this very spell, and only its color and the keywords about the damage it deals (the others are read where they matter: spellEffects.ts).
      for (const e of state.effects) if ((e.layer === '5' || e.layer === '6') && 'locked' in e.affected && e.affected.locked.includes(d.id)) {
        if (e.modify.k === 'addAbilities') {
          const given = e.modify.abilities.filter((a) => a.kind === 'keyword' && ON_DAMAGE.includes(a.kw));
          if (given.length > 0) { d.abilities = [...d.abilities, ...given.map((ir): DerivedAbility => ({ ir, origin: { k: 'effect', effect: e.id } }))]; d.keywords = keywordsOf(d.abilities); }
        }
        if (e.modify.k === 'setColors') d.colors = sortColors(e.modify.colors);
        else if (e.modify.k === 'addColors') d.colors = sortColors([...d.colors, ...e.modify.colors]);
      }
    }
  }
  if (bf.length === 0) return;

  // CR 611.3: the effects of static abilities are read from the battlefield now, never stored.
  const derived = staticEffects(state, lib);
  const plan = state.effects.length === 0 && derived.length === 0 ? null : once(state, lib, 'plan', () => planEffects(state, lib, derived));
  let among: Record<ObjId, Derived | undefined> = base;
  if (plan && plan.whole && rest) {
    const more = rest().filter((d) => d.zone === 'battlefield' && base[d.id] === undefined);
    if (more.length > 0) {
      among = { ...base };
      for (const d of more) among[d.id] = d;
      bf = [...bf, ...more];
    }
  }
  const env: FilterEnv = { lib, board: bf };
  // CR 613.8a: "creatures with power 4 or greater have trample" depends on everything that changes
  // power. Such an effect is rare: only then are the layers run once more, on a copy, to learn the
  // power and toughness its filter should see.
  let settled: Map<ObjId, [number | null, number | null]> | null = null;
  if (plan && plan.lists.slice(0, FIRST_PT_LAYER).some((list) => list.some((p) => (p.reads & (POWER | TOUGHNESS)) !== 0))) {
    const copy = bf.map((d) => clone(d));
    runLayers(state, lib, copy, Object.fromEntries(copy.map((d) => [d.id, d])), plan, { lib, board: copy }, null);
    settled = new Map(copy.map((d) => [d.id, [d.power, d.toughness]]));
  }
  runLayers(state, lib, bf, among, plan, env, settled);
}

const FIRST_PT_LAYER = LAYERS.indexOf('7a');

/** What one pass over the layers needs to judge and apply an effect. */
interface Pass {
  state: GameState;
  bf: Derived[];
  base: Record<ObjId, Derived | undefined>;
  env: FilterEnv;
  settled: Map<ObjId, [number | null, number | null]> | null;
  retype: Set<ObjId>;
  /** What each effect of several parts began to apply to, by Prepared.one (CR 613.6). */
  begun: Map<string, Set<ObjId>>;
}

/** Whether effect p applies to d as d is now (CR 613.5), in the layer with that index. */
function appliesTo(pass: Pass, p: Prepared, d: Derived, index: number): boolean {
  const affected = p.e.affected;
  if (affected.fits && !matchesObjectFilter(pass.state, affected.fits, d, p.e.controller, p.e.source, pass.env)) return false;
  if ('locked' in affected) return affected.locked.length < 8 ? affected.locked.includes(d.id) : (p.ids ??= new Set(affected.locked)).has(d.id);
  const begun = p.one === undefined ? undefined : pass.begun.get(p.one);
  if (begun) return begun.has(d.id);
  // CR 613.8: a filter that asks about power or toughness in a layer before they are worked
  // out is judged by what they come to (settled), not by the printed numbers.
  const s = pass.settled !== null && index < FIRST_PT_LAYER && (p.reads & (POWER | TOUGHNESS)) !== 0 ? pass.settled.get(d.id) : undefined;
  const as = s ? { ...d, power: s[0], toughness: s[1] } : d;
  return matchesObjectFilter(pass.state, affected.filter, as, p.e.controller, p.e.source, pass.env);
}

/** The objects effect p applies to now. */
function affectedBy(pass: Pass, p: Prepared, index: number): Derived[] {
  const affected = p.e.affected;
  if ('locked' in affected) {
    const out: Derived[] = [];
    for (const id of affected.locked) {
      const d = pass.base[id];
      if (d && d.zone === 'battlefield' && appliesTo(pass, p, d, index)) out.push(d);
    }
    return out;
  }
  return pass.bf.filter((d) => appliesTo(pass, p, d, index));
}

/**
 * Whether the static ability an effect comes from is still there (CR 613.6, 613.8a): asked of an
 * effect all of whose parts work in layer 6 or later, when its turn comes. An effect with a part
 * in an earlier layer has started to apply and goes on. Unknown (the source is not among the
 * objects worked out) counts as there.
 */
function stillExists(pass: Pass, p: Prepared): boolean {
  if (p.from === null || p.from.index === null || p.from.first < LAYER_6 || p.e.source === null) return true;
  const source = pass.base[p.e.source];
  const index = p.from.index;
  return !source || source.abilities.some((a) => a.origin.k === 'printed' && a.origin.index === index);
}

/**
 * Whether p depends on q (CR 613.8a): applying q would remove the static ability p comes from, or
 * would change the set of objects p applies to. Never between an effect of a
 * characteristic-defining ability and one that is not.
 */
function dependsOn(pass: Pass, p: Prepared, q: Prepared, index: number): boolean {
  if (p === q || p.e.cda !== q.e.cda || (p.one !== undefined && p.one === q.one)) return false;
  if (waitsForAll(p.e.modify) && !waitsForAll(q.e.modify)) return true;
  if (index === LAYER_6 && removesAll(q.e.modify) && p.from !== null && p.from.index !== null && p.from.first >= LAYER_6 && p.e.source !== null) {
    const source = pass.base[p.e.source];
    if (source && source.zone === 'battlefield' && stillExists(pass, p) && appliesTo(pass, q, source, index)) return true;
  }
  if (!('filter' in p.e.affected) || (p.reads & q.writes) === 0) return false;
  const scratch = new Set<ObjId>();
  // "Equipment attached to creatures you control": what q does to one permanent decides about another. Both are judged on a
  // battlefield where q has applied to all that it applies to.
  const others = [p.e.affected.filter, ...(p.e.affected.fits ? [p.e.affected.fits] : [])].some(asksOthers) ? new Map<ObjId, Derived>() : null;
  for (const d of affectedBy(pass, q, index)) {
    // applyMod replaces the arrays it changes, so a shallow copy is enough to try q on.
    const tried = { ...d };
    applyMod(q.e, tried, scratch);
    if (index === LAYERS.indexOf('4')) tried.abilities = [...tried.abilities.filter((a) => a.origin.k !== 'intrinsic'), ...intrinsicAbilities(tried)];
    tried.keywords = keywordsOf(tried.abilities);
    others?.set(d.id, tried);
    if (appliesTo(pass, p, tried, index) !== appliesTo(pass, p, d, index)) return true;
  }
  if (!others || others.size === 0) return false;
  const board = pass.bf.map((d) => others.get(d.id) ?? d);
  const then: Pass = { ...pass, bf: board, env: { ...pass.env, board } };
  return board.some((d, i) => appliesTo(then, p, d, index) !== appliesTo(pass, p, pass.bf[i] as Derived, index));
}

/**
 * Applies the effects of one layer in the order of CR 613.8b: an effect that depends on others
 * waits until they have applied; among those free to apply, timestamp order; the order is looked
 * at again after each one (613.8c). Effects that depend on each other in a loop apply in
 * timestamp order, and what they touch is marked "check this".
 */
function orderLayer(pass: Pass, list: readonly Prepared[], index: number, apply: (p: Prepared, loop: boolean) => void): void {
  const pending = list.slice();
  const loops = new Set<Prepared>();
  while (pending.length > 0) {
    let pick = 0;
    if (pending.length > 1) {
      const waits = pending.map((p) => pending.filter((q) => dependsOn(pass, p, q, index)));
      pick = waits.findIndex((w) => w.length === 0);
      if (pick < 0) {
        // Everything waits for something: there is a loop. The first effect, in timestamp order,
        // that is in one applies now, and every effect of its loop is marked.
        const reach = (from: number): Set<number> => {
          const seen = new Set<number>();
          const walk = (i: number): void => {
            for (const q of waits[i] ?? []) {
              const j = pending.indexOf(q);
              if (!seen.has(j)) { seen.add(j); walk(j); }
            }
          };
          walk(from);
          return seen;
        };
        pick = pending.findIndex((_p, i) => reach(i).has(i));
        if (pick < 0) pick = 0;
        const mine = reach(pick);
        for (const j of mine) if (reach(j).has(pick)) loops.add(pending[j] as Prepared);
        loops.add(pending[pick] as Prepared);
      }
    }
    const p = pending.splice(pick, 1)[0] as Prepared;
    apply(p, loops.has(p));
  }
}

/** One pass over the layers for the battlefield objects bf (those of base). */
function runLayers(
  state: GameState, lib: CardLibrary, bf: Derived[], base: Record<ObjId, Derived | undefined>, plan: Plan | null, env: FilterEnv,
  settled: Map<ObjId, [number | null, number | null]> | null,
): void {
  const pass: Pass = { state, bf, base, env, settled, retype: new Set<ObjId>(), begun: new Map() };
  /** The effects of static abilities that permanents were given, found once layer 6 is done (applyGranted). */
  let granted: Prepared[] = [];
  /** What layer 4 made of each permanent's creature types by changeling, kept while layer 6 gives and takes abilities. */
  const typedBy4 = new Map<Derived, boolean>();
  // Changeling a permanent was given ("gains changeling", a keyword counter) makes it every
  // creature type while it has it; what layer 4 settled stays whatever its abilities become.
  const givenChangeling = (d: Derived): void => {
    d.everyCreatureType = typedBy4.get(d) === true || d.abilities.some((a) => a.origin.k !== 'printed' && a.ir.kind === 'keyword' && a.ir.kw === 'changeling');
  };

  const held = new Set<ObjId>();
  const noGrowth = (plan?.lists[LAYERS.indexOf('7c')] ?? []).filter((p) => p.e.modify.k === 'noIncrease');
  for (const [index, layer] of LAYERS.entries()) {
    if (layer === '7c') {
      for (const d of bf) {
        for (const [kind, all] of Object.entries(d.counters)) {
          const m = PT_COUNTER.exec(kind);
          if (m) {
            // Under "can't have its power or toughness increased", counters put on it since then add nothing.
            const kept = noGrowth.filter((p) => 'locked' in p.e.affected && p.e.affected.locked.includes(d.id)).map((p) => (p.e.modify.k === 'noIncrease' ? p.e.modify.counters?.[kind] ?? 0 : 0));
            const change = (by: number): number => (by > 0 ? Math.min(all, ...kept) : all) * by;
            d.power = (d.power ?? 0) + change(Number(m[1]));
            d.toughness = (d.toughness ?? 0) + change(Number(m[2]));
          }
        }
      }
    }
    if (layer === '6') {
      // CR 122.1b, 613.1f: keyword counters (keywordCounters.ts).
      for (const d of bf) {
        const given = keywordCounterAbilities(d);
        if (given.length > 0) { d.abilities = [...d.abilities, ...given]; d.keywords = keywordsOf(d.abilities); }
        typedBy4.set(d, d.everyCreatureType === true);
        givenChangeling(d);
      }
    }
    if (layer === '4') {
      // CR 604.3, 613.3: changeling is a characteristic-defining ability, applied first in the layer
      // of types. From here on what the permanent's abilities become does not undo it (CR 613.6).
      for (const d of bf) d.everyCreatureType = d.keywords.includes('changeling');
    }
    let list: readonly Prepared[] = plan?.lists[index] ?? [];
    const extra = granted.filter((p) => p.e.layer === layer);
    if (extra.length > 0) list = [...list, ...extra].sort(byTimestamp);
    // CR 113.11: what can't have an ability has it from no effect, whichever came first: taken away in its place among
    // the others, for those that ask whether it has the ability (CR 613.8), and once more after all of them.
    const barred = list.filter((p) => p.e.modify.k === 'removeAbilities' && p.e.modify.barred === true);
    const apply = (p: Prepared, loop: boolean): void => {
      if (index >= LAYER_6 && !stillExists(pass, p)) return;
      const them = affectedBy(pass, p, index);
      // (Not where one is only what the text asks for by a changeling it was given: what comes later in this layer may take
      // that away, and by CR 613.8 would have come first; it is then asked again.)
      const lent = (d: Derived): boolean => index === LAYER_6 && d.everyCreatureType === true && typedBy4.get(d) !== true;
      if (p.one !== undefined && !pass.begun.has(p.one) && !them.some(lent)) pass.begun.set(p.one, new Set(them.map((d) => d.id)));
      for (const d of them) {
        // A keyword counter put on after "loses all abilities" began would still give its keyword
        // (CR 613.7): which came first is not kept, so the permanent says "check this".
        const m = p.e.modify;
        if (m.k === 'removeAbilities' && d.abilities.some((a) => a.origin.k === 'rule' && a.origin.rule.startsWith('counter:') && (m.which === 'all' || (a.ir.kind === 'keyword' && m.which.includes(a.ir.kw))))) d.partial = true;
        const had = d.abilities;
        applyMod(waitsForAll(m) ? { ...p.e, modify: activatedNow(pass, p.e, d) } : asksQuality(m) ? { ...p.e, modify: withQualities(pass, p.e, d) }
          : asksBoard(m) ? { ...p.e, modify: { ...m, power: m.power && boardCount(pass, p.e, d, m.power), toughness: m.toughness && boardCount(pass, p.e, d, m.toughness) } as typeof m } : p.e, d, pass.retype, held);
        // CR 113.11: an effect does not give what a permanent can't have, not even for the time until the end of the layer.
        if (m.k !== 'removeAbilities' && barred.length > 0 && d.abilities !== had) {
          const never = barred.flatMap((b) => (b.e.modify.k === 'removeAbilities' && b.e.modify.which !== 'all' && affectedBy(pass, b, index).includes(d) ? b.e.modify.which as readonly string[] : []));
          if (never.length > 0) { d.abilities = d.abilities.filter((a) => had.includes(a) || a.ir.kind !== 'keyword' || !never.includes(a.ir.kw)); d.keywords = keywordsOf(d.abilities); }
        }
        // "Becomes a Frog" comes after the characteristic-defining ability and replaces the creature types (CR 613.3, 205.1a).
        if (m.k === 'setTypes' && m.subtypes) d.everyCreatureType = false;
        // Said after each effect of layer 6, not once at its end: the next effect there may ask
        // what the permanent is ("Other Soldier creatures you control have flying", CR 613.7).
        if (layer === '6') givenChangeling(d);
        if (loop) d.partial = true;
      }
    };
    if (plan?.ordered[index] || (extra.length > 0 && list.some((p) => p.reads !== 0))) orderLayer(pass, list, index, apply);
    else for (const p of list) apply(p, false);
    for (const p of barred) apply(p, false);
    afterLayer(state, layer, bf, pass.retype);
    if (layer === '6' && plan) granted = applyGranted(state, lib, bf, plan);
  }

  for (const d of bf) {
    const creature = d.types.includes('creature');
    if (creature) {
      d.power ??= 0;
      d.toughness ??= 0;
      d.basePower ??= 0;
      d.baseToughness ??= 0;
    } else {
      d.power = d.toughness = d.basePower = d.baseToughness = null;
    }
    // CR 306.5b-c: a planeswalker's loyalty is the loyalty counters on it.
    d.loyalty = d.types.includes('planeswalker') ? d.counters['loyalty'] ?? 0 : null;
    // Kept only when it is not what the keywords say (Derived.everyCreatureType).
    if (d.everyCreatureType === d.keywords.includes('changeling')) delete d.everyCreatureType;
  }
}

/**
 * The static abilities permanents were given by other effects, now that layer 6 has said which
 * abilities each has ('Creatures you control have "Other creatures get +1/+1"'): one whose
 * every part works in layer 7 becomes effects there, with the timestamp of CR 613.7a. What
 * the permanent so gives itself ("During your turn, this creature has first strike") or the one
 * it is attached to ("Equipped creature has flying") or others ("Other commanders you control have lifelink") is given here, at the end of layer 6: that effect depends on the one that gave the ability (CR 613.8a).
 * One that would change types or colours, or give others more than keywords, is not applied (its layer is
 * past, and the order among such abilities is a dependency of its own): the permanent says "check this".
 */
function applyGranted(state: GameState, lib: CardLibrary, bf: Derived[], plan: Plan): Prepared[] {
  const out: Prepared[] = [];
  const given: ContinuousEffect[] = [];
  const isAbout = ({ affected, controller, source }: ContinuousEffect, d: Derived): boolean =>
    (!affected.fits || matchesObjectFilter(state, affected.fits, d, controller, source, { lib, board: bf }))
    && ('locked' in affected ? affected.locked.includes(d.id) : matchesObjectFilter(state, affected.filter, d, controller, source, { lib, board: bf }));
  for (const d of bf) {
    for (let i = 0; i < d.abilities.length; i++) {
      const a = d.abilities[i] as DerivedAbility;
      const origin = a.origin;
      if (origin.k !== 'effect' || !changesCharacteristics(a.ir)) continue;
      if (!grantedStaticApplies(a.ir)) { d.partial = true; continue; }
      let at = 0;
      for (const p of plan.lists[LAYER_6] ?? []) if (p.e.id === origin.effect) at = p.e.timestamp;
      for (const e of grantedStaticEffects(state, lib, d.id, d.controller, a.ir, origin.effect + ':' + i, at)) {
        if (e.layer === '6') given.push(e);
        else out.push({ e, reads: readsAffected(e.affected), writes: writesOf(e.modify), from: null });
      }
    }
  }
  /** The effects of layer 6 whose reach depends on what permanents are like: a keyword given here may bring one within it. */
  const readers = given.length === 0 ? [] : (plan.lists[LAYER_6] ?? []).filter((p) => p.reads !== 0).map((p) => p.e);
  const giveTo = (e: ContinuousEffect, d: Derived): void => {
    if (e.modify.k !== 'addAbilities') return;
    const kws = keywordsOf(e.modify.abilities.map((ir) => ({ ir, origin: { k: 'effect', effect: e.id } })));
    // An effect that takes such a keyword away, or everything from the creature it is attached to: which of the two came last is not worked out here.
    if ((plan.lists[LAYER_6] ?? []).some((p) => p.e.modify.k === 'removeAbilities' && (p.e.modify.which === 'all' ? d.id !== e.source : p.e.modify.which.some((k) => kws.includes(k))) && isAbout(p.e, d))) { d.partial = true; return; }
    const before = readers.map((r) => isAbout(r, d));
    applyMod(e, d, new Set());
    const after = readers.map((r) => isAbout(r, d));
    readers.forEach((r, i) => {
      const now = after[i];
      if (now === before[i]) return;
      // "Creatures you control with lifelink have deathtouch" comes after what gave the lifelink (CR 613.8a-b); anything but plain keywords is left to be checked.
      if (now && r.modify.k === 'addAbilities' && !asksQuality(r.modify) && r.modify.abilities.every((a) => a.kind === 'keyword')) giveTo(r, d);
      else d.partial = true;
    });
  };
  for (const e of given) {
    for (const d of bf) if (isAbout(e, d)) giveTo(e, d);
    if (readsAffected(e.affected) !== 0) readers.push(e);
  }
  return out;
}

/** What has to happen between layers: face-down (1b), intrinsic abilities after types (CR 305.6), base P/T after 7b (CR 208.4b). */
function afterLayer(state: GameState, layer: Layer, bf: Derived[], retype: Set<ObjId>): void {
  if (layer === '1') {
    for (const d of bf) {
      if (!d.faceDown) continue;
      const as = state.objects[d.id]?.downAs;
      applyFaceDown(d, as);
      // CR 701.58a, 702.168a: a cloaked or disguised permanent has ward {2} from the start, for later effects to remove.
      if (state.objects[d.id]?.designations?.some((x) => x === 'cloaked' || x === 'disguised')) {
        d.abilities = [{ ir: keywordAbility('ward', { cost: { mana: [{ kind: 'generic', n: 2 }], parts: [] } }), origin: { k: 'rule', rule: 'cloak' } }];
        d.keywords = ['ward'];
      }
    }
  } else if (layer === '4') {
    for (const d of bf) {
      if (!retype.has(d.id)) continue;
      // Printed and effect-made abilities stay; the intrinsic ones follow the land types now.
      d.abilities = [...d.abilities.filter((a) => a.origin.k !== 'intrinsic'), ...intrinsicAbilities(d)];
      d.keywords = keywordsOf(d.abilities);
    }
  } else if (layer === '7b') {
    for (const d of bf) {
      d.basePower = d.power;
      d.baseToughness = d.toughness;
    }
  }
}
