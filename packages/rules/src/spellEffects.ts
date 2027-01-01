// What was done to a permanent spell on the stack goes on applying to the permanent it becomes
// (CR 400.7a): "Whenever you cast a Dragon creature spell from your graveyard, it gains "When this
// creature dies, exile it."" gives the ability to the spell, and the permanent has it.
import type { Out, Run, StepOf } from './effects/context.js';
import { MANUAL, objectsOf, quantity, whole } from './effects/context.js';
import type { GameState, ObjId } from './state.js';

/** stack.ts calls this as a permanent spell resolves: effects fixed on the spell are fixed on the permanent from now on. */
export function carryToPermanent(state: GameState, spell: ObjId, permanent: ObjId): void {
  for (const e of state.effects) {
    if (!('locked' in e.affected) || !e.affected.locked.includes(spell)) continue;
    e.affected = { locked: e.affected.locked.map((id) => (id === spell ? permanent : id)) };
  }
  // CR 609.7a: a permanent spell chosen as the source of damage is also the permanent it becomes.
  for (const s of state.shields ?? []) if (s.from?.id === spell) s.from = { ...s.from, id: permanent };
  for (const r of state.redirects ?? []) if (r.next?.from?.id === spell) r.next = { ...r.next, from: { ...r.next.from, id: permanent } };
}

/** Whether an object is a spell on the stack that an effect may be fixed on (a card or a copy, not an ability). */
export function isSpellOnStack(state: GameState, id: ObjId): boolean {
  const o = state.objects[id];
  return o !== undefined && o.zone === 'stack' && o.kind !== 'ability' && o.stack?.kind === 'spell';
}

/** The permanent a spell becomes enters with these counters, besides any others (CR 614.12, 122.6a). */
export function addEnterCounters(state: GameState, id: ObjId, kind: string, n: number): void {
  const st = isSpellOnStack(state, id) ? state.objects[id]?.stack : null;
  if (st && n > 0) st.enterWith = { ...(st.enterWith ?? {}), [kind]: (st.enterWith?.[kind] ?? 0) + n };
}

/** "That creature enters with two additional +1/+1 counters on it", of a spell just cast. */
export function enterWith(run: Run, step: StepOf<'enterWith'>): Out {
  // Countered or resolved since: nothing is left to say of how it enters.
  if (!objectsOf(run, step.what).some((id) => isSpellOnStack(run.state, id))) return 'next';
  const n = whole(quantity(run, step.n));
  if (n === null) return MANUAL('It enters with counters (the engine could not work out how many).');
  for (const id of objectsOf(run, step.what)) addEnterCounters(run.state, id, step.kind, n);
  return 'next';
}
