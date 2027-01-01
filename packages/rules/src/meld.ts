// Meld (CR 701.42, 712.4): "if you both own and control A, B, and ~, exile them, then meld them
// into ~". The cards are exiled together and one permanent comes back that all of them represent:
// the source's card with its other side up. The other cards wait in exile, named by the permanent
// (GameObject.melded), and go where it goes when it leaves the battlefield (CR 712.21; zones.ts).
//
// A card file names two-sided cards "Mask 1" and "Mask 2", so a card is asked for by its name
// without that number.
import type { Out, Run, StepOf } from './effects/context.js';
import { moveAll } from './effects/context.js';
import { isCopying } from './copyValues.js';
import { emit } from './events.js';
import type { CardType } from './state.js';
import type { CardLibrary } from './library.js';
import { getDef, printedName, sideless } from './library.js';
import { allChars } from './characteristics.js';
import type { GameState, ObjId, Seat } from './state.js';
import { findObject, getObject, makeMoveRequest } from './state.js';
import * as zones from './zones.js';

const key = (name: string): string => sideless(name).toLowerCase();

/** The source and a different card of each name, all owned and controlled by you (CR 712.4a), or null when one is missing. */
export function ownedTogether(state: GameState, lib: CardLibrary, names: readonly string[], you: Seat, self: ObjId | null, type?: CardType): ObjId[] | null {
  // A token or a copy with the name counts too, though it can't be melded (CR 701.42c): the real card first.
  const mine = allChars(state, lib, 'battlefield').filter((d) => d.owner === you && d.controller === you && !d.faceDown)
    .sort((a, b) => Number(meldable(state, b.id)) - Number(meldable(state, a.id)));
  if (self === null || !mine.some((d) => d.id === self)) return null;
  const out: ObjId[] = [self];
  for (const name of names) {
    const found = mine.find((d) => !out.includes(d.id) && key(d.name) === key(name) && (type === undefined || d.types.includes(type)));
    if (!found) return null;
    out.push(found.id);
  }
  return out;
}

/** CR 701.42b-c: only cards meld, not tokens, nor a card that is a copy of another. */
function meldable(state: GameState, id: ObjId): boolean {
  const o = getObject(state, id);
  return o.kind === 'card' && !isCopying(state, o);
}

export function meld(run: Run, step: StepOf<'meld'>): Out {
  const { state, lib, memo } = run;
  memo.them = [];
  const ids = ownedTogether(state, lib, step.names, run.you, run.self, step.type);
  if (!ids) return 'next';
  const cards = ids.map((id) => getObject(state, id).card);
  const can = ids.every((id) => meldable(state, id));
  moveAll(run, ids, 'exile', 'effect');
  const now = cards.map((c) => (c === null ? undefined : findObject(state, state.cards[c]?.obj ?? '')));
  const front = now[0];
  // CR 701.42c: what can't be melded stays in exile.
  if (!can || !front || now.some((o) => o?.zone !== 'exile') || getDef(lib, state.cards[cards[0] as string]?.def as string).faces.length < 2) return 'next';
  // Its other side is up as it enters, so that side says how it enters (CR 712.14a).
  front.face = 'back';
  const made = zones.moveObject(state, lib, makeMoveRequest(front.id, 'battlefield', 'effect', { controller: run.you, face: 'back' }));
  if (made.k !== 'moved' || made.obj === null || made.to !== 'battlefield') {
    const stayed = findObject(state, front.id);
    if (stayed) stayed.face = 'front';
    return 'next';
  }
  const whole = getObject(state, made.obj);
  whole.melded = now.slice(1).map((o) => o!.id);
  memo.them = [whole.id];
  emit(state, 'public', { k: 'note', text: 'Seat ' + (run.you + 1) + ' melds ' + cards.length + ' cards into ' + (printedName(state, lib, whole) ?? 'one permanent') + '.' });
  return 'next';
}
