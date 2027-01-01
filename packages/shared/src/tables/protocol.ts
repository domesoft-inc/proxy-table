// The casino's open tables, as the page and the server speak of them. A table belongs to its place on
// the floor: whoever sits down there is at the same one.
import type { Options } from './game.js';

export interface Chair {
  name: string;
  /** 'open': whoever had it has left, and it waits for someone to take it. */
  is: 'player' | 'bot' | 'open';
}

export type TableClientMsg =
  /** `chips`: what is brought to a table played for Pizza Rolls. */
  | { t: 'table'; a: 'sit'; station: number; game: string; name: string; playerId: string; chips?: number }
  /** Before the game: how many computer players, and the game's own options. */
  | { t: 'table'; a: 'set'; bots?: number; options?: Options }
  | { t: 'table'; a: 'start' }
  /** The computer plays the chairs left open. */
  | { t: 'table'; a: 'fill' }
  | { t: 'table'; a: 'move'; move: unknown }
  /** Ends the game for a new one: at once when it is over, else when everyone at the table asks. */
  | { t: 'table'; a: 'new' }
  | { t: 'table'; a: 'leave' };

export interface TableState {
  t: 'tableState';
  /** Your chair, or null while you wait for one. */
  seat: number | null;
  /** By seat; null is an empty one. */
  chairs: (Chair | null)[];
  /** How many computer players are asked for. */
  bots: number;
  options: Options;
  phase: 'lobby' | 'playing' | 'over';
  /** What you see of the game, and what anyone may. */
  view: object | null;
  pub: object | null;
  turn: readonly number[];
  winners: readonly number[] | null;
  /** Seconds left for the move the others wait for. */
  left?: number;
  /** How many want a new game, of how many. */
  again?: [number, number];
}
export type TableServerMsg = TableState | { t: 'tableError'; text: string };
