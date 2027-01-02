// The agenda and prompt protocol: the few lines every module uses to queue work and to ask a
// player something. Kept in one place so that all modules do it the same way.
//
// How asking works (docs/RULES-ENGINE.md sections 2.1, 2.4):
//   1. A task that needs a decision calls ask(state, group, continuation). That pushes the
//      continuation task on the agenda and sets state.pending.
//   2. priority.advance returns while any prompt is unanswered. Each "answer" action is checked
//      (shape here, legality by the asking module's validateAnswer) and stored by recordAnswer.
//   3. When every answer is in, advance pops the continuation and runs it. It calls
//      takeAnswers(state), which hands over the answers and clears state.pending.
// So: while state.pending is set, the task on top of the agenda is the one waiting for it.
import type { Answer, AnswerOf, Prompt, PromptBody, PromptGroup, PromptKind } from './prompts.js';
import { isAnswerShape } from './prompts.js';
import { newId } from './rng.js';
import type { GameState, ObjId, Seat, Task } from './state.js';

/** Queues a task to run next (before everything already queued). */
export function pushTask(state: GameState, next: Task): void {
  state.agenda.push(next);
}

/** Queues several tasks so that they run in the order given. */
export function pushTasks(state: GameState, inOrder: readonly Task[]): void {
  for (let i = inOrder.length - 1; i >= 0; i--) state.agenda.push(inOrder[i] as Task);
}

/** Queues a task to run next, or beneath the task that waits for the open prompts: that one must stay on top. */
export function queueTask(state: GameState, t: Task): void {
  if (state.pending) state.agenda.splice(Math.max(0, state.agenda.length - 1), 0, t);
  else state.agenda.push(t);
}

/** A prompt with a fresh random id. title must be safe for everyone to read. */
export function makePrompt(
  state: GameState,
  init: { seat: Seat; title: string; body: PromptBody; default: Answer; for?: ObjId | null; private?: boolean },
): Prompt {
  if (!isAnswerShape(init.body, init.default)) throw new Error('makePrompt: the default is not an answer to a ' + init.body.k + ' prompt');
  return {
    id: newId(state, 'p'),
    seat: init.seat,
    for: init.for ?? null,
    title: init.title,
    body: init.body,
    default: init.default,
    private: init.private ?? false,
  };
}

/**
 * Asks one or more prompts and queues the task that will take the answers. order is
 * 'sequential' unless given; pass 'parallel' only for choices hidden from each other (CR 101.4a).
 * Throws if prompts are already waiting: finish one question before asking the next.
 *
 * THE STAGE RULE, which every task that asks must follow: a task running at stage n that asks
 * passes itself as the continuation at stage n + 1, with everything it needs to go on in its
 * own fields and memo. And the other way round: the continuation run again at stage n (one
 * less than it was queued with, other fields unchanged) must ask the same question again, for
 * the board as it then is. fix.ts relies on it ('reaskPrompt' drops the prompts and re-queues
 * the continuation one stage back), and so does a stale answer (a task that finds its answer
 * no longer legal asks again the same way).
 */
export function ask(state: GameState, prompts: Prompt | readonly Prompt[], continuation: Task, order: PromptGroup['order'] = 'sequential'): void {
  if (state.pending) throw new Error('ask: prompts are already waiting');
  const list = Array.isArray(prompts) ? [...(prompts as readonly Prompt[])] : [prompts as Prompt];
  if (list.length === 0) throw new Error('ask: no prompts');
  state.agenda.push(continuation);
  // Nobody waits for a player who is out of the game (CR 800.4): their question is answered
  // at once with its default, which every task accepts.
  state.pending = { order, prompts: list, answers: list.map((p) => (state.players[p.seat]?.status === 'playing' ? null : p.default)) };
}

/** True while at least one prompt has no answer: the game is waiting for players. */
export function isWaiting(state: GameState): boolean {
  return state.pending !== null && state.pending.answers.some((a) => a === null);
}

/**
 * The prompts that may be answered right now: the first unanswered one of a sequential group,
 * every unanswered one of a parallel group. seat narrows to one player's.
 */
export function openPrompts(state: GameState, seat?: Seat): Prompt[] {
  // A finished game asks nothing more, whatever it was waiting for when it ended.
  if (state.stage === 'over') return [];
  const group = state.pending;
  if (!group) return [];
  const open: Prompt[] = [];
  for (let i = 0; i < group.prompts.length; i++) {
    if (group.answers[i] !== null) continue;
    open.push(group.prompts[i] as Prompt);
    if (group.order === 'sequential') break;
  }
  return seat === undefined ? open : open.filter((p) => p.seat === seat);
}

/**
 * Stores a seat's answer to an open prompt. Returns null when stored, or the reason it was
 * not: no such open prompt, not that seat's, or not the shape of answer the prompt takes.
 * Legality is the caller's job (check it BEFORE calling this).
 */
export function recordAnswer(state: GameState, seat: Seat, promptId: string, answer: unknown): string | null {
  const group = state.pending;
  const prompt = openPrompts(state).find((p) => p.id === promptId);
  if (!group || !prompt) return 'That question is no longer open.';
  if (prompt.seat !== seat) return 'That question is for another player.';
  if (!isAnswerShape(prompt.body, answer)) return 'That is not an answer to this question.';
  group.answers[group.prompts.indexOf(prompt)] = answer;
  return null;
}

/**
 * Hands the waiting answers to the continuation task and clears state.pending. Throws if
 * nothing was asked or an answer is missing (advance must not have run the task yet).
 */
export function takeAnswers(state: GameState): { prompts: Prompt[]; answers: Answer[] } {
  const group = state.pending;
  if (!group) throw new Error('takeAnswers: nothing was asked');
  if (group.answers.some((a) => a === null)) throw new Error('takeAnswers: not every prompt is answered');
  state.pending = null;
  return { prompts: group.prompts, answers: group.answers as Answer[] };
}

/** takeAnswers for a single prompt of a known kind; throws if the answer is of another kind. */
export function takeAnswer<K extends PromptKind>(state: GameState, kind: K): AnswerOf<K> {
  const { answers } = takeAnswers(state);
  const answer = answers[0];
  if (answers.length !== 1 || !answer || answer.k !== kind) throw new Error('takeAnswer: expected one ' + kind + ' answer');
  return answer as AnswerOf<K>;
}

/** Drops the waiting prompts and the task that was to take their answers (cancel, reask, a player leaving). */
export function dropPending(state: GameState): Task | null {
  if (!state.pending) return null;
  state.pending = null;
  return state.agenda.pop() ?? null;
}
