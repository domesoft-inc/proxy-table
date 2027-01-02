// Battles (CR 310): who protects one, and a Siege's defeat.
//
// A battle enters with defense counters (zones.ts, as a planeswalker does with loyalty), can be
// attacked by anyone whose defending player its protector is (combat.ts), loses a counter for each
// damage (damage.ts) and goes to the graveyard with none left (sba.ts). The protector is
// GameObject.protector, absent on everything that is not a battle.
import { ask, makePrompt, queueTask, takeAnswers } from './agenda.js';
import { chars } from './characteristics.js';
import { emit } from './events.js';
import type { AbilityIR } from './ir.js';
import { dataSpan } from './ir.js';
import type { CardLibrary } from './library.js';
import type { GameObject, GameState, ObjId, Seat, Task } from './state.js';
import { findObject, isPlaying, opponentsOf } from './state.js';

/** The name of the zones task that asks who protects a battle. */
export const PROTECTOR = 'protector';

/** CR 310.12a: a Siege is protected by an opponent of its controller; CR 310.9a: any other battle by its controller. */
export function protectorOptions(state: GameState, subtypes: readonly string[], controller: Seat): Seat[] {
  if (subtypes.includes('Siege')) return opponentsOf(state, controller);
  return isPlaying(state, controller) ? [controller] : [];
}

function setProtector(state: GameState, obj: GameObject, chooser: Seat, seat: Seat): void {
  obj.protector = seat;
  if (seat !== chooser) emit(state, 'public', { k: 'chosen', seat: chooser, player: seat });
}

/**
 * Gives a battle its protector: at once when there is one choice, else its controller is asked
 * before anything else happens. subtypes: of the battle as it entered (a card cast transformed
 * still shows its front face at this moment, so they are passed in).
 */
export function chooseProtector(state: GameState, lib: CardLibrary, id: ObjId, subtypes?: readonly string[]): void {
  const obj = findObject(state, id);
  if (!obj || obj.zone !== 'battlefield') return;
  const d = chars(state, lib, id);
  const types = subtypes ?? d.subtypes;
  const options = protectorOptions(state, types, d.controller);
  if (options.length === 0) return;   // CR 310.11: sba.ts puts it into the graveyard
  if (options.length === 1) { setProtector(state, obj, d.controller, options[0] as Seat); return; }
  const t: Task = { k: 'custom', module: 'zones', name: PROTECTOR, stage: 0, memo: { obj: id } };
  queueTask(state, t);
}

/** The task: stage 0 asks the battle's controller, stage 1 takes the answer. */
export function runProtector(state: GameState, lib: CardLibrary, t: Task): void {
  const id = typeof t.memo.obj === 'string' ? t.memo.obj : '';
  const obj = findObject(state, id);
  if (!obj || obj.zone !== 'battlefield' || !chars(state, lib, id).types.includes('battle')) { if (t.stage >= 1 && state.pending) takeAnswers(state); return; }
  const d = chars(state, lib, id);
  const options = protectorOptions(state, d.subtypes, d.controller);
  if (t.stage >= 1) {
    const answer = state.pending ? takeAnswers(state).answers[0] : undefined;
    const seat = answer && answer.k === 'choosePlayer' && options.includes(answer.seat) ? answer.seat : options[0];
    if (seat !== undefined) setProtector(state, obj, d.controller, seat);
    return;
  }
  if (options.length === 0) return;
  ask(state, makePrompt(state, {
    seat: d.controller, for: obj.id, title: 'choosing who protects a battle',
    body: { k: 'choosePlayer', options, text: 'Which opponent protects ' + d.name + '?' },
    default: { k: 'choosePlayer', seat: options[0] as Seat },
  }), { ...t, stage: 1 });
}

/** CR 310.12b: the ability every Siege has. It is exiled, and its back face may be cast for free. */
export const SIEGE_DEFEAT: AbilityIR = {
  kind: 'triggered', conf: 'understood',
  span: dataSpan('Siege: with no defense left it is exiled, and you may cast its other side for free.'),
  when: { ev: 'counterRemoved', filter: { nameIsSelf: true }, counter: 'defense', last: true }, optional: false,
  effect: { steps: [{ op: 'move', what: { t: 'self' }, to: 'exile' }, { op: 'castNow', what: { t: 'it' }, free: true, optional: true, transformed: true }] },
};
