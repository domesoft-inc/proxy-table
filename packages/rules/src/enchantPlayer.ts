// Auras on players (CR 303.4, 702.5d): "Enchant player", "Enchant opponent". The Aura spell targets
// a player (casting.ts auraTarget), enters attached to that player (stack.ts, zones.ts) and is put
// into its owner's graveyard when that player has left the game or may not be enchanted by it
// (sba.ts, CR 704.5m). This file answers who "enchanted player" is (CR 303.4m).
import type { CardLibrary } from './library.js';
import { controllerOf } from './characteristics.js';
import type { Derived, GameState, ObjId, Seat } from './state.js';
import { findObject, isPlaying } from './state.js';
import { monarchOf } from './monarch.js';
import { chosenFor } from './chosen.js';
import type { TriggerIR } from './ir.js';

/** The player a permanent is attached to, or last was (lki, for a source that is gone); null when it is attached to no player still in the game. */
export function enchantedPlayer(state: GameState, source: ObjId | null, lki?: Derived | null): Seat | null {
  const src = source === null ? undefined : findObject(state, source);
  const to = src && src.zone === 'battlefield' ? src.attachedTo : lki?.attachedTo ?? null;
  return to !== null && 'player' in to && isPlaying(state, to.player) ? to.player : null;
}

/** Whether the player an event is about is the one a trigger names (TriggerIR.player). */
export function eventPlayerIs(state: GameState, who: NonNullable<TriggerIR['player']>, player: Seat | null, source: ObjId | null, lki?: Derived | null, lib?: CardLibrary): boolean {
  if (player === null) return false;
  if (who === 'eitherChosen') { const c = chosenFor(state, source, lki); return c.player === player || c.second === player; }
  if (who === 'chosen') return chosenFor(state, source, lki).player === player;
  // "Enchanted creature's controller": whoever controls what the source is attached to now, or last did.
  if (who === 'attachedController') {
    const src = source === null ? undefined : findObject(state, source);
    const to = src && src.zone === 'battlefield' ? src.attachedTo : lki?.attachedTo ?? null;
    const host = to !== null && 'obj' in to ? findObject(state, to.obj) : undefined;
    return host !== undefined && (lib ? controllerOf(state, lib, host) : host.controller) === player;
  }
  return (who === 'monarch' ? monarchOf(state) : enchantedPlayer(state, source, lki)) === player;
}
