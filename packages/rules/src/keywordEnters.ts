// Keywords that work as their permanent enters the battlefield (CR 614.1c, 614.12): the time
// counters of vanishing, and riot's choice between a +1/+1 counter and haste.
//
// replace.ts asks vanishingCounters for the counters; zones.ts calls riotAfterEntering once a
// permanent has entered and runs the 'riot' task. The question is put before state-based actions
// are next checked and before any trigger is put on the stack (the agenda runs first), as the
// question about a planeswalker's loyalty is (zones.askLoyalty), so nothing sees the permanent
// between entering and the answer.
import { TRIBUTE, tributesOf } from './tribute.js';
import { putCounters } from './replaceTasks.js';
import { ask, makePrompt, takeAnswers } from './agenda.js';
import { chars } from './characteristics.js';
import { everyCreatureType } from './creatureTypes.js';
import { emit } from './events.js';
import type { AbilityIR, AbilityOf, ObjectFilter } from './ir.js';
import { keywordAbility } from './ir.js';
import type { CardLibrary } from './library.js';
import { newId } from './rng.js';
import type { GameObject, GameState, Json, ObjId, Task } from './state.js';
import { findObject, getObject, makeMoveRequest, stamp, tally } from './state.js';
import { loosenShared, shownOf } from './swarm.js';
import { cantBeSacrificed } from './playerRules.js';
import { matchesObjectFilter } from './layers.js';
import { filterText } from './text/explain.js';
import { enteredTogether, without } from './replace.js';
import { moveObjects } from './zones.js';

/** CR 702.63a: the time counters a permanent with these abilities enters with; each instance adds its own (CR 702.63c). */
export function vanishingCounters(own: readonly AbilityIR[]): number {
  let n = 0;
  for (const a of own) if (a.kind === 'keyword' && a.kw === 'vanishing' && a.n !== undefined && a.n > 0) n += a.n;
  return n;
}

/** CR 702.176a: the time counters of a permanent whose spell was cast for its impending cost. */
export function impendingCounters(own: readonly AbilityIR[]): number {
  return own.find((a): a is AbilityOf<'keyword'> => a.kind === 'keyword' && a.kw === 'impending')?.n ?? 0;
}

/** The colors among units of mana (CR 105.2, 106.1a): colorless is no color. */
export const colorsAmong = (mana: readonly { type: string }[]): number => new Set(mana.map((u) => u.type).filter((c) => c !== 'C')).size;

/**
 * CR 702.44a: the counters of sunburst, one for each color of mana spent to cast the spell that is
 * entering (none for a permanent that was not cast, CR 702.44b); each instance adds its own (CR 702.44d).
 */
export function sunburstCounters(own: readonly AbilityIR[], from: GameObject | null, creature: boolean): { kind: string; n: number } | null {
  const times = own.filter((a) => a.kind === 'keyword' && a.kw === 'sunburst').length;
  const n = times === 0 || from?.stack?.kind !== 'spell' ? 0 : times * colorsAmong(from.stack.paid.mana);
  return n > 0 ? { kind: creature ? '+1/+1' : 'charge', n } : null;
}

/**
 * CR 702.136a: queues riot's choice for a permanent that has just entered, once for each instance
 * of riot it has (CR 702.136b). Its abilities are read as it is on the battlefield, so riot that
 * another permanent gives ("Creatures you control have riot") counts (CR 614.12).
 */
export function riotAfterEntering(state: GameState, lib: CardLibrary, id: ObjId): void {
  readAheadAfterEntering(state, lib, id);
  const obj = findObject(state, id);
  if (!obj || obj.zone !== 'battlefield') return;
  const d = chars(state, lib, id);
  // A spell's permanent is looked at twice (stack.ts): it is asked once for each devour it has.
  const devours = d.abilities.flatMap((a) => (a.ir.kind === 'keyword' && a.ir.kw === 'devour' && (a.ir.n !== undefined || a.ir.x !== undefined) ? [{ n: a.ir.n ?? null, ...(a.ir.filter ? { filter: a.ir.filter } : {}) }]
    // The same said of other things, which is no devouring.
    : a.ir.kind === 'replacement' && a.ir.rep.apply.k === 'sacrificesForCounters' ? [{ n: a.ir.rep.apply.each, filter: a.ir.rep.apply.filter, said: true }] : []));
  if (devours.length > 0 && !state.agenda.some((t) => t.k === 'custom' && t.module === 'zones' && t.name === 'devour' && t.memo.obj === id)) {
    queue(state, { k: 'custom', module: 'zones', name: 'devour', stage: 0, memo: { obj: id, left: devours as unknown as Json } });
  }
  const tributes = tributesOf(state, lib, id);
  if (tributes.length > 0 && !state.agenda.some((t) => t.k === 'custom' && t.module === 'zones' && t.name === TRIBUTE && t.memo.obj === id)) {
    queue(state, { k: 'custom', module: 'zones', name: TRIBUTE, stage: 0, memo: { obj: id, left: tributes } });
  }
  if (!d.keywords.includes('riot')) return;
  const n = d.abilities.filter((a) => a.ir.kind === 'keyword' && a.ir.kw === 'riot').length;
  if (n > 0) queue(state, { k: 'custom', module: 'zones', name: 'riot', stage: 0, memo: { obj: id, left: n } });
}

/** CR 702.155b: queues the choice of chapter for a Saga with read ahead that has just entered. */
export function readAheadAfterEntering(state: GameState, lib: CardLibrary, id: ObjId): void {
  const obj = findObject(state, id);
  if (!obj || obj.zone !== 'battlefield') return;
  const d = chars(state, lib, id);
  // A spell's permanent is looked at twice (stack.ts): it is asked once.
  const asking = state.agenda.some((t) => t.k === 'custom' && t.module === 'zones' && t.name === 'readAhead' && t.memo.obj === id);
  if (!asking && d.keywords.includes('readAhead') && d.subtypes.includes('Saga') && lastChapter(d.abilities) > 0) queue(state, { k: 'custom', module: 'zones', name: 'readAhead', stage: 0, memo: { obj: id } });
}

const lastChapter = (abilities: ReturnType<typeof chars>['abilities']): number =>
  Math.max(0, ...abilities.flatMap((a) => (a.ir.kind === 'triggered' && a.ir.when.ev === 'chapter' ? a.ir.when.chapters ?? [] : [])));

export function runReadAhead(state: GameState, lib: CardLibrary, t: Task): void {
  const id = typeof t.memo.obj === 'string' ? t.memo.obj : '';
  const obj = findObject(state, id);
  if (!obj || obj.zone !== 'battlefield') {
    if (state.pending !== null && t.stage > 0) state.pending = null;
    return;
  }
  const d = chars(state, lib, id);
  const last = lastChapter(d.abilities);
  if (t.stage >= 1) {
    const answer = state.pending ? takeAnswers(state).answers[0] : undefined;
    const n = answer?.k === 'chooseNumber' ? Math.min(last, Math.max(1, Math.trunc(answer.n))) : 1;
    // CR 702.155b, 715.2b: the counters below the chosen chapter are simply there, so that skipped
    // chapters do not trigger; the last one is put, so that the chosen chapter does.
    if (n > 1) obj.counters.lore = n - 1;
    putCounters(state, lib, obj.id, 'lore', 1, d.controller, 0, undefined, false, true);
    return;
  }
  ask(state, makePrompt(state, {
    seat: d.controller, for: obj.id, title: 'choosing a chapter to start at',
    body: { k: 'chooseNumber', min: 1, max: last, text: 'Read ahead: which chapter does ' + d.name + ' start at?' },
    default: { k: 'chooseNumber', n: 1 },
  }), { ...t, stage: 1 });
}

/**
 * The 'devour' task (CR 702.82a): the creatures its controller chooses are sacrificed, all at once,
 * and N +1/+1 counters are put on it for each; then the next devour it has, if any. memo.left: the
 * numbers still to come; memo.beside: tokens made with it. What enters at the same time cannot be chosen (CR 614.13a).
 */
export function runDevour(state: GameState, lib: CardLibrary, t: Task): void {
  const id = typeof t.memo.obj === 'string' ? t.memo.obj : '';
  const left = Array.isArray(t.memo.left) ? t.memo.left : [];
  const first = left[0] as { n: number | null; filter?: ObjectFilter; said?: true } | undefined;
  const answer = t.stage >= 1 && state.pending ? takeAnswers(state).answers[0] : undefined;
  if (first === undefined || findObject(state, id)?.zone !== 'battlefield') return;
  // Another quality than creatures (CR 702.82c); n null: as many counters for each as there are ("devour X").
  const { n, filter = { types: ['creature'] } } = first;
  const d = chars(state, lib, id);
  const entry = state.events.find(({ e }) => e.k === 'zone' && e.to === 'battlefield' && e.new === id)?.e;
  const beside = [...(Array.isArray(t.memo.beside) ? t.memo.beside as ObjId[] : []), ...(entry?.k === 'zone' ? enteredTogether(state, entry.batch) : [])];
  // It is not there yet itself: neither its rules nor its replacement effects are about what goes (CR 614.12).
  let before = without(state, [id]);
  const canGo = (): ObjId[] => state.zones.battlefield.filter((x) => {
    if (x === id || beside.includes(x)) return false;
    const other = chars(before, lib, x);
    return other.controller === d.controller && matchesObjectFilter(before, filter, other, d.controller, first.said ? id : null) && !cantBeSacrificed(before, lib, x);   // CR 101.2
  });
  let able = canGo();
  if (t.stage === 0 && able.length > 0) {
    // Each of a swarm is one to choose (swarm.ts).
    loosenShared(state, [able], shownOf(tally(able.map((x) => findObject(state, x) ?? {}))));
    before = without(state, [id]);
    able = canGo();
    ask(state, makePrompt(state, {
      seat: d.controller, for: id, title: first.said ? 'choosing what to sacrifice' : 'choosing what to devour',
      body: { k: 'chooseObjects', from: able, min: 0, max: able.length, text: (first.said ? 'Sacrifice any number of ' : 'Devour: sacrifice any number of ') + filterText(filter, true) + '. ' + d.name + ' enters with ' + (n ?? 'as many') + ' +1/+1 ' + (n === 1 ? 'counter' : 'counters') + (n === null ? ' for each as you sacrifice.' : ' for each.') },
      default: { k: 'chooseObjects', objs: [] },
    }), { ...t, stage: 1 });
    return;
  }
  const eaten = answer?.k === 'chooseObjects' ? answer.objs.filter((x) => able.includes(x)) : [];
  if (eaten.length > 0) {
    const self = getObject(state, id);
    if (!first.said) self.devoured = [...(self.devoured ?? []), ...eaten.map((x) => { const was = chars(before, lib, x); return { types: [...was.types], subtypes: [...was.subtypes], everyCreatureType: everyCreatureType(was) }; })];
    const order = state.zones.battlefield;
    state.zones.battlefield = order.filter((x) => x !== id);
    moveObjects(state, lib, eaten.map((x) => makeMoveRequest(x, 'graveyard', 'sacrifice', { asEnters: id })));
    const now = state.zones.battlefield;
    state.zones.battlefield = [...order.filter((x) => x === id || now.includes(x)), ...now.filter((x) => !order.includes(x))];
    putCounters(state, lib, id, '+1/+1', (n ?? eaten.length) * eaten.length, d.controller, 0, undefined, false, true);
  }
  if (left.length > 1) queue(state, { k: 'custom', module: 'zones', name: 'devour', stage: 0, memo: { obj: id, left: left.slice(1) as unknown as Json, ...(t.memo.beside === undefined ? {} : { beside: t.memo.beside }) } });
}

/** Beneath the task that waits for the open prompts (agenda.ts): that one must stay on top. */
function queue(state: GameState, t: Task): void {
  if (state.pending) state.agenda.splice(Math.max(0, state.agenda.length - 1), 0, t);
  else state.agenda.push(t);
}

/** The 'riot' task: stage 0 asks its controller, stage 1 gives the counter or haste, then asks for the next instance. */
export function runRiot(state: GameState, lib: CardLibrary, t: Task): void {
  const id = typeof t.memo.obj === 'string' ? t.memo.obj : '';
  const left = typeof t.memo.left === 'number' ? t.memo.left : 1;
  const obj = findObject(state, id);
  const there = obj !== undefined && obj.zone === 'battlefield';
  if (t.stage >= 1) {
    const answer = state.pending ? takeAnswers(state).answers[0] : undefined;
    if (!there || !obj || !answer || answer.k !== 'yesNo') return;
    const d = chars(state, lib, id);
    if (answer.yes) {
      // CR 122.6: a counter it enters with is a counter put on it.
      putCounters(state, lib, obj.id, '+1/+1', 1, d.controller, 0, undefined, false, true);
    } else {
      // "It gains haste": for as long as it stays on the battlefield (the effect names this object only, CR 400.7).
      state.effects.push({
        id: newId(state, 'e', (x) => state.effects.some((e) => e.id === x)),
        layer: '6', timestamp: stamp(state), source: obj.id, controller: d.controller,
        affected: { locked: [obj.id] }, modify: { k: 'addAbilities', abilities: [keywordAbility('haste')] },
        cda: false, duration: 'permanent', createdTurn: state.turn.number, origin: 'resolved',
      });
      emit(state, 'public', { k: 'note', text: d.name + ' has haste (riot).' });
    }
    if (left > 1) queue(state, { k: 'custom', module: 'zones', name: 'riot', stage: 0, memo: { obj: id, left: left - 1 } });
    return;
  }
  if (!there || !obj) return;
  const d = chars(state, lib, id);
  ask(state, makePrompt(state, {
    seat: d.controller, for: obj.id, title: 'choosing a +1/+1 counter or haste for riot',
    body: { k: 'yesNo', text: 'Riot: does ' + d.name + ' enter with a +1/+1 counter? Yes: it gets the counter. No: it gains haste instead.' },
    default: { k: 'yesNo', yes: true },
  }), { ...t, stage: 1 });
}
