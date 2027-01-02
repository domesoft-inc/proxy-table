// Shared setup for the server tests: real servers on a free port (optionally on a ManualClock), a
// websocket client that records every frame, and rooms with fake connections for the registry tests.
import { mkdtempSync, rmSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach } from 'vitest';
import { WebSocket, type ClientOptions } from 'ws';
import type { AnyClientMsg, AnyServerMsg, CardRef, ClientMsg, PlayerView, RoomSummary } from '@proxytable/shared';
import { ManualClock } from './clock.js';
import { Game } from './game.js';
import { RoomRegistry, type Peer, type RegistryOptions, type Room } from './rooms.js';
import { startServer, type RunningServer, type ServerOptions } from './server.js';

const servers: RunningServer[] = [];
const clients: TestClient[] = [];
const tempDirs: string[] = [];

afterEach(async () => {
  for (const c of clients.splice(0)) c.ws.terminate();
  await Promise.all(servers.splice(0).map((s) => s.close()));
  for (const d of tempDirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

export async function boot(opts: Partial<ServerOptions> = {}): Promise<RunningServer> {
  const server = await startServer({ port: 0, host: '127.0.0.1', bookieZoneMs: 0, ...opts });
  servers.push(server);
  return server;
}

/** A server whose timers move only when the test says. Pings are off unless asked for. */
export async function bootClocked(opts: Partial<ServerOptions> = {}): Promise<{ server: RunningServer; clock: ManualClock }> {
  const clock = new ManualClock();
  return { server: await boot({ now: clock.now, timers: clock, pingIntervalMs: 0, ...opts }), clock };
}

/** A temporary folder, removed after the test. */
export function tempDir(prefix: string): string {
  const dir = mkdtempSync(path.join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

const isReply = (m: AnyServerMsg) => m.t === 'seat' || m.t === 'error' || m.t === 'spectator';
let syncs = 0;

/** A websocket client that keeps every frame it receives, raw and parsed. */
export class TestClient {
  readonly frames: string[] = [];
  readonly msgs: AnyServerMsg[] = [];
  closeInfo: { code: number; reason: string } | null = null;
  seat = -1;
  seatKey = '';
  /** The id of the room the last `seat` or `spectator` reply named. */
  room = '';
  private readonly waiters = new Set<() => void>();

  private constructor(readonly ws: WebSocket) {
    ws.on('message', (data, isBinary) => {
      const text = isBinary ? '<binary>' : data.toString();
      this.frames.push(text);
      this.msgs.push(JSON.parse(text) as AnyServerMsg);
      this.wake();
    });
    ws.on('close', (code, reason) => {
      this.closeInfo = { code, reason: reason.toString() };
      this.wake();
    });
    ws.on('error', () => {});
  }

  static connect(server: RunningServer, opts?: ClientOptions): Promise<TestClient> {
    return new Promise((resolve, reject) => {
      // Not compressed unless a test asks for it (compression.test.ts): what one broadcast sends then comes at
      // once, and what is left unread is as large as it looks.
      const client = new TestClient(new WebSocket(`ws://127.0.0.1:${server.port}`, { perMessageDeflate: false, ...opts }));
      clients.push(client);
      client.ws.once('open', () => resolve(client));
      client.ws.once('error', reject);
    });
  }

  private wake(): void {
    for (const w of [...this.waiters]) w();
  }

  send(msg: unknown): void {
    this.ws.send(JSON.stringify(msg));
  }

  /** Resolves when cond() holds (a throw counts as false), checked on every frame received and on close. */
  until(cond: () => boolean, what: string, timeoutMs = 3000): Promise<void> {
    return new Promise((resolve, reject) => {
      const done = (error?: Error) => {
        clearTimeout(timer);
        this.waiters.delete(check);
        if (error) reject(error);
        else resolve();
      };
      const check = () => {
        try {
          if (cond()) done();
        } catch {
          // not yet
        }
      };
      const timer = setTimeout(() => done(new Error(`timed out waiting for ${what}`)), timeoutMs);
      this.waiters.add(check);
      check();
    });
  }

  /** Sends a join and resolves with the `seat` or `error` reply (after the first state, when seated). */
  join(room: unknown, name: string, seatKey?: unknown, extra: Record<string, unknown> = {}): Promise<AnyServerMsg> {
    return this.ask({ t: 'join', room, name, ...(seatKey === undefined ? {} : { seatKey }), ...extra });
  }

  /** Sends a create (a new room, this client its host) and resolves with the `seat` or `error` reply. */
  create(name: string, extra: Record<string, unknown> = {}): Promise<AnyServerMsg> {
    return this.ask({ t: 'create', name, ...extra });
  }

  /** Sends a join with spectate and resolves with the `spectator` or `error` reply (after the first state, when watching). */
  watch(room: string): Promise<AnyServerMsg> {
    return this.ask({ t: 'join', room, name: '', spectate: true });
  }

  private async ask(msg: Record<string, unknown>): Promise<AnyServerMsg> {
    const mark = this.msgs.length;
    this.send(msg);
    await this.until(() => this.msgs.slice(mark).some(isReply), `a reply to ${String(msg.t)}`);
    const reply = this.msgs.slice(mark).find(isReply)!;
    if (reply.t === 'seat') {
      this.seat = reply.seat;
      this.seatKey = reply.seatKey;
    }
    if (reply.t === 'seat' || reply.t === 'spectator') {
      this.room = reply.room ?? '';
      await this.until(() => this.msgs.slice(mark).some((m) => m.t === 'state'), 'state after the reply');
    }
    return reply;
  }

  /** Asks for the room list and waits for the first one. */
  async listen(): Promise<void> {
    const mark = this.msgs.length;
    this.send({ t: 'rooms' });
    await this.until(() => this.of('roomList', mark).length > 0, 'the room list');
  }

  /** The latest room list. */
  get rooms(): RoomSummary[] {
    const last = this.of('roomList').at(-1);
    if (!last) throw new Error('no room list received yet');
    return last.rooms;
  }

  /** Waits until the latest room list holds: every change is pushed, so nothing is asked again. */
  listed(cond: (rooms: RoomSummary[]) => boolean, what: string): Promise<void> {
    return this.until(() => cond(this.rooms), what);
  }

  /** What the server last said about the room this client is in. */
  get roomInfo(): Extract<AnyServerMsg, { t: 'room' }> {
    const last = this.of('room').at(-1);
    if (!last) throw new Error('no room message received yet');
    return last;
  }

  /** The latest state. */
  get view(): PlayerView {
    for (let i = this.msgs.length - 1; i >= 0; i--) {
      const m = this.msgs[i];
      if (m?.t === 'state') return m.view;
    }
    throw new Error('no state received yet');
  }

  of<T extends AnyServerMsg['t']>(t: T, since = 0): Extract<AnyServerMsg, { t: T }>[] {
    return this.msgs.slice(since).filter((m): m is Extract<AnyServerMsg, { t: T }> => m.t === t);
  }

  errorsSince(mark = 0): string[] {
    return this.of('error', mark).map((m) => m.text);
  }

  typesSince(mark: number): string[] {
    return this.msgs.slice(mark).map((m) => m.t);
  }

  hasLog(text: string | RegExp): boolean {
    return this.of('log').some((m) => (typeof text === 'string' ? m.text === text : text.test(m.text)));
  }

  closed(): Promise<{ code: number; reason: string }> {
    return this.until(() => this.closeInfo !== null, 'the socket to close').then(() => this.closeInfo!);
  }

  /** Sends a chat and waits until every `to` has its log line and state: all sent before it has arrived. */
  async sync(to: TestClient | TestClient[] = this, text = `sync ${++syncs}`): Promise<void> {
    this.send({ t: 'chat', text });
    const said = (line: string) => line.endsWith(`: ${text}`);
    for (const c of Array.isArray(to) ? to : [to]) {
      await c.until(() => c.of('log').some((m) => said(m.text)) && c.view.log.some(said), `chat "${text}" and its state`);
    }
  }
}

export const connect = (server: RunningServer, opts?: ClientOptions): Promise<TestClient> => TestClient.connect(server, opts);

/** A new client seated in `room` (throws when refused). */
export async function seated(server: RunningServer, room: string, name: string, seatKey?: string): Promise<TestClient> {
  const c = await connect(server);
  const reply = await c.join(room, name, seatKey);
  if (reply.t !== 'seat') throw new Error(`${name} was refused: ${JSON.stringify(reply)}`);
  return c;
}

/** 60 fixed-width named cards (`${tag}-card-000`...), so a name can be searched for in raw frames. */
export function deck(tag: string): Extract<ClientMsg, { t: 'deck' }> {
  const cards = Array.from({ length: 60 }, (_, i) => ({ name: `${tag}-card-${String(i).padStart(3, '0')}`, set: 'TST', num: String(i) }));
  return { t: 'deck', cards, commanders: [] };
}

/** Ann (seat 0, deck ALPHA) and Bob (seat 1, deck BRAVO) in a started game. */
export async function startedPair(server: RunningServer, room = 'ABCD') {
  const a = await seated(server, room, 'Ann');
  const b = await seated(server, room, 'Bob');
  a.send(deck('ALPHA'));
  b.send(deck('BRAVO'));
  await a.until(() => a.view.players.every((p) => p.hasDeck), 'both decks');
  // The game starts once every seat has voted for it.
  a.send({ t: 'ready', on: true });
  b.send({ t: 'ready', on: true });
  await Promise.all([a, b].map((c) => c.until(() => c.view.started, 'the start')));
  return { a, b };
}

/**
 * Polls a server-side condition that no client hears about (a close being processed). The time is
 * counted on the clock that only goes forward, not the time of day: a computer correcting its
 * clock can step `Date.now()` forward by more than the whole timeout.
 */
export async function eventually(cond: () => boolean, what: string, timeoutMs = 3000): Promise<void> {
  const deadline = performance.now() + timeoutMs;
  while (!cond()) {
    if (performance.now() > deadline) throw new Error(`timed out waiting for ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

/** `target` goes on the wire exactly as written: no client-side cleaning of dots or escapes. */
export function request(port: number, target: string, method = 'GET') {
  return new Promise<{ status: number; headers: http.IncomingHttpHeaders; body: string }>((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: target, method, agent: false }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks).toString('utf8') }));
    });
    req.on('error', reject);
    req.end();
  });
}

// ---- rooms without sockets --------------------------------------------------------------------

export const MIN = 60_000;

/** A registry on a ManualClock: 30 min for games, 2 for lobbies, 3 rooms, 60 s seat grace. */
export function registry(over: Partial<RegistryOptions> = {}): { reg: RoomRegistry; clock: ManualClock } {
  const clock = new ManualClock();
  let n = 0;
  const reg = new RoomRegistry({
    ttlMs: 30 * MIN,
    unstartedTtlMs: 2 * MIN,
    maxRooms: 3,
    seatGraceMs: MIN,
    makeGame: () => new Game({ rng: () => 0.3, newSeatKey: () => `key-${++n}` }),
    now: clock.now,
    timers: clock,
    ...over,
  });
  return { reg, clock };
}

/** A fake connection that records what it is sent. */
export function peer() {
  const got: AnyServerMsg[] = [];
  const of = <T extends AnyServerMsg['t']>(t: T) => got.filter((m): m is Extract<AnyServerMsg, { t: T }> => m.t === t);
  const p: Peer & { got: AnyServerMsg[]; of: typeof of; view(): PlayerView } = {
    got,
    of,
    send: (m) => void got.push(m),
    evict() {},
    view: () => of('state').at(-1)!.view,
  };
  return p;
}

/** Seats a player on a fresh fake connection, as the server's join does. */
export function sit(room: Room, name: string, seatKey?: string) {
  const joined = room.game.join(name, seatKey);
  if ('error' in joined) throw new Error(joined.error);
  const p = peer();
  room.attach(joined.seat, p);
  room.broadcast();
  return Object.assign(p, { seatKey: joined.seatKey });
}

/** A fake connection watching the room, as the server's watch does it. */
export function spectate(room: Room) {
  const p = peer();
  if (!room.addSpectator(p)) throw new Error('the room takes no more spectators');
  p.send({ t: 'spectator', room: room.code });
  room.sendState(null, p);
  room.broadcast(p);
  return p;
}

/** The connection closes, as the server's onClose handles it. */
export function drop(room: Room, p: Peer): void {
  const seat = room.seatOf(p);
  room.detach(seat, p);
  room.game.disconnect(seat);
  room.broadcast();
}

export function act(room: Room, p: Peer, msg: AnyClientMsg): void {
  room.game.applyMessage(room.seatOf(p), msg);
  room.broadcast();
}

/** 20 cards named `${who}-card-n` and a commander `${who}-boss`. */
export function namedDeck(who: string): Extract<ClientMsg, { t: 'deck' }> {
  const ref = (name: string): CardRef => ({ name, set: 'TST', num: '1' });
  return { t: 'deck', cards: Array.from({ length: 20 }, (_, i) => ref(`${who}-card-${i}`)), commanders: [ref(`${who}-boss`)] };
}
