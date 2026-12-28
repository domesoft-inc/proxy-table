// Every server message, for add-ons that care about more than the game view.
import type { ClientMsg, ServerMsg } from '@proxytable/shared';

export type ServerListener = (message: ServerMsg, send: (m: ClientMsg) => boolean) => void;

const listeners = new Set<ServerListener>();

export function onServerMessage(listener: ServerListener): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

const leaving = new Set<() => void>();

/** Told when the player leaves the room of their own accord (a lost connection is not that). */
export function onLeftRoom(listener: () => void): void {
  leaving.add(listener);
}

export function leftRoom(): void {
  for (const listener of [...leaving]) listener();
}

let sendWent = true;

/** Recorded by whatever sends for the player, so a widget that only sees `send(): void` can ask afterwards. */
export function noteSend(went: boolean): void {
  sendWent = went;
}

/** Whether the most recent message from this page went out on a live connection. True when nothing has been sent. */
export function lastSendWent(): boolean {
  return sendWent;
}

export function emitServerMessage(message: ServerMsg, send: (m: ClientMsg) => boolean): void {
  for (const listener of [...listeners]) listener(message, send);
}
