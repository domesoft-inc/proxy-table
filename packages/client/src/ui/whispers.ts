// Whispers this page has sent and been sent. Kept here, so that they are still on the Chat tab after
// the room becomes a table.
import type { ClientMsg, ServerMsg } from '@proxytable/shared';
import { onLeftRoom, onServerMessage } from '../net/serverBus.js';

export type Whisper = Extract<ServerMsg, { t: 'whisper' }>;

/** How many lines a chat keeps: the oldest go first. */
export const CHAT_KEPT = 200;

let send: ((m: ClientMsg) => boolean) | null = null;
let room = '';
let kept: Whisper[] = [];
const listeners = new Set<(w: Whisper) => void>();

// Before the next room's chat is made, which would otherwise be handed these.
onLeftRoom(() => {
  room = '';
  kept = [];
});

onServerMessage((message, using) => {
  send = using;
  if (message.t === 'room' && message.id !== room) {
    room = message.id;
    kept = [];
  } else if (message.t === 'whisper') {
    kept = [...kept, message].slice(-CHAT_KEPT);
    for (const listener of [...listeners]) listener(message);
  }
});

/** Hands over every whisper of this room, those already here first. Returns how to stop. */
export function followWhispers(listener: (w: Whisper) => void): () => void {
  kept.forEach(listener);
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export const sendWhisper = (to: number, name: string, text: string): boolean => send?.({ t: 'whisper', to, name, text }) ?? false;
