// HTTP + WebSocket transport. One port serves the web client (when one is given) and the
// game websocket. All game rules live in Game; this file only does framing, rooms, abuse limits
// and fan-out of per-seat views.
import http from 'node:http';
import { WebSocket, WebSocketServer, type RawData } from 'ws';
import { BOOKIE_ZONE_MS, isPlayerId, LIMITS, PLAYMAT_LIMITS, ROOM_GONE, RULES_LIMITS, WAGERS_OPEN, type AnyClientMsg, type AnyServerMsg, type RoomMode, type ServerMsg } from '@proxytable/shared';
import { BlackjackHall, type BlackjackSocket } from './blackjack.js';
import { DuelHall, type DuelSocket } from './duels.js';
import { FloorHall, type FloorSocket } from './floor.js';
import { TableHall, type TableSocket } from './tables.js';
import { MarbleHall, type MarbleSocket } from './marbles.js';
import { NoughtsHall, type NoughtsSocket } from './noughts.js';
import { PoolHall, type PoolSocket } from './pool.js';
import { compareVersions, outdatedText, versionFromProtocols } from '@proxytable/shared';
import { realTimers, type TimerId, type Timers } from './clock.js';
import { Game } from './game.js';
import { RulesRoom } from './game/rules/host.js';
import { PlaymatBudget, PlaymatSocket } from './playmats.js';
import { SlidingWindowLimit, TokenBucket } from './rateLimit.js';
import { Room, RoomRegistry, type Peer } from './rooms.js';
import { follow, handleSeated, type Tell } from './seated.js';
import { createAssetHandler, createStaticHandler } from './staticFiles.js';
import * as v from './validate.js';

export interface ServerOptions {
  /** 0 picks a free port; the bound port is returned. */
  port: number;
  /** Serve the built web client from this directory on the same port. */
  staticDir?: string;
  /** Or serve it from memory: path below the web root to bytes. Ignored when staticDir is given. */
  staticAssets?: ReadonlyMap<string, Uint8Array>;
  /** Interface to bind; default: all of them. */
  host?: string;
  /** Turn away clients older than this version, and clients that name none. Default: every client is let in. */
  minClientVersion?: string;
  /**
   * How long a started game with every seat disconnected survives, so that a reload or a network blip
   * or a laptop that slept can rejoin it. Default 5 minutes. (One every player left, or that is over
   * with everyone told the result, goes at once.)
   */
  roomTtlMs?: number;
  /**
   * How long a lobby that never started survives once empty (capped at roomTtlMs). Default 2 minutes.
   */
  unstartedRoomTtlMs?: number;
  /**
   * How long a started game with only one seat survives once empty (capped at roomTtlMs), so that
   * rooms opened and abandoned alone do not pile up. Default 5 minutes.
   */
  soloRoomTtlMs?: number;
  /** How long a disconnected seat is held before the game starts. Default 60 s. */
  seatGraceMs?: number;
  /** How long the Bookie Zone stays open before a game. Default BOOKIE_ZONE_MS; 0: there is none. */
  bookieZoneMs?: number;
  /**
   * Most rooms open at once. Default 500. At the limit a new room evicts a room nobody is connected
   * to: the oldest empty lobby, else the one-seat game, else the game, that has been empty longest.
   * It is refused only when every room has someone connected.
   */
  maxRooms?: number;
  /**
   * A socket that has neither joined a room nor asked for the room list this long after connecting
   * is closed (4000). 0 turns it off. Default 10 s.
   */
  joinTimeoutMs?: number;
  /**
   * Open sockets allowed per remote address, 20 by default. The address is the TCP peer address:
   * X-Forwarded-For is never trusted, so friends behind one NAT (or one reverse proxy) share it.
   * 20 leaves room for a 4-player pod, a second tab each and reconnects while old sockets linger.
   */
  maxSocketsPerAddress?: number;
  /** New rooms one address may create per minute, 10 by default (same address rules as above). */
  maxRoomCreatesPerMinute?: number;
  /** Clock for the rate limits and strike forgiveness (milliseconds); tests inject a fake. Default Date.now. */
  now?: () => number;
  /**
   * Timers for the join timeout, pings, seat grace and room lifetimes; tests inject a ManualClock
   * (with its `now`) so nothing depends on how busy the machine is. Default: the real ones.
   */
  timers?: Timers;
  /** Largest accepted message in bytes (`playmat` has its own, larger limit). Default 64 KiB. */
  maxMessageBytes?: number;
  /** Most playmat picture text held for all rooms together. Default 64 MiB. */
  maxPlaymatBytes?: number;
  /** Most playmat picture text one room may hold. Default: four of the largest pictures (about 1.4 MB). */
  maxPlaymatBytesPerRoom?: number;
  /** Per-socket limit: `burst` messages at once, refilled at `perSecond`. Default 30/s, burst 60. */
  rateLimit?: { perSecond?: number; burst?: number };
  /** Recent bad or over-limit messages tolerated per socket before it is closed (1008). Default 20. */
  maxStrikes?: number;
  /** A strike is forgiven this long after it was given, so only sustained abuse closes a socket. Default 10 s. */
  strikeForgiveMs?: number;
  /** Ping interval; a socket that misses a whole interval is dropped. 0 turns it off. Default 30 s. */
  pingIntervalMs?: number;
  /** Uniform [0, 1) source for shuffles, dice and the first player. Default: crypto. */
  rng?: () => number;
}

export interface RunningServer {
  /** The port actually bound (useful with port 0). */
  port: number;
  /** Rooms currently open. */
  roomCount(): number;
  /** Rooms open, rooms with no connected seat, and accepted sockets (for tests and diagnostics). */
  stats(): { rooms: number; emptyRooms: number; sockets: number };
  /** Disconnects everyone and stops listening. Safe to call more than once. */
  close(): Promise<void>;
}

/** How long a started game is kept with nobody connected, unless ROOM_TTL_MS says otherwise. */
export const DEFAULT_ROOM_TTL_MS = 5 * 60_000;
/** Close code sent to a socket whose seat was taken over; a client must not auto-reconnect on it. */
export const CLOSE_TAKEN_OVER = 4001;
const CLOSE_ABUSE = 1008;
/** Close code for a client older than the server. */
const CLOSE_OUTDATED = 4010;
/** Close code for a socket that did not join a room in time. */
export const CLOSE_JOIN_TIMEOUT = 4000;
/** ws drops a socket that sends a frame beyond this many times maxMessageBytes (close code 1009). */
const HARD_LIMIT_FACTOR = 16;
/** A client that lets this much pile up unread is dropped instead of buffered forever. */
const MAX_BUFFERED_BYTES = 8 * 1024 * 1024 + LIMITS.maxPlayers * PLAYMAT_LIMITS.maxMessageBytes; // room for a table of moving mats
const MAX_SEAT_KEY_LENGTH = 100;
/** The messages that may exceed maxMessageBytes, each up to a limit of its own: one carries a picture, one the data of several cards. */
const LARGE = ([['playmat', PLAYMAT_LIMITS.maxMessageBytes], ['rulesOutside', RULES_LIMITS.maxOutsideBytes]] as const satisfies readonly (readonly [AnyClientMsg['t'], number])[])
  // How JSON.stringify starts such a message: it is recognised before anything is parsed.
  .map(([type, max]) => ({ type, max, prefix: Buffer.from(`{"t":"${type}",`) }));

/** Every client message type; the Record type makes the compiler flag one that is added but missing here. */
const CLIENT_TYPES: Record<AnyClientMsg['t'], true> = {
  join: true,
  create: true,
  share: true,
  point: true,
  mirror: true,
  ding: true,
  pingCard: true,
  piles: true,
  monarch: true,
  pov: true,
  rooms: true,
  deck: true,
  start: true,
  settings: true,
  leave: true,
  draw: true,
  mulligan: true,
  shuffle: true,
  move: true,
  tap: true,
  faceDown: true,
  attach: true,
  transform: true,
  life: true,
  counter: true,
  token: true,
  passTurn: true,
  phase: true,
  look: true,
  closeLook: true,
  mill: true,
  reveal: true,
  hideRevealed: true,
  undo: true,
  chat: true,
  die: true,
  attack: true,
  playmat: true,
  back: true,
  ready: true,
  bookie: true,
  myLevel: true,
  myEvil: true,
  matchReceipt: true,
  rulesCards: true,
  rulesOverrides: true,
  rules: true,
  rulesOutside: true,
  rulesActFor: true,
  bot: true,
  booth: true,
  rulesWhy: true,
  shareDeck: true,
  whisper: true,
};

function secureRandom(): number {
  return globalThis.crypto.getRandomValues(new Uint32Array(1))[0]! / 2 ** 32;
}

/** A room id as sent: "abcd" or " AbCd " become "ABCD"; anything but exactly four ASCII letters is null. */
export function normalizeRoomCode(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const code = raw.trim();
  return /^[A-Za-z]{4}$/.test(code) ? code.toUpperCase() : null;
}

/** The TCP peer address (never a forwarded header); IPv4-mapped IPv6 is folded into plain IPv4. */
function remoteAddress(req: http.IncomingMessage): string {
  const address = req.socket.remoteAddress ?? 'unknown';
  return address.startsWith('::ffff:') ? address.slice(7) : address;
}

/** Closes politely, and force-terminates after a second for a peer that ignores the close frame. */
function closeSocket(ws: WebSocket, code: number, reason: string): void {
  ws.close(code, reason);
  const force = setTimeout(() => ws.terminate(), 1000);
  force.unref();
  ws.once('close', () => clearTimeout(force));
}

class Conn implements Peer {
  room: Room | null = null;
  /** The name a watcher gave, for what they whisper. */
  watcherName = '';
  /** Answered the last ping (or sent anything) since the previous one went out. */
  alive = true;
  /** Recent bad messages; leaks away at one per strikeForgiveMs. */
  strikes = 0;
  lastStrikeAt = 0;

  /** Fires if the socket has not joined a room in time; cleared by the join or the close, restarted by a refused join. */
  joinTimer: TimerId | undefined;
  /** Asked for the room list (`rooms`): it is sent every change of it while in no room. */
  listening = false;
  /** Rooms it left with a bet on their game, as it said with `rooms`: it is told how they end. */
  bets: string[] = [];

  /** Bytes still waiting to go out at the last heartbeat. */
  unsent = 0;

  constructor(
    readonly ws: WebSocket,
    readonly bucket: TokenBucket,
    readonly address: string,
    readonly playmat: PlaymatSocket,
  ) {}

  send(msg: AnyServerMsg, text?: string): boolean {
    if (this.ws.readyState !== WebSocket.OPEN) return false;
    if (this.ws.bufferedAmount > MAX_BUFFERED_BYTES) {
      this.ws.terminate();
      return false;
    }
    this.ws.send(text ?? JSON.stringify(msg));
    return true;
  }

  evict(): void {
    this.room = null;
    this.send({ t: 'error', text: 'This seat was taken over by another connection.' });
    this.ws.close(CLOSE_TAKEN_OVER, 'Seat taken over');
  }

  /** A spectator's room closed. */
  close(): void {
    this.room = null;
    closeSocket(this.ws, 1000, 'The room closed');
  }
}

export async function startServer(opts: ServerOptions): Promise<RunningServer> {
  const maxMessageBytes = opts.maxMessageBytes ?? 64 * 1024;
  const maxStrikes = opts.maxStrikes ?? 20;
  const strikeForgiveMs = opts.strikeForgiveMs ?? 10_000;
  const now = opts.now ?? Date.now;
  const roomTtlMs = opts.roomTtlMs ?? DEFAULT_ROOM_TTL_MS;
  const joinTimeoutMs = opts.joinTimeoutMs ?? 10_000;
  const maxSocketsPerAddress = opts.maxSocketsPerAddress ?? 20;
  const perSecond = opts.rateLimit?.perSecond ?? 30;
  const burst = opts.rateLimit?.burst ?? perSecond * 2;
  const pingIntervalMs = opts.pingIntervalMs ?? 30_000;
  const rng = opts.rng ?? secureRandom;
  const timers = opts.timers ?? realTimers;

  const registry = new RoomRegistry({
    ttlMs: roomTtlMs,
    unstartedTtlMs: Math.min(opts.unstartedRoomTtlMs ?? 2 * 60_000, roomTtlMs),
    soloTtlMs: Math.min(opts.soloRoomTtlMs ?? 5 * 60_000, roomTtlMs),
    now,
    maxRooms: opts.maxRooms ?? 500,
    seatGraceMs: opts.seatGraceMs ?? 60_000,
    bookieZoneMs: opts.bookieZoneMs ?? BOOKIE_ZONE_MS,
    makeGame: (mode) => new Game({ rng, mode, rulesHost: (g) => new RulesRoom(g, now) }),
    playmatBudget: new PlaymatBudget(opts.maxPlaymatBytes, opts.maxPlaymatBytesPerRoom),
    rng,
    timers,
    onChange: () => publishRooms(),
    onEnded: (msg) => {
      for (const conn of conns) if (!conn.room && conn.bets.includes(msg.room)) conn.send(msg);
    },
  });
  const roomCreates = new SlidingWindowLimit(opts.maxRoomCreatesPerMinute ?? 10, 60_000, now);
  const socketsByAddress = new Map<string, number>();

  const webClient = opts.staticDir
    ? createStaticHandler(opts.staticDir)
    : opts.staticAssets
      ? createAssetHandler(opts.staticAssets)
      : notFound;
  const httpServer = http.createServer(webClient);
  // A view of a full table is the same few words over and over: compressed it is fifteen to thirty times
  // smaller, in under a millisecond. Short messages go as they are. No history is kept between
  // messages, but a connection that compresses holds its own zlib streams until it closes. maxPayload counts what a message unpacks to.
  const perMessageDeflate = { threshold: 1024, serverNoContextTakeover: true, clientNoContextTakeover: true, zlibDeflateOptions: { level: 1 } };
  const wss = new WebSocketServer({ server: httpServer, perMessageDeflate, maxPayload: Math.max(maxMessageBytes * HARD_LIMIT_FACTOR, ...LARGE.map((l) => l.max + maxMessageBytes)) });
  wss.on('error', () => {}); // listen failures reach the caller through httpServer below
  const conns = new Set<Conn>();
  const pool = new PoolHall<TimerId>(timers);
  /** A connection as the pool hall knows it: one object for as long as it lasts. */
  const poolSockets = new WeakMap<Conn, PoolSocket>();
  const poolSocket = (conn: Conn): PoolSocket => {
    let socket = poolSockets.get(conn);
    if (!socket) poolSockets.set(conn, (socket = { send: (msg) => conn.send(msg as unknown as AnyServerMsg) }));
    return socket;
  };

  const floor = new FloorHall(timers, Math.random, now);
  const floorSockets = new WeakMap<Conn, FloorSocket>();
  const floorSocket = (conn: Conn): FloorSocket => {
    let socket = floorSockets.get(conn);
    if (!socket) floorSockets.set(conn, (socket = { send: (msg) => conn.send(msg as unknown as AnyServerMsg) }));
    return socket;
  };

  const tables = new TableHall(timers, Math.random, now);
  const tableSockets = new WeakMap<Conn, TableSocket>();
  const tableSocket = (conn: Conn): TableSocket => {
    let socket = tableSockets.get(conn);
    if (!socket) tableSockets.set(conn, (socket = { send: (msg) => conn.send(msg as unknown as AnyServerMsg) }));
    return socket;
  };

  const noughts = new NoughtsHall<TimerId>(timers);
  const noughtsSockets = new WeakMap<Conn, NoughtsSocket>();
  const noughtsSocket = (conn: Conn): NoughtsSocket => {
    let socket = noughtsSockets.get(conn);
    if (!socket) noughtsSockets.set(conn, (socket = { send: (msg) => conn.send(msg as unknown as AnyServerMsg) }));
    return socket;
  };

  const marbles = new MarbleHall<TimerId>(timers);
  const marbleSockets = new WeakMap<Conn, MarbleSocket>();
  const marbleSocket = (conn: Conn): MarbleSocket => {
    let socket = marbleSockets.get(conn);
    if (!socket) marbleSockets.set(conn, (socket = { send: (msg) => conn.send(msg as unknown as AnyServerMsg) }));
    return socket;
  };

  const blackjack = new BlackjackHall<TimerId>(timers);
  const blackjackSockets = new WeakMap<Conn, BlackjackSocket>();
  const blackjackSocket = (conn: Conn): BlackjackSocket => {
    let socket = blackjackSockets.get(conn);
    if (!socket) blackjackSockets.set(conn, (socket = { send: (msg) => conn.send(msg as unknown as AnyServerMsg) }));
    return socket;
  };

  const duels = new DuelHall<TimerId>(timers, now);
  const duelSockets = new WeakMap<Conn, DuelSocket>();
  const duelSocket = (conn: Conn): DuelSocket => {
    let socket = duelSockets.get(conn);
    if (!socket) duelSockets.set(conn, (socket = { send: (msg) => conn.send(msg as unknown as AnyServerMsg) }));
    return socket;
  };

  // ---- messages --------------------------------------------------------------------------------

  /** A bad message: tell the sender, count a strike, and close the socket at the limit. */
  function abuse(conn: Conn, text: string): void {
    conn.send({ t: 'error', text });
    const at = now();
    conn.strikes = Math.max(0, conn.strikes - (at - conn.lastStrikeAt) / strikeForgiveMs) + 1;
    conn.lastStrikeAt = at;
    if (conn.strikes >= maxStrikes) conn.ws.close(CLOSE_ABUSE, 'Too many bad messages');
  }

  function onMessage(conn: Conn, data: RawData, isBinary: boolean): void {
    if (conn.ws.readyState !== WebSocket.OPEN) return; // closing: ignore what is still in flight
    conn.alive = true;
    if (!conn.bucket.take()) return abuse(conn, 'Too many messages; slow down.');
    if (isBinary) return abuse(conn, 'Messages must be JSON text.');
    const bytes = Buffer.isBuffer(data) ? data : Array.isArray(data) ? Buffer.concat(data) : Buffer.from(data);
    const oversize = bytes.length > maxMessageBytes;
    const tooLarge = `Message too large (limit ${maxMessageBytes} bytes).`;
    const large = oversize ? LARGE.find((l) => bytes.length <= l.max && bytes.subarray(0, l.prefix.length).equals(l.prefix)) : undefined;
    if (oversize && !large) return abuse(conn, tooLarge);

    let msg: unknown;
    try {
      msg = JSON.parse(bytes.toString('utf8'));
    } catch {
      return abuse(conn, 'Messages must be valid JSON.');
    }
    if (typeof msg !== 'object' || msg === null || Array.isArray(msg)) return abuse(conn, 'Malformed message.');
    const type = (msg as { t?: unknown }).t;
    // Billiards has its own connection, apart from the card rooms.
    if (type === 'pool' && !oversize && !conn.room && !conn.listening) {
      leaveHalls(conn, 'pool');
      timers.clearTimeout(conn.joinTimer);
      conn.joinTimer = undefined;
      if (!pool.handle(poolSocket(conn), msg)) abuse(conn, 'Malformed message.');
      return;
    }
    if (type === 'ttt' && !oversize && !conn.room && !conn.listening) {
      leaveHalls(conn, 'ttt');
      timers.clearTimeout(conn.joinTimer);
      conn.joinTimer = undefined;
      if (!noughts.handle(noughtsSocket(conn), msg)) abuse(conn, 'Malformed message.');
      return;
    }
    if (type === 'marbles' && !oversize && !conn.room && !conn.listening) {
      leaveHalls(conn, 'marbles');
      timers.clearTimeout(conn.joinTimer);
      conn.joinTimer = undefined;
      if (!marbles.handle(marbleSocket(conn), msg)) abuse(conn, 'Malformed message.');
      return;
    }
    if (type === 'blackjack' && !oversize && !conn.room && !conn.listening) {
      leaveHalls(conn, 'blackjack');
      timers.clearTimeout(conn.joinTimer);
      conn.joinTimer = undefined;
      if (!blackjack.handle(blackjackSocket(conn), msg)) abuse(conn, 'Malformed message.');
      return;
    }
    if (type === 'duel' && !oversize && !conn.room && !conn.listening) {
      leaveHalls(conn, 'duel');
      timers.clearTimeout(conn.joinTimer);
      conn.joinTimer = undefined;
      if (!duels.handle(duelSocket(conn), msg)) abuse(conn, 'Malformed message.');
      return;
    }
    if (type === 'table' && !oversize && !conn.room && !conn.listening) {
      leaveHalls(conn, 'table');
      timers.clearTimeout(conn.joinTimer);
      conn.joinTimer = undefined;
      if (!tables.handle(tableSocket(conn), msg)) abuse(conn, 'Malformed message.');
      return;
    }
    if (type === 'floor' && !oversize && !conn.room && !conn.listening) {
      leaveHalls(conn, 'floor');
      timers.clearTimeout(conn.joinTimer);
      conn.joinTimer = undefined;
      if (!floor.handle(floorSocket(conn), msg)) abuse(conn, 'Malformed message.');
      return;
    }
    if (typeof type !== 'string' || !Object.hasOwn(CLIENT_TYPES, type)) return abuse(conn, 'Unknown message type.');
    if (oversize && type !== large?.type) return abuse(conn, tooLarge); // a second `t` key later in the text

    const room = conn.room;
    if (!room) {
      // Off to the card rooms: whatever game table it sat at is left first.
      if (type === 'rooms' || type === 'join' || type === 'create') leaveHalls(conn);
      if (type === 'rooms') return listen(conn, (msg as { bets?: unknown }).bets);
      if (type !== 'join' && type !== 'create') return abuse(conn, 'Join a room first.');
      if (type === 'join') join(conn, msg as Record<string, unknown>);
      else create(conn, msg as Record<string, unknown>);
      // Refused: the old countdown is spent; a fresh one gives the player time to try another room.
      if (!conn.room && !conn.listening) armJoinTimer(conn);
      return;
    }
    if (type === 'rooms' || type === 'create') return reply(conn, 'Leave this room first.');
    if (room.isSpectator(conn)) {
      if (type === 'leave') {
        room.removeSpectator(conn);
        conn.room = null;
        closeSocket(conn.ws, 1000, 'Left the room');
        return room.broadcast();
      }
      // A spectator asks to see the players' mats; its own it has no seat to show at, nor its card back.
      if (type === 'playmat') {
        const refused = room.playmats.watch(conn, msg as Record<string, unknown>);
        if (refused) (refused.abuse ? abuse : reply)(conn, refused.error);
        return;
      }
      if (type === 'pov') {
        return follow(room, conn, (msg as { seat?: unknown }).seat, telling(conn));
      }
      if (type === 'whisper') {
        const refused = room.whisper(null, `${conn.watcherName || 'Someone'} (watching)`, conn, msg as Record<string, unknown>);
        return refused ? reply(conn, refused) : undefined;
      }
      // Sent by a player's page before it knew it was watching: nothing to do with them here.
      return type === 'back' || type === 'share' || type === 'point' || type === 'mirror' || type === 'ding' || type === 'myLevel' ? undefined : reply(conn, 'Spectators can only watch.');
    }
    if (type === 'leave') return leave(conn, room);
    handleSeated(room, conn, msg as Record<string, unknown> & { t: string }, telling(conn));
  }

  const telling = (conn: Conn): Tell => ({ reply: (text) => reply(conn, text), abuse: (text) => abuse(conn, text) });

  /**
   * In a lobby the seat is freed. In a started game the seat is kept, and in a rules game the player
   * concedes (CR 104.3a). Either way the socket is done with, and a room nobody is left in may go now.
   */
  function leave(conn: Conn, room: Room): void {
    const seat = room.seatOf(conn);
    if (!room.vacate(conn)) {
      room.game.leaveForGood(seat);
      // Conceding may have ended the game: the leaver is told before its socket goes.
      room.broadcast();
      room.markLeft(seat);
      room.detach(seat, conn);
      room.game.disconnect(seat);
    }
    conn.room = null;
    closeSocket(conn.ws, 1000, 'Left the room');
    room.broadcast();
    registry.release(room);
  }

  /**
   * A join with spectate: true: watch a room that exists, of either kind. A spectator is sent the
   * spectator's view only (Room.sendState with no seat) and what it sends is refused above.
   */
  function watch(conn: Conn, code: string): void {
    const room = registry.get(code);
    if (!room) return reply(conn, ROOM_GONE);
    if (!room.addSpectator(conn)) return reply(conn, 'This room has as many spectators as it can take.');
    conn.room = room;
    timers.clearTimeout(conn.joinTimer);
    conn.send({ t: 'spectator', room: room.code });
    room.sendState(null, conn);
    room.backs.welcome(conn);
    room.tellTable(conn);
    // The players see the new count, and so does the room list.
    room.broadcast(conn);
  }

  // ---- the room list ---------------------------------------------------------------------------

  /** The rooms as last sent to the listeners, so that a change of nothing public sends nothing. */
  let listSent = '';

  /** `rooms`: this connection is sent the list now and after every change, until it joins a room. */
  function listen(conn: Conn, bets: unknown): void {
    conn.listening = true;
    timers.clearTimeout(conn.joinTimer);
    conn.joinTimer = undefined;
    const rooms = registry.list();
    listSent = JSON.stringify(rooms);
    conn.send({ t: 'roomList', rooms, now: now() });
    conn.bets = Array.isArray(bets) ? [...new Set(bets.slice(0, WAGERS_OPEN).filter((id) => typeof id === 'string'))] : [];
    for (const id of conn.bets) {
      const ending = registry.ending(id);
      if (ending) conn.send(ending);
    }
  }

  /** Sends the list to every connection that asked for it and is in no room, if it changed. */
  function publishRooms(): void {
    let listeners = false;
    for (const conn of conns) if (conn.listening && !conn.room) listeners = true;
    if (!listeners) {
      listSent = '';
      return;
    }
    const rooms = registry.list();
    const text = JSON.stringify(rooms);
    if (text === listSent) return;
    listSent = text;
    for (const conn of conns) if (conn.listening && !conn.room) conn.send({ t: 'roomList', rooms, now: now() });
  }

  /** May this address open one more room? Tells the sender when not. */
  function mayCreate(conn: Conn): boolean {
    if (roomCreates.allows(conn.address)) return true;
    reply(conn, 'You have created too many rooms recently; join an existing room or wait a minute.');
    return false;
  }

  /** `create`: a new room under an id made up here, with the sender in its first seat. */
  function create(conn: Conn, m: Record<string, unknown>): void {
    if (m.roomName !== undefined && typeof m.roomName !== 'string') return reply(conn, 'Bad room name.');
    if (!mayCreate(conn)) return;
    const mode: RoomMode = m.mode === 'rules' ? 'rules' : 'manual';
    const room = registry.create(registry.newId(), mode, v.cleanText(m.roomName, 1, LIMITS.maxRoomName));
    if (!room) return reply(conn, 'The server has too many rooms open right now; try again later.');
    roomCreates.record(conn.address);
    seat(conn, room, typeof m.name === 'string' ? m.name : '', undefined, true, m.playerId);
  }

  function reply(conn: Conn, text: string): void {
    conn.send({ t: 'error', text });
  }

  function join(conn: Conn, m: Record<string, unknown>): void {
    const code = normalizeRoomCode(m.room);
    if (code === null) return reply(conn, 'Room code must be 4 letters (A to Z).');
    if (m.spectate === true) {
      conn.watcherName = v.cleanText(m.name, 1, LIMITS.maxName) ?? '';
      return watch(conn, code);
    }
    const seatKey = m.seatKey;
    if (seatKey !== undefined && (typeof seatKey !== 'string' || seatKey === '' || seatKey.length > MAX_SEAT_KEY_LENGTH)) {
      return reply(conn, 'Bad seat key.');
    }

    let room = registry.get(code) ?? null;
    const isNew = room === null;
    if (!room) {
      // A client of the room list joins rooms it was shown; one that has gone is not made anew.
      if (m.create === false) return reply(conn, ROOM_GONE);
      // Older clients: the first join under a room code makes the room.
      if (!mayCreate(conn)) return;
      room = registry.create(code, m.mode === 'rules' ? 'rules' : 'manual');
      if (!room) return reply(conn, 'The server has too many rooms open right now; try again later.');
      roomCreates.record(conn.address);
    }
    seat(conn, room, typeof m.name === 'string' ? m.name : '', seatKey as string | undefined, isNew, m.playerId);
  }

  /** Seats the connection in the room, or tells it why not (dropping a room made just for it). */
  function seat(conn: Conn, room: Room, name: string, seatKey: string | undefined, isNew: boolean, playerId: unknown): void {
    // A malformed id is left out rather than refused: the player is still seated.
    const joined = room.game.join(name, seatKey, isPlayerId(playerId) ? playerId : undefined);
    if ('error' in joined) {
      if (isNew) registry.discard(room);
      return reply(conn, joined.error);
    }

    // A seat key that is already connected means a refresh or a second tab: the newest one wins.
    room.attach(joined.seat, conn)?.evict();
    conn.room = room;
    timers.clearTimeout(conn.joinTimer);
    registry.activate(room);

    // The joiner gets its key and a full state; the join log line is already in that state's log.
    room.game.takeAllMessages(joined.seat);
    conn.send({ t: 'seat', seatKey: joined.seatKey, seat: joined.seat, room: room.code });
    room.sendState(joined.seat, conn);
    // A player who was away when the game ended, or has come back since, is told again.
    room.sendResult(joined.seat, conn);
    room.tellTable(conn);
    room.broadcast(conn);
  }

  /** (Re)starts the countdown for a socket that has not joined a room yet. */
  function armJoinTimer(conn: Conn): void {
    timers.clearTimeout(conn.joinTimer);
    conn.joinTimer = undefined;
    if (joinTimeoutMs <= 0) return;
    conn.joinTimer = timers.setTimeout(() => {
      conn.send({ t: 'error', text: 'You must join a room right after connecting.' });
      closeSocket(conn.ws, CLOSE_JOIN_TIMEOUT, 'Join timeout');
    }, joinTimeoutMs);
  }

  /** Gets a connection up from every game hall's table but `keep`'s, as a lost line would: the seat waits. */
  function leaveHalls(conn: Conn, keep?: string): void {
    const halls = [['pool', pool, poolSockets], ['ttt', noughts, noughtsSockets], ['marbles', marbles, marbleSockets], ['blackjack', blackjack, blackjackSockets], ['duel', duels, duelSockets], ['floor', floor, floorSockets], ['table', tables, tableSockets]] as const;
    for (const [type, hall, sockets] of halls) {
      const socket = sockets.get(conn);
      // Each hall knows its own sockets only.
      if (type !== keep && socket) (hall.close as (conn: object) => void).call(hall, socket);
    }
  }

  function onClose(conn: Conn): void {
    conns.delete(conn);
    leaveHalls(conn);
    timers.clearTimeout(conn.joinTimer);
    const open = (socketsByAddress.get(conn.address) ?? 1) - 1;
    if (open > 0) socketsByAddress.set(conn.address, open);
    else socketsByAddress.delete(conn.address);
    const { room } = conn;
    conn.room = null;
    if (room?.isSpectator(conn)) {
      room.removeSpectator(conn);
      return room.broadcast();
    }    // A seat taken over by a newer socket is not disconnected: only the current holder counts.
    const seat = room?.seatOf(conn) ?? -1;
    if (!room || !room.detach(seat, conn)) return;
    room.game.disconnect(seat);
    room.broadcast();
    registry.release(room);
  }

  wss.on('connection', (ws, req) => {
    const address = remoteAddress(req);
    const open = socketsByAddress.get(address) ?? 0;
    ws.on('error', () => {}); // always followed by 'close'
    if (opts.minClientVersion !== undefined) {
      // Only at the door: a connection already let in is never looked at again, so a game under way goes on.
      const version = versionFromProtocols(req.headers['sec-websocket-protocol']);
      if (version === null || compareVersions(version, opts.minClientVersion) < 0) {
        ws.send(JSON.stringify({ t: 'error', text: outdatedText(opts.minClientVersion), code: 'outdated' } satisfies ServerMsg));
        closeSocket(ws, CLOSE_OUTDATED, 'Client out of date');
        return;
      }
    }
    if (open >= maxSocketsPerAddress) {
      // Told and dropped; never counted, so a flood of refused sockets cannot lock out the address.
      ws.send(JSON.stringify({ t: 'error', text: 'Too many connections from your address.' } satisfies ServerMsg));
      closeSocket(ws, CLOSE_ABUSE, 'Too many connections');
      return;
    }
    socketsByAddress.set(address, open + 1);
    const conn = new Conn(ws, new TokenBucket(perSecond, burst, now), address, new PlaymatSocket(now));
    conns.add(conn);
    armJoinTimer(conn);
    ws.on('pong', () => {
      conn.alive = true;
    });
    // So can the answer: bytes of a large message still arriving count too.
    req.socket.on('data', () => {
      conn.alive = true;
    });
    ws.on('message', (data, isBinary) => {
      try {
        onMessage(conn, data, isBinary);
      } catch (err) {
        // A bug here must cost one message, not the whole server.
        console.error('Unexpected error handling a message:', err);
        reply(conn, 'The server could not handle that message.');
      }
    });
    ws.on('close', () => onClose(conn));
  });

  // ---- lifecycle -------------------------------------------------------------------------------

  await new Promise<void>((resolve, reject) => {
    httpServer.once('error', reject);
    httpServer.listen(opts.port, opts.host, () => {
      httpServer.off('error', reject);
      resolve();
    });
  });
  const address = httpServer.address();

  // Half-open sockets (a laptop lid closed, wifi gone) never send a close frame; pings find them.
  const pinger =
    pingIntervalMs > 0
      ? timers.setInterval(() => {
          for (const conn of conns) {
            // A ping can wait behind a large playmat: a line still taking it is not a dead one.
            const unsent = conn.ws.bufferedAmount;
            const draining = unsent < conn.unsent;
            conn.unsent = unsent;
            if (!conn.alive && !draining) {
              conn.ws.terminate();
              continue;
            }
            conn.alive = false;
            conn.ws.ping();
          }
        }, pingIntervalMs)
      : undefined;

  let closing: Promise<void> | undefined;
  async function shutdown(): Promise<void> {
    timers.clearInterval(pinger);
    registry.dispose();
    for (const ws of wss.clients) ws.close(1001, 'Server shutting down');
    const force = setTimeout(() => {
      for (const ws of wss.clients) ws.terminate();
    }, 1000);
    await new Promise<void>((resolve) => wss.close(() => resolve()));
    clearTimeout(force);
    await new Promise<void>((resolve) => {
      httpServer.close(() => resolve());
      httpServer.closeAllConnections();
    });
  }

  return {
    port: typeof address === 'object' && address ? address.port : opts.port,
    roomCount: () => registry.size,
    stats: () => ({ rooms: registry.size, emptyRooms: registry.emptyCount, sockets: conns.size }),
    close: () => (closing ??= shutdown()),
  };
}

function notFound(_req: http.IncomingMessage, res: http.ServerResponse): void {
  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Proxy Table game server. No web client is served from here.\n');
}
