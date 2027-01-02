// Room registry: one Game per room id (four letters), the live connection of each seat, and the clocks that
// free an abandoned lobby seat and delete a room nobody has been connected to for a while. No
// sockets here: a Peer is anything that can be sent a ServerMsg.
import { cleanText, seatIn } from './validate.js';
import type { AnyClientMsg, AnyServerMsg, BotLevel, RoomMode, RoomSummary, ServerMsg } from '@proxytable/shared';
import { LIMITS, RULES_LIMITS, PLAYMAT_PRESETS, BOT_LINES_PER_GAME, PERSONAS, isPersona, parseBotLines, pickBack, pickLooks, type ExtraLines, type BotOptions, type Receipt, type ReceiptRow } from '@proxytable/shared';
import { realTimers, type TimerId, type Timers } from './clock.js';
import type { Game } from './game.js';
import { randomInt, randomUUID } from './ids.js';
import type { GameResult, ResultPlayer } from './game/rulesApi.js';
import { LobbyGrace } from './lobbyGrace.js';
import { RoomBacks } from './backs.js';
import { RoomBooth } from './booth.js';
import { RoomBookie } from './bookie.js';
import { BOT_NAME, BotSeat, botName } from './bot.js';
import { RoomPov, type Watchers } from './pov.js';
import { PlaymatBudget, RoomPlaymats, type PlaymatPeer } from './playmats.js';
import { RulesClock } from './rulesClock.js';
import { closeGap } from './seatShift.js';
import { isReceipt } from './receipt.js';

export interface Peer {
  /**
   * False: it could not be sent (the connection is closing or too far behind). `text`: the message
   * as JSON, when the room has made it already, so that a socket need not make it again.
   */
  send(msg: AnyServerMsg, text?: string): boolean | void;
  /** A newer connection took this one's seat: tell it, forget the seat, and close it. */
  evict(): void;
  /** The room it watches is closing (spectators only): close the connection. */
  close?(): void;
}

/**
 * Where a room is in its life. A correction by the players takes an 'over' game back to 'playing'.
 * 'discarded' is the end: the registry has dropped the room, and nothing brings it back.
 */
export type RoomPhase = 'lobby' | 'playing' | 'over' | 'discarded';

/** Between two parts of a repeated loop: other rooms and messages get their turn, and the table sees it count. */
const LOOP_GAP_MS = 30;

/**
 * Where a seat's player is: connected; away (the connection is gone, and they may come back); left
 * (they pressed Leave in a started game, and taking the seat again undoes it); or a computer player.
 */
export type Presence = 'here' | 'away' | 'left' | 'bot';

/** The highest player level a room passes on: an app may claim anything. */
const MAX_LEVEL = 1_000_000;

type CountedResult = GameResult & { seconds: number };

/**
 * Where the counted result of the game stands with its players, as one value. It is the only record
 * of it on the server: the rules host says what verdict the game has now and keeps nothing of what
 * was handed out, and Room.settle alone moves this on.
 *  - none: the game has no result (`verdict` null), or one that counts for nobody. A game whose
 *    ending the players took back is here again; `replaced` are the ids of the results handed out
 *    for it before, oldest first, for its next ending to name.
 *  - owed: it ended, and the players of the `unpaid` seats (never empty) have not been sent theirs.
 *  - settled: every seat's player has been sent theirs. It is kept for a player who comes back.
 * `verdict` is the game's verdict the result was counted for (Game.verdict), so that a verdict that
 * stands is counted once and not at every line of chat after it.
 *
 * Undo and "undo the verdict" are never refused for the result's sake, settled or not: the manual
 * way out must stay open. They move this back to none, and the next ending is a new result that
 * supersedes every one before it; each player's app takes back or puts right what it was paid.
 */
type Settlement =
  | { k: 'none'; verdict: string | null; replaced: string[] }
  | { k: 'owed'; verdict: string; result: CountedResult; unpaid: Set<number> }
  | { k: 'settled'; verdict: string; result: CountedResult };

/** The kinds of Settlement. */
export type ResultState = Settlement['k'];

/** How long a player waits between two rings of the bell. */
export const DING_COOLDOWN_MS = 5_000;

const PING_COOLDOWN_MS = 1000;

export class Room {
  /** When each seat last rang somebody's bell. */
  private readonly rungAt = new Map<number, number>();
  /** seat -> its live connection. A seat with no entry is disconnected. */
  private readonly peers = new Map<number, Peer>();
  /**
   * What each connection was sent last of each standing message (the state, and in a rules room
   * the rulesView, rulesReport and rulesSummary), so an unchanged one is not sent again.
   */
  private readonly sent = new WeakMap<Peer, Map<string, { msg: AnyServerMsg; json: string }>>();
  /** Connections watching without a seat. They are sent the spectator's view only and never count as a seat. */
  private readonly spectators = new Set<Peer>();
  /** When each seat lost its connection, for the away timer; moved on by any time nobody at all was connected. */
  private readonly awaySince = new Map<number, number>();
  /** Since when no person has been connected; null while somebody is. The timers do not count that time. */
  private nobodySince: number | null = null;
  private readonly rulesClock: RulesClock;
  /** Until the next part of a loop the players agreed to repeat is played. */
  private loopTimer: TimerId | undefined;
  idleTimer: TimerId | undefined;
  /** Seats of a started game whose player left it on purpose and has not come back. */
  private readonly left = new Set<number>();
  /** When the game was first seen started, for how long it took. */
  private startedAt: number | undefined;
  /** The registry has dropped the room (dispose). */
  private discarded = false;

  /** Frees disconnected seats while no game is running. */
  private readonly grace: LobbyGrace;

  readonly playmats: RoomPlaymats;
  readonly backs: RoomBacks;
  readonly pov: RoomPov;
  private readonly booth: RoomBooth;
  /** Betting before the game. */
  readonly bookie: RoomBookie;
  private readonly now: () => number;
  private readonly pingedAt = new Map<number, number>();
  /** The time each seat has taken: banked up to `since`, running for the seats in `on`. */
  private clock = { ms: [] as number[], on: [] as number[], since: 0, version: 0 };
  private readonly clockSent = new WeakMap<Peer, number>();
  private readonly pilesOf = new Map<number, { fanned: string[]; stacked: string[] }>();
  private pilesVersion = 0;
  private readonly pilesSent = new WeakMap<Peer, number>();
  /** When the room was created, for the room list. */
  readonly createdAt: number;
  /** The name its host gave it; null: it is called after whoever is host now. */
  label: string | null = null;
  /** Called after every change to the room (the registry sets it): the room list may differ now. */
  onChange: () => void = () => {};
  /** Called when a counted game ended, and with null when that ending was taken back (the registry sets it). */
  onEnded?: (msg: GameEndedMsg | null) => void;
  /** Called when the lobby countdown has freed a seat (the registry sets it). */
  onSeatFreed: () => void = () => {};
  /** Everyone who may follow a player (watchersNow). */
  private readonly watchers: Watchers = this.watchersNow();
  /** The finished game's result and who is still owed it. Seats never move once a game has started. */
  private settlement: Settlement = { k: 'none', verdict: null, replaced: [] };
  /** Who has pressed Ready, and each player's level, by the connection, since seats move. */
  private readonly readied = new Set<Peer>();
  private readonly levels = new WeakMap<Peer, number>();
  /** How evil each player says their deck is; only of those who share it, and of every computer player, as the host's app says. */
  private readonly evils = new WeakMap<Peer, number>();
  private botOptions: BotOptions = { personalities: true, chat: true, cosmetics: true };
  /** The group's own lines for the computer players, as the host's app sent them. */
  private extraLines: ExtraLines = {};
  /** The finished game's end-of-match lines, for everyone's screen. */
  private table: { gameId: string; rows: ReceiptRow[] } | null = null;
  /** The ending those rows are about, or were before it was taken back; null: there has been none. */
  private tableVerdict: string | null = null;
  /** The last verdict of a game with a computer player that was told (null once taken back), and the id it was told under. */
  private practice: { verdict: string | null; gameId: string; replaced: string[] } | null = null;

  constructor(
    readonly code: string,
    readonly game: Game,
    seatGraceMs: number,
    playmatBudget = new PlaymatBudget(),
    private readonly timers: Timers = realTimers,
    now: () => number = Date.now,
    private readonly rng: () => number = Math.random,
    /** Looks, voices and bells of computer players: apart from anything that decides play. */
    private readonly flavor: () => number = Math.random,
    /** The Bookie Zone: how long it stays open (0: there is none), and for how few people. */
    betting: { ms: number; fewest: number } = { ms: 0, fewest: 2 },
  ) {
    this.bookie = new RoomBookie(
      {
        seats: () => this.game.roster().map((_, seat) => (this.peers.get(seat) instanceof BotSeat ? null : this.peers.get(seat))),
        start: () => {
          this.deal(0);
          // Refused, and the host has been told why: everyone is asked again.
          this.readied.clear();
        },
        broadcast: () => this.broadcast(),
      },
      timers,
      now,
      betting.ms,
      betting.fewest,
    );
    this.playmats = new RoomPlaymats(playmatBudget, this.peers, this.spectators);
    this.backs = new RoomBacks(this.peers, this.spectators);
    this.pov = new RoomPov(this.watchers, game, (peer, msg) => this.sendIfChanged(peer, msg), (peer) => void this.sent.get(peer)?.delete('pov'));
    this.rulesClock = new RulesClock(timers, now, (seat, v, present) => {
      if (this.game.rulesTimeout(seat, v, present)) this.broadcast();
      else this.syncRulesClock();
    });
    this.booth = new RoomBooth({
      timers,
      now,
      dice: flavor,
      names: () => game.roster().map((s) => s.name),
      tell: (msg) => {
        for (const peer of [...this.peers.values(), ...this.spectators]) if (!(peer instanceof BotSeat)) peer.send(msg);
      },
    });
    this.now = now;
    this.createdAt = now();
    this.grace = new LobbyGrace(
      seatGraceMs,
      (seatKey) => {
        // Nobody chose this: the people left are asked again, and the game is not started for them.
        if (!this.free(game.seatOfKey(seatKey), false)) return;
        this.readied.clear();
        this.broadcast();
        this.onSeatFreed();
      },
      timers,
    );
  }

  /** Everyone who may follow a player: the spectators, and the people who are out of a game the others still play. */
  private get outPeers(): Peer[] {
    const out: Peer[] = [];
    for (const [seat, peer] of this.peers) if (!(peer instanceof BotSeat) && this.game.isOut(seat)) out.push(peer);
    return out;
  }

  private watchersNow(): Watchers {
    const room = this;
    return {
      get size() {
        return room.spectators.size + room.outPeers.length;
      },
      has: (peer) => room.spectators.has(peer) || room.outPeers.includes(peer),
      [Symbol.iterator]: () => [...room.spectators, ...room.outPeers][Symbol.iterator](),
    };
  }

  /** People connected to a seat. A computer player is not one: it never keeps a room open by itself. */
  get connected(): number {
    return this.peers.size - this.bots.length;
  }

  /** The computer players, in seat order. */
  private get bots(): { seat: number; bot: BotSeat }[] {
    const out: { seat: number; bot: BotSeat }[] = [];
    for (const [seat, bot] of this.peers) if (bot instanceof BotSeat) out.push({ seat, bot });
    return out.sort((a, b) => a.seat - b.seat);
  }

  // ---- the computer player (bot.ts) ------------------------------------------------------------

  /** A `bot` message from a seat. The words for the sender when it is refused, else null. Follow it with broadcast(). */
  commandBot(from: number, m: Record<string, unknown>): string | null {
    if (this.game.mode !== 'rules') return 'The computer player needs a room that plays with the rules engine.';
    if (from !== 0) return 'Only the host (the first seat) can change the computer player.';
    if (this.started) return 'The computer player can only be changed before the game starts.';
    const level = m.level;
    if (level !== undefined && level !== 'gentle' && level !== 'steady') return 'Unknown level.';
    if (m.op === 'add') return this.addBot(level ?? 'steady');
    if (m.op === 'options') {
      for (const key of ['personalities', 'chat', 'cosmetics'] as const) {
        const on = m[key];
        if (typeof on === 'boolean') this.botOptions[key] = on;
      }
      for (const b of this.bots) this.dress(b.seat, b.bot);
      return null;
    }
    if (m.op === 'lines') {
      if (typeof m.text !== 'string' || m.text.length > BOT_LINES_PER_GAME) return 'Malformed message.';
      this.extraLines = parseBotLines(m.text);
      return null;
    }
    const seat = seatIn(m.seat);
    const bot = seat === null ? undefined : this.peers.get(seat);
    if (seat === null || !(bot instanceof BotSeat)) return 'There is no computer player in that seat.';
    switch (m.op) {
      case 'set':
        if (m.persona !== undefined && m.persona !== 'random' && !isPersona(m.persona)) return 'Unknown personality.';
        if (m.persona !== undefined) bot.persona = m.persona === 'random' ? this.randomPersona() : m.persona;
        if (level) bot.level = level;
        if (typeof m.quiet === 'boolean') bot.quiet = m.quiet;
        if (typeof m.open === 'boolean') {
          bot.open = m.open;
          this.pov.share(seat, m.open);
        }
        return null;
      case 'remove':
        this.free(seat);
        return null;
      case 'give': {
        const give = m.msg as Record<string, unknown> | null | undefined;
        if (typeof give !== 'object' || give === null || (give.t !== 'rulesCards' && give.t !== 'deck')) return 'Malformed message.';
        // Checked and refused as if its seat had sent it; the refusal is told to whoever really did.
        this.game.takeAllMessages(seat);
        const wears = give.t === 'deck' && this.botOptions.cosmetics;
        this.game.applyMessage(seat, (wears ? this.dressed(give) : give) as AnyClientMsg);
        const kept = this.game.takeAllMessages(seat);
        const error = kept.find((x) => x.t === 'error');
        if (error?.t === 'error') return error.text;
        if (give.t === 'rulesCards') {
          bot.learn((give as Extract<AnyClientMsg, { t: 'rulesCards' }>).cards, give.reset === true);
          // New card data cleared its deck in the game: there is none to dress again.
          if (give.reset === true) {
            bot.given = null;
            bot.wears = false;
            this.setEvil(seat, null);
          }
        } else {
          bot.given = give;
          bot.wears = wears;
          this.setEvil(seat, m.evil);
          this.startIfAllReady(null);
        }
        return null;
      }
      default:
        return 'Malformed message.';
    }
  }

  /** The host's word on the commentary booth, before or during the game. The words for the sender when it is refused. Follow it with broadcast(). */
  commandBooth(from: number, m: Record<string, unknown>): string | null {
    if (this.game.mode !== 'rules') return 'The booth needs a room that plays with the rules engine.';
    if (from !== 0) return 'Only the host (the first seat) can change the booth.';
    return this.booth.choose(m) ? null : 'Malformed message.';
  }

  private addBot(level: BotLevel): string | null {
    const roster = this.game.roster();
    if (roster.length >= LIMITS.maxPlayers) return 'The room is full.';
    const joined = this.game.join(botName(roster.map((s) => s.name), this.rng));
    if ('error' in joined) return joined.error;
    const act = (msg: AnyClientMsg): void => {
      const seat = this.seatOf(bot);
      if (seat < 0) return;
      this.game.applyMessage(seat, msg);
      this.broadcast();
    };
    const bot: BotSeat = new BotSeat({
      level,
      timers: this.timers,
      rng: this.rng,
      chatter: this.flavor,
      act,
      point: (aim) => {
        const seat = this.seatOf(bot);
        if (seat >= 0) this.pov.point(seat, aim && { seat, ...aim });
      },
      giveUp: (v) => {
        const seat = this.seatOf(bot);
        // Its seat counts as connected, so nobody can answer for it: a table left waiting on it is told why.
        if (!this.game.rulesTimeout(seat, v, true) && this.phase !== 'over') {
          this.game.note(`${this.game.roster()[seat]?.name ?? BOT_NAME} is stuck: the game accepts nothing it tries and has no default answer for it. Move the game on with a fix.`);
        }
        this.broadcast();
      },
      company: () => this.connected > 0,
      // No wait between these: a pest's being a nuisance is the point, and Bot chat off stops it.
      ring: (to, why) => {
        const from = this.seatOf(bot);
        if (from >= 0 && to >= 0 && from !== to && !(this.peers.get(to) instanceof BotSeat)) this.tellDing(from, to, why);
      },
      extra: () => this.extraLines,
      isBot: (name) => this.game.roster().some((s, i) => s.name === name && this.peers.get(i) instanceof BotSeat),
    });
    bot.persona = this.randomPersona();
    this.attach(joined.seat, bot);
    this.dress(joined.seat, bot);
    // Its hand is open to watchers from the start; the host can close it (the 'set' above).
    this.pov.share(joined.seat, bot.open);
    this.giveBotMat(joined.seat);
    return null;
  }

  private randomPersona() {
    return PERSONAS[Math.min(PERSONAS.length - 1, Math.floor(this.flavor() * PERSONAS.length))]!.id;
  }

  /** Puts the room's choices on a computer player: its card back and what its deck wears go on or come off. */
  private dress(seat: number, bot: BotSeat): void {
    bot.options = this.botOptions;
    const { cosmetics } = this.botOptions;
    this.backs.receive(seat, bot, { id: cosmetics ? pickBack(this.flavor) : null });
    if (!bot.given || this.started || cosmetics === bot.wears) return;
    bot.wears = cosmetics;
    this.game.applyMessage(seat, (cosmetics ? this.dressed(bot.given) : bot.given) as AnyClientMsg);
  }

  /** The deck message with some of its cards wearing something. Only names are read; the game checks the rest. */
  private dressed(deck: Record<string, unknown>): Record<string, unknown> {
    const names = (list: unknown): string[] => (Array.isArray(list) ? list : []).flatMap((c: unknown) => (typeof c === 'object' && c !== null && typeof (c as { name?: unknown }).name === 'string' ? [(c as { name: string }).name] : []));
    const looks = pickLooks(names(deck.cards), names(deck.commanders), this.flavor);
    return Object.keys(looks).length ? { ...deck, looks } : deck;
  }

  // ---- ready to start --------------------------------------------------------------------------

  /** The seats that have said they are ready; a computer player always is. */
  private readySeats(): number[] {
    return [...this.peers].filter(([, peer]) => peer instanceof BotSeat || this.readied.has(peer)).map(([seat]) => seat).sort((a, b) => a - b);
  }

  /**
   * A seat is ready, or not after all. The game starts once every seat is; until then nothing but
   * this list changes. Follow it with broadcast().
   */
  voteReady(from: number, on: boolean): void {
    const peer = this.peers.get(from);
    if (!peer || this.started) return;
    if (on) this.readied.add(peer);
    else {
      if (this.bookie.isOpen) this.game.note(`${this.seatName(from)} went back to the room, so the Bookie Zone closed.`);
      this.unready(from);
    }
    if (on) this.startIfAllReady(from);
  }

  /**
   * The Start button: a vote like Ready, but whoever presses it is told when nothing starts. The
   * words for them, or null. Follow it with broadcast().
   */
  pressStart(from: number): string | null {
    if (this.started) return 'The game has already started.';
    this.voteReady(from, true);
    if (this.started || this.bookie.isOpen) return null;
    const ready = new Set(this.readySeats());
    const awaited = this.game.roster().filter((_, seat) => !ready.has(seat)).map((s) => s.name);
    // Everyone is ready and it still did not start: the game has said why itself (a deck is missing).
    return awaited.length > 0 ? `You are ready. The game starts once everyone is; still waiting for: ${awaited.join(', ')}` : null;
  }

  /** from: the seat whose vote it is, who is told why when the game refuses to start; null when the room tries by itself, and nobody is. */
  private startIfAllReady(from: number | null): void {
    if (this.started || this.readied.size === 0 || this.bookie.isOpen) return;
    const ready = new Set(this.readySeats());
    if (!this.game.roster().every((_, seat) => ready.has(seat))) return;
    if (this.game.decksIn && this.bookie.enter()) return;
    this.deal(from);
  }

  private deal(from: number | null): void {
    this.game.applyMessage(from ?? 0, { t: 'start' }, from !== null);
    // Refused (a deck is missing): the votes stand, and the game has said why.
    if (this.started) this.readied.clear();
  }

  /** A new deck or new settings are something else to agree to. */
  unready(from: number | null): void {
    // Someone has other ideas while the bets are being placed: back to the waiting room, all of them.
    if (this.bookie.isOpen) {
      this.bookie.close();
      this.readied.clear();
      return;
    }
    if (from === null) this.readied.clear();
    else {
      const peer = this.peers.get(from);
      if (peer) this.readied.delete(peer);
    }
  }

  /** A `bookie` message from a seat. The words for the sender when it is refused, else null. Follow it with broadcast(). */
  tellBookie(from: number, peer: Peer, m: Record<string, unknown>): string | null {
    const came = this.bookie.take(from, peer, m, this.started);
    if (came && 'refused' in came) return came.refused;
    if (came) this.game.note(`${this.seatName(from)} refused to gamble.`);
    return null;
  }

  setLevel(from: number, level: unknown): void {
    const peer = this.peers.get(from);
    if (peer && typeof level === 'number' && Number.isFinite(level) && level >= 0) this.levels.set(peer, Math.min(MAX_LEVEL, Math.floor(level)));
  }

  /** Null, or anything that is no score, takes it back. True when what the room is told has changed. */
  setEvil(from: number, score: unknown): boolean {
    const peer = this.peers.get(from);
    if (!peer) return false;
    const before = this.evils.get(peer);
    const now = typeof score === 'number' && score >= 0 && score <= 100 ? Math.round(score * 100) / 100 : undefined;
    if (now === undefined) this.evils.delete(peer);
    else this.evils.set(peer, now);
    return now !== before;
  }

  private sharedEvils(): [number, number][] {
    return [...this.peers].flatMap(([seat, peer]): [number, number][] => (this.evils.has(peer) ? [[seat, this.evils.get(peer)!]] : [])).sort((a, b) => a[0] - b[0]);
  }

  /** One of the built-in mats, a different one for each seat. */
  private giveBotMat(seat: number): void {
    const id = PLAYMAT_PRESETS[seat % PLAYMAT_PRESETS.length]!;
    this.playmats.give(seat, { kind: 'preset', id, fit: 'cover' });
  }

  /** Since when nobody has been connected, for telling which empty game has been empty longest; 0 while somebody is. */
  get emptySince(): number {
    return this.nobodySince ?? 0;
  }

  /** The game has been started. */
  get started(): boolean {
    return this.game.started;
  }

  get phase(): RoomPhase {
    if (this.discarded) return 'discarded';
    return !this.started ? 'lobby' : this.game.over ? 'over' : 'playing';
  }

  presence(seat: number): Presence {
    const peer = this.peers.get(seat);
    if (peer) return peer instanceof BotSeat ? 'bot' : 'here';
    return this.left.has(seat) ? 'left' : 'away';
  }

  /**
   * Nothing to come back for, once nobody is connected: a lobby with no seat taken, a game every
   * player left on purpose, or a game that is over and owes nobody who is not here their result.
   * That includes a player who left on purpose (conceded) before the end: their seat's result is
   * held like an away player's, and sent when they take the seat again (sendResult).
   */
  get finished(): boolean {
    const presences = Array.from({ length: this.seats }, (_, seat) => this.presence(seat));
    switch (this.phase) {
      case 'lobby':
        return this.seats === 0;
      case 'playing':
        return !presences.includes('away');
      case 'over':
        return !presences.some((presence, seat) => (presence === 'away' || presence === 'left') && this.owes(seat));
      case 'discarded':
        return true;
    }
  }

  /**
   * May the room be discarded now? The one answer, from its phase, each seat's presence and the
   * seats still owed a result: nobody is connected, and there is nothing to come back for.
   */
  get discardable(): boolean {
    return this.connected === 0 && this.finished;
  }

  /** Whether the game's result is none, owed to somebody, or settled with every seat. */
  get result(): ResultState {
    return this.settlement.k;
  }

  /** The seat's player has not been sent the result of the game that ended. */
  private owes(seat: number): boolean {
    return this.settlement.k === 'owed' && this.settlement.unpaid.has(seat);
  }

  /** The seat's player leaves a started game on purpose; taking the seat again undoes it. */
  markLeft(seat: number): void {
    this.left.add(seat);
  }

  /** Seats taken, connected or not. */
  get seats(): number {
    return this.game.seatStatus().length;
  }

  get watching(): number {
    return this.spectators.size;
  }

  /** What the room is called: the name it was given, else after its host (the first seat). */
  get name(): string {
    if (this.label !== null) return this.label;
    const host = this.game.roster()[0]?.name;
    return host === undefined ? 'Empty room' : `${host}'s room`;
  }

  /**
   * The room as the room list shows it. Built from names, flags and counts only: nothing of a deck,
   * a hand or a card can be in it, whoever asks.
   */
  summary(): RoomSummary {
    const seats = this.game.roster();
    const turn = this.game.turnNumber();
    return {
      id: this.code,
      name: this.name,
      mode: this.game.mode,
      host: seats[0]?.name ?? '',
      seats,
      spectators: this.spectators.size,
      started: this.game.started,
      ...(turn === null ? {} : { turn }),
      createdAt: this.createdAt,
    };
  }

  get botSeats(): number[] {
    return this.bots.map((b) => b.seat);
  }

  /** A `playmat` message that names a seat: the host's, for a computer player before the start. */
  layBotMat(host: PlaymatPeer, from: number, m: Record<string, unknown>): { error: string; abuse: boolean } | null {
    const seat = seatIn(m.seat);
    if (seat === null || from !== 0 || this.started || this.presence(seat) !== 'bot') return { error: 'There is no computer player there to lay a playmat for.', abuse: false };
    return this.playmats.place(seat, host, m.mat);
  }

  /**
   * The standing `room` message: what everyone in the room is told about it. The same object for as
   * long as it says the same, so that a broadcast that changes nothing in it costs one comparison
   * and not one per connection.
   */
  private info(): { msg: AnyServerMsg; json: string } {
    const bots = this.game.mode === 'rules' ? { bots: this.bots.map(({ seat, bot }) => ({ seat, level: bot.level, quiet: bot.quiet, open: bot.open, persona: bot.persona })), botOptions: { ...this.botOptions }, booth: { ...this.booth.options } } : {};
    const msg: AnyServerMsg = { t: 'room', id: this.code, name: this.name, mode: this.game.mode, spectators: this.spectators.size, ...(this.watchers.size === this.spectators.size ? {} : { watching: this.watchers.size }), ready: this.readySeats(), evil: this.sharedEvils(), ...bots, ...this.bookie.info };
    const json = JSON.stringify(msg);
    if (this.lastInfo?.json !== json) this.lastInfo = { msg, json };
    return this.lastInfo;
  }
  private lastInfo: { msg: AnyServerMsg; json: string } | null = null;

  /** The seat this connection holds, or -1. Ask each time: seats move when one is freed. */
  seatOf(peer: Peer): number {
    for (const [seat, holder] of this.peers) if (holder === peer) return seat;
    return -1;
  }

  /** The player on this connection leaves. True when the seat was freed (no game running). */
  vacate(peer: Peer): boolean {
    return this.free(this.seatOf(peer));
  }

  /** onPurpose: the seat was given up by a person (Leave, or the host sending a computer player away), not lost to the countdown. */
  private free(seat: number, onPurpose = true): boolean {
    if (!this.game.removeSeat(seat)) return false;
    const gone = this.peers.get(seat);
    if (gone instanceof BotSeat) gone.close();
    if (gone) this.readied.delete(gone);
    closeGap(this.peers, seat);
    closeGap(this.awaySince, seat);
    closeGap(this.rungAt, seat);
    this.playmats.removeSeat(seat);
    this.backs.removeSeat(seat);
    this.bookie.removeSeat(seat);
    this.pov.removeSeat(seat);
    // A computer player is its host's guest: it is never left to be the host itself.
    if (this.presence(0) === 'bot') this.free(0, onPurpose);
    // Whoever held the game up may be the one who went.
    if (onPurpose) this.startIfAllReady(null);
    return true;
  }

  /** Stops the seat countdowns for good, for a room that is going away. */
  dispose(): void {
    this.discarded = true;
    this.grace.dispose();
    this.bookie.close();
    for (const { bot } of this.bots) bot.close();
    this.playmats.clear();
    this.rulesClock.clear();
    this.timers.clearTimeout(this.loopTimer);
    this.booth.dispose();
    this.game.close();
    for (const s of [...this.spectators]) s.close?.();
    this.spectators.clear();
  }

  /** Adds a spectator; false when the room has as many as it may. Follow it with broadcast(). */
  addSpectator(peer: Peer): boolean {
    if (this.spectators.size >= RULES_LIMITS.maxSpectators) return false;
    this.spectators.add(peer);
    return true;
  }

  removeSpectator(peer: Peer): void {
    this.spectators.delete(peer);
  }

  isSpectator(peer: Peer): boolean {
    return this.spectators.has(peer);
  }

  /** Puts a connection on a seat and returns the one it replaces, if any. */
  attach(seat: number, peer: Peer): Peer | undefined {
    const previous = this.peers.get(seat);
    this.peers.set(seat, peer);
    if (previous && previous !== peer) this.readied.delete(previous);
    if (previous !== peer) this.pov.reset(seat);
    this.awaySince.delete(seat);
    this.left.delete(seat);
    if (!(peer instanceof BotSeat) && this.nobodySince !== null) {
      // Everyone still away was away the whole time the room stood empty, and none of it counts.
      const empty = this.now() - this.nobodySince;
      for (const [other, since] of this.awaySince) this.awaySince.set(other, since + empty);
      this.nobodySince = null;
    }
    // It waits while nobody is here.
    if (!(peer instanceof BotSeat) && this.connected === 1) for (const { bot } of this.bots) bot.wake();
    return previous;
  }

  /** Removes the connection if it still holds the seat; false when it was already replaced. */
  detach(seat: number, peer: Peer): boolean {
    if (this.peers.get(seat) !== peer) return false;
    this.peers.delete(seat);
    this.readied.delete(peer);
    this.awaySince.set(seat, this.now());
    if (this.connected === 0) this.nobodySince ??= this.now();
    this.pov.reset(seat);
    return true;
  }

  /**
   * Gives every connected seat what the game queued for it (log lines, errors), then its own view.
   * A seat is only ever sent viewFor(its own seat). `skip` leaves one connection out (a joiner
   * that has just been sent its own seat and state). Every change to a room ends here, so this is
   * also where the seat countdowns are brought up to date.
   */
  broadcast(skip?: Peer): void {
    // Votes do not outlast a zone that closed without a game: each is asked for again.
    const zone = this.bookie.isOpen;
    this.bookie.sync();
    if (zone && !this.bookie.isOpen) this.readied.clear();
    this.grace.sync(this.game.seatStatus(), this.game.started);
    if (this.game.started) this.startedAt ??= this.now();
    this.syncPlayerClocks();
    this.prunePiles();
    const info = this.info();
    for (const [seat, peer] of this.peers) {
      if (peer === skip) continue;
      for (const msg of this.game.takeAllMessages(seat)) peer.send(msg);
      this.sendState(seat, peer, info);
    }
    const watched = this.game.takeSpectatorMessages();
    if (this.connected > 0) this.booth.watch(watched, () => this.game.standing(null));
    for (const peer of this.spectators) {
      if (peer === skip) continue;
      for (const msg of watched) peer.send(msg);
      this.sendState(null, peer, info);
    }
    this.pov.sync();
    this.syncRulesClock();
    this.onChange();
    this.settle();
  }

  /**
   * Brings the result state in line with the game's verdict; every change to the game ends here
   * (broadcast), and nothing else starts or takes back a result. A verdict the players took back
   * or changed (undo, a fix) ends the result that was counted for it, paid or not; a verdict the
   * state has no result for is a new one, owed to every seat, which names all it replaces.
   */
  private settle(): void {
    const was = this.settlement;
    const verdict = this.game.verdict;
    // The ending was taken back: its end-of-match rows go, and a practice game may end that way again.
    if (this.table && verdict !== this.tableVerdict) {
      this.table = null;
      this.onEnded?.(null);
      for (const to of [...this.peers.values(), ...this.spectators]) to.send({ t: 'tableReceipts', gameId: '', rows: [] });
    }
    if (this.practice && verdict !== this.practice.verdict) this.practice.verdict = null;
    if (was.verdict === verdict) return;
    // Every earlier ending, not only the last: a player who was away for two corrections was paid for an older one.
    const replaced = was.k === 'none' ? was.replaced : [...(was.result.replaces ?? []), was.result.gameId];
    // A game counts, for everyone in it, when at least two people played it; alone against computer players it is practice.
    const bots = new Set(this.bots.map((b) => b.seat));
    const count = verdict !== null ? this.game.count([...bots]) : null;
    const people = count?.seats.map((s) => s.seat).filter((seat) => !bots.has(seat)) ?? [];
    if (verdict === null || !count || people.length < 2) {
      if (verdict !== null && this.bots.length > 0 && this.practice?.verdict !== verdict) this.tellPractice(verdict);
      this.settlement = { k: 'none', verdict, replaced };
      return;
    }
    const seconds = Math.round((this.now() - (this.startedAt ?? this.now())) / 1000);
    const supersedes = replaced.at(-1);
    const result: CountedResult = { ...count, gameId: randomUUID(), ...(supersedes === undefined ? {} : { supersedes, replaces: replaced }), seconds };
    this.settlement = { k: 'owed', verdict, result, unpaid: new Set(people) };
    for (const [seat, peer] of this.peers) if (!bots.has(seat)) this.sendResult(seat, peer);
    this.openTable(result.gameId, count, seconds);
  }

  /** A new end-of-match screen: every player by name and level. A computer player has no level and never a receipt. */
  private openTable(gameId: string, count: NonNullable<ReturnType<Game['count']>>, seconds: number): void {
    const rows = count.seats.map((own): ReceiptRow => {
      const peer = this.peers.get(own.seat);
      const who = peer instanceof BotSeat ? { bot: true as const } : { level: (peer && this.levels.get(peer)) ?? 0 };
      return { seat: own.seat, name: count.table[own.seat]?.name ?? '', ...who, won: own.won, stats: own.stats, advanced: own.advanced, seconds, ...(count.table[own.seat]?.byHand ? { byHand: true } : {}) };
    });
    this.table = { gameId, rows };
    this.tableVerdict = this.game.verdict;
    this.onEnded?.({ t: 'gameEnded', room: this.code, life: count.table.map((p) => p.life), turns: count.seats[0]?.stats.turns ?? 0, rows });
    this.tellTable();
  }

  /** peer: only them, who has just come (back). One who was away when the ending was taken back may still show its rows. */
  tellTable(peer?: Peer): void {
    if (!this.table) {
      if (peer && this.tableVerdict !== null) peer.send({ t: 'tableReceipts', gameId: '', rows: [] });
      return;
    }
    for (const to of peer ? [peer] : [...this.peers.values(), ...this.spectators]) to.send({ t: 'tableReceipts', ...this.table });
  }

  /** A player's own receipt, for the others to see. Only its shape is checked: these are friends. */
  takeReceipt(from: number, m: Record<string, unknown>): void {
    const row = this.table?.rows.find((r) => r.seat === from);
    const receipt = m.receipt as Receipt | undefined;
    if (!this.table || !row || m.gameId !== this.table.gameId || typeof receipt !== 'object' || receipt === null) return;
    if (!isReceipt(receipt) || JSON.stringify(receipt).length > 60_000) return;
    row.receipt = receipt;
    if (typeof m.level === 'number' && Number.isFinite(m.level)) row.level = Math.max(0, Math.min(MAX_LEVEL, Math.floor(m.level)));
    this.tellTable();
  }

  /**
   * Tells each person how a game with a computer player in it came out, for their deck's record. It
   * is owed to nobody: one who is away for it goes without.
   */
  private tellPractice(verdict: string): void {
    const bots = new Set(this.bots.map((b) => b.seat));
    const count = this.game.count([...bots]);
    if (!count) return;
    const supersedes = this.practice?.gameId;
    const replaces = this.practice ? [...this.practice.replaced, this.practice.gameId] : [];
    const gameId = randomUUID();
    this.practice = { verdict, gameId, replaced: replaces };
    const seconds = Math.round((this.now() - (this.startedAt ?? this.now())) / 1000);
    this.openTable(gameId, count, seconds);
    for (const [seat, peer] of this.peers) {
      const own = count.seats.find((s) => s.seat === seat);
      if (!own || bots.has(seat)) continue;
      const table: ResultPlayer[] = count.table.map((p, i) => ({ ...p, you: i === seat }));
      const { stats, advanced, mvp, won, draw, players, place, unearned, deck } = own;
      peer.send({ t: 'botResult', result: { t: 'gameResult', gameId, ...(supersedes === undefined ? {} : { supersedes, replaces }), table, seconds, stats, advanced, mvp, won, draw, players, place, ...(unearned ? { unearned } : {}), deck } });
    }
  }

  seatName(seat: number): string {
    return this.game.roster()[seat]?.name ?? '';
  }

  /** A deck list for a computer player would be queued and thrown away: the words for the sender instead, else null. */
  shareRefusal(m: Record<string, unknown>): string | null {
    return this.bots.some((b) => b.seat === m.to) ? 'A computer player cannot be sent a deck list.' : null;
  }

  /** To one seated person, and back to the sender; it never reaches the log or anyone else. */
  whisper(from: number | null, fromName: string, sender: Peer, m: Record<string, unknown>): string | null {
    const to = seatIn(m.to);
    const text = cleanText(m.text, 1, LIMITS.maxChat);
    if (text === null) return 'Chat text must be 1 to 500 characters.';
    const peer = to !== null && to !== from && this.presence(to) === 'here' ? this.peers.get(to) : undefined;
    if (to === null || !peer || (typeof m.name === 'string' && m.name !== this.seatName(to))) return 'That player is not here to whisper to.';
    const msg: AnyServerMsg = { t: 'whisper', from: fromName, to: this.seatName(to), text };
    peer.send(msg);
    sender.send({ ...msg, mine: true });
    return null;
  }

  /** One player rings another's bell: everyone connected hears of it, at most once per wait per player. */
  ding(from: number, seat: unknown): void {
    const to = seatIn(seat);
    if (to === null || from === to || to >= this.game.seatStatus().length) return;
    const now = this.now();
    if (now - (this.rungAt.get(from) ?? -Infinity) < DING_COOLDOWN_MS) return;
    this.rungAt.set(from, now);
    this.tellDing(from, to);
  }

  private tellDing(from: number, to: number, why?: 'slow' | 'insult'): void {
    const msg: AnyServerMsg = { t: 'cue', cue: 'ding', from, to, ...(why ? { why } : {}) };
    for (const peer of [...this.peers.values(), ...this.spectators]) peer.send(msg);
  }

  /** A player points at a card on the battlefield: everyone sees which, at most once a second each. */
  pingCard(from: number, iid: unknown): void {
    if (typeof iid !== 'string') return;
    const name = this.game.boardName(iid);
    const now = this.now();
    if (name === null || now - (this.pingedAt.get(from) ?? -Infinity) < PING_COOLDOWN_MS) return;
    this.pingedAt.set(from, now);
    this.game.note(`${this.seatName(from)} pings ${name}`);
    const msg: AnyServerMsg = { t: 'cue', cue: 'ping', from, iid };
    for (const peer of [...this.peers.values(), ...this.spectators]) peer.send(msg);
    this.broadcast();
  }

  /** How a player arranged the piles of their battlefield. Ids only: what a card is stays in the views. */
  piles(seat: number, fanned: unknown, stacked: unknown): void {
    const ids = (v: unknown): v is string[] => Array.isArray(v) && v.length <= 500 && v.every((id) => typeof id === 'string' && id.length <= 64);
    if (!ids(fanned) || !ids(stacked)) return;
    this.pilesOf.set(seat, { fanned: [...fanned], stacked: [...stacked] });
    this.pilesVersion += 1;
    this.broadcast();
  }

  /** Cards that have left the battlefield leave the arrangements, or whoever comes later is sent them. */
  private prunePiles(): void {
    const here = (id: string) => this.game.boardName(id) !== null;
    for (const [seat, { fanned, stacked }] of this.pilesOf) {
      const kept = { fanned: fanned.filter(here), stacked: stacked.filter(here) };
      if (kept.fanned.length === fanned.length && kept.stacked.length === stacked.length) continue;
      this.pilesOf.set(seat, kept);
      this.pilesVersion += 1;
    }
  }

  private sendPiles(peer: Peer): void {
    if (this.pilesVersion === 0 || this.pilesSent.get(peer) === this.pilesVersion) return;
    this.pilesSent.set(peer, this.pilesVersion);
    peer.send({ t: 'piles', seats: [...this.pilesOf].map(([seat, p]) => ({ seat, ...p })) });
  }

  /** Each seat's time as it stands, what is still running included. */
  private clockTimes(): number[] {
    const run = this.now() - this.clock.since;
    return this.game.seatStatus().map((_, seat) => (this.clock.ms[seat] ?? 0) + (this.clock.on.includes(seat) ? run : 0));
  }

  /** Banks what has run when the seats being waited on change. Nobody's time runs while nobody is connected. */
  private syncPlayerClocks(): void {
    const on = this.connected > 0 ? this.game.onClock() : [];
    if (on.join() === this.clock.on.join()) return;
    this.clock = { ms: this.clockTimes(), on, since: this.now(), version: this.clock.version + 1 };
  }

  private sendClocks(peer: Peer): void {
    if (this.clock.version === 0 || this.clockSent.get(peer) === this.clock.version) return;
    this.clockSent.set(peer, this.clock.version);
    peer.send({ t: 'clocks', ms: this.clockTimes(), running: [...this.clock.on] });
  }

  /** Tells the seat's connection what that seat, and no other, did in the finished game. */
  sendResult(seat: number, peer: Peer): void {
    const settlement = this.settlement;
    if (settlement.k === 'none') return;
    const { result } = settlement;
    const own = result.seats.find((s) => s.seat === seat);
    if (!own) return;
    const { gameId, seconds, supersedes, replaces } = result;
    const table: ResultPlayer[] = result.table.map((p, i) => ({ ...p, you: i === seat }));
    const { stats, advanced, mvp, won, draw, players, place, unearned, deck } = own;
    const sent = peer.send({ t: 'gameResult', gameId, ...(supersedes === undefined ? {} : { supersedes }), ...(replaces === undefined ? {} : { replaces }), table, seconds, stats, advanced, mvp, won, draw, players, place, ...(unearned ? { unearned } : {}), deck });
    // Still owed when it did not go out: the room is kept for them, and they are told on coming back.
    if (sent === false || settlement.k !== 'owed') return;
    settlement.unpaid.delete(seat);
    if (settlement.unpaid.size === 0) this.settlement = { k: 'settled', verdict: settlement.verdict, result };
  }

  /**
   * Sends the seat's view (null: a spectator's) unless this connection already has exactly that
   * view, and in a rules room each of its standing rules messages likewise. So a refused or no-op
   * message costs nobody a full update: the sender gets its error, everyone else nothing.
   */
  sendState(seat: number | null, peer: Peer, info = this.info()): void {
    // Before they are sent: the one who just arrived may be who starts them running again.
    this.syncPlayerClocks();
    this.sendIfChanged(peer, info.msg, info.json);
    const scouting = this.bookie.scouting();
    if (scouting) this.sendIfChanged(peer, scouting);
    this.sendClocks(peer);
    this.sendIfChanged(peer, { t: 'state', view: seat === null ? this.game.spectatorView() : this.game.viewFor(seat) });
    for (const msg of this.game.standing(seat)) this.sendIfChanged(peer, msg);
    // After the view above: it arranges its cards.
    this.sendPiles(peer);
    // After the state: bets come back when the zone closes, but not when it closed for the game to start.
    this.bookie.tell(peer);
  }

  private sendIfChanged(peer: Peer, msg: AnyServerMsg, text?: string): void {
    let sent = this.sent.get(peer);
    if (!sent) {
      sent = new Map();
      this.sent.set(peer, sent);
    }
    const last = sent.get(msg.t);
    // The rules host hands out the same view object until the table changes: no need to spell it out.
    if (last?.msg === msg) return;
    const json = text ?? JSON.stringify(msg);
    sent.set(msg.t, { msg, json });
    if (last?.json === json) return;
    peer.send(msg, json);
  }

  /** Rules rooms: brings the away and turn timers up to date, and keeps an agreed loop going a part at a time. */
  private syncRulesClock(): void {
    if (this.game.playingLoop && this.loopTimer === undefined) {
      this.loopTimer = this.timers.setTimeout(() => {
        this.loopTimer = undefined;
        if (!this.discarded && this.game.goOnWithLoop()) this.broadcast();
      }, LOOP_GAP_MS);
    }
    this.rulesClock.sync(
      this.game.rulesWaiting(),
      this.connected > 0,
      (seat) => this.presence(seat) === 'here' || this.presence(seat) === 'bot',
      (seat) => this.awaySince.get(seat),
    );
  }
}

export interface RegistryOptions {
  /** How long a room with a started game and nobody connected lives before it is deleted. */
  ttlMs: number;
  /** The same for a room that never started (a lobby): much shorter, since nothing is lost. */
  unstartedTtlMs: number;
  /**
   * The same for a started game with one seat: a solo game, or one opened only to hold a room.
   * Default ttlMs.
   */
  soloTtlMs?: number;
  /** Clock for telling which empty game has been empty longest. Default Date.now. */
  now?: () => number;
  maxRooms: number;
  /** How long a disconnected seat is held in a room with no game running. */
  seatGraceMs: number;
  /** How long the Bookie Zone stays open before a game. Default 0: there is none. */
  bookieZoneMs?: number;
  makeGame: (mode?: RoomMode) => Game;
  /** Shared by every room; default: one of the default size per room. */
  playmatBudget?: PlaymatBudget;
  /** Default: the real timers. */
  timers?: Timers;
  /** Chance for the computer player's choices. Default Math.random. */
  rng?: () => number;
  /** Chance for looks, voices and bells of computer players, which decide nothing in play. Default Math.random. */
  flavor?: () => number;
  /** Called whenever the room list may have changed: a room came, went or changed. */
  onChange?: () => void;
  /** Called when a counted game ended. */
  onEnded?: (msg: GameEndedMsg) => void;
}

const ID_LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

const MAX_TIMER_MS = 2 ** 31 - 1;

export type GameEndedMsg = Extract<ServerMsg, { t: 'gameEnded' }>;

/** How long the ending of a game is kept for those who left with a bet on it (as long as such a bet stands), and how many. */
const ENDINGS_MS = 24 * 60 * 60_000;
const ENDINGS_KEPT = 100;

export class RoomRegistry {
  private readonly rooms = new Map<string, Room>();
  /** By room, oldest first: how its game ended. It outlives the room. */
  private readonly endings = new Map<string, { at: number; msg: GameEndedMsg }>();
  private disposed = false;
  private readonly timers: Timers;

  constructor(private readonly opts: RegistryOptions) {
    this.timers = opts.timers ?? realTimers;
  }

  get size(): number {
    return this.rooms.size;
  }

  get(code: string): Room | undefined {
    return this.rooms.get(code);
  }

  /** Rooms with no connected seat. */
  get emptyCount(): number {
    let n = 0;
    for (const room of this.rooms.values()) if (room.connected === 0) n += 1;
    return n;
  }

  /**
   * A fresh room under this code. At the room limit it first evicts one room that nobody is
   * connected to (see evictOne); null when every room has someone connected.
   */
  create(code: string, mode: RoomMode = 'manual', label: string | null = null): Room | null {
    if (this.rooms.size >= this.opts.maxRooms && !this.evictOne()) return null;
    const room = new Room(code, this.opts.makeGame(mode), this.opts.seatGraceMs, this.opts.playmatBudget, this.timers, this.opts.now ?? Date.now, this.opts.rng, this.opts.flavor, { ms: this.opts.bookieZoneMs ?? 0, fewest: 2 });
    room.label = label;
    room.onChange = () => this.opts.onChange?.();
    room.onEnded = (msg) => this.keepEnding(code, msg);
    room.onSeatFreed = () => {
      if (room.discardable) this.discard(room);
    };
    this.rooms.set(code, room);
    return room;
  }

  /** An id no open room has: four letters, as the room codes players once typed were. */
  newId(): string {
    for (;;) {
      const id = Array.from({ length: 4 }, () => ID_LETTERS[randomInt(ID_LETTERS.length)]).join('');
      if (!this.rooms.has(id) && !this.endings.has(id)) return id;
    }
  }

  /** How the last game of this room ended; the room may be gone. */
  ending(code: string): GameEndedMsg | null {
    const kept = this.endings.get(code);
    return kept && this.now() - kept.at < ENDINGS_MS ? kept.msg : null;
  }

  private now(): number {
    return (this.opts.now ?? Date.now)();
  }

  /** msg null: the ending was taken back. */
  private keepEnding(code: string, msg: GameEndedMsg | null): void {
    this.endings.delete(code);
    if (!msg) return;
    for (const [id, { at }] of this.endings) if (this.now() - at >= ENDINGS_MS || this.endings.size >= ENDINGS_KEPT) this.endings.delete(id);
    this.endings.set(code, { at: this.now(), msg });
    this.opts.onEnded?.(msg);
  }

  /**
   * The room list, oldest room first. Only a room with a seated player connected is in it (a watcher
   * does not count), and never one whose game is over.
   */
  list(): RoomSummary[] {
    const out: RoomSummary[] = [];
    for (const room of this.rooms.values()) if (room.connected > 0 && room.phase !== 'over') out.push(room.summary());
    return out;
  }

  /** Drops a room now (a join to a brand-new room failed). */
  discard(room: Room): void {
    this.cancelIdle(room);
    room.dispose();
    if (this.rooms.get(room.code) === room) this.rooms.delete(room.code);
    if (!this.disposed) this.opts.onChange?.();
  }

  /** A connection arrived: the room is in use again. */
  activate(room: Room): void {
    this.cancelIdle(room);
  }

  /**
   * A connection left. If nobody is connected any more, a finished room (Room.finished) is dropped
   * now, and any other starts its countdown: a game that is over waits, like one still being
   * played, for a player who was away when it ended and has not had their result.
   */
  release(room: Room): void {
    if (this.disposed || room.connected > 0) return;
    if (room.discardable) return this.discard(room);
    // Nobody is left to see the pictures; whoever comes back sends their own again. A computer player cannot.
    room.playmats.clear(room.botSeats);
    this.cancelIdle(room);
    const ttlMs = room.phase === 'lobby' ? this.opts.unstartedTtlMs : room.seats <= 1 ? (this.opts.soloTtlMs ?? this.opts.ttlMs) : this.opts.ttlMs;
    room.idleTimer = this.timers.setTimeout(() => {
      room.idleTimer = undefined;
      if (room.connected === 0 && this.rooms.get(room.code) === room) this.discard(room);
    }, Math.min(ttlMs, MAX_TIMER_MS));
  }

  /** Stops every countdown (server shutdown). */
  dispose(): void {
    this.disposed = true;
    for (const room of this.rooms.values()) {
      this.cancelIdle(room);
      room.dispose();
    }
  }

  /**
   * Makes space at the limit with a room nobody is connected to: the oldest empty lobby (by
   * creation), else an empty one-seat game, else any empty game; of games, the one empty longest.
   * False when every room has someone connected.
   */
  private evictOne(): boolean {
    let victim: Room | undefined;
    let victimRank = Infinity;
    // A Map iterates in insertion order, which is creation order.
    for (const room of this.rooms.values()) {
      if (room.connected > 0) continue;
      const rank = room.phase === 'lobby' ? 0 : room.seats <= 1 ? 1 : 2;
      if (rank === 0) {
        victim = room;
        break;
      }
      if (rank < victimRank || (rank === victimRank && room.emptySince < victim!.emptySince)) {
        victim = room;
        victimRank = rank;
      }
    }
    if (!victim) return false;
    this.discard(victim);
    return true;
  }

  private cancelIdle(room: Room): void {
    this.timers.clearTimeout(room.idleTimer);
    room.idleTimer = undefined;
  }
}
