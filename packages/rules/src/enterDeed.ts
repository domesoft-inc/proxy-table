// "As ~ enters, discard your hand", "as ~ enters, sacrifice any number of other creatures. ~ enters with that many
// +1/+1 counters on it" (CR 614.1c, 614.12): what the text says is done as part of its entering. Here it is done right
// after the permanent has come, before state-based actions are checked and before any trigger is put on the
// stack (as enterChoice.ts asks its question): nobody can respond in between, and nothing sees it without it. The
// instructions never speak of a target. "... or is turned face up": the same as it is turned up (CR 708.11);
// "as ~ transforms into ...": by the face it then has.
import { runAtOnce } from './atOnce.js';
import { chars } from './characteristics.js';
import type { CardLibrary } from './library.js';
import type { GameState, ObjId } from './state.js';
import { findObject } from './state.js';
import { withItself } from './withItself.js';

export function deedAfterEntering(state: GameState, lib: CardLibrary, id: ObjId, at: 'enters' | 'turnedUp' | 'transforms' = 'enters'): void {
  const obj = findObject(state, id);
  if (!obj || obj.zone !== 'battlefield' || obj.status.faceDown) return;
  const d = chars(state, lib, id);
  for (const { ir } of d.abilities) {
    if (ir.kind !== 'replacement' || ir.conf !== 'understood' || ir.rep.apply.k !== 'asEnters' || ir.rep.match.what !== 'self' || ((ir.rep.apply.at ?? 'enters') !== at && !(at === 'turnedUp' && ir.rep.apply.orTurnedUp))) continue;
    const { effect, besides } = ir.rep.apply;
    runAtOnce(state, lib, { by: d.controller, source: id, src: d, steps: (besides && at !== 'enters' ? withItself(effect) : effect).steps, bindings: { it: { obj: id } }, ...(obj.announcedX === undefined ? {} : { x: obj.announcedX }), ...(at === 'enters' ? { entering: true as const } : {}), text: d.name + ': ' + ir.span.text });
  }
}
