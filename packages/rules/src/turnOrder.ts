// The queues that change the order of turns and phases (CR 500.7, 500.8, 500.11, 614.10): extra
// turns waiting, extra phases waiting, and what players are still to skip. Only data is kept and
// read here; turn.ts uses the queues where it moves on, effects/turns.ts fills them, fix.ts and
// multiplayer.ts empty them.
import type { SkipWhat } from './ir.js';
import type { ExtraPhase, ExtraTurnRider, GameState, Seat, SkipEffect } from './state.js';

export const seatWord = (seat: Seat): string => 'Seat ' + (seat + 1);

/** The riders list as long as extraTurns (a list of another length, left by older data, counts as none). */
function riders(state: GameState): (ExtraTurnRider | null)[] {
  const t = state.turn;
  const list = t.extraTurnRiders;
  return list && list.length === t.extraTurns.length ? list : t.extraTurns.map(() => null);
}
function keepRiders(state: GameState, list: (ExtraTurnRider | null)[]): void {
  if (list.some((r) => r !== null)) state.turn.extraTurnRiders = list;
  else delete state.turn.extraTurnRiders;
}

/** One more extra turn for seat, taken before those already waiting (CR 500.7: the most recently created first). */
export function addExtraTurn(state: GameState, seat: Seat, rider: ExtraTurnRider | null = null): void {
  const list = riders(state);
  state.turn.extraTurns.unshift(seat);
  keepRiders(state, [rider, ...list]);
}

/** Takes the next waiting extra turn off the queue; null when none waits. */
export function takeExtraTurn(state: GameState): { seat: Seat; rider: ExtraTurnRider | null } | null {
  const list = riders(state);
  const seat = state.turn.extraTurns.shift();
  if (seat === undefined) return null;
  const rider = list.shift() ?? null;
  keepRiders(state, list);
  return { seat, rider };
}

/** Drops the waiting extra turns of the seats that fit (all of them by default) and returns their seats, next first. */
export function dropExtraTurns(state: GameState, which: (seat: Seat) => boolean = () => true): Seat[] {
  const list = riders(state);
  const all = state.turn.extraTurns;
  const dropped = all.filter(which);
  keepRiders(state, list.filter((_r, i) => !which(all[i] as Seat)));
  state.turn.extraTurns = all.filter((s) => !which(s));
  return dropped;
}

/** Extra phases directly after the phase being played, before those already waiting (CR 500.8). */
export function addExtraPhases(state: GameState, phases: ExtraPhase[]): void {
  if (phases.length === 0) return;
  state.turn.extraPhases = [...phases, ...(state.turn.extraPhases ?? [])];
}

/** Drops the extra phases waiting and the mark of the one being played; returns the phases that were waiting. */
export function dropExtraPhases(state: GameState): ExtraPhase[] {
  const waiting = state.turn.extraPhases ?? [];
  delete state.turn.extraPhases;
  delete state.turn.extraPhase;
  delete state.turn.extraEnds;
  delete state.turn.extraUpkeeps;
  return waiting;
}

export function addSkip(state: GameState, skip: SkipEffect): void {
  (state.turn.skips ?? (state.turn.skips = [])).push(skip);
}

/**
 * Uses up one waiting skip of that kind for seat, the oldest first (CR 614.10a: each effect is
 * satisfied by one skip), and returns what said so; null when none waits.
 */
export function takeSkip(state: GameState, seat: Seat, what: SkipWhat): string | null {
  const t = state.turn;
  const list = t.skips ?? [];
  const i = list.findIndex((s) => s.seat === seat && s.what === what && (s.all ? s.turn === t.number : s.turn === undefined || s.turn === t.number));
  if (i < 0) return null;
  if (list[i]?.all) return list[i].by;
  const [used] = list.splice(i, 1);
  if (list.length === 0) delete t.skips;
  return used?.by ?? '';
}

/** Drops the skips that fit and returns them. */
export function dropSkips(state: GameState, which: (s: SkipEffect) => boolean): SkipEffect[] {
  const list = state.turn.skips ?? [];
  const dropped = list.filter(which);
  const left = list.filter((s) => !which(s));
  if (left.length > 0) state.turn.skips = left; else delete state.turn.skips;
  return dropped;
}

export const SKIP_WORDS: Readonly<Record<SkipWhat, string>> = { turn: 'turn', untap: 'untap step', upkeep: 'upkeep step', draw: 'draw step', combat: 'combat phase' };

/** "an extra combat phase and an extra main phase", for the log. */
export function phaseWords(phases: readonly ExtraPhase[]): string {
  return phases.map((p) => (p.phase === 'upkeep' ? 'an extra upkeep step' : 'an extra ' + p.phase + ' phase')).join(' and ');
}
