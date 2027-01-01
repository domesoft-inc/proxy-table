// The line from a seat to its open table: on the game server, where friends are at the same one, or in
// this page when no server answers.
import { versionProtocol } from '@proxytable/shared';
import type { TableClientMsg, TableServerMsg } from '@proxytable/shared/tables';
import { realTimers } from '../../../../server/src/clock.js';
import { TableHall } from '../../../../server/src/tables.js';
import { findServer } from '../../net/serverAddress.js';
import { knownName, playerId } from '../machine.js';

const RETRY_MS = 2000;
/** The tables of who plays with no server; kept while the page is open. */
let own: TableHall | null = null;

export interface TableLine {
  say(msg: Exclude<TableClientMsg, { a: 'sit' }>): void;
  close(): void;
}
/** `chips` is asked for each time you sit down, also when a lost connection is back. */
export function joinTable(o: { station: number; game: string; chips?: () => number; heard(msg: TableServerMsg): void; lost(): void; together(on: boolean): void }): TableLine {
  let closed = false;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let socket: WebSocket | null = null;
  const sit = (): TableClientMsg => ({ t: 'table', a: 'sit', station: o.station, game: o.game, name: knownName(), playerId: playerId(), ...(o.chips ? { chips: o.chips() } : {}) });
  const here = { send: (msg: TableServerMsg) => void (closed || o.heard(structuredClone(msg))) };
  let local: TableHall | null = null;

  function alone(): void {
    local = own ??= new TableHall(realTimers);
    o.together(false);
    local.handle(here, sit());
  }
  function connect(url: string, before: boolean): void {
    const ws = new WebSocket(url, versionProtocol());
    socket = ws;
    let met = before;
    ws.onopen = () => ws.send(JSON.stringify(sit()));
    ws.onmessage = (event) => {
      if (closed || ws !== socket || typeof event.data !== 'string') return;
      let msg: TableServerMsg | { t: 'error'; text: string };
      try {
        msg = JSON.parse(event.data) as typeof msg;
      } catch {
        return;
      }
      if (msg.t === 'tableState' || msg.t === 'tableError') {
        if (!met) o.together(true);
        met = true;
        o.heard(msg);
      } else if (msg.t === 'error' && !met) {
        // A server from before there were such tables.
        socket = null;
        ws.close();
        alone();
      }
    };
    ws.onclose = () => {
      if (closed || ws !== socket) return;
      if (!met) return alone();
      o.lost();
      retry = setTimeout(() => connect(url, true), RETRY_MS);
    };
  }
  void findServer().catch(() => null).then((url) => {
    if (closed) return;
    if (url) connect(url, false);
    else alone();
  });
  return {
    say(msg) {
      if (local) local.handle(here, msg);
      else if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(msg));
    },
    close() {
      if (!closed && local) local.close(here);
      closed = true;
      clearTimeout(retry);
      socket?.close();
      socket = null;
    },
  };
}
