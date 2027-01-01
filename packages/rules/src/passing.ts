// "Pass until" (StopPrefs.passUntil): what a player asks for by pressing one of the buttons, what
// interrupts it, and why it stopped, in facts everybody at the table can see (PassStop).
//
//   endOfTurn  I am done for this turn. My own turn goes by without an attack (CR 508.1a: no
//              creature is declared), another player's without my stops.
//   myTurn     The same until my next turn begins.
//   change     Until something happens that I could want to answer; then it is over.
//
// The first two wait at what an opponent does (a spell or ability, an attack on me) and at every
// question only the player can answer, and go on by themselves once that is passed or answered.
// What the player has passed is remembered (PlayerState.passing), so that it interrupts once.
import { openPrompts } from './agenda.js';
import type { GameState, ObjId, PassStop, PlayerState, Seat, Step } from './state.js';
import { isPlaying, stackTop } from './state.js';

/** The seat, or a permanent it controls, is being attacked (CR 506.2). */
export function isAttacked(state: GameState, seat: Seat): boolean {
  return state.turn.combat?.attackers.some((a) => a.defender === seat) ?? false;
}

/** Everything on the table now is known to the seat: none of it interrupts its passing again. */
export function acknowledge(state: GameState, seat: Seat): void {
  const passing = state.players[seat]?.passing;
  if (!passing) return;
  passing.seen = [...state.zones.stack];
  passing.attack = isAttacked(state, seat);
}

/**
 * What everybody could see of one version of the game, as far as a "pass until" pressed on it needs to
 * know. Whoever sends out the views keeps a few (the room's host.ts) for a press that arrives late: it
 * is no part of the game, so no part of its state.
 */
export interface Glimpse {
  v: number;
  turn: number;
  step: Step;
  held: Seat | null;
  stack: ObjId[];
  /** Which combat phase of the turn the attackers are of (TurnState.combats); 0 outside combat. */
  combats: number;
  attackers: { id: ObjId; defender: Seat }[];
}

export function glimpse(state: GameState): Glimpse {
  const t = state.turn;
  return {
    v: state.v, turn: t.number, step: t.step, held: t.held ?? null, stack: [...state.zones.stack], combats: t.combats ?? 0,
    attackers: (t.combat?.attackers ?? []).map(({ id, defender }) => ({ id, defender })),
  };
}

/**
 * The seat's stops were just set. A new "pass until" is a press of its button, which passes now:
 * what is on the stack too, when it was there on the table the player pressed it on (from; null when that is not known).
 */
export function begin(state: GameState, seat: Seat, before: PlayerState['stops']['passUntil'], from: Glimpse | null): void {
  const player = state.players[seat]!;
  const now = player.stops.passUntil;
  if (now === null) {
    delete player.passing;
    if (before !== null) delete player.passStop;
    return;
  }
  if (player.passing && JSON.stringify(now) === JSON.stringify(before)) return;
  delete player.passStop;
  const t = state.turn;
  player.passing = { turn: from?.turn ?? t.number, seen: [], attack: false };
  if (!from) return;
  player.passing.seen = state.zones.stack.filter((id) => from.stack.includes(id));
  const onMe = (t.combat?.attackers ?? []).filter((a) => a.defender === seat);
  // The same creature attacking the same player in another combat phase of the turn is a new attack (CR 500.8).
  player.passing.attack = onMe.length > 0 && from.turn === t.number && from.combats === (t.combats ?? 0) && onMe.every((a) => from.attackers.some((b) => b.id === a.id && b.defender === seat));
  // Like the pass it stands for (priority.pass), it moves on from a step chosen by hand.
  const same = from.held === seat && from.turn === t.number && from.step === t.step;
  if (same && t.held === seat && t.priority === seat && state.zones.stack.length === 0) delete t.held;
}

/** The passing is over; why, unless it ran its course. */
export function finish(player: PlayerState, why: PassStop | null): void {
  player.stops.passUntil = null;
  delete player.passing;
  if (why) player.passStop = why;
}

/** Ends what has run out. Run by the driver before anything else, so that no seat is shown as passing when it is not. */
export function settlePassing(state: GameState): void {
  const t = state.turn;
  for (const p of state.players) {
    const until = p.stops.passUntil;
    if (until === null) continue;
    // A state made by hand, or before there was a memory of what was passed.
    p.passing ??= { turn: until.k === 'change' ? t.number : until.turn, seen: [], attack: false };
    if (!isPlaying(state, p.seat)) finish(p, null);
    else if (until.k === 'endOfTurn') {
      if (t.number > until.turn) finish(p, null);
    } else if (p.lastTurn > (until.k === 'myTurn' ? until.turn : p.passing.turn)) {
      // Their turn has begun; or, for a press that came late, it has been and gone.
      finish(p, t.active === p.seat ? { k: 'myTurn' } : null);
    }
    if (p.passing && !isAttacked(state, p.seat)) p.passing.attack = false;
  }
}

/** The game waits for answers: that interrupts whoever is asked, save about a spell they are casting themselves. */
export function askedWhilePassing(state: GameState): void {
  for (const { seat } of openPrompts(state)) {
    const p = state.players[seat]!;
    if (p.stops.passUntil === null || state.casting?.seat === seat) continue;
    if (p.stops.passUntil.k === 'change') finish(p, { k: 'question' });
    else p.passStop = { k: 'question' };
  }
}

const FIGHTING: readonly Step[] = ['declareAttackers', 'declareBlockers'];

/**
 * What the passing seat, now holding priority, has not passed yet and could want to answer; null
 * when it passes. "Until something happens" means it whatever the seat's stops are; the other two
 * keep to the stops a player can turn off for opponents' spells and for attacks.
 */
export function interruption(state: GameState, seat: Seat): PassStop | null {
  const { passing, stops } = state.players[seat]!;
  if (!passing || stops.passUntil === null) return null;
  const any = stops.passUntil.k === 'change';
  const top = stackTop(state);
  if (top?.stack && !passing.seen.includes(top.id)) {
    const { kind } = top.stack;
    const by = top.controller;
    if (by === seat) {
      if (any && kind === 'triggered') return { k: 'mine' };
    } else if (any || stops.onOpponentStack) {
      return { k: kind === 'spell' ? (top.kind === 'spellCopy' ? 'copy' : 'spell') : kind === 'triggered' ? 'trigger' : 'ability', by };
    }
  }
  if (!passing.attack && FIGHTING.includes(state.turn.step) && isAttacked(state, seat) && (any || stops.whenAttacked)) return { k: 'attack', by: state.turn.active };
  return null;
}

/** The active player asked to have the rest of the turn passed: no attack is asked for (CR 508.1a). */
export function skipsAttack(state: GameState): boolean {
  const k = state.players[state.turn.active]?.stops.passUntil?.k;
  return k === 'endOfTurn' || k === 'myTurn';
}
