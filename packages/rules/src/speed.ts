// Speed (CR 702.178, 702.179): a number a player has from the first time they control a permanent with
// "start your engines!" on, up to 4, which is max speed. It is public and lives in PlayerState.speed
// (absent: none, which counts as 0). It goes up by the players' own triggered ability, which has no
// source: once in each of their turns, when an opponent loses life (triggers.collect asks speedTriggers).
import { allChars } from './characteristics.js';
import type { GameEvent } from './events.js';
import { emit } from './events.js';
import type { AbilityOf, StepIR } from './ir.js';
import { dataSpan } from './ir.js';
import { couldBeThere, type CardLibrary } from './library.js';
import type { GameState, PendingTrigger, Seat } from './state.js';
import { hasKeyword, isPlaying, playerOf } from './state.js';

export const MAX_SPEED = 4;
export const SPEED_TEXT = 'Whenever an opponent loses life during your turn, your speed increases by 1, up to 4 (once each turn).';

export const speedOf = (state: GameState, seat: Seat): number => state.players[seat]?.speed ?? 0;

/** Sets a player's speed and says so; 0 is having none. */
export function setSpeed(state: GameState, seat: Seat, n: number): void {
  if (speedOf(state, seat) === n) return;
  const p = playerOf(state, seat);
  if (n <= 0) { delete p.speed; delete p.speedSince; } else {
    if (p.speed === undefined) p.speedSince = state.eventSeq;
    p.speed = n;
  }
  emit(state, 'public', { k: 'speed', seat, n });
}

/** CR 702.179a: whoever controls a permanent with "start your engines!" and has no speed has speed 1. */
export function checkEngines(state: GameState, lib: CardLibrary): void {
  if (state.zones.battlefield.length === 0 || state.players.every((p) => p.status !== 'playing' || p.speed !== undefined) || !couldBeThere(state, lib, 'startEngines')) return;
  for (const d of allChars(state, lib, 'battlefield')) if (hasKeyword(d, 'startEngines') && isPlaying(state, d.controller) && speedOf(state, d.controller) === 0) setSpeed(state, d.controller, 1);
}

/** CR 702.179d: the active player's own ability, for a loss of life of an opponent; once a turn, and only below max speed. */
export function speedTriggers(state: GameState, e: GameEvent): Omit<PendingTrigger, 'id'>[] {
  const b = e.e;
  const seat = state.turn.active;
  if (b.k !== 'life' || b.delta >= 0 || b.cause === 'fix' || b.seat === seat || !isPlaying(state, seat)) return [];
  const p = playerOf(state, seat);
  // (The ability is theirs only from when they have speed: life lost before that is no event of it, though it is looked at afterwards.)
  if (e.seq < (p.speedSince ?? 0)) return [];
  if (p.speed === undefined || p.speed >= MAX_SPEED || p.spedUp === state.turn.number) return [];
  p.spedUp = state.turn.number;
  const steps: StepIR[] = [{ op: 'speedUp' }];
  const ability: AbilityOf<'triggered'> = { kind: 'triggered', conf: 'understood', span: dataSpan(SPEED_TEXT), optional: false, when: { ev: 'losesLife', whose: 'opponent' }, effect: { steps } };
  return [{ controller: seat, source: null, sourceLki: null, abilityIndex: null, delayed: null, event: e.seq, confidence: 'understood', ability, builtin: 'speed', bindings: {}, text: SPEED_TEXT }];
}
