// Meld (CR 701.42, 712.4): "if you both own and control A, B, and ~, exile them, then meld them
// into ~". The cards are exiled together and one permanent comes back that all of them represent:
// the source's card with its other side up. The other cards wait in exile, named by the permanent
// (GameObject.melded), and go where it goes when it leaves the battlefield (CR 712.21; zones.ts).
//
// A card file names two-sided cards "Mask 1" and "Mask 2", so a card is asked for by its name
// without that number.
import type { Out, Run, StepOf } from './effects/context.js';
import { moveAll } from './effects/context.js';
import { emit } from './events.js';
import type { CardLibrary } from './library.js';
import { getDef, printedName } from './library.js';
import { allChars } from './characteristics.js';
import type { GameState, ObjId, Seat } from './state.js';
import { findObject, getObject, makeMoveRequest } from './state.js';
import { sideless } from './text/grammar/sideless.js';
import * as zones from './zones.js';

const key = (name: string): string => sideless(name).toLowerCase();

/** The source and a different card of each name, all owned and controlled by you (CR 712.4a), or null when one is missing. */
export function ownedTogether(state: GameState, lib: CardLibrary, names: readonly string[], you: Seat, self: ObjId | null): ObjId[] | null {
  // CR 701.42b: only cards can be melded, not tokens or copies.
  const mine = allChars(state, lib, 'battlefield').filter((d) => {
    const o = getObject(state, d.id);
    return d.owner === you && d.controller === you && o.kind === 'card' && !o.copyOf && !d.faceDown;
  });
  if (self === null || !mine.some((d) => d.id === self)) return null;
  const out: ObjId[] = [self];
  for (const name of names) {
    const found = mine.find((d) => !out.includes(d.id) && key(d.name) === key(name));
    if (!found) return null;
    out.push(found.id);
  }
  return out;
}

export function meld(run: Run, step: StepOf<'meld'>): Out {
  const { state, lib, memo } = run;
  memo.them = [];
  const ids = ownedTogether(state, lib, step.names, run.you, run.self);
  if (!ids) return 'next';
  const cards = ids.map((id) => getObject(state, id).card);
  moveAll(run, ids, 'exile', 'effect');
  const now = cards.map((c) => (c === null ? undefined : findObject(state, state.cards[c]?.obj ?? '')));
  const front = now[0];
  // CR 701.42c: what can't be melded stays in exile.
  if (!front || now.some((o) => o?.zone !== 'exile') || getDef(lib, state.cards[cards[0] as string]?.def as string).faces.length < 2) return 'next';
  // Its other side is up as it enters, so that side says how it enters (CR 712.14a).
  front.face = 'back';
  const made = zones.moveObject(state, lib, makeMoveRequest(front.id, 'battlefield', 'effect', { controller: run.you, face: 'back' }));
  if (made.k !== 'moved' || made.obj === null || made.to !== 'battlefield') return 'next';
  const whole = getObject(state, made.obj);
  whole.melded = cards.slice(1).filter((c) => c !== null);
  memo.them = [whole.id];
  emit(state, 'public', { k: 'note', text: 'Seat ' + (run.you + 1) + ' melds ' + cards.length + ' cards into ' + (printedName(state, lib, whole) ?? 'one permanent') + '.' });
  return 'next';
}
