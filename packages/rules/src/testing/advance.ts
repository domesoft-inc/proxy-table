// Plays on until a moment of the game: prompts are answered by the chooser (or their default),
// everything else takes its default, as driver.run does.
import { defaultAnswer, waitingOn } from '../engine.js';
import type { GameEvent } from '../events.js';
import type { Prompt } from '../prompts.js';
import type { GameState, Seat } from '../state.js';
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
