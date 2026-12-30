// Undo: one step back, for the seat that acted last. game.ts takes the snapshot before each action.
import { undoLine, type ClientMsg } from '@proxytable/shared';
import { log, name } from './seats.js';
import { Refused, settings, type GameState, type Handler } from './state.js';

/**
 * Actions nothing can be undone past: undoing them would roll the dice again, or take back cards
 * a player has already seen. Any action that shows hidden cards to anyone (a draw, a look, a mill,
 * a reveal, a pass or phase change that draws) is final in the same way: see `showedHidden`.
 */
export const FINAL = new Set(['start', 'mulligan', 'shuffle']);

/** One step: the seat's own last action, only while no other seat has acted since. */
function undo(g: GameState, seat: number): void {
  if (!g.undoSlot || g.undoSlot.seat !== seat) {
    throw new Refused("Nothing to undo: draws, looks, mills, reveals, shuffles, mulligans and the start are final, and so is anything before another player's action.");
  }
  g.table = g.undoSlot.table;
  g.undoSlot = null;
  // In the lobby the snapshot may be older than the settings; life always shows the current ones.
  if (!g.table.started) for (const p of g.table.players) p.life = settings(g).startingLife;
  log(g, undoLine(name(g, seat)));
}

export const undoHandlers = {
  undo(g, seat) {
    undo(g, seat);
    return false;
  },
} satisfies Partial<Record<ClientMsg['t'], Handler>>;
