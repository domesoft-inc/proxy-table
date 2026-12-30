// The websocket to a room on the game server: create or join, remember the seat key, and get back in
// after a drop. (The room list has its own, simpler socket: roomFeed.ts.)
//
// A socket is opened only when the player joins, and `join` (or `create`, for a new room) goes out as
// soon as it opens (the server closes sockets that do not join). A join never makes a room: one that
// is gone is refused, and the player is back at the room list. A lost connection is retried with growing waits. Two things are
// never retried on their own: a seat taken over by another tab (4001), which would make the two tabs
// fight, and a join the server refused.
//
// The server pings every socket (a protocol-level ping the page cannot see) and drops one that does
// not answer, but a laptop that slept learns nothing until the network layer gives up, which can
// take minutes. So the connection also reconnects on its own when the computer wakes up: when its own
// timer finds a long gap between ticks, when the tab comes back after a long time hidden, and when
// the browser says it is online again. No message is added to the protocol: a reconnect is a join.
import type { ClientMsg, RoomMode, ServerMsg } from '@proxytable/shared';
import { versionProtocol } from '@proxytable/shared';
import { isKnownMessageType, isRulesMessage, type ClientOut, type ServerIn } from './rulesTypes.js';
import { createSeatStore, type SeatStore } from './seatStore.js';

const CLOSE_ABUSE = 1008;
const CLOSE_TAKEN_OVER = 4001;

/** A join that was refused: time given to the server to close the socket itself before we do. */
const REFUSED_GRACE_MS = 1000;
/** A connection seated for this long was a good one, so the next loss starts with short waits again. */
const STABLE_MS = 10_000;
/** The watch timer ticks this often; a tick this much late means the computer was asleep. */
const TICK_MS = 5000;
const SLEEP_GAP_MS = 45_000;
/** A tab hidden at least this long may have lost its socket without noticing. */
const HIDDEN_WAKE_MS = 30_000;

/** The part of the browser's `WebSocket` used here. */
export interface SocketLike {
  send(data: string): void;
  close(code?: number): void;
  onopen: (() => void) | null;
  onmessage: ((event: { data: unknown }) => void) | null;
  onclose: ((event: { code: number }) => void) | null;
  onerror: (() => void) | null;
}

export type ConnectionStatus =
  | { state: 'connecting' }
  | { state: 'joined' }
  /** Lost; `code` is the close code. Another attempt follows after `delayMs`. */
  | { state: 'waiting'; delayMs: number; code: number }
  /** The server said no to the join. Nothing happens until `retry()`. */
  | { state: 'refused'; text: string }
  /** Another connection took this seat. Nothing happens until `retry()`. */
  | { state: 'taken-over' }
  | { state: 'closed' };

export interface Connection {
  /** The room's id. '' while a room being created has not been answered yet. */
  readonly room: string;
  readonly name: string;
  readonly status: ConnectionStatus;
  /** True when the last join sent a kept seat key and the server answered with a different one: the old seat is gone. */
  readonly replacedSeat: boolean;
  /** Watching a rules room without a seat (the join had spectate: true). */
  readonly spectator: boolean;
  /** True when it went out. While not seated nothing is sent, queued or replayed later. */
  send(m: ClientOut): boolean;
  /** Every message of the manual protocol (protocol.ts ServerMsg). Returns an unsubscribe function. */
  onMessage(cb: (m: ServerMsg) => void): () => void;
  /** Every message from the server, a rules room's included. Returns an unsubscribe function. */
  onAnyMessage(cb: (m: ServerIn) => void): () => void;
  onStatus(cb: (status: ConnectionStatus) => void): () => void;
  /** Connect now: skips a wait, or tries again after a refusal or a takeover. */
  retry(): void;
  /** Leave for good. */
  close(): void;
}

export interface ConnectionDeps {
  /** Default: the browser's `WebSocket`. */
  createSocket?: (url: string) => SocketLike;
  /** Where seat keys are kept. Default: this tab's sessionStorage. */
  seats?: Pick<SeatStore, 'seatKey' | 'setSeatKey'>;
  /** Calls `wake` when the computer or the network may just have come back. Returns a stop function. Default: the browser's visibility and online events. */
  watchWake?: (wake: () => void) => () => void;
  /**
   * Open a new room instead of joining one (`room` is then ''): how it plays and what it is called.
   * Once the server has answered, a lost connection comes back with a join like any other.
   */
  create?: { mode: RoomMode; roomName?: string };
  /** Watch the room instead of taking a seat. */
  spectate?: boolean;
  /** The player's id, asked for at each join. */
  playerId?: () => string | undefined;
}

/** The game server is whoever served the page (the dev server forwards `/ws` to it). */
export function serverUrl(location: { protocol: string; host: string }): string {
  return `${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.host}/ws`;
}

/** How long to wait before attempt number `attempt` (0 first) after a close with `code`. */
export function retryDelayMs(attempt: number, code: number): number {
  const [first, cap] = code === CLOSE_ABUSE ? [5000, 60_000] : [500, 15_000];
  return Math.min(cap, first * 2 ** Math.min(attempt, 10));
}

/** The browser's signs of a wake-up: the tab shown again after a long while, and the network returning. */
export function browserWake(wake: () => void): () => void {
  const page = globalThis as unknown as {
    document?: { visibilityState?: string; addEventListener?: Function; removeEventListener?: Function };
    window?: { addEventListener?: Function; removeEventListener?: Function };
  };
  let hiddenAt: number | null = null;
  const onVisibility = (): void => {
    if (page.document?.visibilityState === 'hidden') {
      hiddenAt = Date.now();
      return;
    }
    const wasHidden = hiddenAt !== null && Date.now() - hiddenAt >= HIDDEN_WAKE_MS;
    hiddenAt = null;
    if (wasHidden) wake();
  };
  const onOnline = (): void => wake();
  const { document: doc, window: win } = page;
  if (typeof doc?.addEventListener === 'function') doc.addEventListener('visibilitychange', onVisibility);
  if (typeof win?.addEventListener === 'function') win.addEventListener('online', onOnline);
  return () => {
    if (typeof doc?.removeEventListener === 'function') doc.removeEventListener('visibilitychange', onVisibility);
    if (typeof win?.removeEventListener === 'function') win.removeEventListener('online', onOnline);
  };
}

function parseMessage(data: unknown): ServerIn | null {
  if (typeof data !== 'string') return null;
  try {
    const value: unknown = JSON.parse(data);
    return isKnownMessageType((value as { t?: unknown } | null)?.t) ? (value as ServerIn) : null;
  } catch {
    return null;
  }
}

export function connect(url: string, initialRoom: string, name: string, deps: ConnectionDeps = {}): Connection {
  let room = initialRoom;
  const createSocket = deps.createSocket ?? ((to: string) => new WebSocket(to, versionProtocol()) as unknown as SocketLike);
  const seats = deps.seats ?? createSeatStore();
  const messageListeners = new Set<(m: ServerIn) => void>();
  const spectate = deps.spectate === true;
  const statusListeners = new Set<(s: ConnectionStatus) => void>();

  let status: ConnectionStatus = { state: 'connecting' };
  let socket: SocketLike | null = null;
  let seated = false;
  let seatedAt = 0;
  let attempt = 0;
  let refusal: string | null = null;
  let keySent: string | undefined;
  let replacedSeat = false;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  let refusedTimer: ReturnType<typeof setTimeout> | undefined;

  function setStatus(next: ConnectionStatus): void {
    status = next;
    for (const cb of [...statusListeners]) cb(next);
  }

  function clearTimers(): void {
    clearTimeout(retryTimer);
    clearTimeout(refusedTimer);
    retryTimer = refusedTimer = undefined;
  }

  function open(): void {
    clearTimers();
    seated = false;
    refusal = null;
    setStatus({ state: 'connecting' });
    let ws: SocketLike;
    try {
      ws = createSocket(url);
    } catch (error) {
      socket = null;
      setStatus({ state: 'refused', text: `Cannot connect to ${url}: ${error instanceof Error ? error.message : String(error)}` });
      return;
    }
    socket = ws;
    // Each handler checks that its socket is still the current one: a replaced socket is ignored.
    ws.onopen = () => {
      if (ws !== socket) return;
      if (spectate) {
        ws.send(JSON.stringify({ t: 'join', room, name: '', spectate: true, } satisfies ClientMsg));
        return;
      }
      const id = deps.playerId?.();
      const who = id === undefined ? {} : { playerId: id };
      if (room === '' && deps.create) {
        const { mode, roomName } = deps.create;
        keySent = undefined;
        ws.send(JSON.stringify({ t: 'create', name, mode, ...(roomName ? { roomName } : {}), ...who } satisfies ClientMsg));
        return;
      }
      const seatKey = seats.seatKey(room);
      keySent = seatKey;
      ws.send(JSON.stringify({ t: 'join', room, name, create: false, ...(seatKey === undefined ? {} : { seatKey }), ...who } satisfies ClientMsg));
    };
    ws.onmessage = (event) => {
      if (ws !== socket) return;
      const message = parseMessage(event.data);
      if (message) receive(message, ws);
    };
    ws.onclose = (event) => {
      if (ws !== socket) return;
      lost(event.code);
    };
    ws.onerror = () => {}; // a close always follows
  }

  function receive(message: ServerIn, ws: SocketLike): void {
    if (message.t === 'spectator') {
      // Watching: seated without a seat key, so nothing is kept for a later visit.
      if (message.room) room = message.room;
      clearTimeout(refusedTimer);
      refusal = null;
      seated = true;
      seatedAt = Date.now();
      setStatus({ state: 'joined' });
    } else if (message.t === 'seat') {
      clearTimeout(refusedTimer);
      refusal = null;
      replacedSeat = keySent !== undefined && keySent !== message.seatKey;
      // The answer to a create is where the room's id comes from.
      if (message.room) room = message.room;
      seats.setSeatKey(room, message.seatKey);
      seated = true;
      seatedAt = Date.now();
      setStatus({ state: 'joined' });
    } else if (message.t === 'error' && !seated) {
      refusal = message.text;
      clearTimeout(refusedTimer);
      refusedTimer = setTimeout(() => ws.close(1000), REFUSED_GRACE_MS);
    }
    for (const cb of [...messageListeners]) cb(message);
  }

  /** Manual-protocol listeners get only the messages they know. */
  function onMessage(cb: (m: ServerMsg) => void): () => void {
    return onAnyMessage((m) => {
      if (!isRulesMessage(m)) cb(m);
    });
  }

  function onAnyMessage(cb: (m: ServerIn) => void): () => void {
    messageListeners.add(cb);
    return () => void messageListeners.delete(cb);
  }

  function lost(code: number): void {
    clearTimers();
    socket = null;
    if (seated && Date.now() - seatedAt >= STABLE_MS) attempt = 0;
    seated = false;
    if (code === CLOSE_TAKEN_OVER) return setStatus({ state: 'taken-over' });
    if (refusal !== null && code !== CLOSE_ABUSE) return setStatus({ state: 'refused', text: refusal });
    const delayMs = retryDelayMs(attempt, code);
    attempt += 1;
    retryTimer = setTimeout(open, delayMs);
    setStatus({ state: 'waiting', delayMs, code });
  }

  /** The computer or network may just have come back: a socket that looks fine may be dead. Connect afresh now. */
  function wake(): void {
    if (status.state !== 'joined' && status.state !== 'connecting' && status.state !== 'waiting') return;
    const old = socket;
    socket = null; // its late events are ignored from here on
    try {
      old?.close(1000);
    } catch {
      // Already gone.
    }
    attempt = 0;
    open();
  }

  let lastTick = Date.now();
  const ticker = setInterval(() => {
    const now = Date.now();
    const gap = now - lastTick;
    lastTick = now;
    if (gap >= SLEEP_GAP_MS) wake();
  }, TICK_MS);
  const stopWatching = (deps.watchWake ?? browserWake)(wake);

  open();

  return {
    get room() {
      return room;
    },
    name,
    get status() {
      return status;
    },
    get replacedSeat() {
      return replacedSeat;
    },
    spectator: spectate,
    send(m) {
      if (!socket || !seated) return false;
      socket.send(JSON.stringify(m));
      return true;
    },
    onMessage,
    onAnyMessage,
    onStatus(cb) {
      statusListeners.add(cb);
      return () => void statusListeners.delete(cb);
    },
    retry() {
      if (status.state !== 'waiting' && status.state !== 'refused' && status.state !== 'taken-over') return;
      attempt = 0;
      open();
    },
    close() {
      clearInterval(ticker);
      stopWatching();
      clearTimers();
      const current = socket;
      socket = null;
      seated = false;
      current?.close(1000);
      setStatus({ state: 'closed' });
    },
  };
}
