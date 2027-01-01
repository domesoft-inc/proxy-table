// Day and night (CR 732, 702.145): a designation of the game itself, in GameState.dayNight, public and
// absent until something makes it one of the two. From then on it is always one of them.
//
//  - In each untap step, after phasing, the spells the player of the turn before cast in that turn
//    decide whether it changes (CR 502.2; startTurn notes how many, checkDayNight asks).
//  - Daybound and nightbound: such a permanent turns over at once when it shows the wrong face, and
//    nothing else can turn it over (CR 702.145b-f). settleDayNight does it, at the moments state-based
//    actions are checked and as the designation changes. A card with daybound that enters while it is
//    night enters with its back face up (zones.ts, entersAtNight).
//  - The players correct it with a fix (setDayNightByFix), like any other state.
import { deedAfterEntering } from './enterDeed.js';
import { allChars, chars } from './characteristics.js';
import { emit } from './events.js';
import type { CardLibrary } from './library.js';
import { faceOf, getDef, hasBack, libraryFacts } from './library.js';
import { partTurns } from './merged.js';
import type { GameObject, GameState, ObjId } from './state.js';
import { objectCant } from './playerRules.js';
import { cardOf, findObject, stamp } from './state.js';
import { loyaltyAfterTransform } from './zones.js';

export type DayNight = 'day' | 'night';

/** Whether the permanent has another face to show: a double-faced card, or a token with two faces. */
export function hasOtherFace(state: GameState, lib: CardLibrary, o: GameObject): boolean {
  if (o.tokenDef) return o.tokenDef.back !== undefined && !isSpellFace(o.tokenDef.back.types);
  const card = cardOf(state, o);
  const def = card && getDef(lib, card.def);
  return !!def && hasBack(def) && !isSpellFace(faceOf(def, o.face === 'back' ? 'front' : 'back').types);
}
/** CR 701.27e: a permanent does not turn into an instant or a sorcery. */
const isSpellFace = (types: readonly string[]): boolean => types.includes('instant') || types.includes('sorcery');

/** CR 701.27: turns a two-faced permanent over; anything else stays as it is. In a merged permanent every part with two faces turns (CR 731.2i). */
export function showOtherFace(state: GameState, lib: CardLibrary, id: ObjId): void {
  const o = findObject(state, id);
  if (!o) return;
  const top = hasOtherFace(state, lib, o);
  const under = (o.pile ?? []).filter((p) => !p.faceDown && partTurns(state, lib, p));
  if (!top && under.length === 0) return;
  // A double-faced token (CR 111.10i): its faces are kept with it, no card stands behind it.
  for (const p of [...(top ? [o] : []), ...under]) {
    if (p.tokenDef?.back) p.tokenDef = { ...p.tokenDef, values: p.tokenDef.back, back: p.tokenDef.values };
    p.face = p.face === 'front' ? 'back' : 'front';
  }
  o.timestamp = o.turnedAt = stamp(state);   // CR 613.7g
  emit(state, 'public', { k: 'transform', obj: id });
  // CR 306.5b speaks only of entering: a permanent that turns into a planeswalker has no loyalty
  // counters, and its controller is asked rather than have it die at once (CR 704.5i).
  if (top) loyaltyAfterTransform(state, lib, id);
  deedAfterEntering(state, lib, id, 'transforms');
}

/** CR 702.145b, 702.145e: a permanent with either ability transforms only by it. */
export const boundToDay = (state: GameState, lib: CardLibrary, id: ObjId): boolean =>
  libraryFacts(lib).daybound && chars(state, lib, id).keywords.some((k) => k === 'daybound' || k === 'nightbound');

/** Makes it day or night; nothing happens when it already is. */
export function becomeDayNight(state: GameState, lib: CardLibrary, is: DayNight): void {
  const was = state.dayNight;
  if (was === is) return;
  state.dayNight = is;
  emit(state, 'public', { k: 'dayNight', is, was: was ?? null });
  turnFaces(state, lib);
}

/** CR 702.145c, 702.145f: every permanent that shows the wrong face turns over. */
function turnFaces(state: GameState, lib: CardLibrary): void {
  if (!libraryFacts(lib).daybound || state.dayNight === undefined) return;
  const [kw, face] = state.dayNight === 'night' ? ['daybound', 'front'] as const : ['nightbound', 'back'] as const;
  for (const d of allChars(state, lib, 'battlefield')) {
    // CR 101.2: one that can't transform stays as it is, until nothing says so any more.
    const o = d.keywords.includes(kw) ? findObject(state, d.id) : undefined;
    if (o && (o.face === face || (o.pile?.some((p) => p.face === face && partTurns(state, lib, p)) ?? false)) && !objectCant(state, lib, d.id, 'transform')) showOtherFace(state, lib, d.id);
  }
}

/** CR 702.145c-g: whatever the permanents with daybound and nightbound ask for now. */
export function settleDayNight(state: GameState, lib: CardLibrary): void {
  if (!libraryFacts(lib).daybound) return;
  if (state.dayNight === undefined) {
    const has = (kw: 'daybound' | 'nightbound'): boolean => allChars(state, lib, 'battlefield').some((d) => d.keywords.includes(kw));
    if (has('daybound')) becomeDayNight(state, lib, 'day');
    else if (has('nightbound')) becomeDayNight(state, lib, 'night');
  }
  turnFaces(state, lib);
}

/** CR 502.2, 732.2: cast is how many spells the player of the turn before cast in it. */
export function checkDayNight(state: GameState, lib: CardLibrary, cast: number): void {
  if (state.dayNight === 'day' && cast === 0) becomeDayNight(state, lib, 'night');
  else if (state.dayNight === 'night' && cast >= 2) becomeDayNight(state, lib, 'day');
}

/** CR 702.145b: whether this card, about to enter face up, enters with its back face up because it is night. */
export function entersAtNight(state: GameState, lib: CardLibrary, obj: GameObject): boolean {
  if (state.dayNight !== 'night' || obj.kind !== 'card' || obj.face !== 'front') return false;
  const card = cardOf(state, obj);
  const def = card ? getDef(lib, card.def) : null;
  return def !== null && hasBack(def) && faceOf(def, 'front').abilities.some((a) => a.kind === 'keyword' && a.kw === 'daybound');
}

/** The 'dayNight' fix: day, night, or neither. No rule is asked. */
export function setDayNightByFix(state: GameState, lib: CardLibrary, is: DayNight | null): void {
  if (is !== null) becomeDayNight(state, lib, is);
  else if (state.dayNight !== undefined) {
    const was = state.dayNight;
    delete state.dayNight;
    emit(state, 'public', { k: 'dayNight', is: null, was });
  }
}
