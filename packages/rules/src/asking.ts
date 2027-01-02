// While a question is answered that only looks at the state (what a player could do, what a seat may
// see), nothing on the table changes, so what was worked out once holds until the answer is done.
//
// Kept for one state object and only inside the call: the next question starts with nothing, so a state
// changed in place between two questions is read anew. A copy of the state ("the card turned over", "with
// that land tapped") is another object and is never answered from here.
//
// What is kept is shared by everyone who asks: read it, never change it.
import type { CardLibrary } from './library.js';
import type { GameState } from './state.js';

let asking: { state: GameState; lib: CardLibrary; known: Map<string, unknown> } | null = null;

/** Answers with everything worked out through once() worked out one time only. answer must not change the state. */
export function whileAsking<T>(state: GameState, lib: CardLibrary, answer: () => T): T {
  const before = asking;
  if (before?.state !== state || before.lib !== lib) asking = { state, lib, known: new Map() };
  try {
    return answer();
  } finally {
    asking = before;
  }
}

/** Whether a question about this state is being answered, so that what once() works out is kept. */
export const isAsking = (state: GameState, lib: CardLibrary): boolean => asking?.state === state && asking.lib === lib;

/** make(), or what it gave for the same key earlier in this question. Outside a question it is always made anew. */
export function once<T>(state: GameState, lib: CardLibrary, key: string, make: () => T): T {
  if (asking?.state !== state || asking.lib !== lib) return make();
  const { known } = asking;
  if (known.has(key)) return known.get(key) as T;
  const made = make();
  known.set(key, made);
  return made;
}
