// What was done to a permanent spell on the stack goes on applying to the permanent it becomes
// (CR 400.7a): "Whenever you cast a Dragon creature spell from your graveyard, it gains "When this
// creature dies, exile it."" gives the ability to the spell, and the permanent has it.
import type { GameState, ObjId } from './state.js';

/** stack.ts calls this as a permanent spell resolves: effects fixed on the spell are fixed on the permanent from now on. */
export function carryToPermanent(state: GameState, spell: ObjId, permanent: ObjId): void {
  for (const e of state.effects) {
    if (!('locked' in e.affected) || !e.affected.locked.includes(spell)) continue;
    e.affected = { locked: e.affected.locked.map((id) => (id === spell ? permanent : id)) };
  }
}

/** Whether an object is a spell on the stack that an effect may be fixed on (a card or a copy, not an ability). */
export function isSpellOnStack(state: GameState, id: ObjId): boolean {
  const o = state.objects[id];
  return o !== undefined && o.zone === 'stack' && o.kind !== 'ability' && o.stack?.kind === 'spell';
}
