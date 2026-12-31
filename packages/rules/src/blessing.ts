// Ascend and the city's blessing (CR 702.131). The blessing is a designation a player gets once
// and keeps for the rest of the game (702.131c); it is public and lives in
// PlayerState.designations. A permanent with ascend gives it "any time" its controller controls
// ten or more permanents (702.131b: no trigger, nothing to respond to): the engine looks each time
// state-based actions are checked, which is every time anybody could act on the difference. A
// spell with ascend looks once, as it resolves (702.131a).
import { allChars, chars } from './characteristics.js';
import { emit } from './events.js';
import type { CardLibrary } from './library.js';
import { couldSay } from './library.js';
import type { GameObject, GameState, Seat } from './state.js';
import { hasKeyword, isPlaying, tally } from './state.js';

export const CITY_BLESSING = 'cityBlessing';
/** CR 702.131a-b. */
export const ASCEND_PERMANENTS = 10;

export function hasBlessing(state: GameState, seat: Seat): boolean {
  return (state.players[seat]?.designations ?? []).includes(CITY_BLESSING);
}

/** Gives the blessing (or by a fix takes it away again) and says so. */
export function setBlessing(state: GameState, seat: Seat, on: boolean): void {
  const p = state.players[seat];
  if (!p || hasBlessing(state, seat) === on) return;
  const rest = (p.designations ?? []).filter((d) => d !== CITY_BLESSING);
  if (on) p.designations = [...rest, CITY_BLESSING];
  else if (rest.length > 0) p.designations = rest;
  else delete p.designations;
  emit(state, 'public', { k: 'designation', as: 'cityBlessing', seat: on ? seat : null, ...(on ? {} : { from: seat }) });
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

/** CR 702.131a: a spell with ascend, as it starts to resolve. */
export function ascendAsResolving(state: GameState, lib: CardLibrary, obj: GameObject): void {
  if (obj.stack?.kind !== 'spell' || hasBlessing(state, obj.controller)) return;
  if (!hasKeyword(chars(state, lib, obj.id), 'ascend')) return;
  const mine = allChars(state, lib, 'battlefield').filter((d) => d.controller === obj.controller);
  if (tally(mine) >= ASCEND_PERMANENTS) setBlessing(state, obj.controller, true);
}
