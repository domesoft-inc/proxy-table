// The page's end of the offline room in its worker (offlineWorker.ts): the same Connection that
// offlineRoom.ts gives. Messages cross as copies, as they would over a socket.
import type { ServerMsg } from '@proxytable/shared';
import type { Connection, ConnectionStatus } from '../net/connection.js';
import { isRulesMessage, type ServerIn } from '../net/rulesTypes.js';
import type { FromRoom, ToRoom, WorkerOptions } from './offlineWorker.js';

const NOT_LOADED = 'The game against the computer could not be loaded. Check your connection and try again.';

/** Opens a room of one in a worker of its own and seats `name` as its host. */
export function connectOffline(name: string, roomName: string, options: WorkerOptions = {}): Connection {
  // The literal `new Worker(new URL(..., import.meta.url), ...)` form is what Vite bundles.
  const worker = new Worker(new URL('./offlineWorker.ts', import.meta.url), { type: 'module' });
  const listeners = new Set<(m: ServerIn) => void>();
  const statusListeners = new Set<(s: ConnectionStatus) => void>();
  let status: ConnectionStatus = { state: 'joined' };
  let open = true;
  /** The room has answered, so its part of the app did load. */
  let heard = false;

  const end = (next: ConnectionStatus): void => {
    if (!open) return;
    open = false;
    worker.terminate();
    status = next;
    for (const cb of statusListeners) cb(status);
  };
  const post = (message: ToRoom): void => worker.postMessage(message);

  worker.onmessage = ({ data }: MessageEvent<FromRoom>) => {
    if (!open) return;
    if (data.t === 'refused') return end({ state: 'refused', text: data.text });
    heard = true;
    for (const cb of [...listeners]) cb(data.message);
  };
  // Once under way an error is one message gone wrong: the browser logs it and the game goes on.
  worker.onerror = () => void (heard || end({ state: 'refused', text: NOT_LOADED }));
  post({ t: 'open', name, roomName, options });

  return {
    room: 'SOLO',
    name,
    replacedSeat: false,
    spectator: false,
    get status() {
      return status;
    },
    send(message) {
      if (!open) return false;
      post({ t: 'send', message });
      return true;
    },
    onMessage(cb) {
      const each = (m: ServerIn): void => {
        if (!isRulesMessage(m)) cb(m as ServerMsg);
      };
      listeners.add(each);
      return () => void listeners.delete(each);
    },
    onAnyMessage(cb) {
      listeners.add(cb);
      return () => void listeners.delete(cb);
    },
    onStatus(cb) {
      statusListeners.add(cb);
      return () => void statusListeners.delete(cb);
    },
    retry() {},
    close: () => end({ state: 'closed' }),
  };
}
