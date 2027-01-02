// The end of the game (CR 104). On its own, so that whoever ends it need not load what players leaving takes.
import { emit } from './events.js';
import type { GameState, Seat } from './state.js';

/** The game is over: these players win it, or it is a draw when there is none (CR 104.2a, 104.4). Nobody holds priority in a finished game. */
export function finishGame(state: GameState, winners: readonly Seat[]): void {
  state.result = { winners: [...winners], draw: winners.length === 0 };
  state.stage = 'over';
  state.turn.priority = null;
  state.turn.passes = [];
  emit(state, 'public', { k: 'gameOver', winners: [...winners], draw: winners.length === 0 });
}
