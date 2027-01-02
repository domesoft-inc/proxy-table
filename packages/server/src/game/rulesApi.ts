// What the room's Game asks of a rules-engine host (game/rules/host.ts). Kept apart from the host so
// that game.ts, which the browser demo also runs, never imports the engine: a rules room gets its
// host from the factory the server passes in (GameOptions.rulesHost).
import type { AdvancedStats, AnyServerMsg, DeckProfile, MatchStats, Mvp, Print, RulesServerMsg, Unearned } from '@proxytable/shared';
import type { GameState } from './state.js';

/** Who the engine waits for, for the away and turn timers (rulesClock.ts). */
export interface RulesWaiting {
  /** The table version the wait belongs to; a timer for an older one does nothing. */
  v: number;
  /** Seats the game waits on that have a default answer. */
  seats: number[];
  /** 0: off. */
  absentMs: number;
  turnMs: number;
}

/** The cards of a hand, as a rules game's view shows them. */
export type HandObjects = Extract<AnyServerMsg, { t: 'pov' }>['objects'];

/** One row of a result's table (protocol.ts ResultPlayer). */
export type ResultPlayer = Extract<AnyServerMsg, { t: 'gameResult' }>['table'][number];

/** A game with a verdict, counted: what each seat did and how it came out for them. Each seat is told only its own. */
export interface GameCount {
  /** Everyone at the table in seat order, public things only; the room marks each reader's own row. */
  table: Omit<ResultPlayer, 'you'>[];
  seats: { seat: number; stats: MatchStats; advanced: AdvancedStats; mvp: Mvp | null; won: boolean; draw: boolean; players: number; place: number; unearned?: Unearned; deck: DeckProfile | null }[];
}

/**
 * A count as the room hands it out. The ids are the room's alone (rooms.ts Settlement): the host
 * keeps no record of what was handed out, so it cannot disagree with the room about it.
 */
export interface GameResult extends GameCount {
  /** Made up for this ending, so that a player's app never counts it twice. */
  gameId: string;
  /** The gameId of the result this one replaces: the players took that ending back, and the game has ended again. */
  supersedes?: string;
  /** Every result this one replaces, oldest first (the last is `supersedes`), when the ending was taken back more than once. */
  replaces?: string[];
}

/**
 * One rules room's engine. Methods that refuse throw game/state.ts Refused (the message becomes an
 * `error` for the sender) unless they say otherwise; they queue what each seat is sent in g.outbox.
 */
export interface RulesHost {
  /** `rulesCards`: a chunk of the seat's card data (lobby). */
  cards(seat: number, m: Record<string, unknown>): void;
  /** Before a `deck` is accepted: every card it names has card data. */
  checkDeck(seat: number, m: Record<string, unknown>): void;
  /** After a `deck` was accepted: read the deck for the compile report. */
  deckChanged(seat: number): void;
  /** `rulesOverrides` (seat 0, lobby). Answers with rulesOverridesResult; never throws. */
  overrides(seat: number, m: Record<string, unknown>): void;
  /** `start`: builds the card library and the engine's game. */
  start(): void;
  /** `rules`: one engine action. A refusal is a rulesRefused for the sender; never throws. */
  act(seat: number, m: Record<string, unknown>): void;
  /** `rulesOutside`: the player's pick of cards from outside the game, with their data. Refusals as for act. */
  outside(seat: number, m: Record<string, unknown>): void;
  /** `undo` in a rules room. */
  undo(seat: number): void;
  /** `rulesWhy`: the reasons a card of the sender's cannot be played, to the sender alone. */
  why(seat: number, m: Record<string, unknown>): void;
  /** `rulesActFor`: the default for a disconnected seat, now. */
  actFor(seat: number, m: Record<string, unknown>): void;
  /** The seat's player leaves for good: they concede. False when there was nothing to concede. */
  leave(seat: number): boolean;
  /** A lobby seat was freed; later seats move down one. */
  removeSeat(seat: number): void;
  /**
   * The messages that describe the room as it is now for this seat (null: a spectator): the
   * summary, the seat's own compile report, its view. The room sends each one again only when it changed.
   */
  standing(seat: number | null): RulesServerMsg[];
  /** What spectators are to be sent since the last call (public events and lines). */
  takeSpectatorMessages(): RulesServerMsg[];
  /** The turn number of the running game, for the room list; null before the start. */
  turnNumber(): number | null;
  /** For the timers; null when the game is not waiting on anyone it may answer for. */
  waiting(): RulesWaiting | null;
  /** Every seat a decision is being waited on from, timers or none. */
  onClock(): number[];
  /** A permanent as everyone may name it; null when it is not on the battlefield. */
  boardName(id: string): string | null;
  /** A timer fired: give the seat's default answer if the table is still at v. True when something was applied. */
  timeout(seat: number, v: number, present: boolean): boolean;
  /** Plays the next part of a loop the table agreed to; false when none is being played. */
  goOn(): boolean;
  /** Whether goOn has more to play. */
  playing(): boolean;
  /** The objects in the seat's hand, as that seat sees them, and their printings. */
  hand(seat: number): { objects: HandObjects; prints: Record<string, Print> };
  /** The ids of everything a spectator sees. */
  shownIds(): Set<string>;
  /**
   * The verdict the game has now, as text that differs when the verdict does; null while it has
   * none. Read off the engine's state each time: a correction by the players (undo, a fix) can
   * change it or take it away again, and the room alone decides what that does to the result.
   */
  verdict(): string | null;
  /** Whether the seat is out (lost, conceded or left) of a game the others still play. */
  isOut(seat: number): boolean;
  /** The game as it stands, counted; null while it has no verdict. `computers`: the seats of computer players. */
  count(computers?: readonly number[]): GameCount | null;
  /** The room is closing: drop the cards, the library and the game. */
  close(): void;
}

export type RulesHostFactory = (g: GameState) => RulesHost;
