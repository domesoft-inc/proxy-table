// The monarch (CR 726): a designation one player at most has. It is public and lives in
// GameState.monarch. The two triggered abilities the rules give it (CR 726.2) have no source and
// are controlled by the player who was the monarch as they triggered: triggers.collect asks
// monarchTriggers for them. When the monarch leaves the game the designation moves on (CR 726.4;
// multiplayer.ts calls monarchLeft). A fix gives or takes it without asking any rule.
import { initiativeOf } from './dungeons.js';
import { emit } from './events.js';
import type { GameEvent } from './events.js';
import type { AbilityOf } from './ir.js';
import { dataSpan } from './ir.js';
import type { CardLibrary } from './library.js';
import { cantBecomeMonarch } from './playerRules.js';
import type { Derived, GameState, ObjId, PendingTrigger, Seat } from './state.js';
import { attackersLastTurn, hasType, isPlaying, makeMoveRequest } from './state.js';
import { moveObjects } from './zones.js';

/** What the stack shows for the two rule-given abilities; the log then says why a card was drawn. */
export const MONARCH_DRAW_TEXT = "The monarch draws a card (at the beginning of the monarch's end step).";
export const MONARCH_STEAL_TEXT = "A creature dealt combat damage to the monarch: that creature's controller becomes the monarch.";

/** The monarch, or null while there is none or that player is out. */
export function monarchOf(state: GameState): Seat | null {
  const seat = state.monarch;
  return seat !== undefined && isPlaying(state, seat) ? seat : null;
}

/** Whether a player has the most life or is tied for it, or is the monarch (CR 702.105a, 726.1). */
export function playerIs(state: GameState, seat: Seat, as: 'mostLife' | 'monarch' | 'initiative' | 'attackedYouLast', you?: Seat): boolean {
  if (as === 'attackedYouLast') return you !== undefined && attackersLastTurn(state, you).includes(seat);
  if (as === 'initiative') return initiativeOf(state) === seat;
  if (as === 'monarch') return monarchOf(state) === seat;
  const life = (p: Seat): number => state.players[p]?.life ?? 0;
  return isPlaying(state, seat) && state.players.every((_p, i) => !isPlaying(state, i) || life(i) <= life(seat));
}

/** Whether the attacker attacks a player (not something they control, CR 508.5) of whom that holds. */
export function attackingPlayer(state: GameState, id: ObjId | null | undefined, as: 'mostLife' | 'monarch' | 'initiative'): boolean {
  const target = state.turn.combat?.attackers.find((a) => a.id === id)?.target;
  return target !== null && target !== undefined && 'player' in target && playerIs(state, target.player, as);
}

/** CR 610.3: what was exiled until an opponent becomes the monarch comes back as one does, unless it left exile (CR 400.7). */
function monarchMoved(state: GameState, lib: CardLibrary, seat: Seat): void {
  const over = (state.untilMonarch ?? []).filter((h) => h.controller !== seat);
  if (over.length === 0) return;
  const left = (state.untilMonarch ?? []).filter((h) => h.controller === seat);
  if (left.length > 0) state.untilMonarch = left; else delete state.untilMonarch;
  const back = over.flatMap((h) => h.held).filter((h) => state.objects[h.id]?.zone === 'exile');
  if (back.length > 0) moveObjects(state, lib, back.map((h) => makeMoveRequest(h.id, h.to, 'effect')));
}

/** Sets or clears the designation and says so; nothing is asked. */
function setMonarch(state: GameState, seat: Seat | null): void {
  if (seat === null) delete state.monarch;
  else state.monarch = seat;
  emit(state, 'public', { k: 'designation', as: 'monarch', seat });
}

/**
 * A player becomes the monarch by an effect (CR 726.1, 726.3): the monarch before stops being it.
 * Nothing happens when that player already is the monarch, is out of the game, or a rule says they
 * can't become it (CR 101.2). Returns whether the designation moved.
 */
export function becomeMonarch(state: GameState, lib: CardLibrary, seat: Seat): boolean {
  if (!isPlaying(state, seat) || monarchOf(state) === seat) return false;
  const why = cantBecomeMonarch(state, lib, seat);
  if (why !== null) {
    emit(state, 'public', { k: 'note', text: 'Seat ' + (seat + 1) + " can't become the monarch: " + why });
    return false;
  }
  setMonarch(state, seat);
  monarchMoved(state, lib, seat);
  return true;
}

function ruleAbility(text: string, becomes: boolean): AbilityOf<'triggered'> {
  return {
    kind: 'triggered', conf: 'understood', span: dataSpan(text), optional: false,
    when: becomes ? { ev: 'dealsDamage', combat: true } : { ev: 'step', step: 'end' },
    effect: { steps: [becomes ? { op: 'becomeMonarch', who: 'thatPlayer' } : { op: 'draw', who: 'you', n: 1 }] },
  };
}

/**
 * The monarch's two triggered abilities for one event (CR 726.2): a card at the beginning of the
 * monarch's end step, and the designation for the controller of a creature that deals combat
 * damage to the monarch. Each is controlled by the monarch of that moment and has no source.
 */
export function monarchTriggers(state: GameState, e: GameEvent, find: (id: ObjId) => Derived | null): Omit<PendingTrigger, 'id'>[] {
  const monarch = monarchOf(state);
  if (monarch === null) return [];
  const b = e.e;
  const base = { controller: monarch, source: null, sourceLki: null, abilityIndex: null, delayed: null, event: e.seq, confidence: 'understood' as const };
  if (b.k === 'step' && b.step === 'end' && b.active === monarch) {
    return [{ ...base, ability: ruleAbility(MONARCH_DRAW_TEXT, false), builtin: 'monarchDraw', bindings: {}, text: MONARCH_DRAW_TEXT }];
  }
  if (b.k === 'damage' && b.combat && b.n > 0 && 'player' in b.to && b.to.player === monarch) {
    const src = find(b.src);
    if (!src || !hasType(src, 'creature') || src.controller === monarch) return [];
    return [{ ...base, ability: ruleAbility(MONARCH_STEAL_TEXT, true), builtin: 'monarchSteal', bindings: { player: { player: src.controller }, it: { obj: b.src } }, text: MONARCH_STEAL_TEXT }];
  }
  return [];
}

/**
 * CR 726.4: the monarch left the game. The active player becomes the monarch at that moment; when
 * that player is leaving too, the next player in turn order who can become it. Nobody: no monarch.
 * Called once the leaving players' statuses are set.
 */
export function monarchLeft(state: GameState, lib: CardLibrary, leaving: readonly Seat[]): void {
  const was = state.monarch;
  if (was === undefined || !leaving.includes(was)) return;
  for (let i = 0; i < state.seats; i++) {
    const seat = (state.turn.active + i) % state.seats;
    if (!isPlaying(state, seat) || cantBecomeMonarch(state, lib, seat) !== null) continue;
    setMonarch(state, seat);
    return;
  }
  setMonarch(state, null);
}

/** The 'monarch' fix: this player is the monarch, or (null) nobody is. */
export function setMonarchByFix(state: GameState, seat: Seat | null): void {
  if ((state.monarch ?? null) !== seat) setMonarch(state, seat);
}
