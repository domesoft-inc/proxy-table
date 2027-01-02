// Who controls a permanent, kept in step with the effects that say so (CR 108.4, 110.2, 613.1b).
//
// characteristics.controllerOf answers "who controls this now" from the layers every time it is
// asked. This file is what follows from a CHANGE of that answer, whatever made it: a resolved
// "gain control", an exchange (CR 701.12), an Aura that says "you control enchanted creature"
// arriving or leaving, an effect ending because its source left or its controller no longer
// controls the source (CR 611.2b), a player leaving the game (CR 800.4a).
//
//  - settleControl looks at every permanent, and for one whose controller is no longer the one
//    last seen (GameObject.heldBy, or the base controller): it is removed from combat (CR 506.4),
//    it has not been under its controller's control continuously (CR 302.6), and a 'control'
//    event says so. priority.advance calls it in every round, so nobody ever gets priority, and
//    no state-based action is checked, with a change unnoticed; the executors call it at once.
//  - It also ends the effects whose "for as long as you control ~" stopped being true
//    (ContinuousEffect.youControl) and drops control effects that can never apply again.
//
// Nothing here moves an object: Auras and Equipment stay where they are attached and keep their
// own controller (CR 303.4e, 301.5d); a commander is its owner's commander under any controller
// (CR 903.3), so commander.ts and zones.ts ask about the owner.
import { ask, makePrompt, takeAnswers } from './agenda.js';
import { allChars, chars, controllerOf } from './characteristics.js';
import { removeFromCombat } from './combat.js';
import { emit } from './events.js';
import { effectActive } from './layers.js';
import type { CardLibrary } from './library.js';
import { showHidden } from './linked.js';
import { controlForbidden } from './playerRules.js';
import type { ContinuousEffect, EffectDuration, GameObject, GameState, ObjId, RuleEffect, Seat, Task } from './state.js';
import { dropRing } from './ring.js';
import { newId } from './rng.js';
import { findObject, objectsIn, opponentsOf, stamp } from './state.js';
import { staticControl } from './statics.js';

/** Whether the source of a "for as long as you control ~" effect is still a permanent its controller controls (CR 611.2b). */
function stillControlled(state: GameState, lib: CardLibrary, e: Pick<ContinuousEffect, 'source' | 'controller'>): boolean {
  const source = e.source === null ? undefined : findObject(state, e.source);
  return source !== undefined && source.zone === 'battlefield' && controllerOf(state, lib, source) === e.controller;
}

/** Whether an effect tied to its source by "you control ~" or "~ remains tapped" goes on (CR 611.2b). Once it ended it does not come back (an untap ends it at once: events.ts endTiedTo). */
function stillTied(state: GameState, lib: CardLibrary, e: Pick<ContinuousEffect, 'source' | 'controller' | 'youControl' | 'sourceTapped'>): boolean {
  if (e.youControl && !stillControlled(state, lib, e)) return false;
  const source = e.sourceTapped && e.source !== null ? findObject(state, e.source) : undefined;
  return !e.sourceTapped || (source?.zone === 'battlefield' && source.status.tapped);
}

/**
 * Brings the game in line with who controls what now. Cheap when nothing changes control: no
 * stored layer 2 effect, no "as long as you control" effect, no permanent held by another player
 * and no static ability that gives control.
 */
export function settleControl(state: GameState, lib: CardLibrary): void {
  // CR 611.2b: "for as long as you control ~" ends with the control of the source. One ending can
  // end another (the source of the second was held by the first), so until none ends.
  for (let again = state.effects.some((e) => e.youControl || e.sourceTapped); again;) {
    const before = state.effects.length;
    state.effects = state.effects.filter((e) => stillTied(state, lib, e));
    again = state.effects.length < before;
  }
  // "For as long as it has a flood counter on it": of each thing alone, and for good (CR 611.2b). The last counter leaving ends it at
  // once (events.ts endWithCounter); here go those that had none to begin with, or are gone.
  if (state.effects.some((e) => e.whileCounter !== undefined)) {
    state.effects = state.effects.flatMap((e) => {
      const kind = e.whileCounter;
      if (kind === undefined || !('locked' in e.affected)) return [e];
      const locked = e.affected.locked.filter((id) => (findObject(state, id)?.counters[kind] ?? 0) > 0);
      return locked.length === e.affected.locked.length ? [e] : locked.length > 0 ? [{ ...e, affected: { locked } }] : [];
    });
  }
  // The same for the combat rules of resolved effects; one that ended does not come back with the source.
  if (state.combatRules?.some((e) => e.youControl || e.sourceTapped)) {
    const left = state.combatRules.filter((e) => stillTied(state, lib, { ...e, source: e.source ?? null }));
    if (left.length > 0) state.combatRules = left; else delete state.combatRules;
  }
  // "For as long as it has a vow counter on it" ends with the counter, for that creature alone; another counter does not bring it back.
  if (state.combatRules?.some((e) => e.whileCounter !== undefined)) {
    const lasting = state.combatRules.flatMap((e) => {
      const kind = e.whileCounter;
      if (kind === undefined) return [e];
      const objs = e.objs.filter((id) => (findObject(state, id)?.counters[kind] ?? 0) > 0);
      return objs.length === e.objs.length ? [e] : objs.length > 0 || e.match !== undefined ? [{ ...e, objs }] : [];
    });
    if (lasting.length > 0) state.combatRules = lasting; else delete state.combatRules;
  }
  // And for goad (CR 701.15), "can't attack or block" and "doesn't untap"; "for as long as ~ remains on the battlefield" ends with the permanent alone.
  const left = (e: RuleEffect): boolean => e.duration === 'whileSource' && e.source !== undefined && findObject(state, e.source)?.zone !== 'battlefield';
  if (state.ruleEffects.some(left)) state.ruleEffects = state.ruleEffects.filter((e) => !left(e));
  if (state.ruleEffects.some((e) => e.youControl || e.sourceTapped)) state.ruleEffects = state.ruleEffects.filter((e) => stillTied(state, lib, { ...e, source: e.source ?? null }));
  const stored = state.effects.some((e) => e.layer === '2');
  const held = state.zones.battlefield.some((id) => state.objects[id]?.heldBy !== undefined);
  if (!stored && !held && !staticControl(state, lib)) return;

  const now = new Map<ObjId, Seat>();
  for (const d of allChars(state, lib, 'battlefield')) now.set(d.id, d.controller);
  for (const obj of objectsIn(state, 'battlefield')) {
    const to = now.get(obj.id) ?? obj.controller;
    const from = obj.heldBy ?? obj.controller;
    if (to === obj.controller) delete obj.heldBy; else obj.heldBy = to;
    if (to === from) continue;
    // CR 302.6, 506.4: under another player's control it is summoning sick and leaves combat.
    obj.controlSinceTurn = state.turn.number;
    removeFromCombat(state, obj.id);
    dropRing(obj);   // CR 701.54a
    emit(state, 'public', { k: 'control', obj: obj.id, from, to });
    showHidden(state, obj, to);
  }
  // A control effect that can never apply again: its source left ("until ~ leaves the
  // battlefield", an object that left has a new id, CR 400.7) or what it was locked to is gone.
  if (stored) {
    state.effects = state.effects.filter((e) => e.layer !== '2' || !('locked' in e.affected)
      || (e.affected.locked.some((id) => ['battlefield', 'phased'].includes(findObject(state, id)?.zone ?? '')) && (e.duration !== 'whileSource' || effectActive(state, e))));
  }
}

/** After a change the caller has already dealt with (a fix): what settleControl remembers, without the consequences. */
export function noteController(state: GameState, lib: CardLibrary, obj: GameObject): void {
  if (obj.zone !== 'battlefield') return;
  const to = controllerOf(state, lib, obj);
  if (to === obj.controller) delete obj.heldBy; else obj.heldBy = to;
}

export interface ControlChange { obj: ObjId; to: Seat }

/**
 * One or more control-changing effects that begin together (CR 613.1b, timestamps in the order
 * given, CR 613.7b), then their consequences. Nothing is checked here: the caller has decided
 * that every one of them happens.
 */
export function giveControl(
  state: GameState, lib: CardLibrary, changes: readonly ControlChange[],
  by: { source: ObjId | null; controller: Seat; duration: EffectDuration; youControl?: boolean; sourceTapped?: boolean; whileCounter?: string },
): void {
  for (const c of changes) {
    state.effects.push({
      id: newId(state, 'e', (id) => state.effects.some((e) => e.id === id)),
      layer: '2', timestamp: stamp(state), source: by.source, controller: by.controller,
      // CR 611.2c: the permanent is fixed when the effect begins.
      affected: { locked: [c.obj] }, modify: { k: 'control', to: c.to }, cda: false, duration: by.duration, createdTurn: state.turn.number, origin: 'resolved',
      ...(by.youControl ? { youControl: true as const } : {}), ...(by.sourceTapped ? { sourceTapped: true as const } : {}), ...(by.whileCounter === undefined ? {} : { whileCounter: by.whileCounter }),
    });
  }
  settleControl(state, lib);
}

/** Whether a rule stops this seat from gaining control of the permanent (CR 101.2; playerRules.controlForbidden). */
export function mayTake(state: GameState, lib: CardLibrary, obj: GameObject, to: Seat): boolean {
  return !controlForbidden(state, lib, obj, to);
}

// ---------------------------------------------------------------------------------------------
// "As ~ enters, choose an opponent. ~ enters under their control" (CR 110.2, 614.12)
// ---------------------------------------------------------------------------------------------

/** The name of the 'custom' task of zones.ts that asks which opponent. */
export const ENTERS_UNDER = 'entersUnder';

/**
 * For a permanent that has just entered with that ability: the player it entered under chooses
 * an opponent, and the permanent is that opponent's from the start (its base controller, not a
 * control effect: nothing ends it). As riot's choice (keywordEnters.ts), the question is on the
 * agenda before state-based actions are checked and before any trigger is put on the stack, so
 * nothing sees the permanent between entering and the answer. With one opponent there is nothing
 * to ask; with none it stays (CR 609.3).
 */
export function entersUnderAfterEntering(state: GameState, lib: CardLibrary, id: ObjId): void {
  const obj = findObject(state, id);
  if (!obj || obj.zone !== 'battlefield') return;
  const d = chars(state, lib, id);
  if (!d.abilities.some((a) => a.ir.kind === 'replacement' && a.ir.rep.event === 'enter' && a.ir.rep.apply.k === 'entersUnder' && a.ir.rep.match.what === 'self')) return;
  const options = opponentsOf(state, d.controller);
  if (options.length === 0) return;
  if (options.length === 1) { enterUnder(state, lib, obj, d.controller, options[0] as Seat); return; }
  const t: Task = { k: 'custom', module: 'zones', name: ENTERS_UNDER, stage: 0, memo: { obj: id } };
  // Beneath the task that waits for the open prompts (agenda.ts): that one must stay on top.
  if (state.pending) state.agenda.splice(Math.max(0, state.agenda.length - 1), 0, t);
  else state.agenda.push(t);
}

function enterUnder(state: GameState, lib: CardLibrary, obj: GameObject, chooser: Seat, to: Seat): void {
  emit(state, 'public', { k: 'chosen', seat: chooser, player: to });
  obj.controller = to;
  delete obj.heldBy;
  obj.controlSinceTurn = state.turn.number;
  emit(state, 'public', { k: 'note', text: chars(state, lib, obj.id).name + " enters under that player's control." });
}

/** The task: stage 0 asks the player it entered under, stage 1 hands the permanent to the opponent chosen. */
export function runEntersUnder(state: GameState, lib: CardLibrary, t: Task): void {
  const id = typeof t.memo.obj === 'string' ? t.memo.obj : '';
  const obj = findObject(state, id);
  if (!obj || obj.zone !== 'battlefield') { if (t.stage >= 1 && state.pending) takeAnswers(state); return; }
  const chooser = obj.controller;
  const options = opponentsOf(state, chooser);
  if (t.stage >= 1) {
    const answer = state.pending ? takeAnswers(state).answers[0] : undefined;
    const seat = answer && answer.k === 'choosePlayer' && options.includes(answer.seat) ? answer.seat : options[0];
    if (seat !== undefined) enterUnder(state, lib, obj, chooser, seat);
    return;
  }
  if (options.length === 0) return;
  ask(state, makePrompt(state, {
    seat: chooser, for: obj.id, title: 'choosing an opponent',
    body: { k: 'choosePlayer', options, text: 'Choose an opponent: ' + chars(state, lib, id).name + ' enters under their control.' },
    default: { k: 'choosePlayer', seat: options[0] as Seat },
  }), { ...t, stage: 1 });
}
