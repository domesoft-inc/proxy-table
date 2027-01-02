// Whether an optional instruction could only do nothing (CR 608.2d: a player can't choose what is impossible; CR 118.3, 118.12: nor pay with what is not there).
import { allChars, chars } from '../characteristics.js';
import type { EffectIR, Ref, StepIR } from '../ir.js';
import { wholeHand } from '../ir.js';
import { matchesObjectFilter } from '../layers.js';
import { cantBeMadeToSacrifice, countersForbidden, drawsAllowed, lifeLocked } from '../playerRules.js';
import type { ObjId, Seat } from '../state.js';
import { findObject, hasType, opponentsOf, tally, zoneList } from '../state.js';
import { choiceAmong, forSacrifice, openAmount, openStat } from './choices.js';
import type { Run } from './context.js';
import { filterEnv, objectsOf, players, quantity, whole } from './context.js';
import { countersOf } from '../filterMore.js';
/** Instructions that act on objects they name, and on nothing else: none there, nothing done. */
const ACTS: ReadonlySet<string> = new Set(['exile', 'move', 'returnToHand', 'sacrifice', 'destroy', 'tap', 'untap', 'counters']);
/** Of those, the ones for permanents only. */
const PERMANENTS: ReadonlySet<string> = new Set(['sacrifice', 'destroy', 'tap', 'untap']);

/**
 * True only when that is certain, and when everybody at the table can tell: a hand is known by its
 * size alone, so "put a land card from your hand" is still asked of a player who holds none.
 */
export function doesNothing(run: Run, body: EffectIR, offered = false): boolean {
  if (body.steps.length === 0) return false;
  if (offered && tooFew(run, body)) return true;
  const blind = run.blind ?? null;
  // Set once an instruction before chose nothing: "it" is nothing then.
  let nothing = false;
  const idle = body.steps.every((s, i) => {
    if (s.op === 'chooses') { nothing = choosesNothing(run, s, body.steps[i + 1]); return nothing; }
    // "Whenever a creature that fought this way dies": where none could fight, there is none to wait for.
    if (s.op === 'fight') { nothing = noFight(run, s); return nothing; }
    if (s.op === 'delayed') return nothing && s.watch === 'object' && s.on?.t === 'it';
    return idleStep(run, s, nothing);
  });
  // What the engine could not tell is not told here: the instruction itself says so when it runs.
  const sure = (run.blind ?? null) === blind;
  run.blind = blind;
  return idle && sure;
}

/**
 * "You may sacrifice two creatures", "you may mill four cards" with fewer than that: it can't be chosen (CR 608.2d, 701.17b), though
 * who is told to do it does as much as possible. offered: something follows from doing it ("if you do"). By what everybody can tell: how many cards of a kind a hand holds is not told by this.
 */
function tooFew(run: Run, body: EffectIR): boolean {
  const s = body.steps[0];
  if (s?.op === 'chooses') {
    if (s.plus || s.kinds || s.aside || s.outOf || s.among || s.atMost || s.upTo || s.differentNames || s.filter.zone === 'library' || typeof s.n !== 'number') return false;
    const seat = one(run, s);
    if (seat === null) return false;
    return (s.filter.zone === 'hand' ? zoneList(run.state, 'hand', seat) : choiceAmong(run, s, seat, body.steps[1])).length < s.n;
  }
  // Under "can't draw cards" a draw can't be chosen, out of an empty library it can (CR 121.3, 121.3a); life that can't change is no cost to pay (CR 119.7, 119.8).
  if (body.steps.length === 1 && (s?.op === 'draw' || s?.op === 'gainLife' || s?.op === 'loseLife')) {
    const seat = one(run, s);
    return seat !== null && (s.op === 'draw' ? drawsAllowed(run.state, run.lib, seat, 1) === 0 : lifeLocked(run.state, run.lib, seat, s.op === 'gainLife' ? 'gain' : 'lose'));
  }
  if ((s?.op !== 'discard' && s?.op !== 'mill' && s?.op !== 'playerSacrifices') || typeof s.n !== 'number') return false;
  const seat = one(run, s);
  if (seat === null) return false;
  if (s.op === 'playerSacrifices') return !s.all && !s.rest && !s.share && !s.greatest && s.elseDiscard === undefined && toGiveUp(run, s, seat) < s.n;
  if (s.op === 'mill') return zoneList(run.state, 'library', seat).length < s.n;
  if (s.upTo || s.all || s.what || s.unlessControls) return false;
  return zoneList(run.state, 'hand', seat).length < s.n;
}

/** How many permanents this player controls that fit and can be sacrificed (CR 701.21a). */
const toGiveUp = (run: Run, s: Extract<StepIR, { op: 'playerSacrifices' }>, seat: Seat): number =>
  tally(allChars(run.state, run.lib, 'battlefield').filter((d) => d.controller === seat && !cantBeMadeToSacrifice(run.state, run.lib, d.id) && matchesObjectFilter(run.state, { ...s.filter, controller: 'any' }, d, seat, run.self, filterEnv(run))));

function choosesNothing(run: Run, s: Extract<StepIR, { op: 'chooses' }>, next: StepIR | undefined): boolean {
  if (s.plus || s.kinds || s.aside || s.outOf || (s.among && !forSacrifice(next)) || s.filter.zone === 'library') return false;
  const seat = one(run, s);
  if (seat === null || (s.filter.zone === 'hand' && zoneList(run.state, 'hand', seat).length > 0)) return false;
  return choiceAmong(run, s, seat, next).length === 0;
}

/** CR 701.14b: with one of the two gone, or no longer a creature, neither fights. */
function noFight(run: Run, s: Extract<StepIR, { op: 'fight' }>): boolean {
  const speaks = (ref: Ref): boolean => ref.t === 'it' || ref.t === 'self' || (ref.t === 'target' && ref.req.what === 'object');
  if (s.each || !speaks(s.a) || !speaks(s.b)) return false;
  const able = (ref: Ref): ObjId[] => objectsOf(run, ref).filter((id) => findObject(run.state, id)?.zone === 'battlefield' && hasType(chars(run.state, run.lib, id), 'creature'));
  return s.pair ? able(s.a).length < 2 : able(s.a).length === 0 || able(s.b).length === 0;
}

/** The one player an instruction is for; null when it is for several or nobody. */
function one(run: Run, s: { who: Parameters<typeof players>[1]; whoRef?: Ref }): Seat | null {
  const seats = players(run, s.who, s.whoRef);
  return seats.length === 1 ? (seats[0] as Seat) : null;
}

/** The permanents an attaching instruction speaks of; null when that is not known before it runs. */
function attachable(run: Run, ref: Ref, nothing: boolean): ObjId[] | null {
  if (nothing && ref.t === 'it') return [];
  const known = ref.t === 'it' || ref.t === 'self' || (ref.t === 'target' && ref.req.what === 'object') || (ref.t === 'each' && (ref.filter.zone ?? 'battlefield') === 'battlefield');
  return known ? objectsOf(run, ref).filter((id) => findObject(run.state, id)?.zone === 'battlefield') : null;
}

/** Whether the counters an instruction takes off are there: all of a number it names, else at least one (CR 118.3, 122.1, 608.2d). */
function hasCounters(run: Run, id: ObjId, s: Extract<StepIR, { op: 'counters' }>): boolean {
  const has = findObject(run.state, id)?.counters ?? {};
  const there = Math.max(...(s.kinds ?? [s.kind]).map((kind) => countersOf(has, kind)));
  return there >= (s.all !== true && typeof s.n === 'number' ? s.n : 1);
}

function idleStep(run: Run, s: StepIR, nothing: boolean): boolean {
  const { state, lib } = run;
  if (s.op === 'discard') {
    // A whole hand can be discarded also when it holds no card (CR 118.5); one card of it cannot.
    const seat = wholeHand(s) ? null : one(run, s);
    return seat !== null && zoneList(state, 'hand', seat).length === 0;
  }
  if (s.op === 'playerSacrifices') {
    const seat = s.rest || s.elseDiscard !== undefined ? null : one(run, s);
    return seat !== null && toGiveUp(run, s, seat) === 0;
  }
  // The top of a library that holds no card (how many cards it holds is no secret, CR 400.2, 401.3).
  if (s.op === 'look' && s.zone === 'library' && s.reveal === true) {
    const seat = one(run, s);
    return seat !== null && zoneList(state, 'library', seat).length === 0;
  }
  if (s.op === 'mill') {
    const seat = one(run, s);
    return seat !== null && zoneList(state, 'library', seat).length === 0;
  }
  if (s.op === 'gainLife') return s.who === 'you' && !s.whoRef && (openAmount(s.n) || openStat(run, s.n)) && whole(quantity(run, s.n)) === 0;
  // What is done for a player of your choice, once or several times, where it can be done for none (CR 118.3, 119.7).
  // None of it is asked for where it is to be done no times at all: that is done (CR 118.5).
  if (s.op === 'process') {
    const [first, then] = s.body.steps;
    if (s.times === undefined || whole(quantity(run, s.times)) === 0) return false;
    return first?.op === 'chooses' ? choosesNothing(run, first, then) : first?.op === 'choosePlayer' && first.able !== undefined && first.from === 'opponent' && opponentsOf(state, run.you).every((p) => lifeLocked(state, lib, p, 'gain'));
  }
  // The top no cards of a library.
  if (s.op === 'dig') return s.who === 'you' && (openAmount(s.n) || openStat(run, s.n)) && (whole(quantity(run, s.n)) ?? 1) <= 0;
  // CR 122.5: no counter to move, or nowhere to move it.
  if (s.op === 'moveCounters') {
    const there = (ref: Ref): ObjId[] => (ref.t === 'target' || ref.t === 'self' || ref.t === 'it' ? objectsOf(run, ref).filter((id) => findObject(state, id)?.zone === 'battlefield') : ['?']);
    const from = there(s.from);
    return !from.some((id) => id === '?' || Object.entries(findObject(state, id)?.counters ?? {}).some(([kind, n]) => n > 0 && (s.kind === undefined || s.kind === kind))) || there(s.to).length === 0;
  }
  // CR 701.3: nothing to attach, or nothing to attach it to.
  if (s.op === 'attach') {
    const what = attachable(run, s.what, nothing);
    const to = attachable(run, s.to, nothing);
    return what?.length === 0 || to?.length === 0 || (what?.length === 1 && to?.length === 1 && what[0] === to[0]);
  }
  // With the permanent gone, nothing becomes a copy or anything else, and nothing gains or gets anything (CR 608.2c, 608.2d):
  // "if you do" has nothing to follow. ("It gains flashback" is said of a card in a graveyard, so only of ~ itself is that certain.)
  if (s.op === 'becomeCopy' || s.op === 'become' || s.op === 'pump' || s.op === 'grant') return s.what.t === 'self' && run.st.kind !== 'spell' && run.st.sourceLki?.zone === 'battlefield' && !objectsOf(run, s.what).some((id) => findObject(state, id)?.zone === 'battlefield');
  if (!ACTS.has(s.op)) return false;
  const on = (s.op === 'counters' ? s.on : 'what' in s ? s.what : undefined) as Ref | undefined;
  if (on === undefined || typeof on !== 'object' || !(on.t === 'it' || on.t === 'self' || (on.t === 'target' && on.req.what === 'object') || (on.t === 'result' && on.of === 'milled'))) return false;   // What was milled everybody has seen (CR 701.17a).
  const from = 'from' in s ? s.from : undefined;
  const acts = (id: ObjId): boolean => {
    const zone = findObject(state, id)?.zone;
    if (PERMANENTS.has(s.op)) return zone === 'battlefield';
    // Counters also go on cards in exile (CR 122.1), never on those that have left for a hidden zone or a graveyard.
    if (s.op === 'counters') return (zone === 'battlefield' || zone === 'exile' || zone === 'stack' || zone === 'command') && (s.remove === true ? hasCounters(run, id, s) : !countersForbidden(state, lib, { obj: id }, s.kind));
    return zone !== undefined && (typeof from !== 'string' || zone === from);
  };
  return nothing && on.t === 'it' ? true : !objectsOf(run, on).some(acts);
}
