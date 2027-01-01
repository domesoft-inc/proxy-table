// A game's second face: the machine in the 3D hall it is played at (floor/). The game keeps its own
// screen, of which the hall shows only the buttons and the words, and says here what the machine shows.
import { myPlayerId } from '../progress/profile.js';

export interface Machine {
  /**
   * What everyone in the hall sees, as plain data. Nothing in it may be a secret; `mine` is what you
   * see instead, where you know more than the others.
   */
  show(look: object, mine?: object): void;
  /** The table to sit down at: that of whoever waits at this machine. */
  join?: string;
  /** Spins a wheel shared by all who play at this machine; false when there is nobody to spin it. */
  spin?(): boolean;
  /** Set by the game: the shared wheel has `ms` left for bets, or fell on `at`. */
  heard?: (msg: { ms?: number; at?: number }) => void;
  /** Set by the game: a place of the machine was pressed. `second` with the right button. */
  press?: (place: number, second: boolean) => void;
  /** Set by the game: the pointer is over a place, or over none. */
  over?: (place: number | null) => void;
  /** Set by the game: where on the machine the pointer is, in the game's own measure. */
  to?: (x: number, y: number) => void;
}

/** For a profile with no id (the testing screen): good for as long as the page is open. */
let passing = '';
/** What the tables know you by. */
export const playerId = (): string => myPlayerId() ?? (passing ||= `guest-${crypto.getRandomValues(new Uint32Array(3)).join('-')}`);

/** The name you go by, for a table joined without being asked for one. */
export function knownName(): string {
  try {
    return localStorage.getItem('proxytable:name')?.trim().slice(0, 24) || 'Player';
  } catch {
    return 'Player';
  }
}

/** Opens a game in `root`; what comes back leaves it. */
export type OpenGame = (root: HTMLElement, onClose: () => void, machine?: Machine) => () => void;
