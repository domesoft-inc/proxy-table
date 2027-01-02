// Ascend and the city's blessing (CR 702.131). The blessing is a designation a player gets once
// and keeps for the rest of the game (702.131c); it is public and lives in
// PlayerState.designations. A permanent with ascend gives it "any time" its controller controls
// ten or more permanents (702.131b: no trigger, nothing to respond to): the engine looks each time
// state-based actions are checked, which is every time anybody could act on the difference. A
// spell with ascend looks once, as it resolves (702.131a).
import { allChars, chars } from './characteristics.js';
import { emit } from './events.js';
import type { CardLibrary } from './library.js';
import { couldSay, libraryFacts } from './library.js';
import type { GameObject, GameState, Seat } from './state.js';
import { hasKeyword, hasSubtype, hasSupertype, hasType, isPlaying, tally } from './state.js';

export const CITY_BLESSING = 'cityBlessing';
/** CR 702.131a-b. */
export const ASCEND_PERMANENTS = 10;

/** An enduring story (CR 702.195): kept for the rest of the game likewise, by a player with storied and three artifacts, Sagas or legendary permanents. */
export const ENDURING_STORY = 'enduringStory';
/** CR 702.195a. */
export const STORIED_PERMANENTS = 3;
type Lasting = typeof CITY_BLESSING | typeof ENDURING_STORY;

const holds = (state: GameState, seat: Seat, as: Lasting): boolean => (state.players[seat]?.designations ?? []).includes(as);
export const hasBlessing = (state: GameState, seat: Seat): boolean => holds(state, seat, CITY_BLESSING);
export const hasStory = (state: GameState, seat: Seat): boolean => holds(state, seat, ENDURING_STORY);

/** Gives the blessing or the story (or by a fix takes it away again) and says so. */
export function setBlessing(state: GameState, seat: Seat, on: boolean, as: Lasting = CITY_BLESSING): void {
  const p = state.players[seat];
  if (!p || holds(state, seat, as) === on) return;
  const rest = (p.designations ?? []).filter((d) => d !== as);
  if (on) p.designations = [...rest, as];
  else if (rest.length > 0) p.designations = rest;
  else delete p.designations;
  emit(state, 'public', { k: 'designation', as, seat: on ? seat : null, ...(on ? {} : { from: seat }) });
}

/** CR 702.131b: every player who controls a permanent with ascend and ten or more permanents gets the blessing. */
export function checkAscend(state: GameState, lib: CardLibrary): void {
  if (tally(state.zones.battlefield.map((id) => state.objects[id] ?? {})) < ASCEND_PERMANENTS) return;
  if (state.players.every((p) => p.status !== 'playing' || hasBlessing(state, p.seat))) return;
  if (!couldSay(state, lib, 'ascend')) return;
  const all = allChars(state, lib, 'battlefield');
  for (const p of state.players) {
    if (!isPlaying(state, p.seat) || hasBlessing(state, p.seat)) continue;
    const mine = all.filter((d) => d.controller === p.seat);
    if (tally(mine) >= ASCEND_PERMANENTS && mine.some((d) => hasKeyword(d, 'ascend'))) setBlessing(state, p.seat, true);
  }
}

/** CR 702.195a: every player who controls a permanent with storied, and three or more that are artifacts, Sagas or legendary, has an enduring story. */
export function checkStoried(state: GameState, lib: CardLibrary): void {
  if (tally(state.zones.battlefield.map((id) => state.objects[id] ?? {})) < STORIED_PERMANENTS || !libraryFacts(lib).storied) return;
  if (state.players.every((p) => p.status !== 'playing' || hasStory(state, p.seat))) return;
  const all = allChars(state, lib, 'battlefield');
  for (const p of state.players) {
    if (!isPlaying(state, p.seat) || hasStory(state, p.seat)) continue;
    const mine = all.filter((d) => d.controller === p.seat);
    if (mine.some((d) => hasKeyword(d, 'storied')) && tally(mine.filter((d) => hasType(d, 'artifact') || hasSubtype(d, 'Saga') || hasSupertype(d, 'legendary'))) >= STORIED_PERMANENTS) setBlessing(state, p.seat, true, ENDURING_STORY);
  }
}

/** CR 702.131a: a spell with ascend, as it starts to resolve. */
export function ascendAsResolving(state: GameState, lib: CardLibrary, obj: GameObject): void {
  if (obj.stack?.kind !== 'spell' || hasBlessing(state, obj.controller)) return;
  if (!hasKeyword(chars(state, lib, obj.id), 'ascend')) return;
  const mine = allChars(state, lib, 'battlefield').filter((d) => d.controller === obj.controller);
  if (tally(mine) >= ASCEND_PERMANENTS) setBlessing(state, obj.controller, true);
}
