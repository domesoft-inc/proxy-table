// Seats and what each one is sent: joining, reconnecting, taking a seat back by name, leaving, and
// the outbox of log lines, errors and cues.
import type { AnyServerMsg, ServerMsg } from '@proxytable/shared';
import { LIMITS, seatLimit } from '@proxytable/shared';
import { nameHolder, seatToReclaim } from '../reclaim.js';
import { closeGap } from '../seatShift.js';
import * as v from '../validate.js';
import { emptyZones, settings, type GameState, type SeatInfo } from './state.js';

export type JoinResult = { seat: number; seatKey: string } | { error: string };

const LOG_KEEP = 500;
/** A longer log line is cut short. */
const LOG_LINE_MAX = 600;

/**
 * Seat a player. A known seatKey restores that seat (reconnect, also after start), under the new
 * name if one is given and no other seat has it. Otherwise, in the lobby the next free seat is
 * taken, as many as the host allows; in a started game only a disconnected seat can be taken back, by its
 * name. No two seats share a name (case and outer spaces aside): in the lobby a join under a
 * seated name gets that seat back if it is disconnected and is refused if not. Spectators are
 * refused.
 */
export function join(g: GameState, name: string, seatKey?: string, playerId?: string): JoinResult {
  if (seatKey !== undefined) {
    const seat = g.seats.findIndex((s) => s.seatKey === seatKey);
    const info = g.seats[seat];
    if (info) {
      info.connected = true;
      if (playerId !== undefined) info.playerId = playerId;
      g.outbox.set(seat, []);
      const renamed = v.cleanText(name, 1, LIMITS.maxName);
      if (renamed !== null && renamed !== info.name && nameHolder(g.seats, renamed, seat) === null) {
        log(g, `${info.name} reconnected as ${renamed}`);
        info.name = renamed;
      } else {
        log(g, `${info.name} reconnected`);
      }
      return { seat, seatKey: info.seatKey };
    }
  }
  if (g.table.started) return reclaim(g, name, playerId);
  const holder = nameHolder(g.seats, name);
  if (holder !== null) {
    const taken = reclaim(g, name, playerId);
    return 'error' in taken ? { error: `Someone called "${holder}" is already at this table. Join with a different name.` } : taken;
  }
  if (g.seats.length >= seatLimit(g.chosen)) return { error: 'The room is full.' };
  const seat = g.seats.length;
  let spare = 1;
  while (nameHolder(g.seats, `Player ${spare}`) !== null) spare += 1;
  const info: SeatInfo = {
    name: v.cleanText(name, 1, LIMITS.maxName) ?? `Player ${spare}`,
    seatKey: g.newSeatKey(),
    connected: true,
    ...(playerId === undefined ? {} : { playerId }),
  };
  g.seats.push(info);
  g.table.players.push({
    deck: null,
    life: settings(g).startingLife,
    counters: {},
    zones: emptyZones(),
    mulligans: 0,
    owedBottom: 0,
    looking: [],
    searching: false,
    revealed: [],
  });
  // An earlier snapshot would not know this seat; drop it rather than restore a table without it.
  g.undoSlot = null;
  g.outbox.set(seat, []);
  log(g, `${info.name} joined (seat ${seat + 1})`);
  return { seat, seatKey: info.seatKey };
}

/** A disconnected seat taken back by name (reclaim.ts). The old key stops working. */
function reclaim(g: GameState, name: string, playerId?: string): JoinResult {
  const seat = seatToReclaim(g.seats, name);
  if (typeof seat !== 'number') return seat;
  const info = g.seats[seat]!;
  info.seatKey = g.newSeatKey();
  info.connected = true;
  if (playerId !== undefined) info.playerId = playerId;
  g.outbox.set(seat, []);
  log(g, `${info.name}'s seat was rejoined from a new browser`);
  return { seat, seatKey: info.seatKey };
}

/** The seat stays reserved and its state kept; views show connected: false. */
export function disconnect(g: GameState, seat: number): void {
  const info = g.seats[seat];
  if (!info || !info.connected) return;
  info.connected = false;
  g.outbox.set(seat, []);
  log(g, `${info.name} disconnected`);
}

/**
 * Frees a seat while no game is running; the seats after it move down by one, so the caller must
 * renumber what it keeps by seat. False, changing nothing, in a started game: there a seat stays
 * its player's.
 */
export function removeSeat(g: GameState, seat: number): boolean {
  const info = g.seats[seat];
  if (!info || g.table.started) return false;
  g.seats.splice(seat, 1);
  g.table.players.splice(seat, 1);
  g.rules?.removeSeat(seat);
  closeGap(g.outbox, seat);
  // A snapshot still holds the freed seat.
  g.undoSlot = null;
  log(g, `${info.name} left`);
  return true;
}

/** Log lines and errors queued for this seat since the last call (empty while disconnected). */
export function takeMessages(g: GameState, seat: number): AnyServerMsg[] {
  const queue = g.outbox.get(seat) ?? [];
  g.outbox.set(seat, []);
  return queue;
}

export function name(g: GameState, seat: number): string {
  return g.seats[seat]?.name ?? `Seat ${seat + 1}`;
}

export function log(g: GameState, line: string): void {
  const text = appendLog(g, line);
  g.seats.forEach((s, i) => {
    if (s.connected) g.outbox.get(i)?.push({ t: 'log', text });
  });
  forSpectators(g, { t: 'log', text });
}

/** Most messages kept for spectators between two takes (a game nobody drains, such as the demo's). */
const PUBLIC_KEEP = 500;

/** A message every seat is sent alike also goes to whoever watches a manual room (a rules room has its own). */
function forSpectators(g: GameState, message: AnyServerMsg): void {
  if (g.rules) return;
  g.publicOut.push(message);
  if (g.publicOut.length > PUBLIC_KEEP) g.publicOut.splice(0, g.publicOut.length - PUBLIC_KEEP);
}

/**
 * Adds a line to the room's log (what every view's `log` shows) without sending it on its own:
 * for the rules engine's lines, which reach each seat inside its rulesEvents. Returns the line as kept.
 */
export function appendLog(g: GameState, line: string): string {
  const text = line.length > LOG_LINE_MAX ? `${line.slice(0, LOG_LINE_MAX - 1)}…` : line;
  g.logLines.push(text);
  if (g.logLines.length > LOG_KEEP) g.logLines.splice(0, g.logLines.length - LOG_KEEP);
  return text;
}

export function broadcastCue(g: GameState, message: ServerMsg): void {
  g.seats.forEach((s, i) => {
    if (s.connected) g.outbox.get(i)?.push(message);
  });
  forSpectators(g, message);
}

export function error(g: GameState, seat: number, text: string): void {
  send(g, seat, { t: 'error', text });
}

/** Queues any message for one seat, if it is connected. */
export function send(g: GameState, seat: number, message: AnyServerMsg): void {
  if (g.seats[seat]?.connected) g.outbox.get(seat)?.push(message);
}
