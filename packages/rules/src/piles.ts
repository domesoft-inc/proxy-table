// Piles: one triggered ability on the stack that stands for many alike (GameObject.many), as one token does (swarm.ts). A stack of
// more than a thousand tokens makes one where each of them triggers (triggers.ts).
//
// Once everyone has passed on a pile, one of it resolves (stack.ts, peel), with all that this sets off. When the table then rests on
// the pile again and nobody did anything but pass and answer, the others follow in the same way: a shortcut (CR 733.2). Each is a
// round, like those of a loop, so most are counted (loops.ts, leap) where every round changes the same numbers, and played where
// not. Whoever wants to act on the way divides the pile first (the 'separate' fix).
//
// What was answered for the first is answered for the others too. A question nobody has seen is asked.
import { isWaiting, openPrompts } from './agenda.js';
import type { Action } from './actions.js';
import type { GameEvent } from './events.js';
import { emit } from './events.js';
import { MAX_PILED, piled } from './folding.js';
import type { CardLibrary } from './library.js';
import { answerNow, canLeap, copyOf, deltaOf, digits, leap, MAX_PLAYED, mostTimes, playOne, questionOf, readBoard, toRefs, weight, WORK_AT_ONCE, type Board, type Perform } from './loops.js';
import type { GameState, Json, ObjId, PileMark, Seat } from './state.js';
import { findObject, howMany, stackTop } from './state.js';
import { separate, setMany } from './swarm.js';

/** Fewer than this are played one by one. */
const WORTH = 100;
/** One trigger that takes more passes and answers than this has set off something without an end: that is for the players (loops.ts). */
const ENDLESS = 2000;
/** The most that is done for one round of a trial, in the measure of WORK_AT_ONCE. */
const TRIAL = 20_000;

const topMark = (state: GameState): PileMark | undefined => state.piles?.at(-1);
const gone = (state: GameState, m: PileMark): boolean => findObject(state, m.id)?.zone !== 'stack';

/** One of the pile on top of the stack is about to resolve: it keeps the id, and the others wait beneath it. */
export function peel(state: GameState, id: ObjId): void {
  const at = state.zones.stack.indexOf(id);
  const rest = separate(state, id, 1);
  const marks = state.piles ?? [];
  const mine = marks.find((m) => m.id === id);
  if (rest === null) {
    // The last of a pile that is being played.
    if (mine) mine.fresh = true;
    return;
  }
  if (mine) Object.assign(mine, { id: rest, fresh: true });
  else state.piles = [...marks.filter((m) => !gone(state, m)), { id: rest, base: at, since: state.nextTimestamp, fresh: true, answers: [], used: [] }];
}

/** One of the pile has resolved, with all it set off, and the next may. */
export function resting(state: GameState): boolean {
  const m = topMark(state);
  if (!m?.fresh || isWaiting(state) || state.agenda.length > 0 || state.turn.priority === null) return false;
  return gone(state, m) ? m.busy === true && state.zones.stack.length <= m.base : stackTop(state)?.id === m.id;
}

/** Whether the engine goes on with a pile by itself now. */
export const goesOn = (state: GameState): boolean => resting(state) || (topMark(state)?.busy === true && !isWaiting(state) && state.stage === 'playing');

/** What a player did while a pile resolves. An answer holds for all of it; anything but a pass ends the shortcut. */
export function acted(before: GameState, draft: GameState, seat: Seat, action: Action): void {
  if (!draft.piles || action.t === 'pass' || action.t === 'setStops') return;
  if (action.t !== 'answer') { stop(draft); return; }
  const prompt = openPrompts(before).find((p) => p.id === action.prompt);
  // By hand is by hand each time.
  if (!prompt || prompt.body.k === 'resolveByHand') return;
  const q = askedAs(before, prompt);
  const items = prompt.body.k === 'orderTriggers' ? prompt.body.items.map((i) => i.id) : [];
  // (The triggers of the next one have other ids: their places are kept.)
  const a: Json = JSON.stringify(action.answer) === JSON.stringify(prompt.default) && prompt.body.k === 'pay' ? 'default'
    : action.answer.k === 'orderTriggers' ? { k: 'orderTriggers', order: action.answer.order.map((id) => items.indexOf(id)) } : toRefs(before, action.answer);
  for (const m of draft.piles) {
    // While the others follow, a new answer takes the place of the old one.
    if (m.busy) m.answers = m.answers.filter((x) => x.q !== q || x.seat !== seat);
    m.answers.push({ seat, q, a });
    m.used = m.answers.map((_x, i) => i);
  }
}

export function stop(state: GameState): void {
  delete state.piles;
  delete state.pileRun;
}

/** A question by its words, whatever the numbers in it. */
const askedAs = (state: GameState, p: Parameters<typeof questionOf>[1]): string => questionOf(state, p).replace(/\d+/g, '#');

/** The answer that was given to this question before: the next of them in order, else the last one again. */
function known(state: GameState): { seat: Seat; action: Action } | null {
  const prompt = openPrompts(state)[0];
  if (!prompt) return null;
  const q = askedAs(state, prompt);
  for (const m of [...state.piles ?? []].reverse()) {
    const fits = m.answers.flatMap((x, i) => (x.q === q && x.seat === prompt.seat ? [i] : []));
    const at = fits.find((i) => !m.used.includes(i)) ?? fits.at(-1);
    if (at === undefined) continue;
    m.used.push(at);
    const a = m.answers[at]?.a as Json;
    return { seat: prompt.seat, action: { t: 'answer', prompt: prompt.id, answer: answerNow(state, prompt, a) } };
  }
  return null;
}

interface Played { state: GameState; events: GameEvent[]; /** It stopped for now: the time is up, a player has to answer, or the game is over. */ how: 'over' | 'asks' | 'later' | 'done' | 'round' }

/**
 * Plays on from here. trial: one round of the pile on top and no more. most: how much work that may be.
 * A pile that this sets off is played before the one beneath goes on, as the stack has it.
 */
function play(start: GameState, lib: CardLibrary, perform: Perform, most: number, trial: boolean): Played {
  let state = start;
  const told: GameEvent[] = [];
  const before = new Map<number, Board>();
  const depth = (state.piles ?? []).length;
  let begun = false;
  for (let work = 0; ; ) {
    const marks = state.piles ?? [];
    const m = marks.at(-1);
    if (state.stage !== 'playing' || state.result !== null) return { state, events: told, how: 'over' };
    if (!m) return { state, events: told, how: 'done' };
    if (resting(state)) {
      const left = gone(state, m) ? 0 : howMany(findObject(state, m.id));
      const was = before.get(marks.length);
      before.delete(marks.length);
      if (trial && begun && marks.length === depth) return { state, events: told, how: 'round' };
      if (was) m.delta = deltaOf(was, readBoard(state, lib)) ?? undefined;
      if (m.delta === undefined) delete m.delta;
      if (left === 0) {
        if (!trial) told.push(emit(state, 'public', { k: 'note', text: (m.name ?? 'The ability') + ': all ' + digits(m.done ?? 0) + ' more of these triggers have resolved.' }));
        marks.pop();
        if (marks.length === 0) delete state.piles;
        continue;
      }
      if (work >= most) return { state, events: told, how: 'later' };
      if (!m.busy) Object.assign(m, { busy: true, done: 0, played: 0, wait: 1, back: 2, name: findObject(state, m.id)?.stack?.sourceLki?.name });
      // (A trial plays one round of its own pile; only those that this sets off are counted.)
      if (trial && marks.length === depth) m.wait = 0;
      else if ((m.wait ?? 0) > 0) m.wait = (m.wait ?? 0) - 1;
      else if (left > WORTH && !m.chance && m.delta && canLeap(m.delta)) {
        const far = count(state, lib, perform, m, left);
        work += 6 * weight(state);
        if (far) {
          state = far;
          const on = topMark(state) as PileMark;
          on.done = (m.done ?? 0) + left - howMany(findObject(state, on.id));
          on.wait = 0;
          on.back = 2;
          on.played = 0;
          continue;
        }
        // Not now: tried again later, and ever more rarely.
        m.wait = m.back ?? 2;
        m.back = Math.min(1000, (m.back ?? 2) * 2);
      }
      const why = (m.played ?? 0) >= MAX_PLAYED ? m.chance ? 'chance or hidden cards decide each of them' : 'each of them comes out differently' : piled(state) >= MAX_PILED ? 'each leaves an effect that counts by itself, and the table holds no more of them' : '';
      if (why !== '') {
        told.push(emit(state, 'public', { k: 'note', text: (m.name ?? 'The ability') + ': ' + digits(m.done ?? 0) + ' of these triggers were played. The rest cannot be worked out in one step: ' + why + '. ' + digits(left) + ' are still on the stack: pass to go on, or set the rest with a fix.' }));
        stop(state);
        return { state, events: told, how: 'done' };
      }
      begun = true;
      m.fresh = false;
      m.used = [];
      m.played = (m.played ?? 0) + 1;
      m.long = 0;
      m.done = (m.done ?? 0) + 1;
      if (!trial || marks.length !== depth) before.set(marks.length, readBoard(state, lib));
    } else if (work >= most) return { state, events: told, how: 'later' };
    work += weight(state);
    const waits = isWaiting(state);
    const next = waits ? known(state) : state.turn.priority === null ? null : { seat: state.turn.priority, action: { t: 'pass' } as Action };
    if (next === null) return { state, events: told, how: waits ? 'asks' : 'done' };
    // (A refused answer may leave it half done: then the question is the player's.)
    const safe = waits ? copyOf(state) : null;
    const end = playOne(state, lib, perform, next.seat, next.action);
    if (end?.undone) {
      if (!safe) { stop(state); return { state, events: told, how: 'done' }; }
      return { state: safe, events: told, how: 'asks' };
    }
    if (end?.chance) {
      if (trial) return { state, events: told, how: 'done' };
      for (const x of state.piles ?? []) x.chance = true;
    }
    if (end) told.push(...end.events);
    const on = (state.piles ?? []).filter((x) => x.busy).at(-1);
    if (on && !trial && (on.long = (on.long ?? 0) + 1) > ENDLESS) {
      told.push(emit(state, 'public', { k: 'note', text: (on.name ?? 'The ability') + ': one of these triggers set off something that does not end by itself. What is left is still on the stack: pass to go on.' }));
      stop(state);
    }
    if (!state.piles) return { state, events: told, how: 'done' };
  }
}

/** Counts as many of the pile as come out the same, and leaves at least one to be played. null: none. */
function count(state: GameState, lib: CardLibrary, perform: Perform, m: PileMark, left: number): GameState | null {
  const delta = m.delta as Record<string, number>;
  const far = leap(state, lib, perform, { times: left, done: 0, owner: 0, delta, round: [] }, Math.min(left - 1, mostTimes(state, delta, true)), {
    round: (s) => { const r = play(s, lib, perform, TRIAL, true); return r.how === 'round' && r.state.piles?.length === state.piles?.length ? r.state : null; },
    skip: (s, rounds) => {
      const at = findObject(s, topMark(s)?.id ?? '');
      if (!at || howMany(at) <= rounds) return false;
      setMany(at, howMany(at) - rounds);
      return true;
    },
  });
  return far?.state ?? null;
}

/** Plays the next part of the piles that are resolving, on a copy or on the state itself. */
export function run(start: GameState, lib: CardLibrary, perform: Perform): { state: GameState; events: GameEvent[] } {
  delete start.pileRun;
  const r = play(start, lib, perform, WORK_AT_ONCE, false);
  if (r.how === 'later') r.state.pileRun = true;
  // What was done meanwhile is no loop of anybody's.
  if (r.state.loops) { r.state.loops.entries = []; delete r.state.loops.found; }
  return { state: r.state, events: r.events };
}
