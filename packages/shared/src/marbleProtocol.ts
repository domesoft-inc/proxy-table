// Marble Race with friends: up to four at a table agree on the race, each backs a marble, and it
// starts when all are ready. The server only deals the seed: every screen runs the same race from it.
import type { MarbleLength } from './progress/marbles.js';

export const MARBLE_SEATS = 4;

export interface MarblePlayer {
  name: string;
  /** Which marble they back, from 1: no two the same. */
  marble: number;
  bet: number;
  ready: boolean;
  /** Connected now. */
  here: boolean;
}

export type MarbleClientMsg =
  | { t: 'marbles'; a: 'list' }
  | { t: 'marbles'; a: 'open'; name: string; playerId: string; key?: string }
  | { t: 'marbles'; a: 'sit'; table: string; name: string; playerId: string; key?: string }
  /** The race everyone shares: changing it takes back every ready. */
  | { t: 'marbles'; a: 'set'; marbles: number; length: MarbleLength }
  /** One's own marble and bet: changing them takes back one's own ready. */
  | { t: 'marbles'; a: 'pick'; marble: number; bet: number }
  | { t: 'marbles'; a: 'ready'; ready: boolean }
  | { t: 'marbles'; a: 'leave' };

export type MarbleServerMsg =
  | { t: 'marbleTables'; tables: { id: string; names: string[] }[] }
  | { t: 'marbleTable'; id: string; seat: number; marbles: number; length: MarbleLength; players: (MarblePlayer | null)[] }
  | { t: 'marbleGo'; seed: number; marbles: number; length: MarbleLength; players: { seat: number; name: string; marble: number; bet: number }[] }
  | { t: 'marbleError'; text: string };

/** The same numbers in the same order from the same seed, on every screen (mulberry32). */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
