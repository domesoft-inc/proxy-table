// Collecting evidence (CR 701.59): exiling any number of cards from the payer's graveyard with total
// mana value N or more, as part of a cost. costs.ts asks here what the cards add up to and which to
// suggest; the answer to the question is checked like any choice with a total (answers.ts atLeast).
import { makePrompt } from './agenda.js';
import { chars } from './characteristics.js';
import type { CardLibrary } from './library.js';
import type { Prompt } from './prompts.js';
import { EVIDENCE_TITLE } from './promptTitles.js';
import type { GameState, ObjId, Seat } from './state.js';

/** What each of these cards counts for: its mana value in the graveyard (CR 202.3). */
export const evidenceValues = (state: GameState, lib: CardLibrary, ids: readonly ObjId[]): Record<ObjId, number> =>
  Object.fromEntries(ids.map((id) => [id, chars(state, lib, id).manaValue]));

export const evidenceTotal = (state: GameState, lib: CardLibrary, ids: readonly ObjId[]): number =>
  Object.values(evidenceValues(state, lib, ids)).reduce((n, v) => n + v, 0);

/** As few of these cards as reach the total, with none to spare; null when all of them together do not (CR 701.59b). */
export function suggestEvidence(state: GameState, lib: CardLibrary, from: readonly ObjId[], need: number): ObjId[] | null {
  const worth = evidenceValues(state, lib, from);
  const value = (id: ObjId): number => worth[id] ?? 0;
  let sum = 0;
  let picked: ObjId[] = [];
  for (const id of [...from].sort((a, b) => value(b) - value(a))) {
    if (sum >= need) break;
    picked.push(id);
    sum += value(id);
  }
  if (sum < need) return null;
  for (const id of [...picked]) if (sum - value(id) >= need) { picked = picked.filter((x) => x !== id); sum -= value(id); }
  return picked;
}

/** Which cards to exile: the answer must reach the total (answers.ts). Everyone sees the graveyard, so there is nothing to keep quiet. */
export const evidencePrompt = (state: GameState, lib: CardLibrary, seat: Seat, about: ObjId, from: ObjId[], need: number): Prompt => makePrompt(state, {
  seat, for: about, title: EVIDENCE_TITLE,
  body: { k: 'chooseObjects', from, min: 1, max: from.length, text: 'Exile cards from your graveyard with total mana value ' + need + ' or more', atLeast: { stat: 'manaValue', n: need, values: evidenceValues(state, lib, from) } },
  default: { k: 'chooseObjects', objs: suggestEvidence(state, lib, from, need) ?? [] },
});
