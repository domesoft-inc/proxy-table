// The live list of open rooms, for the home screen. One small websocket that says `rooms` when it
// opens; the server answers with the list and sends it again after every change, for as long as
// this connection is in no room. Nothing is polled. A lost socket is tried again with growing waits
// (and at once when the computer wakes up), and until it is back the last list is kept, marked as
// not live. Joining a room uses its own socket (connection.ts), so this one is simply closed then.
import type { RoomSummary, ServerMsg } from '@proxytable/shared';
import { versionProtocol } from '@proxytable/shared';
import { browserWake, retryDelayMs, type SocketLike } from './connection.js';

export interface RoomFeed {
  /** The rooms as last sent, oldest first; null until the first list arrives. */
  readonly rooms: readonly RoomSummary[] | null;
  /** The server's clock at the last list minus this computer's, so a room's age can be told here. */
  readonly clockOffsetMs: number;
  /** False while there is no connection: the list may be out of date. */
  readonly live: boolean;
  /** Something the server said that is not a list (too many connections, for one); null when nothing. */
  readonly trouble: string | null;
  /** A new list, or the connection came or went. Returns an unsubscribe function. */
  onChange(cb: () => void): () => void;
  close(): void;
}

export interface RoomFeedDeps {
  /** Default: the browser's `WebSocket`. */
  createSocket?: (url: string) => SocketLike;
  /** As connection.ts: calls `wake` when the computer or the network may just have come back. */
  watchWake?: (wake: () => void) => () => void;
  /** Rooms left with a bet on their game, and what to do when one is over. */
  bets?: () => string[];
  onEnded?: (ending: Extract<ServerMsg, { t: 'gameEnded' }>) => void;
}

export function openRoomFeed(url: string, deps: RoomFeedDeps = {}): RoomFeed {
  const createSocket = deps.createSocket ?? ((to: string) => new WebSocket(to, versionProtocol()) as unknown as SocketLike);
  const listeners = new Set<() => void>();
  let rooms: readonly RoomSummary[] | null = null;
  let clockOffsetMs = 0;
  let live = false;
  let trouble: string | null = null;
  let socket: SocketLike | null = null;
  let attempt = 0;
  let closed = false;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;

  const changed = (): void => {
    for (const cb of [...listeners]) cb();
  };

  function open(): void {
    clearTimeout(retryTimer);
    if (closed) return;
    let ws: SocketLike;
    try {
      ws = createSocket(url);
    } catch {
      retryTimer = setTimeout(open, retryDelayMs(attempt++, 1006));
      return;
    }
    socket = ws;
    ws.onopen = () => {
      if (ws !== socket) return;
      const bets = deps.bets?.() ?? [];
      ws.send(JSON.stringify({ t: 'rooms', ...(bets.length ? { bets } : {}) }));
    };
    ws.onmessage = (event) => {
      if (ws !== socket || typeof event.data !== 'string') return;
      let message: { t?: unknown; rooms?: unknown; now?: unknown; text?: unknown };
      try {
        message = JSON.parse(event.data) as typeof message;
      } catch {
        return;
      }
      if (message?.t === 'roomList' && Array.isArray(message.rooms)) {
        rooms = message.rooms as RoomSummary[];
        if (typeof message.now === 'number') clockOffsetMs = message.now - Date.now();
        live = true;
        trouble = null;
        attempt = 0;
        changed();
      } else if (message?.t === 'gameEnded') deps.onEnded?.(message as unknown as Extract<ServerMsg, { t: 'gameEnded' }>);
      else if (message?.t === 'error' && typeof message.text === 'string') {
        trouble = message.text;
        changed();
      }
    };
    ws.onclose = (event) => {
      if (ws !== socket) return;
      socket = null;
      live = false;
      retryTimer = setTimeout(open, retryDelayMs(attempt++, event.code));
      changed();
    };
    ws.onerror = () => {}; // a close always follows
  }

  /** The socket may be dead without knowing it: start afresh. */
  function wake(): void {
    if (closed) return;
    const old = socket;
    socket = null;
    try {
      old?.close(1000);
    } catch {
      // Already gone.
    }
    attempt = 0;
    open();
  }

  const stopWatching = (deps.watchWake ?? browserWake)(wake);
  open();

  return {
    get rooms() {
      return rooms;
    },
    get clockOffsetMs() {
      return clockOffsetMs;
    },
    get live() {
      return live;
    },
    get trouble() {
      return trouble;
    },
    onChange(cb) {
      listeners.add(cb);
      return () => void listeners.delete(cb);
    },
    close() {
      closed = true;
      clearTimeout(retryTimer);
      stopWatching();
      listeners.clear();
      const current = socket;
      socket = null;
      try {
        current?.close(1000);
      } catch {
        // Already gone.
      }
    },
  };
}
