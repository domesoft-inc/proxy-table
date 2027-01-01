// Blackjack with friends: up to four at one table against one dealer. The server deals and holds the
// deck; the dealer's second card is not sent until the hands are played. Pizza Rolls stay with each
// player's own profile.
import type { Outcome } from './progress/blackjack.js';

export const BLACKJACK_SEATS = 4;
/** Seconds the others wait, once a bet is down, before dealing without those who have not bet. */
export const BLACKJACK_BET_SECONDS = 30;
/** Seconds to make a move before the hand stands by itself. */
export const BLACKJACK_TURN_SECONDS = 45;

export interface BlackjackPlayer {
  name: string;
  /** This round's bet; 0 when not in it. */
  bet: number;
  cards: number[];
  outcome?: Outcome;
  /** Connected now. */
  here: boolean;
}

export type BlackjackClientMsg =
  /** Sits down at the table in that place on the casino floor, whoever is there; with no place, at a new one. */
  | { t: 'blackjack'; a: 'open'; station?: number; name: string; playerId: string; key?: string }
  | { t: 'blackjack'; a: 'sit'; table: string; name: string; playerId: string; key?: string }
  /** Deals this player into the next hand. */
  | { t: 'blackjack'; a: 'bet'; amount: number }
  | { t: 'blackjack'; a: 'move'; move: 'hit' | 'stand' | 'double' }
  | { t: 'blackjack'; a: 'leave' };

export type BlackjackServerMsg =
  | {
    t: 'blackjackTable';
    id: string;
    seat: number;
    round: number;
    phase: 'betting' | 'playing' | 'done';
    /** Whose move it is while playing. */
    turn: number | null;
    /** Only the first card while playing. */
    dealer: number[];
    players: (BlackjackPlayer | null)[];
    /** How your own last finished hand went, for a player who was away when it ended. */
    last?: { round: number; outcome: Outcome; bet?: number };
  }
  | { t: 'blackjackError'; text: string };
