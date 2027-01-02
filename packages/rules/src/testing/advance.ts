// Plays on until a moment of the game: prompts are answered by the chooser (or their default),
// everything else takes its default, as driver.run does.
import type { FixOp } from '../actions.js';
import { defaultAnswer, waitingOn } from '../engine.js';
import type { GameEvent } from '../events.js';
import type { Prompt } from '../prompts.js';
import type { GameState, Seat, Step } from '../state.js';
import type { Chooser, PlayTable } from './play.js';

export function advance(t: PlayTable, done: (s: GameState) => boolean, choose: Chooser = () => undefined, max = 6000): GameEvent[] {
  const events: GameEvent[] = [];
  for (let i = 0; i < max && !done(t.sc.state); i++) {
    const state = t.sc.state;
    const waiting = waitingOn(state)[0];
    if (!waiting) break;
    const action = defaultAnswer(state, t.sc.lib, waiting.seat);
    if (!action) throw new Error('the game waits for seat ' + waiting.seat + ' but has no default for it');
    if (state.pending && action.t === 'answer') {
      const prompt = state.pending.prompts.find((p) => p.id === action.prompt) as Prompt;
      t.asked.push(prompt);
      events.push(...t.d.act(waiting.seat, { t: 'answer', prompt: prompt.id, answer: choose(prompt, t) ?? action.answer }).events);
    } else events.push(...t.d.act(waiting.seat, action).events);
  }
  if (!done(t.sc.state)) throw new Error('advance: the game did not get there');
  return events;
}

/** The first main phase of a seat's turn after turn number `after`, with that seat to act and nothing waiting. */
export const mainOf = (seat: Seat, after: number) => (s: GameState): boolean =>
  s.turn.active === seat && s.turn.number > after && s.turn.step === 'main1' && s.turn.priority === seat && !s.pending && s.zones.stack.length === 0;

/** Any moment of that step of that player's turn, after turn number `turnAfter`, with somebody to act and nothing waiting. */
export const stepOf = (active: number, step: Step, turnAfter = 0) => (s: GameState): boolean =>
  s.turn.active === active && s.turn.step === step && s.turn.number > turnAfter && s.turn.priority !== null && s.zones.stack.length === 0 && !s.pending;

/** Once that turn is over. */
export const afterTurn = (turn: number) => (s: GameState): boolean => s.turn.number > turn && !s.pending;

/** On to the next turn's first main phase, whoever's it is. */
export const nextTurn = (t: PlayTable): void => { const n = t.sc.state.turn.number; advance(t, (s) => s.turn.number > n && s.turn.step === 'main1'); };

/** Passes until that moment comes with nothing on the stack and nobody asked anything; settles what comes up. Stops without a word after `max` actions. */
export const untilQuiet = (t: PlayTable, at: (s: GameState) => boolean, choose: Chooser = () => undefined, max = 600): void => {
  for (let i = 0; i < max && !(at(t.sc.state) && t.sc.state.zones.stack.length === 0 && t.sc.state.pending === null); i++) {
    if (t.sc.state.pending || t.sc.state.zones.stack.length > 0) { t.settle(choose); continue; }
    t.d.act(t.sc.state.turn.priority ?? 0, { t: 'pass' });
  }
};

/** Answers every prompt that is open, and passes nothing. */
export const announce = (t: PlayTable, choose: Chooser): void => {
  for (let p = t.sc.state.pending?.prompts[0]; p; p = t.sc.state.pending?.prompts[0]) t.d.act(p.seat, { t: 'answer', prompt: p.id, answer: choose(p, t) ?? p.default });
};

/** That seat casts it once it has priority, and stops with the spell on the stack. */
export const respond = (t: PlayTable, seat: number, name: string, choose: Chooser): void => {
  while (t.sc.state.turn.priority !== seat) t.d.pass(t.sc.state.turn.priority as number);
  t.d.act(seat, { t: 'cast', obj: t.sc.id(name), face: 'front' });
  announce(t, choose);
};

/** Two players pass, the first one first: what is on top of the stack resolves. */
export const resolveOne = (t: PlayTable): void => { t.d.pass(0); t.d.pass(1); };

/** A correction by a player (fix.ts). */
export const fix = (t: PlayTable, seat: Seat, op: FixOp) => t.d.act(seat, { t: 'fix', op });
