// Authoritative, in-memory game state for one room. Pure state machine: no networking, no Node-only
// APIs. The transport (Task 8) calls join / applyMessage / disconnect, then sends viewFor(seat) to
// every seat plus whatever takeMessages(seat) returns. The rules live in game/, one module per part,
// as functions taking the game's state first; this class holds that state and routes each message.
import type { AnyClientMsg, AnyServerMsg, GameSettings, PlayerView, Print, RoomMode, RulesServerMsg, ServerMsg } from '@proxytable/shared';
import { LIMITS } from '@proxytable/shared';
import { endEmptySearches, libraryHandlers } from './game/library.js';
import { lobbyHandlers } from './game/lobby.js';
import { moveHandlers } from './game/moves.js';
import { disconnect, error, join, log, name, removeSeat, takeMessages, type JoinResult } from './game/seats.js';
import { shareDeck } from './game/share.js';
import type { HandObjects, RulesHostFactory, GameCount, RulesWaiting } from './game/rulesApi.js';
import { randomInt, Refused, type GameState, type Handler } from './game/state.js';
import { turnHandlers } from './game/turns.js';
import { FINAL, undoHandlers } from './game/undo.js';
import { viewFor } from './game/view.js';
import { initialSettings } from './settings.js';
import * as v from './validate.js';

export type { JoinResult } from './game/seats.js';

export interface GameOptions {
  /** Uniform [0, 1) source for shuffles, dice and first-player choice. */
  rng: () => number;
  settings?: Partial<GameSettings>;
  /** Seat key generator; defaults to crypto.randomUUID(). Tests inject a deterministic one. */
  newSeatKey?: () => string;
  /** How the room plays; default 'manual'. A 'rules' room needs rulesHost. */
  mode?: RoomMode;
  /**
   * Makes the rules engine's host for a 'rules' room (game/rules/host.ts). Injected, so that this
   * file, which the browser demo also runs, never imports the engine.
   */
  rulesHost?: RulesHostFactory;
}

/** Messages a seat may send in the lobby as well as in the game. */
type AnytimeMsg = 'chat' | 'die' | 'undo' | 'join' | 'deck' | 'start' | 'settings' | 'shareDeck';
/** Answered by the transport (server.ts); one that reaches the game is an unknown message. */
type TransportMsg = 'leave' | 'playmat' | 'back' | 'create' | 'rooms' | 'share' | 'point' | 'mirror' | 'pov' | 'ding' | 'pingCard' | 'piles' | 'bot' | 'booth' | 'ready' | 'bookie' | 'whisper' | 'myLevel' | 'myEvil' | 'matchReceipt';
/** Rules rooms only; routed to the room's RulesHost. */
type RulesMsg = 'rulesCards' | 'rulesOverrides' | 'rules' | 'rulesOutside' | 'rulesActFor' | 'rulesWhy';
type InGameMsg = Exclude<AnyClientMsg['t'], AnytimeMsg | TransportMsg | RulesMsg>;

// Every message type has a handler in one of these two tables, or the file does not compile.

const ANYTIME: Record<AnytimeMsg, Handler> = {
  shareDeck,
  chat(g, seat, m) {
    const text = v.cleanText(m.text, 1, LIMITS.maxChat);
    if (text === null) throw new Refused('Chat text must be 1 to 500 characters.');
    log(g, `${name(g, seat)}: ${text}`);
    return false;
  },
  die(g, seat, m) {
    if (!v.intIn(m.sides, LIMITS.minDieSides, LIMITS.maxDieSides)) throw new Refused('A die needs 2 to 1000 sides.');
    const roll = 1 + randomInt(g, m.sides);
    log(
      g,
      m.sides === 2
        ? `${name(g, seat)} flips a coin: ${roll === 1 ? 'heads' : 'tails'}`
        : `${name(g, seat)} rolls a d${m.sides}: ${roll}`,
    );
    return false;
  },
  undo: undoHandlers.undo,
  join() {
    throw new Refused('Already seated.');
  },
  deck: lobbyHandlers.deck,
  start: lobbyHandlers.start,
  settings: lobbyHandlers.settings,
};

/** The manual protocol's server messages (protocol.ts ServerMsg). */
const MANUAL_MESSAGES: Record<ServerMsg['t'], true> = { state: true, log: true, error: true, seat: true, cue: true, playmat: true, seatBack: true, roomList: true, room: true, gameResult: true, pov: true, cursors: true, mirror: true, sharedDeck: true, botResult: true, tableReceipts: true, whisper: true, clocks: true, piles: true, bookie: true, scouts: true, booth: true };

/** Messages refused until the game has started. */
const IN_GAME: Record<InGameMsg, Handler> = {
  draw: libraryHandlers.draw,
  mulligan: libraryHandlers.mulligan,
  shuffle: libraryHandlers.shuffle,
  move: moveHandlers.move,
  look: libraryHandlers.look,
  closeLook: libraryHandlers.closeLook,
  mill: libraryHandlers.mill,
  reveal: libraryHandlers.reveal,
  hideRevealed: libraryHandlers.hideRevealed,
  tap: moveHandlers.tap,
  faceDown: moveHandlers.faceDown,
  attach: moveHandlers.attach,
  transform: moveHandlers.transform,
  life: moveHandlers.life,
  counter: moveHandlers.counter,
  token: moveHandlers.token,
  phase: turnHandlers.phase,
  monarch: turnHandlers.monarch,
  attack: turnHandlers.attack,
  passTurn: turnHandlers.passTurn,
};

export class Game {
  /** Everything the game holds (game/state.ts); the modules under game/ act on it. */
  private readonly g: GameState;

  constructor(opts: GameOptions) {
    const rules = opts.mode === 'rules';
    if (rules && !opts.rulesHost) throw new Error('A rules room needs a rules host.');
    this.g = {
      rng: opts.rng,
      chosen: initialSettings(rules ? { ...opts.settings, mode: 'rules' } : opts.settings),
      newSeatKey: opts.newSeatKey ?? (() => globalThis.crypto.randomUUID()),
      table: { started: false, turn: null, drewThisTurn: false, players: [] },
      seats: [],
      logLines: [],
      outbox: new Map(),
      undoSlot: null,
      issued: new Set(),
      publicOut: [],
      showedHidden: false,
      rules: null,
    };
    if (rules) this.g.rules = opts.rulesHost!(this.g);
  }

  /** How the room plays, fixed when it was created. */
  get mode(): RoomMode {
    return this.g.rules ? 'rules' : 'manual';
  }

  // ---- seats -------------------------------------------------------------------------------

  /** Seats a player by seat key, or else by name (game/seats.ts). */
  join(name: string, seatKey?: string, playerId?: string): JoinResult {
    return join(this.g, name, seatKey, playerId);
  }

  /** The seat stays reserved and its state kept; views show connected: false. */
  disconnect(seat: number): void {
    disconnect(this.g, seat);
  }

  /** Frees a seat in the lobby; the seats after it move down by one (game/seats.ts). */
  removeSeat(seat: number): boolean {
    return removeSeat(this.g, seat);
  }

  get started(): boolean {
    return this.g.table.started;
  }

  /** The seat's own hand, for a watcher its player allows: cards at a free table, objects in a rules game. */
  handOf(seat: number): { hand: PlayerView['hand']; objects: HandObjects; prints?: Record<string, Print> } {
    const rules = this.g.rules;
    return rules ? { hand: [], ...rules.hand(seat) } : { hand: this.viewFor(seat).hand, objects: [] };
  }

  /** The ids of every card all players can see. */
  shownIds(): Set<string> {
    if (this.g.rules) return this.g.rules.shownIds();
    const view = this.spectatorView();
    return new Set([...view.players.flatMap((p) => Object.values(p.zones).flat()), ...view.revealed.map((r) => r.card)].map((c) => c.iid));
  }

  /** A rules game with a result: it can only be reopened by the players correcting it. */
  get over(): boolean {
    return this.verdict !== null;
  }

  /** A rules game's verdict as text, null while it has none (RulesHost.verdict). */
  get verdict(): string | null {
    return this.g.rules?.verdict() ?? null;
  }

  /** Whether every seat has sent a deck. */
  get decksIn(): boolean {
    return this.g.seats.every((_, seat) => !!this.g.table.players[seat]?.deck);
  }

  /** A line for everyone's log that comes from the room rather than from a player's action. */
  note(line: string): void {
    log(this.g, line);
  }

  /** A card on the battlefield as everyone may name it; null when it is not there. */
  boardName(iid: string): string | null {
    if (!this.g.table.started) return null;
    if (this.g.rules) return this.g.rules.boardName(iid);
    for (const p of this.g.table.players) {
      const card = p.zones.battlefield.find((c) => c.iid === iid);
      if (card) return card.faceDown ? 'a face-down card' : card.ref.name;
    }
    return null;
  }

  /** The seats the game is waiting on right now: whose time is counting. */
  onClock(): number[] {
    if (!this.g.table.started) return [];
    if (this.g.rules) return this.g.rules.onClock();
    return this.g.table.turn ? [this.g.table.turn.activeSeat] : [];
  }

  /** The seat this key belongs to, or -1. */
  seatOfKey(seatKey: string): number {
    return this.g.seats.findIndex((s) => s.seatKey === seatKey);
  }

  /** Who is seated, in seat order: the public part of the seats (no keys). */
  /** The seats the host chose; undefined until then (`seatLimit`). */
  get maxPlayers(): number | undefined {
    return this.g.chosen.maxPlayers;
  }

  roster(): { name: string; connected: boolean }[] {
    return this.g.seats.map(({ name, connected }) => ({ name, connected }));
  }

  /** The turn number of a started game, for the room list; null before the start or when unknown. */
  turnNumber(): number | null {
    if (!this.g.table.started) return null;
    return this.g.rules ? this.g.rules.turnNumber() : (this.g.table.turn?.number ?? null);
  }

  seatStatus(): { seatKey: string; connected: boolean }[] {
    return this.g.seats.map(({ seatKey, connected }) => ({ seatKey, connected }));
  }

  /**
   * Log lines and errors queued for this seat since the last call (empty while disconnected): the
   * manual table's messages. A room sends takeAllMessages, which a rules room's messages are in too.
   */
  takeMessages(seat: number): ServerMsg[] {
    return takeMessages(this.g, seat).filter((m): m is ServerMsg => Object.hasOwn(MANUAL_MESSAGES, m.t));
  }

  /** Everything queued for this seat since the last call, rules messages included. */
  takeAllMessages(seat: number): AnyServerMsg[] {
    return takeMessages(this.g, seat);
  }

  // ---- messages ----------------------------------------------------------------------------

  /**
   * Never throws. A refused or malformed message queues an error for the seat and changes nothing.
   * tell: false for something the room tries in nobody's name, whose refusal is told to no one.
   */
  applyMessage(seat: number, msg: AnyClientMsg, tell = true): void {
    if (!this.g.seats[seat]) return;
    const raw: unknown = msg;
    if (!v.isObject(raw) || typeof raw.t !== 'string') return error(this.g, seat, 'Malformed message.');
    const before = structuredClone(this.g.table);
    this.g.showedHidden = false;
    try {
      const acted = this.dispatch(seat, raw);
      if (acted) this.g.undoSlot = FINAL.has(raw.t) || this.g.showedHidden ? null : { seat, table: before };
    } catch (e) {
      this.g.table = before;
      if (tell) error(this.g, seat, e instanceof Refused ? e.message : 'That action could not be applied.');
    }
  }

  /** Returns true when the table changed (an undoable action), false for chat/dice/undo. */
  private dispatch(seat: number, m: Record<string, unknown>): boolean {
    const t = m.t as string;
    if (this.g.rules) {
      const handled = this.dispatchRules(seat, t, m);
      if (handled !== null) return handled;
    }
    if (Object.hasOwn(ANYTIME, t)) return ANYTIME[t as AnytimeMsg](this.g, seat, m);
    if (!this.g.table.started) throw new Refused('The game has not started yet.');
    if (Object.hasOwn(IN_GAME, t)) {
      const acted = IN_GAME[t as InGameMsg](this.g, seat, m);
      endEmptySearches(this.g);
      return acted;
    }
    throw new Refused('Unknown message.');
  }

  /**
   * A rules room's messages, and the manual ones it handles its own way; null for a message the
   * manual tables above handle as they always do (chat, dice, settings).
   */
  private dispatchRules(seat: number, t: string, m: Record<string, unknown>): boolean | null {
    const rules = this.g.rules!;
    switch (t) {
      case 'rulesCards':
        rules.cards(seat, m);
        return false;
      case 'rulesOverrides':
        rules.overrides(seat, m);
        return false;
      case 'rules':
        rules.act(seat, m);
        return false;
      case 'rulesOutside':
        rules.outside(seat, m);
        return false;
      case 'rulesWhy':
        rules.why(seat, m);
        return false;
      case 'rulesActFor':
        rules.actFor(seat, m);
        return false;
      case 'undo':
        rules.undo(seat);
        return false;
      case 'deck':
        rules.checkDeck(seat, m);
        lobbyHandlers.deck(this.g, seat, m);
        rules.deckChanged(seat);
        return true;
      case 'start':
        rules.start();
        return true;
      default:
        if (Object.hasOwn(IN_GAME, t)) throw new Refused('This room is played with the rules engine: change the table by hand with a fix.');
        return null;
    }
  }

  // ---- rules rooms ---------------------------------------------------------------------------

  /**
   * The rules messages that describe the room now for a seat (null: a spectator); the room
   * sends each again only when it changed. Empty in a manual room.
   */
  standing(seat: number | null): RulesServerMsg[] {
    return this.g.rules?.standing(seat) ?? [];
  }

  /**
   * What spectators are sent since the last call: a rules room's public events and lines, a manual
   * room's log lines and cues (what every seat was sent alike; never an error, which is one seat's).
   */
  takeSpectatorMessages(): AnyServerMsg[] {
    if (this.g.rules) return this.g.rules.takeSpectatorMessages();
    return this.g.publicOut.splice(0);
  }

  /** Who the rules engine waits for, for the room's away and turn timers. */
  rulesWaiting(): RulesWaiting | null {
    return this.g.rules?.waiting() ?? null;
  }

  /** The next part of a loop the players agreed to repeat; false when none is being played. */
  goOnWithLoop(): boolean {
    return this.g.rules?.goOn() ?? false;
  }

  get playingLoop(): boolean {
    return this.g.rules?.playing() ?? false;
  }

  /** A rules timer fired for a seat at table version v. True when a default answer was applied. */
  rulesTimeout(seat: number, v: number, present: boolean): boolean {
    try {
      return this.g.rules?.timeout(seat, v, present) ?? false;
    } catch {
      return false;
    }
  }

  /** The seat's player leaves a started rules game for good: they concede. False otherwise. */
  leaveForGood(seat: number): boolean {
    if (!this.g.rules || !this.g.table.started || !this.g.seats[seat]) return false;
    try {
      return this.g.rules.leave(seat);
    } catch {
      return false;
    }
  }

  /** Whether the seat is out of a rules game that goes on without it. */
  isOut(seat: number): boolean {
    return this.g.rules?.isOut(seat) ?? false;
  }

  /** A rules room's game that has a verdict, counted; null otherwise. `computers`: the seats of computer players. */
  count(computers: readonly number[] = []): GameCount | null {
    return this.g.rules?.count(computers) ?? null;
  }

  /** The room is closing: a rules room drops its card data, library and game. */
  close(): void {
    this.g.rules?.close();
  }

  // ---- views -------------------------------------------------------------------------------

  /** What one seat may see (game/view.ts). An unknown seat gets the public view with no hand. */
  viewFor(seat: number): PlayerView {
    return viewFor(this.g, seat);
  }

  /**
   * What a spectator sees: the view of a seat nobody sits in (-1), built by the same viewFor as
   * every seat's, so it holds what all players may see and nothing more: no hand, nothing looked
   * at, no face-down card's name. (In a rules room the game itself is in the rulesView.)
   */
  spectatorView(): PlayerView {
    return viewFor(this.g, -1);
  }
}
