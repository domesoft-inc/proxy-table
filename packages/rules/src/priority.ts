// The driver loop and priority (CR 117, 704.3, 603.3, 733, 104.4b).
//
// advance() is the engine's only driver (docs/RULES-ENGINE.md section 2.1): after every action
// it runs agenda tasks, turn-based actions, state-based actions and triggers until the game
// needs a player: an unanswered prompt, or a player who holds priority and does not auto-pass.
//
// Each trip through the loop does ONE thing and starts again from the top, so that a prompt or
// a task queued by anything is always dealt with before the next thing happens, and so that the
// loop guard counts every piece of automatic work.
import { ask, isWaiting, makePrompt, pushTask, takeAnswer } from './agenda.js';
import * as casting from './casting.js';
import { chars } from './characteristics.js';
import { hashState, LOOP_HASH_OMIT } from './clone.js';
import * as combat from './combat.js';
import { settleControl } from './control.js';
import type { ActionHint, ModuleName, PriorityModule } from './contracts.js';
import { TASK_OWNER } from './contracts.js';
import * as costs from './costs.js';
import { emit } from './events.js';
import type { CardLibrary } from './library.js';
import * as loops from './loops.js';
import * as mana from './mana.js';
import * as multiplayer from './multiplayer.js';
import * as mulligan from './mulligan.js';
import * as sba from './sba.js';
import * as stack from './stack.js';
import { collectStateTriggers } from './stateTriggers.js';
import type { GameState, Seat, Task, TaskOf } from './state.js';
import { getObject, hasType, isPlaying, isSummoningSick, livingSeats, nextSeat, stackTop, task, yieldKey } from './state.js';
import * as triggers from './triggers.js';
import * as turn from './turn.js';
import * as zones from './zones.js';

/** The most automatic rounds one step may take before the loop guard stops automation (docs 2.1). */
export const MAX_ROUNDS = 500;
/**
 * The guard hashes the state only in rounds HASH_AFTER_ROUNDS+1 to HASH_UNTIL_ROUNDS of one
 * step. An ordinary action settles in fewer rounds and never pays for a hash; a loop that
 * changes nothing (with a period of up to about 30 rounds) is caught there, long before the
 * round cap; anything else is left to the cap, because hashing a large state 500 times costs
 * seconds. A loop that makes new objects never repeats a hash anyway (clone.LOOP_HASH_OMIT).
 */
export const HASH_AFTER_ROUNDS = 24;
export const HASH_UNTIL_ROUNDS = 56;

/** What the loop guard's prompt says (docs section 2.1). */
export const LOOP_TEXT = 'The engine stopped a loop. Fix the board or declare the game a draw.';

// ---------------------------------------------------------------------------------------------
// The driver
// ---------------------------------------------------------------------------------------------

export const advance: PriorityModule['advance'] = (state, lib) => {
  // The guard counts the automatic rounds of one step: a new step is progress, so the count
  // (and the hashes seen) start again. A game where everybody auto-passes therefore runs on
  // across turns, and ends by itself when a library runs out (CR 704.5b).
  let rounds = 0;
  const holderBefore = state.turn.priority;
  const seqBefore = state.eventSeq;
  let where = stepKey(state);
  const seen = new Set<string>();
  /** The table each time the first player passed by themselves with something on the stack. */
  let boards: loops.QuietRound[] = [];

  for (;;) {
    if (state.result !== null || state.stage === 'over') return;
    if (isWaiting(state)) return;
    // A loop the table agreed to: engine.apply plays it (loops.ts).
    if (loops.readyToRun(state)) return;
    // Nobody is left to play (multiplayer.checkGameEnd ends such a game; this only stops the loop).
    if (livingSeats(state).length === 0) return;

    const now = stepKey(state);
    if (now !== where) {
      where = now;
      rounds = 0;
      seen.clear();
      boards = [];
    }
    rounds += 1;
    // With answered prompts waiting, the task on top of the agenda must take them first.
    if (state.pending === null && looping(state, rounds, seen)) {
      // CR 104.4b, 733.4: a loop nobody can stop. The players sort it out by hand.
      emit(state, 'public', { k: 'loop' });
      pushTask(state, task({ k: 'loopStopped' }));
      rounds = 0;
      seen.clear();
    }

    // A permanent whose controller changed leaves combat and is summoning sick (control.ts).
    settleControl(state, lib);
    const next = state.agenda.pop();
    if (next !== undefined) {
      dispatch(state, lib, next);
      continue;
    }

    if (state.pending !== null) {
      // Answers nobody is left to take: the task that asked is gone (it ended early, or a fix
      // removed it). Dropped, or the game would wait for a decision that was already made.
      state.pending = null;
      continue;
    }

    // A fix moved the game to this step while something else was still going on (a spell being
    // paid for, an ability resolving), and that gave somebody priority when it finished: the
    // step's turn-based actions come first (CR 703.3). Never so otherwise: a step gives priority
    // only once its actions are done.
    if (state.turn.priority !== null && !state.turn.tbaDone && state.stage === 'playing') state.turn.priority = null;
    const holder = state.turn.priority;
    if (holder === null) {
      // CR 117.3a, 703: turn-based actions, then the active player gets priority.
      turn.stepTurnBasedActions(state, lib);
      continue;
    }

    // CR 117.5: before a player gets priority, state-based actions until none apply (each pass
    // is one event, CR 704.3), then waiting triggers go on the stack (CR 603.3), and again.
    if (sba.performSBAs(state, lib)) continue;
    triggers.collect(state, lib);
    // State triggers whose state is true now (CR 603.8).
    collectStateTriggers(state, lib);
    // "If it is destroyed this way": such a watch ends with the check that follows the damage (CR 704.5g).
    if (state.delayed.some((d) => d.untilChecked)) state.delayed = state.delayed.filter((d) => !d.untilChecked);
    if (triggers.putPendingTriggers(state, lib)) continue;

    if (!isPlaying(state, holder)) {
      // CR 800.4a, 800.4j: a player who left cannot hold priority; it moves on.
      moveOn(state, holder);
      continue;
    }
    if (autoPass(state, lib, holder)) {
      // CR 104.4b: triggers that go round with everybody passing by themselves. No choice was made on
      // the way here, or the driver would have stopped to ask.
      if (rounds > HASH_AFTER_ROUNDS && state.turn.passes.length === 0 && state.zones.stack.length > 0 && loops.quietlyEndless(state, lib, boards)) {
        boards = [];
        loops.askDraw(state, holder, [], []);
        continue;
      }
      // An automatic pass leaves no event (events.ts): the log and the cues skip it.
      passQuietly(state, holder);
      continue;
    }
    // The game now waits for this player. Said once per change: when the holder is new, or
    // when anything happened on the way here.
    if (holder !== holderBefore || state.eventSeq !== seqBefore) emit(state, 'public', { k: 'priority', seat: holder });
    return;
  }
};

/** Turn and step: the loop guard's idea of "still the same place". */
function stepKey(state: GameState): string {
  return state.turn.number + '/' + state.turn.step;
}

function looping(state: GameState, rounds: number, seen: Set<string>): boolean {
  if (rounds > MAX_ROUNDS) return true;
  if (rounds <= HASH_AFTER_ROUNDS || rounds > HASH_UNTIL_ROUNDS) return false;
  const hash = hashState(state, LOOP_HASH_OMIT);
  if (seen.has(hash)) return true;
  seen.add(hash);
  return false;
}

/** Runs one task through the module contracts.TASK_OWNER names. */
function dispatch(state: GameState, lib: CardLibrary, t: Task): void {
  const owner: ModuleName | string = t.k === 'custom' ? t.module : TASK_OWNER[t.k];
  switch (owner) {
    case 'mulligan': return mulligan.runTask(state, lib, t as TaskOf<'mulligan'>);
    case 'turn': return turn.runTask(state, lib, t as TaskOf<'beginGame' | 'turnBasedAction' | 'cleanup' | 'endStep'>);
    case 'combat': return combat.runTask(state, lib, t as TaskOf<'declareAttackers' | 'declareBlockers' | 'combatDamage'>);
    case 'casting': return casting.continueCast(state, lib, t as TaskOf<'cast'>);
    case 'costs': return costs.runTask(state, lib, t as TaskOf<'pay'>);
    case 'stack': return stack.resolveTop(state, lib, t as TaskOf<'resolveTop'>);
    case 'triggers':
      // The custom task is a triggered ability's choice of modes and targets (CR 603.3c-d).
      return t.k === 'custom' ? triggers.chooseTargets(state, lib, t) : triggers.runTask(state, lib, t as TaskOf<'putTriggers'>);
    case 'sba': return sba.runTask(state, lib, t as TaskOf<'sbaChoice'>);
    // The custom task is the question about a planeswalker's loyalty (zones.askLoyalty).
    case 'zones': return zones.runTask(state, lib, t as TaskOf<'move'>);
    case 'priority': return runTask(state, lib, t as TaskOf<'loopStopped'>);
    // The custom task is a mana ability with X in its cost asking for X (mana.ts).
    case 'mana': return mana.runTask(state, lib, t);
    // A player who starts over instead of losing, once it is known where their commander goes.
    case 'multiplayer': return multiplayer.runTask(state, lib, t);
    // The custom task is the others agreeing to a loop (loops.ts).
    case 'loops': return loops.runTask(state, lib, t as TaskOf<'custom'>);
    default: throw new Error('no module runs the task ' + t.k + (t.k === 'custom' ? ' of ' + t.module : ''));
  }
}

// ---------------------------------------------------------------------------------------------
// Priority
// ---------------------------------------------------------------------------------------------

export const givePriority: PriorityModule['givePriority'] = (state, seat) => {
  state.turn.passes = [];
  // CR 800.4j: when a player who left would receive priority, the next player in turn order does.
  const to = isPlaying(state, seat) ? seat : nextSeat(state, seat);
  if (!isPlaying(state, to)) {
    state.turn.priority = null;
    return;
  }
  state.turn.priority = to;
};

export const pass: PriorityModule['pass'] = (state, _lib, seat) => {
  // Moving on from a step chosen by hand. A pass with something on the stack only lets it resolve.
  if (state.turn.held === seat && state.zones.stack.length === 0) delete state.turn.held;
  emit(state, 'public', { k: 'pass', seat });
  passQuietly(state, seat);
};

function passQuietly(state: GameState, seat: Seat): void {
  if (!state.turn.passes.includes(seat)) state.turn.passes.push(seat);
  moveOn(state, seat);
}

/**
 * After from passed (or left): priority goes to the next player in turn order who has not yet
 * passed (CR 117.3d); when every player still in the game has passed in succession, the top of
 * the stack resolves or the step ends (CR 117.4, 405.5). The one place that queues 'resolveTop'
 * (always { phase: 'check', step: 0 }) and 'endStep' for a round of passes: multiplayer.ts calls
 * it too when the player holding priority leaves the game.
 */
export function moveOn(state: GameState, from: Seat): void {
  const t = state.turn;
  // Passes of players who have left since do not count, and are not waited for.
  t.passes = t.passes.filter((s) => isPlaying(state, s));
  const waiting = livingSeats(state).filter((s) => !t.passes.includes(s));
  if (waiting.length === 0) {
    t.passes = [];
    t.priority = null;
    if (state.zones.stack.length > 0) pushTask(state, task({ k: 'resolveTop', phase: 'check', step: 0 }));
    else pushTask(state, task({ k: 'endStep' }));
    return;
  }
  let to = nextSeat(state, from);
  for (let i = 0; i < state.seats && t.passes.includes(to); i++) to = nextSeat(state, to);
  t.priority = to;
}

/** Event kinds that are part of every round of passing: they do not end a "pass until something changes". */
const ROUTINE_EVENTS: readonly string[] = ['priority', 'pass', 'step'];

/**
 * Whether the seat, holding priority, passes by itself (StopPrefs; a shortcut in the sense of
 * CR 733.1). It never looks at the hand unless the player opted in with skipWhenNothingToDo,
 * because an instant pass would tell the table the hand has no play.
 *
 * With the seat's own spell or ability on top of the stack it never passes by itself (unless
 * told to with "pass until" or a yield): CR 117.3c gives the player priority after casting, and
 * holding it is their choice.
 */
function autoPass(state: GameState, lib: CardLibrary, seat: Seat): boolean {
  const player = state.players[seat];
  if (!player) return false;
  const stops = player.stops;
  const t = state.turn;
  const top = stackTop(state);
  // The wait is over once the player's own turn has begun, or the turn it was for has ended, stack or no stack.
  if (stops.passUntil?.k === 'myTurn' && t.active === seat && t.number > stops.passUntil.turn) stops.passUntil = null;
  if (stops.passUntil?.k === 'endOfTurn' && t.number > stops.passUntil.turn) stops.passUntil = null;
  // An undo sets the event numbers back. A wait counted from a number that is not reached yet would take
  // the next events for old ones, so it ends, whoever's it is, before the numbers catch up with it.
  for (const p of state.players) if (p.stops.passUntil?.k === 'change' && p.stops.passUntil.sinceSeq > state.eventSeq) p.stops.passUntil = null;
  // A step chosen by hand waits for its player to move on: no stop setting passes it.
  if (top === null && t.held === seat) return false;
  if (loops.mustBeAsked(state, seat)) return false;
  const until = stops.passUntil;
  const changed = until?.k === 'change' && state.events.some((ev) =>
    ev.seq >= until.sinceSeq && !ROUTINE_EVENTS.includes(ev.e.k) && (ev.vis === 'public' || ev.vis.includes(seat)));
  let stop: boolean;

  if (top !== null) {
    const st = top.stack;
    if (st !== null && st.kind !== 'spell' && player.yields.includes(yieldKey(st.sourceLki, st.abilityIndex, st.text))) return true;
    if (until?.k === 'change') {
      // What was on the stack when the wait began is passed by. Whatever came since (each spell or
      // ability put there is an event everyone sees) ends the wait, the seat's own included.
      if (!changed) return true;
      stops.passUntil = null;
    }
    if (top.controller !== seat) {
      // The waits for a turn do not end here: the player may respond when they stop for opponents'
      // spells at all, and goes on waiting once they have passed.
      stop = stops.onOpponentStack;
    } else {
      stop = stops.passUntil === null;
    }
  } else {
    if (until !== null && (until.k === 'endOfTurn' || until.k === 'myTurn')) {
      return true;
    } else if (until !== null) {
      if (!changed) return true;
      stops.passUntil = null;
      return false;
    }
    stop = (t.active === seat ? stops.own : stops.opponents).includes(t.step);
    if (!stop && stops.whenAttacked && t.step === 'declareBlockers' && isAttacked(state, seat)) stop = true;
    if (!stop) stop = crewMatters(state, lib, seat);
  }

  if (!stop) return true;
  // Opt-in, and it leaks: pass when there is nothing the seat could do but pass. Mana abilities
  // do not count: mana with nothing to spend it on is nothing to do.
  if (stops.skipWhenNothingToDo && !casting.playableActions(state, lib, seat).some((h) => h.action.t !== 'pass' && h.action.t !== 'manaAbility' && !onlyMana(state, lib, h))) return true;
  return false;
}

/** A mana ability activated step by step (mana.ts slowMana) that does nothing but add mana: it is one all the same. */
function onlyMana(state: GameState, lib: CardLibrary, h: ActionHint): boolean {
  if (h.action.t !== 'activate') return false;
  const ir = chars(state, lib, h.action.obj).abilities[h.action.ability]?.ir;
  return ir?.kind === 'activated' && ir.mana && ir.effect.steps.every((s) => s.op === 'addMana');
}

/**
 * A stop the player's settings do not have, at the one moment crewing still changes the combat: the
 * beginning of their own combat (before attackers are declared, CR 508.1a) and, when they are
 * attacked, before blocks (CR 509.1a). Only with a Vehicle that is not a creature yet and that the
 * seat can crew right now (CR 702.122a). It looks only at the board, so it tells nobody anything.
 */
function crewMatters(state: GameState, lib: CardLibrary, seat: Seat): boolean {
  const t = state.turn;
  const attacking = t.active === seat && t.step === 'beginCombat';
  const blocking = t.active !== seat && t.step === 'declareAttackers' && state.players[seat]!.stops.whenAttacked && isAttacked(state, seat);
  if (!attacking && !blocking) return false;
  return casting.playableActions(state, lib, seat).some((h) => {
    if (h.action.t !== 'activate') return false;
    const d = chars(state, lib, h.action.obj);
    const ability = d.abilities[h.action.ability]?.ir;
    if (ability?.kind !== 'activated' || !ability.cost.parts.some((p) => p.k === 'tapOther' && p.totalPower !== undefined)) return false;
    if (!d.subtypes.includes('Vehicle') || hasType(d, 'creature')) return false;
    const vehicle = getObject(state, h.action.obj);
    if (vehicle.status.tapped) return false;
    // To attack it must also have been there since the turn began, or have haste (CR 302.6).
    return blocking || !isSummoningSick(state, vehicle) || d.keywords.includes('haste');
  });
}

/** The seat, or a permanent it controls, is being attacked (CR 506.2). */
function isAttacked(state: GameState, seat: Seat): boolean {
  const fight = state.turn.combat;
  if (!fight) return false;
  return fight.attackers.some((a) => a.defender === seat);
}

// ---------------------------------------------------------------------------------------------
// The loop guard's task
// ---------------------------------------------------------------------------------------------

export const runTask: PriorityModule['runTask'] = (state, _lib, t) => {
  if (t.stage > 0) {
    // Done: automation carries on from the board as the players left it.
    takeAnswer(state, 'resolveByHand');
    return;
  }
  const active = state.turn.active;
  const seat = isPlaying(state, active) ? active : nextSeat(state, active);
  if (!isPlaying(state, seat)) return;
  const prompt = makePrompt(state, {
    seat,
    title: 'sorting out a loop',
    body: { k: 'resolveByHand', obj: null, text: LOOP_TEXT },
    default: { k: 'resolveByHand', done: true },
  });
  ask(state, prompt, { ...t, stage: 1 });
};
