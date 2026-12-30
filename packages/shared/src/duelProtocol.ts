// Battleship and air hockey between two friends. The server runs the game, so neither sees the other's
// ships and neither machine is the one that decides. A wager, if any, is each player's own to stake
// and to be paid from their profile.
import type { Rink } from './airHockey.js';
import type { Ship } from './battleship.js';

export type DuelGame = 'battleship' | 'airhockey';

export interface DuelPlayer {
  name: string;
  ready: boolean;
  here: boolean;
}

export type DuelClientMsg =
  | { t: 'duel'; a: 'list'; game: DuelGame }
  | { t: 'duel'; a: 'open'; game: DuelGame; name: string; playerId: string; key?: string }
  | { t: 'duel'; a: 'sit'; table: string; name: string; playerId: string; key?: string }
  /** Whoever opened the table names the wager; changing it takes back both readies. */
  | { t: 'duel'; a: 'wager'; amount: number }
  /** `wager` is what is being agreed to, so a change at the last moment is not agreed to unseen. */
  | { t: 'duel'; a: 'ready'; ready: boolean; wager: number; fleet?: Ship[] }
  | { t: 'duel'; a: 'shot'; cell: number }
  | { t: 'duel'; a: 'paddle'; x: number; y: number }
  | { t: 'duel'; a: 'leave' };

/** One player's view of the sea. The other's ships are sent only once sunk, or when it is over. */
export interface SeaView {
  turn: number;
  mine: Ship[];
  /** Where the other has shot at me. */
  incoming: number[];
  outgoing: { cell: number; hit: boolean }[];
  /** Their ships that have gone down; all of them once the game is over. */
  theirs: Ship[];
}

export type DuelServerMsg =
  | { t: 'duelTables'; game: DuelGame; tables: { id: string; names: string[] }[] }
  | {
    t: 'duelTable';
    id: string;
    game: DuelGame;
    seat: 0 | 1;
    phase: 'setup' | 'playing' | 'over';
    /** Which game at this table, from 1: the wager of each is staked once. */
    match: number;
    wager: number;
    players: (DuelPlayer | null)[];
    winner: number | null;
    /** The last game you finished at this table, for a player who was away when it ended. */
    last?: { match: number; won: boolean };
    sea?: SeaView;
    rink?: Rink;
  }
  /** The air hockey table, many times a second. */
  | { t: 'duelRink'; rink: Rink }
  | { t: 'duelError'; text: string };
