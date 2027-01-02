// The billiards messages. Its own connection to the game server, apart from the card rooms.
import type { PoolState, Shot } from './pool.js';

export type PoolClientMsg =
  | { t: 'pool'; a: 'list' }
  | { t: 'pool'; a: 'open'; name: string; playerId: string; key?: string }
  | { t: 'pool'; a: 'sit'; table: string; name: string; playerId: string; key?: string }
  | ({ t: 'pool'; a: 'shot' } & Shot)
  /** How whoever shoots next stands to it, for the others to watch; null: nothing to see yet. */
  | { t: 'pool'; a: 'aim'; aim: PoolAim | null }
  | { t: 'pool'; a: 'again' }
  | { t: 'pool'; a: 'leave' };

/** Up to two a side: seats 0 and 2 play against seats 1 and 3. */
export const POOL_SEATS = 4;

export interface PoolTableInfo {
  id: string;
  /** Who sits there, by seat; '' for an empty one. */
  names: string[];
}

export type PoolServerMsg =
  | { t: 'poolTables'; tables: PoolTableInfo[] }
  | {
      t: 'poolTable';
      id: string;
      seat: number;
      names: string[];
      /** Who is connected now. */
      here: boolean[];
      /** The seat whose shot it is: partners take their side's shots in turn. */
      shooter: number;
      state: PoolState;
      /** This server passes on how a player aims; one from before that would take it for abuse. */
      aims?: true;
      /** The shot that made this state, and the table it was taken from, for showing it. */
      shot?: Shot & { from: PoolState['balls'] };
    }
  /** What the one whose shot it is does before it. */
  | { t: 'poolAim'; seat: number; aim: PoolAim | null }
  | { t: 'poolError'; text: string };

/** The cue ball where it lies or is held, which way the cue points (0, 0: it does not yet) and how far it is drawn back, 0 to 1. */
export interface PoolAim { x: number; y: number; dx: number; dy: number; pull: number }
export function readAim(raw: unknown): PoolAim | null {
  const { x, y, dx, dy, pull } = (raw ?? {}) as PoolAim;
  if (![x, y, dx, dy, pull].every((v) => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) < 1000)) return null;
  const far = Math.hypot(dx, dy);
  return { x, y, dx: far ? dx / far : 0, dy: far ? dy / far : 0, pull: Math.min(1, Math.max(0, pull)) };
}
