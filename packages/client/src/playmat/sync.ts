// Keeps the room and this browser agreed on playmats: the own mat goes out after every (re)join and
// on change, the others' come in by seat.
import { LIMITS, parsePlaymat, type ClientMsg, type Playmat, type ServerMsg } from '@proxytable/shared';
import type { PlaymatStore } from './store.js';

/** At most one message in this long, so that fiddling stays inside the server's limit. */
export const SEND_GAP_MS = 2000;

export interface PlaymatSync {
  /** Another seat's mat. */
  remote(seat: number): Playmat | null;
  onServerMessage(message: ServerMsg | { t: 'spectator'; room?: string }, send: (m: ClientMsg) => boolean): void;
  /** Mats from the room changed. */
  onChange(fn: () => void): () => void;
}

export function createPlaymatSync(store: PlaymatStore, now: () => number = Date.now): PlaymatSync {
  const listeners = new Set<() => void>();
  const remote = new Map<number, Playmat>();
  let send: ((m: ClientMsg) => boolean) | null = null;
  /** What the server was told on this connection: undefined, nothing yet. */
  let sentMat: Playmat | null | undefined;
  let sentHide: boolean | undefined;
  let sentAt = -Infinity;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const changed = (): void => {
    for (const fn of [...listeners]) fn();
  };

  function flush(): void {
    clearTimeout(timer);
    timer = undefined;
    if (!send) return;
    const mat = store.mat;
    const hideOthers = store.hideOthers;
    // The store hands out the same object until the choice changes, so a large picture is not compared.
    if (mat === sentMat && hideOthers === sentHide) return;
    const wait = sentAt + SEND_GAP_MS - now();
    if (wait > 0) {
      timer = setTimeout(flush, wait);
      return;
    }
    // `t` stays first: the server looks for it before reading a large message.
    if (!send({ t: 'playmat', ...(mat === sentMat ? {} : { mat }), hideOthers })) return;
    sentMat = mat;
    sentAt = now();
    if (hideOthers !== sentHide) {
      sentHide = hideOthers;
      // The server stops sending, and sends everything again when asked, so nothing is kept.
      if (hideOthers) {
        remote.clear();
        changed();
      }
    }
  }

  store.onChange(() => {
    if (sentMat !== undefined) flush();
  });

  /** Seats after a freed one move down, as they do on the server. */
  function removeSeat(seat: number): void {
    remote.delete(seat);
    for (let s = seat + 1; s < LIMITS.maxPlayers; s += 1) {
      const mat = remote.get(s);
      if (!mat) continue;
      remote.set(s - 1, mat);
      remote.delete(s);
    }
  }

  return {
    remote: (seat) => remote.get(seat) ?? null,
    onServerMessage(message, sender) {
      if (message.t === 'seat' || message.t === 'spectator') {
        // A new connection (perhaps to a restarted server): start over.
        send = sender;
        sentMat = sentHide = undefined;
        sentAt = -Infinity;
        clearTimeout(timer);
        remote.clear();
        changed();
        void store.ready.then(flush);
        return;
      }
      if (message.t !== 'playmat') return;
      const { seat } = message;
      if (!Number.isInteger(seat) || seat < 0 || seat >= LIMITS.maxPlayers) return;
      const mat = message.removed ? null : parsePlaymat(message.mat);
      if (message.removed) removeSeat(seat);
      else if (mat) remote.set(seat, mat);
      else remote.delete(seat);
      changed();
    },
    onChange(fn) {
      listeners.add(fn);
      return () => void listeners.delete(fn);
    },
  };
}
