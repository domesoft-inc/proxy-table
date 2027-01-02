import type { Receipt } from './progress/state.js';
import type { MirrorPanel } from './mirror.js';
import type { DeckEntry } from './deck.js';
import type { Look } from './progress/catalog.js';
import type { DeckProfile } from './progress/challenges.js';
import type { Mvp } from './progress/mvp.js';
import type { MatchStats, Unearned } from './progress/stats.js';
import type { AdvancedStats } from './progress/advanced.js';
// Wire protocol between the Proxy Table client and server. Types and constants only, so it is
// safe to import in the browser as well as in Node.

import type { Scout } from './progress/scout.js';
import type { Playmat } from './playmat.js';
import type { BoothLine, BoothOptions, BotInfo, BotOptions } from './rulesProtocol.js';

export type Zone = 'library' | 'hand' | 'battlefield' | 'graveyard' | 'exile' | 'command';
export const ZONES: readonly Zone[] = ['library', 'hand', 'battlefield', 'graveyard', 'exile', 'command'];

/** Zones every player can see (a face-down card in them still hides its identity). */
export type PublicZone = 'battlefield' | 'graveyard' | 'exile' | 'command';
export const PUBLIC_ZONES: readonly PublicZone[] = ['battlefield', 'graveyard', 'exile', 'command'];

export type Phase = 'Untap' | 'Upkeep' | 'Draw' | 'Main1' | 'Combat' | 'Main2' | 'End';
export const PHASES: readonly Phase[] = ['Untap', 'Upkeep', 'Draw', 'Main1', 'Combat', 'Main2', 'End'];

/** Which printing of its card an object is: the set and number of its line in its owner's deck. */
export type Print = Pick<CardRef, 'set' | 'num'>;

/** All the server ever knows about a card. */
export interface CardRef {
  name: string;
  set: string;
  num: string;
}

/** One open room as the room list shows it: public facts only, never a deck, a hand or a card name. */
export interface RoomSummary {
  /** The id the server gave the room (four letters). Join, watch and `?room=` links name the room by it. */
  id: string;
  /** The name its host typed, or "<host>'s room". */
  name: string;
  mode: 'manual' | 'rules';
  /** The first seat's name; '' while nobody is seated. */
  host: string;
  /** The seats in order (at most `seatLimit`); seat 0 is the host. */
  seats: { name: string; connected: boolean }[];
  /** How many may sit here, when the host chose it. Read it with `seatLimit`. */
  maxPlayers?: number;
  /** How many are watching without a seat. */
  spectators: number;
  started: boolean;
  /** The turn number of a started game, when the server knows it. */
  turn?: number;
  /** When the room was created, in the server's clock (ms); compare it with `roomList.now`, not your own clock. */
  createdAt: number;
}

export type ClientMsg =
  /**
   * Take a seat in room `room` (a room id from the room list), or with a seatKey get your seat back.
   * A room id nobody uses yet still makes a room, as the room codes of older clients did (mode: how
   * that new room plays; ignored for a room that exists), unless create is false: then the join is
   * refused when there is no such room, which is what a client of the room list wants.
   * spectate: watch the room without a seat (no name or seat key needed); never creates a room.
   */
  | { t: 'join'; room: string; name: string; seatKey?: string; mode?: 'manual' | 'rules'; spectate?: boolean; create?: boolean; playerId?: string }
  /**
   * Open a new room and take its first seat (the host's). The server makes up the room's id and
   * answers with `seat` (which carries it) and `state`. roomName: what the list calls the room;
   * left out or blank, it is "<host>'s room".
   */
  | { t: 'create'; name: string; mode?: 'manual' | 'rules'; roomName?: string; playerId?: string }
  /**
   * Ask for the list of open rooms. Answered with `roomList` now and again after every change, for
   * as long as this connection is in no room. A connection that asked is not closed for not joining.
   */
  | { t: 'rooms' }
  /** `looks`: what cards of this deck wear, by name (see view.ts in the server for who is told).
   * `tokens`: the printing this player chose for tokens; others are told only as such a token appears. */
  | { t: 'deck'; cards: CardRef[]; commanders: CardRef[]; looks?: Record<string, Look>; tokens?: CardRef[] }
  /** Gives one other player in the room a copy of a deck list, to keep if they like. */
  /** name: whose seat the sender meant; seats are renumbered when one empties before the game. */
  | { t: 'shareDeck'; to: number; name?: string; deck: SharedDeck }
  | { t: 'start' }
  /**
   * Change the room's settings, before the start only; anything left out stays as it is. Until
   * someone sends `skipFirstDraw` it is on.
   */
  | ({ t: 'settings' } & Partial<GameSettings>)
  /**
   * Give the seat up. Before the game starts the seat is freed (later seats move down one) and the
   * server closes the socket; in a started game it does nothing, and the seat is kept.
   */
  | { t: 'leave' }
  | { t: 'draw'; n: number }
  | { t: 'mulligan' }
  | { t: 'shuffle' }
  /**
   * `index`: position in the destination zone; 0 is the top of the library / the start of other
   * zones, negative counts from the end (-1 = library bottom). Omitted: library top, end of others.
   * `faceDown`: optional, sets the card face-down/up as it arrives (ignored for hand/library).
   */
  | { t: 'move'; iid: string; to: Zone; pos?: { x: number; y: number }; index?: number; faceDown?: boolean }
  | { t: 'tap'; iid: string; tapped: boolean }
  | { t: 'faceDown'; iid: string; down: boolean }
  /**
   * Free table: put your own battlefield card on any permanent on the table (an Aura, Equipment,
   * whatever the players decide), or with null take it off. Nothing checks that it is allowed.
   */
  | { t: 'attach'; iid: string; to: string | null }
  /**
   * Show the other face of your own battlefield card to everyone (`ref` is that face), or with
   * null go back to the original. Leaving the battlefield also restores the original.
   */
  | { t: 'transform'; iid: string; ref: CardRef | null }
  | { t: 'life'; delta: number }
  /** iid null: a player counter (poison, energy, experience, `cmdr:<seat>` commander damage taken). */
  | { t: 'counter'; iid: string | null; kind: string; delta: number }
  | { t: 'token'; ref: CardRef }
  | { t: 'passTurn' }
  /** Set the active player's phase directly (active player only). */
  | { t: 'phase'; phase: Phase }
  /**
   * Look at the top n cards of your own library (n in 1..library size), or 'all' to search it.
   * Only the sender sees them, in PlayerView.looking; they can then be moved by iid with `move`.
   * A new look replaces the previous one.
   */
  | { t: 'look'; n: number | 'all' }
  /** Stop looking; nothing moves. */
  | { t: 'closeLook' }
  /** Move the top n cards of your library (n in 1..library size) face-up to graveyard or exile. */
  | { t: 'mill'; n: number; to: 'graveyard' | 'exile' }
  /** Show your own hand or looked-at cards to every player until hideRevealed. */
  | { t: 'reveal'; iids: string[] }
  | { t: 'hideRevealed' }
  | { t: 'undo' }
  | { t: 'chat'; text: string }
  /** A message to one seat that nobody else is sent. Watchers may send it too. */
  | { t: 'whisper'; to: number; name?: string; text: string }
  | { t: 'die'; sides: number }
  /** Ring another player's bell, to get their attention. */
  | { t: 'ding'; seat: number }
  /** Point a card on the battlefield out to the table: it flashes on every screen and the log says which. */
  | { t: 'pingCard'; iid: string }
  /** How the sender arranged the piles of their own battlefield, for everyone else to see alike. */
  | { t: 'piles'; fanned: string[]; stacked: string[] }
  /** The free table's monarch: who wears the crown, or null for nobody. A rules game has its own. */
  | { t: 'monarch'; seat: number | null }
  /** Announce an attack on another player (active player only). Changes no game state. */
  /**
   * `iid`: the card of yours that is attacking them (free table): it says so until the turn passes,
   * and its attack effect plays. With `seat` null that card stops attacking.
   */
  | { t: 'attack'; seat: number | null; iid?: string }
  /**
   * Your playmat (see playmat.ts), sent after every join and on every change; it is not part of the
   * game. `mat` left out keeps what the server has, null removes it. `hideOthers` false asks for the
   * other players' mats: the server sends them all, then every change.
   */
  | { t: 'playmat'; mat?: Playmat | null; hideOthers: boolean }
  /** The host lays a mat for the computer player in `seat`, before the start. Only where `BotInfo.open` is sent. */
  | { t: 'playmat'; seat: number; mat: Playmat | null; hideOthers?: undefined }
  /** Your equipped card back, an item id or null; sent after every join and on change, like the playmat. */
  | { t: 'back'; id: string | null }
  /** Ready to start, or not after all. The game starts when everyone seated is. Only where the room says `ready`. */
  | { t: 'ready'; on: boolean }
  /** About the Bookie Zone (BookieMsg). Only where the room says `betting`. */
  | BookieMsg
  /** The player's level, so that a computer player can be made near the table's. Only where the room says `ready`. */
  | { t: 'myLevel'; level: number }
  /** How evil this player's deck is, 0 to 100, for the waiting room to see; null: not to be told (any more). Only where the room says `evil`. */
  | { t: 'myEvil'; score: number | null }
  /** This player's XP receipt for a finished game, for the others to see. */
  | { t: 'matchReceipt'; gameId: string; level: number; receipt: Receipt }
  /** A player lets watchers see their hand, or stops. Off until said. */
  | { t: 'share'; on: boolean }
  /** Where the player's mouse is, sent only while somebody watches; null: nowhere on the table. */
  | { t: 'point'; aim: Aim | null }
  /**
   * The windows a player has open now (mirror.ts), sent only while somebody watches and the player
   * lets watchers see their hand. An empty list: none.
   */
  | { t: 'mirror'; panels: MirrorPanel[] }
  /** A watcher follows a seat; null: none. */
  | { t: 'pov'; seat: number | null };

/**
 * The Bookie Zone, before the game starts. on, off: the host switches it. lock: this player's bets
 * are in; unlock: not after all; skip: no bets from them. scout: what the odds may know of the
 * player's deck and earlier games, or with `seat` of the deck the host gave a computer player.
 */
export type BookieMsg = { t: 'bookie'; op: 'on' | 'off' | 'lock' | 'unlock' | 'skip' } | { t: 'bookie'; op: 'scout'; scout: Scout; seat?: number };

export interface GameSettings {
  /** How many may sit here, which only the host changes: 2 to LIMITS.maxPlayers. Absent: DEFAULT_PLAYERS. Read it with `seatLimit`. */
  maxPlayers?: number;
  startingLife: number;
  /** Untap the new active player's permanents on passTurn. */
  autoUntap: boolean;
  /** Draw a card when the active player's turn reaches the Draw step. */
  autoDraw: boolean;
  /** The first player skips the draw of turn 1. The default below is the two-player one. */
  skipFirstDraw: boolean;
  /** Mulligans that cost no card. Absent: none at a free table; in a rules game the first one with three or more players. */
  freeMulligans?: number;
  /** 'rules' in a room played with the rules engine; absent in a manual room. Set when the room is created. */
  mode?: 'manual' | 'rules';
  /**
   * Rules rooms only: once a disconnected player has been away this long, the game gives their
   * default answer whenever it waits on them. 0 turns it off.
   */
  absentSeconds?: number;
  /** Rules rooms only: a connected player who takes longer than this over one decision gets its default. 0: off. */
  turnTimerSeconds?: number;
}

export const DEFAULT_SETTINGS: GameSettings = {
  startingLife: 40,
  autoUntap: true,
  autoDraw: true,
  skipFirstDraw: true,
};

/** The seats of a room whose host has not chosen. */
export const DEFAULT_PLAYERS = 4;
/** How many may sit in a room, from its settings or its line in the room list. */
export const seatLimit = (room: { maxPlayers?: number }): number => room.maxPlayers ?? DEFAULT_PLAYERS;

/** The refusal of a join (or a watch) to a room that does not exist, so a client can tell it from the others. */
export const ROOM_GONE = 'That room is no longer open.';

/** The log line of an undo. The client knows one by it: cards and totals put back are not things happening. */
export const undoLine = (name: string): string => name + ' undoes their last action';

/** A deck as it is passed between players: names, counts and printings, never pictures. */
export interface SharedDeck {
  name: string;
  format: string;
  comments: string;
  entries: DeckEntry[];
}

/** Input bounds the server enforces; clients can use them to shape their controls. */
export const LIMITS = {
  /** The most seats a host can give a room; how many it has is `seatLimit`. */
  maxPlayers: 8,
  /** Cards plus commanders, per player. */
  maxDeckSize: 400,
  maxCommanders: 4,
  maxDraw: 20,
  minDieSides: 2,
  maxDieSides: 1000,
  /** Largest |delta| for life and counters in one message. */
  maxDelta: 1000,
  maxChat: 500,
  maxName: 32,
  /** Characters in a room's name. */
  maxRoomName: 40,
  /** Most cards in one reveal message. */
  maxReveal: 100,
  /** Most cards on one player's battlefield; `token` is refused beyond it. */
  maxBattlefield: 300,
} as const;

export interface CardView {
  /** The seat this creature is attacking (free table); absent when it is not. */
  attacking?: number;
  /** The permanent this card was put on (free table); absent when it is on nothing. */
  attachedTo?: string;
  /** The border, aura, entrance and attack it wears, when the viewer is told. */
  look?: Look;
  iid: string;
  /** null when the card is face-down and the viewer is not its owner. */
  ref: CardRef | null;
  owner: number;
  tapped: boolean;
  faceDown: boolean;
  /** Card counters; a commander's `tax` counter holds its commander tax in mana (2 per cast). */
  counters: Record<string, number>;
  pos?: { x: number; y: number };
  /** Tokens cease to exist when they leave the battlefield. false when hidden from the viewer. */
  token: boolean;
  /** false when hidden from the viewer. */
  commander: boolean;
  /** true while a `transform` shows another face; absent otherwise and when hidden from the viewer. */
  transformed?: boolean;
}

export interface PlayerSummary {
  seat: number;
  name: string;
  connected: boolean;
  life: number;
  /** Player counters: poison, energy, experience, `cmdr:<seat>` (commander damage taken from that seat). */
  counters: Record<string, number>;
  handCount: number;
  libraryCount: number;
  zones: Record<PublicZone, CardView[]>;
  hasDeck: boolean;
  /** The commanders of this player's deck (public information); absent without a deck. */
  commanders?: CardRef[];
  /** London mulligans taken this game. */
  mulligans: number;
  /** Cards this player still owes to the library bottom after a mulligan. */
  owedBottom: number;
}

export interface TurnInfo {
  activeSeat: number;
  phase: Phase;
  /** Game turn counter, 1 for the first player's first turn. */
  number: number;
}

export interface PlayerView {
  /** The free table's monarch; left out while there is none. */
  monarch?: number;
  /** The viewer's seat. */
  seat: number;
  started: boolean;
  /** null in the lobby (before `start`); always set once the game has started. */
  turn: TurnInfo | null;
  players: PlayerSummary[];
  /** The viewer's own hand only. */
  hand: CardView[];
  /** The viewer's own library cards they are looking at, top first; [] when not looking. Never sent to others. */
  looking: CardView[];
  /** Cards players have revealed to everyone (hand or looked-at cards), with refs. */
  revealed: { owner: number; card: CardView }[];
  /** Most recent game log lines, oldest first. */
  log: string[];
  settings: GameSettings;
}

/** One player of a finished game, as everyone at the table saw it. */
export interface ResultPlayer {
  name: string;
  /** The id of their profile, which outlives a rename. Absent from apps too old to send one, and for computer players. */
  playerId?: string;
  /** The commanders' names; '' without one. */
  deck: string;
  life: number;
  won: boolean;
  /** A fix decided the game for them (progress/stats.ts Unearned). */
  byHand?: true;
  /** The seat this message is for. */
  you: boolean;
}

/** One player's line on the end-of-match screen. */
export interface ReceiptRow {
  seat: number;
  name: string;
  /** Absent for a computer player, which has none. */
  level?: number;
  won: boolean;
  bot?: true;
  /** Absent until that player's app has sent it (or from one too old to), and always for a computer player. */
  receipt?: Receipt;
  /** What they did in the game, and how long it lasted in seconds, for someone who only watched. */
  stats?: MatchStats;
  advanced?: AdvancedStats;
  seconds?: number;
  /** As in ResultPlayer. */
  byHand?: true;
}

/**
 * What one seat did in a finished rules game, sent to that seat only. The player's own app turns it
 * into XP and Pizza Rolls, once per gameId: it may arrive again after a reconnect.
 */
export interface GameResultMsg {
  t: 'gameResult';
  /** Everyone at the table, in seat order, for the match history. */
  table: ResultPlayer[];
  /** How long the game lasted, in seconds. */
  seconds: number;
  gameId: string;
  /**
   * The gameId of a result sent before that this one replaces: the players took that ending back
   * (undo, a fix) and the game has ended again. It is paid as a game of its own.
   */
  supersedes?: string;
  /**
   * Every earlier result of this game, oldest first, ending with `supersedes`: a player who was
   * away while the ending was taken back more than once was paid for an older one. Not sent by
   * older servers.
   */
  replaces?: string[];
  stats: MatchStats;
  /** Not sent by older servers. */
  advanced?: AdvancedStats;
  /** The standout card of this seat's own; null when none did anything. */
  mvp?: Mvp | null;
  won: boolean;
  draw: boolean;
  /** How many played, and where this seat finished (1 won). */
  players: number;
  place: number;
  /** Why it does not pay as usual; absent when it does. */
  unearned?: Unearned;
  deck: DeckProfile | null;
}

/** Sent to a watcher about the seat it follows, and to nobody else. */
export interface PovMsg {
  t: 'pov';
  seat: number;
  /** The player allows their hand to be seen; without it `hand` and `objects` are empty. */
  shared: boolean;
  /** The hand at a free table. */
  hand: CardView[];
  /** The hand in a rules game: the engine's object views (rulesProtocol.ts). */
  objects: { id: string }[];
  /** The printings of those objects, by object id. */
  prints?: Record<string, Print>;
}

/** Sent to a watcher: what the followed player has open, while that player shares. */
export interface MirrorMsg {
  t: 'mirror';
  seat: number;
  panels: MirrorPanel[];
}

/** The places on the table a pointer can be over (see Aim). */
export const AIM_ZONES = ['battlefield', 'hand', 'library', 'graveyard', 'exile', 'command', 'plate', 'stack', 'table', 'panel'] as const;
export type AimZone = (typeof AIM_ZONES)[number];

/**
 * Where a player's mouse is, said in terms of the table rather than of their screen, so that it
 * lands on the same thing however a watcher's screen is laid out.
 */
export interface Aim {
  /** Zone 'panel': which of the player's open windows (mirror.ts); `index` is then the choice in it. */
  panel?: number;
  /** Whose part of the table. */
  seat: number;
  zone: AimZone;
  /** The card under the pointer. A watcher is told only of a card they may see. */
  iid?: string;
  /** In a hand: which card from the left. */
  index?: number;
  /** A card they are dragging, by id; '' when the watcher may not be told which. */
  drag?: string;
  /** 0 to 1 across the card, or across the zone when there is no card. On a battlefield y 0 is the far edge, towards the opponents. */
  x: number;
  y: number;
}

/** Sent to every watcher: where each player is pointing. */
export interface CursorsMsg {
  t: 'cursors';
  cursors: { seat: number; aim: Aim }[];
}

/**
 * Server to client. A `join` or `create` is answered with `seat` (store the seatKey; it is the only way back
 * into the seat) and then `state`, or with `error`. After every later message from anyone, each
 * connected seat gets the `log` / `error` messages queued for it, then a `state` holding its own
 * view. `view.log` already contains every `log` line, so `log` messages are for notifications only.
 */
export type ServerMsg =
  | GameResultMsg
  | PovMsg
  | CursorsMsg
  | MirrorMsg
  | { t: 'state'; view: PlayerView }
  /** A finished game with a computer player in it: for your deck's record only. It pays nothing. */
  | { t: 'botResult'; result: GameResultMsg }
  /** Everyone's end of the match, to players and spectators alike; sent again as more arrive. */
  | { t: 'tableReceipts'; gameId: string; rows: ReceiptRow[] }
  /** Another player sent you a deck list. */
  | { t: 'sharedDeck'; from: string; deck: SharedDeck }
  | { t: 'log'; text: string }
  | { t: 'error'; text: string; /** 'outdated': the client is older than the server and must update. */ code?: 'outdated' }
  /** room: the id of the room you are now seated in (absent from servers older than the room list). */
  | { t: 'seat'; seatKey: string; seat: number; room?: string }
  /**
   * The open rooms, oldest first, for a connection that sent `rooms`. now: the server's clock when
   * this was sent, to tell how long ago each room was created.
   */
  | { t: 'roomList'; rooms: RoomSummary[]; now: number }
  /**
   * About the room you are in, for seats and spectators alike: sent after you join and again when
   * it changes. spectators: how many are watching without a seat. watching: how many may follow a
   * player's mouse, when that is another number: players who are out of a running game may too. bots: the computer players, in a
   * rules room (empty: none, but one may be added); an older server leaves it out. evil: the evil
   * scores of the decks whose players share them, and of every computer player's whose score is known (an older
   * app that added it says none); an older server leaves it out.
   */
  | { t: 'room'; id: string; name: string; mode: 'manual' | 'rules'; spectators: number; watching?: number; bots?: BotInfo[]; ready?: number[]; botOptions?: BotOptions; booth?: BoothOptions; betting?: { on: boolean }; evil?: [seat: number, score: number][] }
  /** The Bookie Zone opened, changed or closed (null). ms: how long until bets close. locked, skipped: the seats that are done. */
  | { t: 'bookie'; open: { ms: number; locked: number[]; skipped: number[] } | null }
  /** While the zone is open: each seat's deck in numbers and earlier games, for the odds; null where nothing was told. */
  | { t: 'scouts'; scouts: (Scout | null)[] }
  /** A momentary event for sounds and effects, such as an attack declaration. */
  | { t: 'cue'; cue: 'attack'; from: number; to: number; iid?: string }
  /** A library was just shuffled (a rules room says so in its events instead). */
  | { t: 'cue'; cue: 'shuffle'; seat: number }
  /**
   * The commentary booth (docs/BOOTH.md) says something, to everyone in the room at once. `lines` are
   * shown one after the other, as soon as they arrive.
   */
  | { t: 'booth'; id: number; lines: BoothLine[] }
  /** To the two it concerns only; it is never in the log. `mine`: the echo to whoever sent it. */
  | { t: 'whisper'; from: string; to: string; text: string; mine?: true }
  /** A player rang another's bell. `why`: only a computer player gives a reason for ringing. */
  | { t: 'cue'; cue: 'ding'; from: number; to: number; why?: 'slow' | 'insult' }
  /** A player pinged a card on the battlefield. */
  | { t: 'cue'; cue: 'ping'; from: number; iid: string }
  /**
   * The time each seat has had the game waiting on it, in milliseconds, as of when this was sent; the
   * seats in `running` are still counting. Sent when that changes and to whoever has just come.
   */
  | { t: 'clocks'; ms: number[]; running: number[] }
  /**
   * The cards each player split out of their piles (`fanned`) or stacked by hand, by iid. Sent when
   * one changes and to whoever has just come.
   */
  | { t: 'piles'; seats: { seat: number; fanned: string[]; stacked: string[] }[] }
  /** A seat's card back. `removed`: the seat was freed before the start, so later seats move down one. */
  | { t: 'seatBack'; seat: number; id: string | null; removed?: true }
  /**
   * Another seat's playmat; null: it has none now. `removed`: the seat was freed before the start,
   * so later seats' mats move down one with their players.
   */
  | { t: 'playmat'; seat: number; mat: Playmat | null; removed?: true };
