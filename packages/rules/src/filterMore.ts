// The parts of an object filter (ir.ts ObjectFilter) that look past the object's own
// characteristics: what is attached to it, its counters and damage, how many colours it has, what it
// is in combat with, and how it compares with another object. The engine has several matchers
// (layers.ts, triggers.ts, casting.ts, statics.ts), each with its own view of "you" and "~"; they
// all hand these fields to matchesMore, with what they know (FilterEnv).
//
// A field that cannot be judged with what the caller knows never matches: nothing is guessed. The
// reader keeps such filters out of the places that could not judge them (text/settleMore.ts).
import { enchantedPlayer } from './enchantPlayer.js';
import { goadedBy, ruleBoard } from './rules.js';
import type { Comparison, ObjectFilter, Quantity, Ref } from './ir.js';
import { shareCreatureType } from './creatureTypes.js';
import { asksChosen, chosenFits, chosenFor } from './chosen.js';
import type { CardLibrary } from './library.js';
import { printedValues } from './library.js';
import { allChars, chars, controllerOf } from './characteristics.js';
import { linkedIds } from './linked.js';
import type { Derived, GameState, ObjId, Seat } from './state.js';
import { cameThisTurn, opponentsOf, readTurnLog, tally } from './state.js';
import { eventsSince } from './events.js';
import { forEach } from './swarm.js';
import { dealtAny, foughtTheGone } from './turnFacts.js';
import { isLinked } from './linked.js';
import { hasTrait } from './traits.js';

/** What a matcher can tell matchesMore about the game around the object. */
export interface FilterEnv {
  /** Lets "equipped" and "enchanted" tell an Equipment from an Aura by its copiable values (CR 707.2). */
  lib?: CardLibrary;
  /** The same from computed characteristics, when the caller has every permanent at hand. */
  all?: readonly Derived[];
  /** While the layers are being worked out: every permanent as it is so far (layers.ts); asking for its final values would begin the layers again. */
  board?: readonly Derived[];
  /** What a reference names right now, or as it last was (CR 608.2h); null when nothing. Absent: only "~" is known, by its id. */
  look?: (ref: Ref) => Derived | null;
  /** Every object a reference names, when it can be several ("all other creatures" after two were created). */
  named?: (ref: Ref) => readonly ObjId[];
  /** The X of the spell or ability whose effect asks ("with mana value X"); absent where there is none to know. */
  x?: number;
  /** An amount as the spell or ability that asks can work it out (manaValueVs); absent where none is asking. */
  amount?: (q: Quantity) => number | null;
  /** Whether a permanent is goaded, when the rules in force are at hand (rules.ts affects). */
  goaded?: (d: Derived) => boolean;
  /** What the source was attached to, where the event that asks has just taken it away (CR 614.4). */
  host?: ObjId;
  /** The player the source was attached to, in the same case. */
  enchanted?: Seat;
  /** "That player", for the effect that asks. */
  that?: () => Seat | undefined;
}

const compare = (a: number, cmp: Comparison, b: number): boolean =>
  cmp === '<' ? a < b : cmp === '<=' ? a <= b : cmp === '=' ? a === b : cmp === '>=' ? a >= b : cmp === '>' ? a > b : a !== b;

/** What dealt damage to this permanent this turn (CR 120.3): the turn's log, and the damage it has not counted yet (it dies of it before anything triggers). */
function damagedSoFar(state: GameState, id: ObjId): ObjId[] {
  const log = readTurnLog(state);
  const since = eventsSince(state, Math.max(state.triggerCursor, log?.noted ?? 0));
  return [...(log?.damagedBy[id] ?? []), ...since.flatMap(({ e }) => (e.k === 'damage' && 'obj' in e.to && e.to.obj === id ? [e.src] : []))];
}

/** Whether this permanent came onto the battlefield this turn (CR 400.7): by the turn's log, and by what it has not counted yet (state-based actions look before anything triggers; collect counts them first of all, turnFacts.ts noteEntered). */
export function enteredThisTurn(state: GameState, id: ObjId): boolean {
  const log = readTurnLog(state);
  if (log?.entered?.includes(id)) return true;
  const since = eventsSince(state, Math.max(state.triggerCursor, log?.noted ?? 0));
  for (let i = since.length - 1; i >= 0; i--) {
    const e = since[i]!.e;
    if (e.k === 'step' && e.turn !== state.turn.number) return false;
    if ((e.k === 'zone' && e.to === 'battlefield' && e.new === id) || (e.k === 'created' && e.zone === 'battlefield' && e.obj === id)) return true;
  }
  return false;
}

/** True when a filter has any of the fields matchesMore judges. */
export function hasMore(f: ObjectFilter): boolean {
  return f.trait !== undefined || f.loneName === true || f.targetsYou === true || f.targets !== undefined || f.noManaSpent === true || f.notFromHand === true || f.onSource === true
    || f.mvWithinSourcePower !== undefined || f.mvWithinIt !== undefined || f.unlikeYourAuras !== undefined || f.typeOfExiled !== undefined || f.nameOfExiled !== undefined || f.notPutByMe !== undefined || f.pairedWithSource !== undefined || f.crewedSource !== undefined || f.unpaired !== undefined || f.attached !== undefined || f.attachedTo !== undefined || f.counters !== undefined || f.damaged !== undefined || f.hasDealtDamage !== undefined || f.wasDealtDamage !== undefined || f.colorCount !== undefined
    || f.inCombatWith !== undefined || f.powerVs !== undefined || f.sharesTypeWith !== undefined || f.kinOf !== undefined || f.sharesNameWith !== undefined || f.notRef !== undefined || f.anyOf !== undefined || f.enteredThisTurn !== undefined || f.baseEither !== undefined || f.diedThisTurn !== undefined || f.manaValueAmong !== undefined || f.attackedThisTurn !== undefined
    || f.dealtDamageTo !== undefined || f.manaValueX !== undefined || f.manaValueVs !== undefined || f.manaValueYard !== undefined || f.powerIs !== undefined || f.parity !== undefined || f.basePower !== undefined || f.controllerDamagedBy !== undefined || f.manaValueIs !== undefined || f.damagedBySource !== undefined
    || f.faceDown !== undefined || f.goaded !== undefined || f.attackingYou !== undefined || f.attackingFoe !== undefined || f.attackingThat !== undefined || f.ofEnchanted !== undefined || f.xCost !== undefined || f.fromSource !== undefined || f.namedAsSelf !== undefined || f.sameNameAsSource !== undefined || f.designation !== undefined || f.linkedTo !== undefined || asksChosen(f);
}

/** A spell, or the ability a filter asks for (CR 112.1, 113.7). An item put there by hand may be either kind of ability: the players know. */
export function kindOnStack(state: GameState, f: ObjectFilter, d: Derived): boolean {
  if (d.kind !== 'ability') return f.onStack === undefined || f.onStack.includes('spell');
  const kind = state.objects[d.id]?.stack?.kind;
  return f.onStack !== undefined && (kind === 'manual' ? f.onStack.some((k) => k !== 'spell') : f.onStack.some((k) => k === kind));
}

/** "From an artifact source": the source of the ability as it is, or as it last was (CR 113.7a). */
function cameFrom(state: GameState, f: NonNullable<ObjectFilter['fromSource']>, d: Derived, asking: ObjId | null, env: FilterEnv | undefined): boolean {
  const st = state.objects[d.id]?.stack;
  if (!st || !env?.lib) return false;
  const from = st.source !== null && state.objects[st.source] ? chars(state, env.lib, st.source) : st.sourceLki;
  return from !== null && !(f.types && !f.types.some((t) => from.types.includes(t))) && !f.not?.types.some((t) => from.types.includes(t)) && !(f.supertypes && !f.supertypes.some((t) => from.supertypes.includes(t)))
    && !(f.colorless && from.colors.length > 0) && !(f.other && from.id === asking) && !(f.commander !== undefined && from.commander !== f.commander);
}

/** What a permanent is paired with, while the two are paired to each other. One that is phased out has not left the battlefield, so its pair has not ended (CR 702.95e, 702.26d). */
export function partnerOf(state: GameState, id: ObjId): ObjId | null {
  const me = state.objects[id];
  const mate = me?.paired ? state.objects[me.paired.with] : undefined;
  const there = (o: { zone: string }): boolean => o.zone === 'battlefield' || o.zone === 'phased';
  return me && mate && there(me) && there(mate) && mate.paired?.with === id ? mate.id : null;
}

/** The counters of a kind on an object; '*' is every kind together (CR 122.1). */
/** The counters of a kind on several permanents together; '**': how many kinds there are among them all (CR 122.1). */
export const countersAmong = (each: readonly { counters: Readonly<Record<string, number>>; many?: number }[], kind: string): number =>
  (kind === '**' ? new Set(each.flatMap(({ counters: c }) => Object.keys(c).filter((k) => (c[k] ?? 0) > 0))).size : each.reduce((n, d) => n + forEach(countersOf(d.counters, kind), d), 0));
export function countersOf(counters: Readonly<Record<string, number>>, kind: string): number {
  if (kind === '**') return Object.values(counters).filter((v) => v > 0).length;
  if (kind !== '*') return counters[kind] ?? 0;
  let n = 0;
  for (const v of Object.values(counters)) n += v;
  return n;
}

/** The number a total adds up for one object (Quantity total). */
export const statFor = (d: Derived, of: 'power' | 'toughness' | 'manaValue' | 'counters'): number => (of === 'counters' ? countersOf(d.counters, '*') : d[of] ?? 0);

/** The most of these any one opponent of a player controls. */
export const mostOfOpponent = (state: GameState, you: Seat, found: readonly Derived[], all = false, fewest = false): number =>
  (fewest ? Math.min : Math.max)(...(fewest ? [] : [0]), ...(all ? [you, ...opponentsOf(state, you)] : opponentsOf(state, you)).map((seat) => tally(found.filter((d) => d.controller === seat))));

/** The player an Aura is on; of one that has left, the player it was on (CR 608.2h, 614.4). */
const enchantedBy = (state: GameState, source: ObjId | null, env: FilterEnv | undefined): Seat | null => env?.enchanted ?? enchantedPlayer(state, source, env?.look?.({ t: 'self' }));

/** What a source is attached to. */
const hostId = (state: GameState, source: ObjId | null): ObjId | null => { const on = source === null ? null : state.objects[source]?.attachedTo; return on && 'obj' in on ? on.obj : null; };

/** Whether something is attached to what attachedTo names (CR 301.5, 303.4). */
function isAttachedTo(state: GameState, d: Derived, to: NonNullable<ObjectFilter['attachedTo']>, source: ObjId | null, env: FilterEnv | undefined, you: Seat | undefined): boolean {
  if (to === 'you') return d.attachedTo !== null && 'player' in d.attachedTo && d.attachedTo.player === you;
  const host = d.attachedTo !== null && 'obj' in d.attachedTo ? d.attachedTo.obj : null;
  if (host === null || to === 'it') return false;
  if (to === 'yourCreature' || to === 'yourPermanent') { const h = state.objects[host] && env?.lib ? onBoard(state, env.lib, host, env) : undefined; return h !== undefined && h.controller === you && (to === 'yourPermanent' || h.types.includes('creature')); }
  if (to === 'self') return host === source;
  if (to === 'that') return env?.look?.({ t: 'it' })?.id === host || (env?.named?.({ t: 'it' }) ?? []).includes(host);
  if (to === 'host') { const on = source === null ? null : state.objects[source]?.attachedTo; return on !== null && on !== undefined && 'obj' in on && on.obj === host; }
  const known = (env?.all ?? env?.board)?.find((x) => x.id === host);
  if (to === 'permanent') return (known?.zone ?? state.objects[host]?.zone) === 'battlefield';
  if (known) return known.types.includes(to);
  const o = state.objects[host];
  return o !== undefined && env?.lib !== undefined && chars(state, env.lib, o.id).types.includes(to);
}

/** Whether an Equipment (or an Aura) is attached to the permanent (CR 301.5, 303.4), by the attachment's subtypes. */
export function hasAttached(state: GameState, id: ObjId, what: 'equipped' | 'enchanted', env: FilterEnv | undefined, by?: Seat, kind?: string, except?: ObjId | null): boolean {
  const subtype = kind !== undefined ? kind.toLowerCase() : what === 'equipped' ? 'equipment' : 'aura';
  const fits = (subs: readonly string[]): boolean => subs.some((s) => s.toLowerCase() === subtype);
  if (env?.all) return env.all.some((x) => x.id !== except && x.zone === 'battlefield' && x.attachedTo !== null && 'obj' in x.attachedTo && x.attachedTo.obj === id && (by === undefined || x.controller === by) && fits(x.subtypes));
  const lib = env?.lib;
  if (!lib) return false;
  for (const other of state.zones.battlefield) {
    const o = state.objects[other];
    if (!o || other === except || !o.attachedTo || !('obj' in o.attachedTo) || o.attachedTo.obj !== id || (by !== undefined && o.controller !== by)) continue;
    const v = printedValues(state, lib, o);
    if (v && fits(v.subtypes)) return true;
  }
  return false;
}

/** The same at any time this turn, by the turn's log (CR 509.1): either way round, or as the one that blocked or was blocked. */
function foughtThisTurn(state: GameState, a: ObjId, b: ObjId, as: 'either' | 'blocker' | 'blocked'): boolean {
  const blocks = readTurnLog(state)?.blocks ?? {};
  return (as !== 'blocked' && (blocks[b] ?? []).includes(a)) || (as !== 'blocker' && (blocks[a] ?? []).includes(b));
}

/** Whether two creatures are in combat against each other: one blocks the other (CR 509.1g). */
export function inCombatWith(state: GameState, a: ObjId, b: ObjId): boolean {
  const combat = state.turn.combat;
  if (!combat) return false;
  return combat.blockers.some((x) => (x.id === a && x.blocking.includes(b)) || (x.id === b && x.blocking.includes(a)))
    || combat.attackers.some((x) => (x.id === a && x.blockedBy.includes(b)) || (x.id === b && x.blockedBy.includes(a)));
}

/** An object a filter compares with: as it is so far while the layers are being worked out, where asking for its final values would begin them again (layers.ts asksOthers sees to it that every permanent is there). */
const onBoard = (state: GameState, lib: CardLibrary, id: ObjId, env: FilterEnv | undefined): Derived => env?.board?.find((x) => x.id === id) ?? chars(state, lib, id);

/**
 * Whether d passes the fields of f this file knows. source is what "~" is for the filter; again
 * judges another whole filter, of the same object or of another, with the caller's own matcher (anyOf, targets).
 */
export function matchesMore(state: GameState, f: ObjectFilter, d: Derived, source: ObjId | null, env: FilterEnv | undefined, again: (g: ObjectFilter, other?: Derived) => boolean, you?: Seat): boolean {
  if (f.counters) {
    const n = countersOf(d.counters, f.counters.kind);
    if (f.counters.n ? !compare(n, f.counters.n[0], f.counters.n[1]) : n < 1) return false;
  }
  if (f.trait?.colorOfIt) {
    const colors = env?.look?.({ t: 'it' })?.colors ?? [];
    if (!d.colors.some((c) => colors.includes(c))) return false;
  }
  const extreme = f.trait?.extreme;
  if (extreme) {
    if (!env?.lib || !again(extreme.among)) return false;
    const [own, all] = [d[extreme.stat], (env.all ?? allChars(state, env.lib, d.zone)).filter((x) => x.zone === d.zone && again(extreme.among, x)).flatMap((x) => x[extreme.stat] ?? [])];
    if (own === null || own !== (extreme.least ? Math.min(...all) : Math.max(...all))) return false;
  }
  const topmost = f.trait?.topmost;
  if (topmost) {
    if (!env?.lib || d.zone !== 'graveyard' || !again(topmost)) return false;
    const pile = state.zones.graveyard.find((z) => z.includes(d.id)) ?? [];
    const above = pile.slice(pile.indexOf(d.id) + 1);
    if (allChars(state, env.lib, 'graveyard').some((x) => above.includes(x.id) && again(topmost, x))) return false;
  }
  // The source may have left: it is still the one that made them (CR 113.7a, 608.2h).
  if (f.trait?.madeBySource) {
    const made = state.objects[d.id]?.madeBy ?? d.madeBy;
    if (made === undefined || made !== (source ?? env?.look?.({ t: 'self' })?.id)) return false;
  }
  if (f.trait && !hasTrait(state, f.trait, d, you, env?.lib, again, env?.all ?? env?.board, source, f.trait.attackingHost ? enchantedBy(state, source, env) : null)) return false;
  if (f.damaged && !(d.zone === 'battlefield' && d.damage > 0)) return false;
  // CR 702.112b: a designation is the permanent's own, not part of what is computed.
  if (f.designation && !(state.objects[d.id]?.designations ?? []).includes(f.designation)) return false;
  // "that entered this turn": the turn's log has the ids of what came onto the battlefield (turnFacts.ts).
  if (f.manaValueAmong && !(you !== undefined && d.manaValue <= state.zones.battlefield.map((id) => state.objects[id]!).filter((o) => (env?.all?.find((x) => x.id === o.id)?.controller ?? (env?.lib ? controllerOf(state, env.lib, o) : o.controller)) === you).reduce((sum, o) => sum + countersOf(o.counters, '*'), 0))) return false;
  if (f.manaValueYard && d.manaValue > (state.zones.graveyard[d.controller]?.length ?? 0)) return false;
  if (f.diedThisTurn === true && !(d.zone === 'graveyard' && (readTurnLog(state)?.died?.includes(d.id) ?? false))) return false;
  if (f.diedThisTurn === 'drawn') { if (d.zone !== 'hand' || readTurnLog(state)?.cameBy?.[d.id] !== 'draw') return false; }
  else if (f.diedThisTurn && f.diedThisTurn !== true && !(d.zone === 'graveyard' && (f.diedThisTurn === 'discarded' ? readTurnLog(state)?.discardedCards?.includes(d.id) === true : cameThisTurn(state, d.id, f.diedThisTurn)))) return false;
  if (f.baseEither !== undefined && d.basePower !== f.baseEither && d.baseToughness !== f.baseEither) return false;
  if (f.basePower !== undefined && d.basePower !== f.basePower) return false;
  if (f.enteredThisTurn && !(d.zone === 'battlefield' && enteredThisTurn(state, d.id))) return false;
  // "exiled with ~", "the chosen creature": the source's own links (CR 607.2a, 607.2d; linked.ts).
  if (f.linkedTo && !isLinked(state, source, f.linkedTo, d.id)) return false;
  // "that attacked this turn": the log has the ids of the creatures declared as attackers (CR 508.1).
  if (f.attackingFoe || f.attackingYou || f.attackingThat) {
    // The player it attacks, or attacked as it left the battlefield (CR 608.2h).
    const attacker = (state.turn.combat?.attackers ?? []).find((a) => a.id === d.id);
    const target = attacker?.target;
    const attacked = target && 'player' in target ? target.player : d.leftAttacked;
    const walker = target && 'obj' in target ? state.objects[target.obj] : undefined;
    const atWalker = f.attackingYou === 'orWalker' && walker !== undefined && attacker?.defender === you && (walker.heldBy ?? walker.controller) === you;
    if (f.attackingYou && !atWalker && (attacked === undefined || attacked !== you)) return false;
    if (f.attackingFoe && (attacked === undefined || you === undefined || attacked === you)) return false;
    if (f.attackingThat && (attacked === undefined || attacked !== env?.that?.())) return false;
  }
  if (f.attackedThisTurn && !(d.zone === 'battlefield' && (readTurnLog(state)?.attacked.includes(d.id) ?? false))) return false;
  // "with mana value X": only where X is known (an effect that resolves).
  if (f.manaValueX && !(env?.x !== undefined && compare(d.manaValue, f.manaValueX, env.x + (f.manaValuePlus ?? 0)))) return false;
  if (f.manaValueVs) {
    const n = env?.amount?.(f.manaValueVs.n) ?? null;
    if (n === null || !compare(d.manaValue, f.manaValueVs.cmp, n)) return false;
  }
  if (f.parity) {
    const chosen = env?.amount?.({ bound: 'chosenValue' }) ?? null;
    const n = d[f.parity.stat];
    if (chosen === null || n === null || (n % 2 === 0 ? 1 : 0) !== chosen) return false;
  }
  if (f.manaValueIs && (d.manaValue % 2 === 0) !== (f.manaValueIs === 'even')) return false;
  if (f.damagedBySource) {
    const on = source === null ? null : f.damagedBySource === 'host' ? (env?.host !== undefined ? { obj: env.host } : state.objects[source]?.attachedTo) : { obj: source };
    if (!on || !('obj' in on) || !damagedSoFar(state, d.id).includes(on.obj)) return false;
  }
  if (f.powerIs) {
    // An X announced is known before the targets are chosen (CR 601.2b-c).
    const said = f.powerIs.n;
    const n = (typeof said === 'object' && 'x' in said ? env?.x : undefined) ?? env?.amount?.(said) ?? null;
    const has = f.powerIs.of === 'toughness' ? d.toughness : f.powerIs.of === 'total' ? (d.power === null || d.toughness === null ? null : d.power + d.toughness) : d.power;
    if (n === null || has === null || !compare(has, f.powerIs.cmp, n)) return false;
  }
  if (f.crewedSource && !(source !== null && readTurnLog(state)?.crewedBy?.[source]?.includes(d.id))) return false;
  if (f.unpaired && partnerOf(state, d.id) !== null) return false;
  if (f.loneName) {
    const { lib } = env ?? {};
    if (!lib || (d.name !== '' && state.zones.battlefield.some((id) => id !== d.id && ((o) => o.controller === d.controller && o.name === d.name)(onBoard(state, lib, id, env))))) return false;
  }
  if (f.pairedWithSource) {
    const mate = source === null ? null : partnerOf(state, source);
    if (mate === null || (d.id !== source && d.id !== mate)) return false;
  }
  if (f.notPutByMe && (source === null || state.objects[d.id]?.putBy === source)) return false;
  if (f.mvWithinIt) {
    const of = env?.look?.({ t: 'it' })?.manaValue;
    if (of === undefined || d.manaValue > of) return false;
  }
  if (f.typeOfExiled) {
    const lib = env?.lib;
    const types = linkedIds(state, source, 'exiled').flatMap((id: ObjId) => (state.objects[id] && lib ? chars(state, lib, id).types : []));
    if (!d.types.some((t) => types.includes(t))) return false;
  }
  if (f.nameOfExiled) {
    const lib = env?.lib;
    // (A card with two names has the same name as one with either, CR 201.2a.)
    const names = (n: string): string[] => n.toLowerCase().split(' // ').filter((x) => x !== '');
    const exiled = linkedIds(state, source, 'exiled').flatMap((id: ObjId) => (state.objects[id] && lib ? names(chars(state, lib, id).name) : []));
    if (!names(d.name).some((n) => exiled.includes(n))) return false;
  }
  if (f.unlikeYourAuras) {
    const lib = env?.lib;
    if (!lib || you === undefined) return false;
    const name = d.name.toLowerCase();
    if (state.zones.battlefield.some((id) => { const c = onBoard(state, lib, id, env); return c.controller === you && c.subtypes.includes('Aura') && c.name.toLowerCase() === name; })) return false;
  }
  if (f.mvWithinSourcePower) {
    const power = env?.look?.({ t: 'self' })?.power ?? env?.all?.find((x) => x.id === source)?.power ?? (env?.lib && source ? chars(state, env.lib, source).power : null);
    if (power === null || power === undefined || d.manaValue > power) return false;
  }
  // "whose controller was dealt combat damage by ~ this turn": by the turn's log, for who controls it now (CR 510.2).
  // A source that has left since is the permanent it last was (CR 608.2h): the log has it by the id it had then.
  if (f.controllerDamagedBy) {
    const by = source ?? env?.look?.({ t: 'self' })?.id ?? null;
    if (!(by !== null && (readTurnLog(state)?.combatDamagedPlayers?.[by]?.includes(d.controller) ?? false))) return false;
  }
  if (f.colorCount && !compare(d.colors.length, f.colorCount[0], f.colorCount[1])) return false;
  if (f.attached) {
    const by = f.attachedBy === 'itsController' ? d.controller : f.attachedBy ? you : undefined;
    // A permanent that has left: what was attached to it as it did (CR 603.10a).
    const kind = (f.attachedKind ?? (f.attached === 'equipped' ? 'equipment' : 'aura')).toLowerCase();
    if (d.wore ? !d.wore.some((x) => (by === undefined || x.controller === by) && x.subtypes.some((s) => s.toLowerCase() === kind)) : !hasAttached(state, d.id, f.attached, env, by, f.attachedKind, f.attachedOther ? source : null)) return false;
  }
  if (f.attachedBy === 'you' && you === undefined) return false;
  if (f.attachedTo && !isAttachedTo(state, d, f.attachedTo, source, env, you)) return false;
  if (f.namedAsSelf) {
    const self = env?.look?.({ t: 'self' });
    if (!self || self.name === '' || self.name !== d.name) return false;
  }
  if (f.sameNameAsSource) {
    const self = env?.look?.({ t: 'self' }) ?? env?.all?.find((x) => x.id === source);
    if (!self || self.name === '' || self.name !== d.name) return false;
  }
  if (f.fromSource && !cameFrom(state, f.fromSource, d, source, env)) return false;
  if (f.ofEnchanted && enchantedBy(state, source, env) !== d.controller) return false;
  if (f.xCost && !d.manaCost.some((s) => s.kind === 'x')) return false;
  if (f.faceDown !== undefined && d.faceDown !== f.faceDown) return false;
  if (f.goaded && env?.goaded) { if (!env.goaded(d)) return false; }
  else if (f.goaded && !(env?.lib && d.zone === 'battlefield' && state.objects[d.id] !== undefined && goadedBy(state, ruleBoard(state, env.lib), d).size > 0)) return false;
  if (f.targetsYou) {
    const spell = state.objects[d.id]?.stack;
    if (you === undefined || !spell || !spell.targets.some((req) => req.some((t) => 'player' in t && t.player === you))) return false;
  }
  if (f.targets) {
    const lib = env?.lib;
    const wanted = f.targets;
    const spell = state.objects[d.id]?.stack;
    if (!lib || !spell || !spell.targets.some((req) => req.some((t) => 'obj' in t && state.objects[t.obj]?.zone === 'battlefield' && again(wanted, chars(state, lib, t.obj))))) return false;
  }
  if (f.noManaSpent) {
    const spell = state.objects[d.id]?.stack;
    if (!spell || spell.paid.mana.length > 0) return false;
  }
  if (f.notFromHand) {
    const spell = state.objects[d.id]?.stack;
    if (!spell || spell.castFrom === 'hand') return false;
  }
  if (f.onSource) {
    const on = state.objects[d.id]?.attachedTo;
    if (!on || !('obj' in on) || on.obj !== source) return false;
  }
  const look = (ref: Ref): Derived | null | undefined => (env?.look ? env.look(ref) : undefined);
  if (f.inCombatWith) {
    const other = f.inCombatWith.t === 'self' && !env?.look ? source : look(f.inCombatWith)?.id ?? null;
    // What has left the battlefield is in no combat now: the turn's log knows what it fought (turnFacts.ts, CR 608.2h).
    if (other === null || !(f.foughtIt ? foughtThisTurn(state, d.id, other, f.foughtIt) : inCombatWith(state, d.id, other) || foughtTheGone(state, d.id, other))) return false;
  }
  if (f.powerVs) {
    const other = look(f.powerVs.of) ?? (f.powerVs.of.t === 'enchanted' && !env?.look ? env?.all?.find((x) => x.id === hostId(state, source)) : undefined) ?? (f.powerVs.of.t === 'self' && !env?.look ? env?.all?.find((x) => x.id === source) : undefined);
    const stat = f.powerVs.stat ?? 'power';
    const mine = d[stat];
    const theirs = other ? other[f.powerVs.ofStat ?? stat] : null;
    if (mine === null || theirs === null || theirs === undefined || !compare(mine, f.powerVs.cmp, theirs)) return false;
  }
  if (f.sharesTypeWith) {
    const other = look(f.sharesTypeWith);
    if (!other || !(f.cardTypes ? d.types.some((t) => other.types.includes(t) && (f.cardTypes !== 'permanent' || t !== 'kindred')) : shareCreatureType(d, other))) return false;
  }
  if (f.kinOf) {
    const lib = env?.lib;
    if (!lib || you === undefined) return false;
    const kin = f.kinOf.some((g) => (g.zone === 'graveyard' ? state.zones.graveyard.flat() : state.zones.battlefield).some((id) => {
      if (id === d.id) return false;
      const other = onBoard(state, lib, id, env);
      return again(g, other) && shareCreatureType(d, other);
    }));
    if (!kin) return false;
  }
  if (f.sharesNameWith) {
    const other = look(f.sharesNameWith);
    if (!other || other.name === '' || other.name !== d.name) return false;
  }
  // Marked damage too: the log is written only once the ability that dealt it has finished.
  if (f.wasDealtDamage && (state.objects[d.id]?.damage ?? 0) === 0 && (readTurnLog(state)?.damagedBy[d.id] ?? []).length === 0) return false;
  if (f.hasDealtDamage) {
    const { to, combat } = f.hasDealtDamage;
    const log = readTurnLog(state);
    if (to === 'you' ? you === undefined || !((combat ? log?.combatDealtToPlayers : log?.dealtToPlayers)?.[d.id] ?? []).includes(you) : !dealtAny(state, d.id, combat === true)) return false;
  }
  if (f.dealtDamageTo) {
    // The log has both by the ids they had on the battlefield (CR 120.3, 608.2h).
    const hurt = look(f.dealtDamageTo)?.id;
    if (hurt === undefined || !(readTurnLog(state)?.damagedBy[hurt] ?? []).includes(d.id)) return false;
  }
  if (f.notRef) {
    const other = f.notRef.t === 'self' && !env?.look ? (source === null ? undefined : { id: source }) : look(f.notRef);
    // Nobody to ask who is meant: no match. Asked, and nothing is named any more: nothing to leave out.
    if (other === undefined) return false;
    if (other !== null && other.id === d.id) return false;
    if ((f.notRef.t === 'it' || f.notRef.t === 'result') && env?.named?.(f.notRef).includes(d.id)) return false;
  }
  if (f.anyOf && !f.anyOf.some((g) => again(g))) return false;
  // "of the chosen type": what was chosen for the source as it entered, or what it last had (chosen.ts, CR 614.12, 608.2h).
  if (asksChosen(f) && !chosenFits(f, d, chosenFor(state, source, source !== null && state.objects[source] ? null : env?.look?.({ t: 'self' }) ?? null))) return false;
  return true;
}
