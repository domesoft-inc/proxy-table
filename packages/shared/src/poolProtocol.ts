// The billiards messages. Its own connection to the game server, apart from the card rooms.
import type { PoolState, Shot } from './pool.js';

export type PoolClientMsg =
  | { t: 'pool'; a: 'list' }
  | { t: 'pool'; a: 'open'; name: string; playerId: string }
  | { t: 'pool'; a: 'sit'; table: string; name: string; playerId: string }
  | ({ t: 'pool'; a: 'shot' } & Shot)
  | { t: 'pool'; a: 'again' }
  | { t: 'pool'; a: 'leave' };

export interface PoolTableInfo {
  id: string;
  /** Who sits there, by seat; '' for an empty one. */
  names: [string, string];
}

export type PoolServerMsg =
  | { t: 'poolTables'; tables: PoolTableInfo[] }
  | {
      t: 'poolTable';
      id: string;
      seat: 0 | 1;
      names: [string, string];
      /** Who is connected now. */
      here: [boolean, boolean];
      state: PoolState;
      /** The shot that made this state, and the table it was taken from, for showing it. */
      shot?: Shot & { from: PoolState['balls'] };
    }
  | { t: 'poolError'; text: string };
