// Everything one game holds, and the small reads every part of it uses. The Game class (game.ts)
// keeps one of these; the modules beside this file are functions that take it first.
import type { AnyServerMsg, CardRef, GameSettings, Look, TurnInfo, Zone } from '@proxytable/shared';
import { settingsFor, type ChosenSettings } from '../settings.js';
import type { RulesHost } from './rulesApi.js';

export interface CardState {
  iid: string;
  ref: CardRef;
  /** The original face while another is showing (see transform.ts). */
  front?: CardRef;
  owner: number;
  tapped: boolean;
  faceDown: boolean;
  counters: Record<string, number>;
  pos?: { x: number; y: number };
  token: boolean;
  commander: boolean;
  /** The permanent this card was put on; only while both are on the battlefield. */
  attachedTo?: string;
  /** The seat it is attacking, until the turn passes. */
  attacking?: number;
  /** What the card wears; sent only as view.ts says. */
  look?: Look;
}

/** A deck as it was chosen. Read-only through and through, so that a copy of the table may share it. */
export interface Deck {
  readonly cards: readonly Readonly<CardRef>[];
  readonly commanders: readonly Readonly<CardRef>[];
  readonly looks?: Readonly<Record<string, Look>>;
  readonly tokens?: readonly Readonly<CardRef>[];
}

export interface PlayerState {
  /** Never changed in place, only replaced: snapshots share it (snapshot, below). */
  deck: Deck | null;
  life: number;
  counters: Record<string, number>;
  zones: Record<Zone, CardState[]>;
  mulligans: number;
  owedBottom: number;
  /** iids of library cards the owner is looking at (a set; the view orders them top first). */
  looking: string[];
  /** What they are looking at is a search of the whole library (until a shuffle, or until nothing is left in `looking`). */
  searching: boolean;
  /** iids of hand or library cards the owner has revealed to everyone. */
  revealed: string[];
}

/** Everything an undo restores. Seats (names, keys, connection) and the log live outside it. */
export interface TableState {
  started: boolean;
  turn: TurnInfo | null;
  /** The active player's Draw step has been passed this turn (drawn or skipped). */
  drewThisTurn: boolean;
  /** The seat that wears the crown, if any. */
  monarch?: number;
  players: PlayerState[];
}

export interface SeatInfo {
  name: string;
  seatKey: string;
  connected: boolean;
  /** Their profile's id, told to the table with a finished game's result and nowhere else. */
  playerId?: string;
}

export interface GameState {
  /** Uniform [0, 1) source for shuffles, dice and first-player choice. */
  readonly rng: () => number;
  /** Changed in the lobby by `settings` messages; outside the table, so undo leaves it alone. */
  chosen: ChosenSettings;
  readonly newSeatKey: () => string;
  table: TableState;
  readonly seats: SeatInfo[];
  readonly logLines: string[];
  readonly outbox: Map<number, AnyServerMsg[]>;
  /** Manual rooms: the log lines and cues every seat was sent, kept for spectators until the room takes them. */
  readonly publicOut: AnyServerMsg[];
  undoSlot: { seat: number; table: TableState } | null;
  /** Every iid handed out, so none is ever reused. */
  readonly issued: Set<string>;
  /** The message being applied has shown someone cards they could not see before. */
  showedHidden: boolean;
  /** The rules engine of a rules room (settings mode 'rules'); null in a manual room. */
  rules: RulesHost | null;
}

export class Refused extends Error {}

/** Applies one message from a seat; true when the table changed (an undoable action). */
export type Handler = (g: GameState, seat: number, m: Record<string, unknown>) => boolean;

/**
 * The table as it is now, for an undo or for putting back what a message that failed had changed.
 * Everything is copied except the decks, which nothing changes in place. In a rules room they are
 * nearly all of this table (the game itself is the engine's), and every message takes a copy.
 */
export function snapshot(table: TableState): TableState {
  const copy = structuredClone({ ...table, players: table.players.map((p) => ({ ...p, deck: null })) });
  return { ...copy, players: copy.players.map((p, seat) => ({ ...p, deck: table.players[seat]!.deck })) };
}

export function emptyZones(): Record<Zone, CardState[]> {
  return { library: [], hand: [], battlefield: [], graveyard: [], exile: [], command: [] };
}

/** The settings in force: what was chosen, and the defaults for the rest. */
export function settings(g: GameState): GameSettings {
  return settingsFor(g.chosen);
}

export function player(g: GameState, seat: number): PlayerState {
  const p = g.table.players[seat];
  if (!p) throw new Refused('No such seat.');
  return p;
}

export function currentTurn(g: GameState): TurnInfo {
  if (!g.table.turn) throw new Refused('The game has not started yet.');
  return g.table.turn;
}

export function randomInt(g: GameState, n: number): number {
  const r = g.rng();
  const x = Number.isFinite(r) ? Math.floor(r * n) : 0;
  return Math.min(n - 1, Math.max(0, x));
}
