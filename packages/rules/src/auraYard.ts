// An Aura that finds itself in the graveyard: the exception of CR 400.7f to "an object that changes
// zones is a new object" (CR 400.7).
import type { GameState, ObjId, StackData } from './state.js';
import { findObject } from './state.js';

/**
 * CR 400.7f: an ability that triggered as the enchanted permanent left the battlefield finds the card its
 * Aura became in the graveyard, put there with that permanent or afterwards for being attached to nothing
 * (CR 704.5m). null: it is not there (any more), or this is no such ability. Which card that is, is kept
 * on the ability as it is put on the stack (StackData.auraCard): the event is forgotten in time, and a
 * card that comes to lie there later is another object.
 */
export function auraInYard(state: GameState, st: StackData): ObjId | null {
  const was = st.sourceLki;
  if (st.ability?.kind !== 'triggered' || !was || was.card === null || !was.subtypes.includes('Aura')) return null;
  if (![st.ability.when, ...(st.ability.when.or ?? [])].some((w) => w.subject === 'attached' && (w.ev === 'dies' || w.ev === 'leaves' || w.ev === 'putIntoGraveyard'))) return null;
  let became = st.auraCard ?? null;
  if (became === null) {
    // The object it became as it left the battlefield, not one that came of it later (CR 400.7).
    const left = state.events.find((x) => x.e.k === 'zone' && x.e.old === was.id && x.e.from === 'battlefield')?.e;
    if (left?.k === 'zone' && left.to === 'graveyard') became = left.new;
  }
  const now = became === null ? undefined : findObject(state, became);
  return now?.zone === 'graveyard' && now.card === was.card ? now.id : null;
}
