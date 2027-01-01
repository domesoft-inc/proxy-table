// Test support: a scripted WebSocket, a pool of them for `connect`, and a scripted `Connection` for the room client.
// Not imported by app code.
import type { ClientMsg } from '@proxytable/shared';
import type { Connection, ConnectionStatus, SocketLike } from '../net/connection.js';
import { isRulesMessage, type ServerIn } from '../net/rulesTypes.js';

/** A socket the test drives by hand: `open`, `receive`, `seat` and `drop` play the server. */
export class FakeSocket implements SocketLike {
  readonly sent: Record<string, unknown>[] = [];
  closedByClient = false;
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onclose: ((event: { code: number }) => void) | null = null;
  onerror: (() => void) | null = null;

  constructor(readonly url: string) {}
  send(data: string): void {
    this.sent.push(JSON.parse(data) as Record<string, unknown>);
  }
  close(): void {
    this.closedByClient = true;
  }
  open(): void {
    this.onopen?.();
  }
  receive(msg: ServerIn | string): void {
    this.onmessage?.({ data: typeof msg === 'string' ? msg : JSON.stringify(msg) });
  }
  seat(key = 'key-1', seat = 0): void {
    this.receive({ t: 'seat', seatKey: key, seat });
  }
  drop(code = 1006): void {
    this.onclose?.({ code });
  }
}

/** Every socket a connection has created, in order; pass `create` as `createSocket`. */
export function socketPool(): { sockets: FakeSocket[]; create: (url: string) => FakeSocket; last: () => FakeSocket } {
  const sockets: FakeSocket[] = [];
  return {
    sockets,
    create(url) {
      const socket = new FakeSocket(url);
      sockets.push(socket);
      return socket;
    },
    last: () => sockets[sockets.length - 1]!,
  };
}

/** A `Connection` the test scripts: `seat()` joins, `receive` and `setStatus` play the connection. */
export function fakeConnection(options: { spectator?: boolean } = {}) {
  const messages = new Set<(m: ServerIn) => void>();
  const statuses = new Set<(s: ConnectionStatus) => void>();
  /** Everything sent, rules messages included (typed as the manual protocol for the older tests). */
  const sent: ClientMsg[] = [];
  let status: ConnectionStatus = { state: 'connecting' };
  let closed = false;
  let replaced = false;
  const conn: Connection = {
    get replacedSeat() {
      return replaced;
    },
    room: 'ABCD',
    name: 'Ann',
    spectator: options.spectator === true,
    get status() {
      return status;
    },
    send(m) {
      if (status.state !== 'joined') return false;
      sent.push(m as ClientMsg);
      return true;
    },
    onMessage(cb) {
      const each = (m: ServerIn): void => {
        if (!isRulesMessage(m)) cb(m);
      };
      messages.add(each);
      return () => messages.delete(each);
    },
    onAnyMessage(cb) {
      messages.add(cb);
      return () => messages.delete(cb);
    },
    onStatus(cb) {
      statuses.add(cb);
      return () => statuses.delete(cb);
    },
    retry() {},
    close() {
      closed = true;
    },
  };
  const setStatus = (next: ConnectionStatus) => {
    status = next;
    for (const cb of statuses) cb(next);
  };
  const receive = (m: ServerIn) => {
    for (const cb of messages) cb(m);
  };
  const seat = (replacedSeat = false) => {
    replaced = replacedSeat;
    setStatus({ state: 'joined' });
    receive({ t: 'seat', seatKey: 'k', seat: 0 });
  };
  return { conn, sent, setStatus, receive, seat, isClosed: () => closed };
}
