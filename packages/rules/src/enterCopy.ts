// "You may have ~ enter as a copy of any creature on the battlefield, except ..." (CR 707.5, 614.1c).
//
// As enterChoice.ts does for the other "as ~ enters" choices, the permanent enters and the choice
// is the next thing the agenda runs, before state-based actions and before any trigger is put on
// the stack. The copy is an effect of layer 1 with the copiable values fixed then (CR 707.2c).
// What the copied permanent says of its own entering (tapped, counters, a choice) applies too.
import { payLifeAfterEntering, revealAfterEntering } from './enterReveal.js';
import { emit } from './events.js';
import { ask, makePrompt, takeAnswers } from './agenda.js';
import { allChars, chars } from './characteristics.js';
import { clone } from './clone.js';
import { withExceptions } from './copies.js';
import { copiableValuesOf } from './copyValues.js';
import { chooseAfterEntering } from './enterChoice.js';
import { riotAfterEntering } from './keywordEnters.js';
import { matchesObjectFilter } from './layers.js';
import type { AbilityIR, ReplacementOutcome } from './ir.js';
import type { CardLibrary } from './library.js';
import { newId } from './rng.js';
import { enteringChanges, enteringLoyalty, stripCounters } from './replace.js';
import type { Derived, GameState, ObjId, Task } from './state.js';
import { findObject, stamp } from './state.js';
import { putCounters } from './replaceTasks.js';
import { askLoyalty } from './zones.js';

export type CopyOnEntry = Extract<ReplacementOutcome, { k: 'entersAsCopy' }>;

const isCopyAbility = (ir: AbilityIR): boolean => ir.kind === 'replacement' && ir.rep.event === 'enter' && ir.rep.apply.k === 'entersAsCopy';

/** The "enter as a copy" ability a permanent with these abilities has for itself, if it has one that is read. */
export function copyOnEntry(d: Pick<Derived, 'abilities'>): CopyOnEntry | null {
  for (const { ir } of d.abilities) {
    if (ir.kind === 'replacement' && ir.conf === 'understood' && ir.rep.apply.k === 'entersAsCopy' && ir.rep.match.what === 'self') return ir.rep.apply;
  }
  return null;
}

/** Queues the question for a permanent that has just entered; false when it has no such ability. */
export function copyAfterEntering(state: GameState, lib: CardLibrary, id: ObjId): boolean {
  const obj = findObject(state, id);
  if (!obj || obj.zone !== 'battlefield' || obj.status.faceDown || !copyOnEntry(chars(state, lib, id))) return false;
  const t: Task = { k: 'custom', module: 'zones', name: 'enterCopy', stage: 0, memo: { obj: id } };
  if (state.pending) state.agenda.splice(Math.max(0, state.agenda.length - 1), 0, t);
  else state.agenda.push(t);
  return true;
}

function options(state: GameState, lib: CardLibrary, d: Derived, c: CopyOnEntry): ObjId[] {
  return allChars(state, lib, c.of.zone ?? 'battlefield')
    .filter((x) => x.id !== d.id && !x.faceDown && matchesObjectFilter(state, c.of, x, d.controller, d.id))
    .map((x) => x.id);
}

function become(state: GameState, lib: CardLibrary, id: ObjId, model: ObjId, c: CopyOnEntry): void {
  const obj = findObject(state, id);
  const of = findObject(state, model);
  if (!obj || !of) return;
  const before = chars(state, lib, id);
  const seen = copiableValuesOf(state, lib, of);
  if (seen === null) return;
  let values = withExceptions(seen, c.mods);
  if (values !== null && c.keepOwn) values = withExceptions(values, [{ k: 'addAbilities', abilities: before.abilities.map((a) => a.ir).filter((ir) => !isCopyAbility(ir)) }]);
  if (values === null) return;
  // Other permanents' effects already put their counters as the card moved (CR 614.12): only the rest is added.
  const had = enteringChanges(state, lib, before, [], before.controller, null).counters;
  state.effects.push({
    id: newId(state, 'e', (x) => state.effects.some((e) => e.id === x)),
    layer: '1', timestamp: stamp(state), source: id, controller: before.controller,
    affected: { locked: [id] }, modify: { k: 'copy', values: clone(values) }, cda: false,
    duration: c.untilEOT ? 'untilEOT' : 'permanent', createdTurn: state.turn.number, origin: 'resolved',
  });
  if (c.tapped) obj.status.tapped = true;
  // What the copy says of its own entering (CR 707.5).
  const now = chars(state, lib, id);
  const own = values.abilities.filter((a) => !isCopyAbility(a));
  const entering = enteringChanges(state, lib, now, own, now.controller, null);
  if (entering.tapped) obj.status.tapped = true;
  revealAfterEntering(state, lib, id, entering.reveal);
  if (entering.payLife !== undefined) payLifeAfterEntering(state, lib, id, entering.payLife);
  if (entering.strip) stripCounters(state);
  // enteringChanges has already applied what changes the amount (CR 614.16): put as they are.
  for (const [kind, total] of Object.entries(entering.counters)) {
    const n = total - (entering.strip ? 0 : had[kind] ?? 0);
    if (n <= 0) continue;
    obj.counters[kind] = (obj.counters[kind] ?? 0) + n;
    emit(state, 'public', { k: 'counters', on: { obj: id }, kind, delta: n });
  }
  if (now.types.includes('planeswalker')) {
    const loyalty = enteringLoyalty(values.loyalty, null);
    if (loyalty === 'ask') askLoyalty(state, id, 1);
    else if (loyalty > 0) putCounters(state, lib, id, 'loyalty', loyalty);
  }
  riotAfterEntering(state, lib, id);
  chooseAfterEntering(state, lib, id);
}

/** The task: stage 0 asks what to copy, stage 1 makes the copy. */
export function runEnterCopy(state: GameState, lib: CardLibrary, t: Task): void {
  const id = typeof t.memo.obj === 'string' ? t.memo.obj : '';
  const obj = findObject(state, id);
  const d = obj && obj.zone === 'battlefield' ? chars(state, lib, id) : null;
  const c = d ? copyOnEntry(d) : null;
  if (t.stage >= 1 && state.pending) {
    const answer = takeAnswers(state).answers[0];
    const model = answer && answer.k === 'chooseObjects' ? answer.objs[0] : undefined;
    if (d && c && model !== undefined && options(state, lib, d, c).includes(model)) become(state, lib, id, model, c);
    // Nothing chosen: the other choices it makes as it enters are still its own.
    else if (d) chooseAfterEntering(state, lib, id);
    return;
  }
  if (!d || !c) return;
  const from = options(state, lib, d, c);
  if (from.length === 0) { chooseAfterEntering(state, lib, id); return; }
  ask(state, makePrompt(state, {
    seat: d.controller, for: id, title: 'choosing what ' + d.name + ' copies',
    body: { k: 'chooseObjects', from, min: 0, max: 1, text: 'Choose what ' + d.name + ' enters as a copy of, or nothing.' },
    default: { k: 'chooseObjects', objs: [] },
  }), { ...t, stage: 1 });
}
