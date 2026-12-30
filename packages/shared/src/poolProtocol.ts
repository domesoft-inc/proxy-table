// The billiards messages. Its own connection to the game server, apart from the card rooms.
import type { PoolState, Shot } from './pool.js';

export type PoolClientMsg =
  | { t: 'pool'; a: 'list' }
  | { t: 'pool'; a: 'open'; name: string; playerId: string; key?: string }
  | { t: 'pool'; a: 'sit'; table: string; name: string; playerId: string; key?: string }
  | ({ t: 'pool'; a: 'shot' } & Shot)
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
      /** The shot that made this state, and the table it was taken from, for showing it. */
      shot?: Shot & { from: PoolState['balls'] };
    }
  | { t: 'poolError'; text: string };
