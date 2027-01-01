// Cards from outside the game (CR 400.11, 400.11a-c): which ones a player may bring in, and how one
// becomes a card of the game. "Wishes" and learn (CR 701.48) use it through effects/outside.ts.
//
// CR 903.11 lets an effect that says so bring such cards into a Commander game, and 903.11a says
// which. Nobody in the group plays a sideboard, so the owners ruled (issue #213, question 5) that any card
// of the player's own card files may be chosen. What is kept of 903.11a is the names: a card with the
// name of one the player started with, or owns in this game, is refused. A card outside the color
// identity of their commander is not: the question carries that identity and the client warns.
//
// The engine knows only the definitions in its library. Whoever runs it adds the chosen card's
// (library.ts extendLibrary) before it applies the answer that names it.
import { createCard, identity } from './commander.js';
import type { ObjectFilter } from './ir.js';
import type { CardDef, CardLibrary, DefKey, FaceDef } from './library.js';
import { findDef } from './library.js';
import type { Answer, Prompt } from './prompts.js';
import type { Comparison } from './ir.js';
import type { GameState, ObjId, Seat } from './state.js';
import { hasSubtype, zoneList } from './state.js';
import { emit } from './events.js';
import * as zones from './zones.js';

const compare = (cmp: Comparison, a: number, b: number): boolean =>
  (cmp === '<' ? a < b : cmp === '<=' ? a <= b : cmp === '=' ? a === b : cmp === '>=' ? a >= b : cmp === '>' ? a > b : a !== b);

const plainName = (name: string): string => name.trim().toLowerCase().replace(/\s+/g, ' ');

/**
 * Whether a card outside the game is what the filter (text/grammar/outside.ts OUTSIDE_FIELDS) says, by its characteristics there: the front face
 * (CR 712.8a), both halves of a split card together (CR 709.4), and what defines its characteristics
 * wherever it is (CR 400.11c, 604.3): changeling and devoid.
 */
export function outsideFits(f: ObjectFilter, def: Pick<CardDef, 'faces' | 'whole'>): boolean {
  const face = def.whole ?? (def.faces[0] as FaceDef);
  const d = {
    types: face.types, subtypes: face.subtypes, keywords: /^changeling\b/im.test(face.text) ? ['changeling'] : [], everyCreatureType: /^changeling\b/im.test(face.text),
  };
  const colors = /^devoid\b/im.test(face.text) ? [] : face.colors;
  if (f.types && !f.types.some((t) => d.types.includes(t))) return false;
  if (f.allTypes && !f.allTypes.every((t) => d.types.includes(t))) return false;
  if (f.subtypes && !f.subtypes.some((s) => hasSubtype(d, s))) return false;
  if (f.allSubtypes && !f.allSubtypes.every((s) => hasSubtype(d, s))) return false;
  if (f.supertypes && !f.supertypes.some((s) => face.supertypes.includes(s))) return false;
  if (f.colors && !f.colors.some((c) => colors.includes(c))) return false;
  if (f.colorless && colors.length > 0) return false;
  if (f.colorCount && !compare(f.colorCount[0], colors.length, f.colorCount[1])) return false;
  if (f.manaValue && !compare(f.manaValue[0], face.manaValue, f.manaValue[1])) return false;
  if (f.name !== undefined && plainName(face.name) !== plainName(f.name)) return false;
  if (f.not && outsideFits(f.not, def)) return false;
  return !f.anyOf || f.anyOf.some((g) => outsideFits(g, def));
}

/** The names a player may not bring in (CR 903.11a): of every card they started with or own in this game, those that have left it too. */
export function takenNames(state: GameState, lib: CardLibrary, seat: Seat): string[] {
  const names = new Set<string>();
  for (const card of Object.values(state.cards)) {
    const def = card.owner === seat ? findDef(lib, card.def) : undefined;
    if (def) names.add(plainName(def.name));
  }
  return [...names].sort();
}

/** The color identity of the player's commanders (CR 903.4). */
export const identityOfSeat = (state: GameState, lib: CardLibrary, seat: Seat): ReturnType<typeof identity> =>
  identity(lib, Object.values(state.cards).filter((c) => c.commander && c.owner === seat).map((c) => c.def));

/** Why these cards may not be brought in, or null. Any other question passes. */
export function outsideProblem(state: GameState, lib: CardLibrary, prompt: Prompt, answer: Answer): string | null {
  if (prompt.body.k !== 'outside' || answer.k !== 'outside') return null;
  const taken = takenNames(state, lib, prompt.seat);
  for (const key of answer.defs) {
    const def = findDef(lib, key);
    if (!def || def.owner !== prompt.seat || def.isToken) return 'That is not a card of yours from outside the game.';
    if (taken.includes(plainName(def.name))) return def.name + ' is in your deck or already in this game: choose a card with another name.';
    if (!outsideFits(prompt.body.filter, def)) return def.name + ' is not a card this effect can bring in.';
  }
  return null;
}

/**
 * Brings a card into the game (CR 400.11b), owned by the player who does it (CR 108.3). It was in no zone
 * before, so this is no zone change. Everyone is told that a card came; which one, only a reveal says.
 */
export function bringIn(state: GameState, lib: CardLibrary, seat: Seat, def: DefKey, to: 'hand' | 'library'): ObjId {
  const id = createCard(state, lib, seat, def, to, false);
  emit(state, 'public', { k: 'note', text: 'Seat ' + (seat + 1) + ' puts a card from outside the game into their ' + to + '.' });
  return id;
}

/** "Shuffle them into your library" (CR 701.24). */
export const shuffleAfter = (state: GameState, lib: CardLibrary, seat: Seat): void => {
  if (zoneList(state, 'library', seat).length > 0) zones.shuffleLibrary(state, lib, seat);
};
