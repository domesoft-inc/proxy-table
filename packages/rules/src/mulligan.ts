// The London mulligan (CR 103.5, 103.5c), as agenda tasks.
//
// Stage 1 item E. One round is three tasks, all of kind 'mulligan':
//   declare: every player who has not kept says keep or mulligan, all at the same time (one
//            parallel prompt group: nobody waits for, or is told, another's answer before
//            everyone has answered; CR 103.5 has them declare in turn order);
//   redraw:  everyone who took a mulligan shuffles their hand into their library and draws a
//            new hand, all at the same time;
//   bottom:  everyone who kept this round puts as many cards from their hand on the bottom of
//            their library as cardsToBottom says (parallel prompts: the choices are hidden).
// Then the next round, while anyone has not kept, else 'beginGame'.
import { ask, makePrompt, pushTask, takeAnswers } from './agenda.js';
import type { AnswerChecker, MulliganModule } from './contracts.js';
import { emit } from './events.js';
import type { CardLibrary } from './library.js';
import type { Answer, AnswerOf, Prompt } from './prompts.js';
import type { GameState, Json, ObjId, Seat, TaskOf } from './state.js';
import { apnapOrder, findObject, isPlaying, makeMoveRequest, playerOf, task, zoneList } from './state.js';
import * as zones from './zones.js';

type MulliganTask = TaskOf<'mulligan'>;

/** CR 103.5, 103.5c: one card per mulligan taken, less the free first one in a multiplayer game. */
export const cardsToBottom: MulliganModule['cardsToBottom'] = (state, seat) => {
  const p = playerOf(state, seat);
  return Math.max(0, p.mulligans - freeMulligans(state));
};

/** How many mulligans cost nothing: the room's choice, else the free first one of CR 103.5c. */
const freeMulligans = (state: GameState): number => state.settings.freeMulligans ?? (state.settings.freeFirstMulligan ? 1 : 0);

/** Seats from the memo, which holds plain JSON. */
function seatsIn(memo: Record<string, Json>, key: string): Seat[] {
  const v = memo[key];
  return Array.isArray(v) ? v.filter((s): s is number => typeof s === 'number') : [];
}

const handOf = (state: GameState, seat: Seat): ObjId[] => zoneList(state, 'hand', seat);

/**
 * A player who would put back their whole hand gains nothing by another mulligan, and the
 * game must end its mulligans: such a player keeps without being asked.
 */
function mustKeep(state: GameState, seat: Seat): boolean {
  return cardsToBottom(state, seat) >= state.settings.startingHandSize;
}

function keep(state: GameState, seat: Seat): void {
  const p = playerOf(state, seat);
  p.kept = true;
  const handSize = Math.max(0, handOf(state, seat).length - cardsToBottom(state, seat));
  emit(state, 'public', { k: 'mulligan', seat, keep: true, handSize });
}

/** After a round: another round while anyone still in the game has not kept, else turn 1 (CR 103.8). */
function next(state: GameState, t: MulliganTask): void {
  const undecided = state.players.some((p) => p.status === 'playing' && !p.kept);
  pushTask(state, undecided ? task({ k: 'mulligan', round: t.round + 1, phase: 'declare' }) : task({ k: 'beginGame' }));
}

/** Runs one 'mulligan' task; see MulliganModule in contracts.ts. */
export const runTask: MulliganModule['runTask'] = (state, lib, t) => {
  if (t.phase === 'declare') declare(state, t);
  else if (t.phase === 'redraw') redraw(state, lib, t);
  else bottom(state, lib, t);
};

function declare(state: GameState, t: MulliganTask): void {
  if (t.stage === 0) {
    // Listed from the starting player on (CR 103.5); all of them are asked at once.
    const order = apnapOrder(state, state.turn.startingPlayer).filter((s) => !playerOf(state, s).kept);
    const newlyForced = order.filter((s) => mustKeep(state, s));
    for (const s of newlyForced) keep(state, s);
    // Asked again after a fix (reaskPrompt): those who already kept this round stay in the memo.
    const forced = [...seatsIn(t.memo, 'kept'), ...newlyForced];
    const asked = order.filter((s) => !newlyForced.includes(s));
    if (asked.length === 0) {
      pushTask(state, { ...task({ k: 'mulligan', round: t.round, phase: 'redraw' }), memo: { mull: [], kept: forced } });
      return;
    }
    // (A fix may have left fewer cards in the hand.)
    const bottom = (seat: Seat): number => Math.min(cardsToBottom(state, seat), handOf(state, seat).length);
    const prompts: Prompt[] = asked.map((seat) => makePrompt(state, {
      seat,
      title: 'deciding whether to keep their opening hand',
      body: {
        k: 'mulligan',
        handSize: handOf(state, seat).length,
        free: playerOf(state, seat).mulligans < freeMulligans(state),
        ...(bottom(seat) > 0 ? { bottom: bottom(seat) } : {}),
      },
      default: { k: 'mulligan', keep: true },
    }));
    ask(state, prompts, { ...t, stage: 1, memo: { kept: forced } }, 'parallel');
    return;
  }
  const { prompts, answers } = takeAnswers(state);
  const kept = seatsIn(t.memo, 'kept');
  const mull: Seat[] = [];
  prompts.forEach((p, i) => {
    const a = answers[i] as Answer;
    // A player who left meanwhile was answered with the default; they are no longer here.
    if (a.k !== 'mulligan' || !isPlaying(state, p.seat)) return;
    if (a.keep) {
      keep(state, p.seat);
      kept.push(p.seat);
    } else {
      mull.push(p.seat);
      emit(state, 'public', { k: 'mulligan', seat: p.seat, keep: false, handSize: handOf(state, p.seat).length });
    }
  });
  pushTask(state, { ...task({ k: 'mulligan', round: t.round, phase: 'redraw' }), memo: { mull, kept } });
}

/** CR 103.5: all mulligans at once: hands into libraries, shuffle, draw new hands. */
function redraw(state: GameState, lib: CardLibrary, t: MulliganTask): void {
  const mull = seatsIn(t.memo, 'mull').filter((s) => isPlaying(state, s));
  for (const seat of mull) playerOf(state, seat).mulligans += 1;
  const back = mull.flatMap((seat) => handOf(state, seat).map((id) => makeMoveRequest(id, 'library', 'mulligan')));
  if (back.length > 0) zones.moveObjects(state, lib, back);
  for (const seat of mull) zones.shuffleLibrary(state, lib, seat);
  for (const seat of mull) zones.draw(state, lib, seat, state.settings.startingHandSize);
  pushTask(state, { ...task({ k: 'mulligan', round: t.round, phase: 'bottom' }), memo: { kept: seatsIn(t.memo, 'kept') } });
}

/** CR 103.5: each player who kept this round puts cards on the bottom, all at once and hidden. */
function bottom(state: GameState, lib: CardLibrary, t: MulliganTask): void {
  if (t.stage === 0) {
    const prompts: Prompt[] = [];
    for (const seat of seatsIn(t.memo, 'kept')) {
      if (!isPlaying(state, seat)) continue;
      const hand = handOf(state, seat);
      const n = Math.min(cardsToBottom(state, seat), hand.length);
      if (n === 0) continue;
      prompts.push(makePrompt(state, {
        seat,
        title: 'putting cards from their hand on the bottom of their library',
        body: { k: 'bottom', n, from: [...hand] },
        // Any n cards will do: the last ones drawn.
        default: { k: 'bottom', objs: hand.slice(hand.length - n) },
        private: true,
      }));
    }
    if (prompts.length === 0) {
      next(state, t);
      return;
    }
    ask(state, prompts, { ...t, stage: 1 }, 'parallel');
    return;
  }
  const { prompts, answers } = takeAnswers(state);
  const moves = prompts.flatMap((p, i) => {
    const a = answers[i] as Answer;
    if (a.k !== 'bottom' || !isPlaying(state, p.seat)) return [];
    // In the order answered: each goes under the ones before it.
    return a.objs.filter((id) => findObject(state, id)?.zone === 'hand').map((id) => makeMoveRequest(id, 'library', 'mulligan', { pos: 'bottom' }));
  });
  if (moves.length > 0) zones.moveObjects(state, lib, moves);
  next(state, t);
}

/** The game-rule check of 'mulligan' and 'bottom' answers. */
export const checkAnswer: AnswerChecker = (state, _lib, prompt, answer) => {
  if (prompt.body.k === 'mulligan') return answer.k === 'mulligan' ? null : 'Keep or mulligan.';
  if (prompt.body.k !== 'bottom' || answer.k !== 'bottom') return null;
  const objs = (answer as AnswerOf<'bottom'>).objs;
  const n = prompt.body.n;
  if (objs.length !== n) return 'Choose exactly ' + n + (n === 1 ? ' card.' : ' cards.');
  if (new Set(objs).size !== objs.length) return 'Choose each card only once.';
  const from = prompt.body.from;
  const hand = zoneList(state, 'hand', prompt.seat);
  if (!objs.every((id) => from.includes(id) && hand.includes(id))) return 'Choose cards from your hand.';
  return null;
};
