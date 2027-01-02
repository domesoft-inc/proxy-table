// Turn flow: passing the turn (with the automatic untap and draw), changing phase, and declaring
// an attack.
import type { ClientMsg, Phase } from '@proxytable/shared';
import { PHASES } from '@proxytable/shared';
import { declareAttack } from '../attack.js';
import * as v from '../validate.js';
import { label } from './cards.js';
import { draw } from './library.js';
import { broadcastCue, log, name } from './seats.js';
import { currentTurn, player, Refused, settings, type GameState, type Handler } from './state.js';

const DRAW_INDEX = PHASES.indexOf('Draw');

/**
 * Active player only; any seat may pass for a disconnected active player. The next player
 * untaps (autoUntap), draws (autoDraw), and lands in Main1.
 */
function passTurn(g: GameState, seat: number): void {
  const turn = currentTurn(g);
  if (turn.activeSeat !== seat && g.seats[turn.activeSeat]?.connected !== false) {
    throw new Refused('Only the active player can pass the turn.');
  }
  const next = (turn.activeSeat + 1) % g.table.players.length;
  g.table.turn = { activeSeat: next, phase: 'Untap', number: turn.number + 1 };
  g.table.drewThisTurn = false;
  for (const p of g.table.players) for (const c of p.zones.battlefield) delete c.attacking;
  if (settings(g).autoUntap) for (const c of player(g, next).zones.battlefield) c.tapped = false;
  const passes = seat === turn.activeSeat ? 'passes the turn.' : `passes the turn for ${name(g, turn.activeSeat)}, who is disconnected.`;
  log(g, `${name(g, seat)} ${passes} Turn ${turn.number + 1}: ${name(g, next)}`);
  enterPhase(g, 'Main1');
}

/** Crossing into the Draw step (or later) for the first time this turn performs the turn draw. */
function enterPhase(g: GameState, target: Phase): void {
  const turn = currentTurn(g);
  if (PHASES.indexOf(target) >= DRAW_INDEX && !g.table.drewThisTurn) {
    g.table.drewThisTurn = true;
    const skip = turn.number === 1 && settings(g).skipFirstDraw;
    if (settings(g).autoDraw && !skip) draw(g, turn.activeSeat, 1);
  }
  turn.phase = target;
}

export const turnHandlers = {
  phase(g, seat, m) {
    const target = v.phase(m.phase);
    if (!target) throw new Refused('Unknown phase.');
    if (currentTurn(g).activeSeat !== seat) throw new Refused('Only the active player changes the phase.');
    enterPhase(g, target);
    log(g, `${name(g, seat)} moves to ${target}`);
    return true;
  },
  attack(g, seat, m) {
    if (m.seat === null) {
      const own = player(g, seat).zones.battlefield.find((c) => c.iid === m.iid);
      if (!own) throw new Refused('That card is not on your battlefield.');
      if (own.attacking === undefined) return false;
      delete own.attacking;
      log(g, `${name(g, seat)} takes ${label(g, own, 'battlefield')} out of the attack`);
      return true;
    }
    const result = declareAttack(seat, m.seat, currentTurn(g).activeSeat, g.seats.length);
    if ('refused' in result) throw new Refused(result.refused);
    const own = player(g, seat).zones.battlefield.find((c) => c.iid === m.iid);
    if (own) own.attacking = result.to;
    const at = `${name(g, result.to)} (at ${player(g, result.to).life} life)`;
    log(g, own ? `${name(g, seat)} attacks ${at} with ${label(g, own, 'battlefield')}` : `${name(g, seat)} declares an attack on ${at}`);
    // The effect is said only of a card everyone can already see.
    const card = own && !own.faceDown ? own : undefined;
    broadcastCue(g, { t: 'cue', cue: 'attack', from: seat, to: result.to, ...(card ? { iid: card.iid } : {}) });
    return own !== undefined;
  },
  /** The free table corrects nobody: any player says who the monarch is. */
  monarch(g, seat, m) {
    const to = m.seat;
    if (to !== null && !(typeof to === 'number' && g.table.players[to])) throw new Refused('No such seat.');
    const was = g.table.monarch;
    if (to === (was ?? null)) return false;
    if (to === null) {
      delete g.table.monarch;
      log(g, `${name(g, was!)} is no longer the monarch`);
    } else {
      g.table.monarch = to;
      log(g, was === undefined ? `${name(g, to)} becomes the monarch` : `${name(g, to)} takes the crown from ${name(g, was)}`);
    }
    return true;
  },
  passTurn(g, seat) {
    passTurn(g, seat);
    return true;
  },
} satisfies Partial<Record<ClientMsg['t'], Handler>>;
