// The parts of an object filter (ir.ts ObjectFilter) that look past the object's own
// characteristics: what is attached to it, its counters and damage, how many colours it has, what it
// is in combat with, and how it compares with another object. The engine has several matchers
// (layers.ts, triggers.ts, casting.ts, statics.ts), each with its own view of "you" and "~"; they
// all hand these fields to matchesMore, with what they know (FilterEnv).
//
// A field that cannot be judged with what the caller knows never matches: nothing is guessed. The
// reader keeps such filters out of the places that could not judge them (text/settleMore.ts).
import type { Comparison, ObjectFilter, Ref } from './ir.js';
import { asksChosen, chosenFits, chosenFor } from './chosen.js';
import type { CardLibrary } from './library.js';
import { printedValues } from './library.js';
import { chars, controllerOf } from './characteristics.js';
import { linkedIds } from './linked.js';
import type { Derived, GameState, ObjId, Seat } from './state.js';
import { readTurnLog } from './state.js';
import { foughtTheGone } from './turnFacts.js';
import { isLinked } from './linked.js';

/** What a matcher can tell matchesMore about the game around the object. */
export interface FilterEnv {
  /** Lets "equipped" and "enchanted" tell an Equipment from an Aura by its copiable values (CR 707.2). */
  lib?: CardLibrary;
  /** The same from computed characteristics, when the caller has every permanent at hand. */
  all?: readonly Derived[];
  /** What a reference names right now, or as it last was (CR 608.2h); null when nothing. Absent: only "~" is known, by its id. */
  look?: (ref: Ref) => Derived | null;
  /** The X of the spell or ability whose effect asks ("with mana value X"); absent where there is none to know. */
  x?: number;
}

const compare = (a: number, cmp: Comparison, b: number): boolean =>
  cmp === '<' ? a < b : cmp === '<=' ? a <= b : cmp === '=' ? a === b : cmp === '>=' ? a >= b : cmp === '>' ? a > b : a !== b;

/** True when a filter has any of the fields matchesMore judges. */
export function hasMore(f: ObjectFilter): boolean {
  return f.attackingYou === true || f.onCreature === true || f.targetsYou === true || f.noManaSpent === true || f.notFromHand === true || f.onSource === true || f.attached !== undefined || f.counters !== undefined || f.damaged !== undefined || f.wasDealtDamage !== undefined || f.colorCount !== undefined
    || f.inCombatWith !== undefined || f.powerVs !== undefined || f.notRef !== undefined || f.anyOf !== undefined || f.enteredThisTurn !== undefined || f.baseEither !== undefined || f.diedThisTurn !== undefined || f.manaValueAmong !== undefined || f.attackedThisTurn !== undefined
    || f.dealtDamageTo !== undefined || f.manaValueX !== undefined || f.mvWithinSourcePower !== undefined || f.mvWithinIt !== undefined || f.unlikeYourAuras !== undefined || f.typeOfExiled !== undefined || f.notPutByMe !== undefined || f.pairedWithSource !== undefined || f.crewedSource !== undefined || f.unpaired !== undefined || f.controllerDamagedBy !== undefined
    || f.designation !== undefined || f.linkedTo !== undefined || asksChosen(f);
}

/** What a permanent is paired with, while both are on the battlefield and paired to each other (CR 702.95). */
export function partnerOf(state: GameState, id: ObjId): ObjId | null {
  const me = state.objects[id];
  const mate = me?.paired ? state.objects[me.paired.with] : undefined;
  return me && mate && me.zone === 'battlefield' && mate.zone === 'battlefield' && mate.paired?.with === id ? mate.id : null;
}

/** The counters of a kind on an object; '*' is every kind together (CR 122.1). */
export function countersOf(counters: Readonly<Record<string, number>>, kind: string): number {
  if (kind !== '*') return counters[kind] ?? 0;
  let n = 0;
  for (const v of Object.values(counters)) n += v;
  return n;
}

/** Whether an Equipment (or an Aura) is attached to the permanent (CR 301.5, 303.4), by the attachment's subtypes. */
export function hasAttached(state: GameState, id: ObjId, what: 'equipped' | 'enchanted', env: FilterEnv | undefined, by?: Seat): boolean {
  const subtype = what === 'equipped' ? 'equipment' : 'aura';
  const fits = (subs: readonly string[]): boolean => subs.some((s) => s.toLowerCase() === subtype);
  if (env?.all) return env.all.some((x) => x.zone === 'battlefield' && x.attachedTo !== null && 'obj' in x.attachedTo && x.attachedTo.obj === id && (by === undefined || x.controller === by) && fits(x.subtypes));
  const lib = env?.lib;
  if (!lib) return false;
  for (const other of state.zones.battlefield) {
    const o = state.objects[other];
    if (!o || !o.attachedTo || !('obj' in o.attachedTo) || o.attachedTo.obj !== id || (by !== undefined && o.controller !== by)) continue;
    const v = printedValues(state, lib, o);
    if (v && fits(v.subtypes)) return true;
  }
  return false;
}

/** Whether two creatures are in combat against each other: one blocks the other (CR 509.1g). */
export function inCombatWith(state: GameState, a: ObjId, b: ObjId): boolean {
  const combat = state.turn.combat;
  if (!combat) return false;
  return combat.blockers.some((x) => (x.id === a && x.blocking.includes(b)) || (x.id === b && x.blocking.includes(a)))
    || combat.attackers.some((x) => (x.id === a && x.blockedBy.includes(b)) || (x.id === b && x.blockedBy.includes(a)));
}

/**
 * Whether d passes the fields of f this file knows. source is what "~" is for the filter; again
 * judges another whole filter of the same object with the caller's own matcher (anyOf).
 */
export function matchesMore(state: GameState, f: ObjectFilter, d: Derived, source: ObjId | null, env: FilterEnv | undefined, again: (g: ObjectFilter) => boolean, you?: Seat): boolean {
  if (f.counters) {
    const n = countersOf(d.counters, f.counters.kind);
    if (f.counters.n ? !compare(n, f.counters.n[0], f.counters.n[1]) : n < 1) return false;
  }
  if (f.damaged && !(d.zone === 'battlefield' && d.damage > 0)) return false;
  // CR 702.112b: a designation is the permanent's own, not part of what is computed.
  if (f.designation && !(state.objects[d.id]?.designations ?? []).includes(f.designation)) return false;
  // "that entered this turn": the turn's log has the ids of what came onto the battlefield (turnFacts.ts).
  if (f.manaValueAmong && !(you !== undefined && d.manaValue <= state.zones.battlefield.map((id) => state.objects[id]!).filter((o) => (env?.all?.find((x) => x.id === o.id)?.controller ?? (env?.lib ? controllerOf(state, env.lib, o) : o.controller)) === you).reduce((sum, o) => sum + countersOf(o.counters, '*'), 0))) return false;
  if (f.diedThisTurn && !(d.zone === 'graveyard' && (readTurnLog(state)?.died?.includes(d.id) ?? false))) return false;
  if (f.baseEither !== undefined && d.basePower !== f.baseEither && d.baseToughness !== f.baseEither) return false;
  if (f.enteredThisTurn && !(d.zone === 'battlefield' && (readTurnLog(state)?.entered?.includes(d.id) ?? false))) return false;
  // "exiled with ~", "the chosen creature": the source's own links (CR 607.2a, 607.2d; linked.ts).
  if (f.linkedTo && !isLinked(state, source, f.linkedTo, d.id)) return false;
  // "that attacked this turn": the log has the ids of the creatures declared as attackers (CR 508.1).
  if (f.attackedThisTurn && !(d.zone === 'battlefield' && (readTurnLog(state)?.attacked.includes(d.id) ?? false))) return false;
  // "with mana value X": only where X is known (an effect that resolves).
  if (f.manaValueX && !(env?.x !== undefined && compare(d.manaValue, f.manaValueX, env.x))) return false;
  if (f.crewedSource && !(source !== null && readTurnLog(state)?.crewedBy?.[source]?.includes(d.id))) return false;
  if (f.unpaired && partnerOf(state, d.id) !== null) return false;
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
  if (f.unlikeYourAuras) {
    const lib = env?.lib;
    if (!lib || you === undefined) return false;
    const name = d.name.toLowerCase();
    if (state.zones.battlefield.some((id) => { const c = chars(state, lib, id); return c.controller === you && c.subtypes.includes('Aura') && c.name.toLowerCase() === name; })) return false;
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
  if (f.attached && !(f.attached === 'enchanted' && d.auraSeats?.some((s) => !f.attachedBy || s === you)) && !hasAttached(state, d.id, f.attached, env, f.attachedBy ? you : undefined)) return false;
  if (f.attachedBy && you === undefined) return false;
  if (f.targetsYou) {
    const spell = state.objects[d.id]?.stack;
    if (you === undefined || !spell || !spell.targets.some((req) => req.some((t) => 'player' in t && t.player === you))) return false;
  }
  if (f.noManaSpent) {
    const spell = state.objects[d.id]?.stack;
    if (!spell || spell.paid.mana.length > 0) return false;
  }
  if (f.notFromHand) {
    const spell = state.objects[d.id]?.stack;
    if (!spell || spell.castFrom === 'hand') return false;
  }
  if (f.attackingYou) {
    const target = state.turn.combat?.attackers.find((a) => a.id === d.id)?.target;
    if (you === undefined || !target || !('player' in target) || target.player !== you) return false;
  }
  if (f.onCreature) {
    const on = state.objects[d.id]?.attachedTo;
    const host = on && 'obj' in on ? state.objects[on.obj] : undefined;
    if (!host || !(env?.all?.find((x) => x.id === host.id) ?? (env?.lib ? chars(state, env.lib, host.id) : null))?.types.includes('creature')) return false;
  }
  if (f.onSource) {
    const on = state.objects[d.id]?.attachedTo;
    if (!on || !('obj' in on) || on.obj !== source) return false;
  }
  const look = (ref: Ref): Derived | null | undefined => (env?.look ? env.look(ref) : undefined);
  if (f.inCombatWith) {
    const other = f.inCombatWith.t === 'self' && !env?.look ? source : look(f.inCombatWith)?.id ?? null;
    // What has left the battlefield is in no combat now: the turn's log knows what it fought (turnFacts.ts, CR 608.2h).
    if (other === null || !(inCombatWith(state, d.id, other) || foughtTheGone(state, d.id, other))) return false;
  }
  if (f.powerVs) {
    const other = look(f.powerVs.of);
    const stat = f.powerVs.stat ?? 'power';
    const mine = d[stat];
    const theirs = other ? other[f.powerVs.ofStat ?? stat] : null;
    if (mine === null || theirs === null || theirs === undefined || !compare(mine, f.powerVs.cmp, theirs)) return false;
  }
  // Marked damage too: the log is written only once the ability that dealt it has finished.
  if (f.wasDealtDamage && (state.objects[d.id]?.damage ?? 0) === 0 && (readTurnLog(state)?.damagedBy[d.id] ?? []).length === 0) return false;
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
  }
  if (f.anyOf && !f.anyOf.some(again)) return false;
  // "of the chosen type": what was chosen for the source as it entered, or what it last had (chosen.ts, CR 614.12, 608.2h).
  if (asksChosen(f) && !chosenFits(f, d, chosenFor(state, source, source !== null && state.objects[source] ? null : env?.look?.({ t: 'self' }) ?? null))) return false;
  return true;
}
