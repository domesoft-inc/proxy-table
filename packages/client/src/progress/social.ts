// What a player's app tells the room about them for others to see: their level and win streak, and
// after a game their XP receipt. And what the room tells back of everyone's, for the end-of-match screen.
// Only a room that says `ready` in its `room` message knows these messages.
import type { ClientMsg, Receipt, ReceiptRow, ServerMsg } from '@proxytable/shared';
import { onServerMessage } from '../net/serverBus.js';
import { onProfile, profile } from './profile.js';

let send: ((m: ClientMsg) => boolean) | null = null;
let supported = false;
let told: number | null = null;
/** The win streak is known to newer servers only: whether this one is, and what it was told. It starts from none. */
let streaks = false;
let toldStreak = 0;
let rows: { gameId: string; rows: ReceiptRow[] } | null = null;
/** This player's own receipt, kept until its room can be told (and told again after a reconnect to it). */
let own: { gameId: string; receipt: Receipt } | null = null;
let watching = false;
/** The room the rows and the receipt are of: they are kept through a reconnect to it. */
let roomId: string | undefined;
const listeners = new Set<() => void>();
const spectatorScreens = new Set<(gameId: string) => void>();

export const tableReceipts = (gameId: string): ReceiptRow[] => (rows?.gameId === gameId ? rows.rows : []);
export function onReceipts(fn: () => void): () => void {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}
/** Someone watching has no screen of their own: they are shown one when the first rows of a game arrive. */
export const onSpectatorResult = (fn: (gameId: string) => void): void => void spectatorScreens.add(fn);

function tellLevel(): void {
  const level = profile().level;
  if (send && supported && level !== told && send({ t: 'myLevel', level })) told = level;
}

function tellStreak(): void {
  const wins = profile().streak;
  if (send && streaks && !watching && wins !== toldStreak && send({ t: 'myStreak', wins })) toldStreak = wins;
}

export function shareReceipt(gameId: string, receipt: Receipt): void {
  own = { gameId, receipt };
  if (send && supported) send({ t: 'matchReceipt', gameId, level: profile().level, receipt });
}

onServerMessage((message: ServerMsg, sender) => {
  const t = (message as { t: string }).t;
  if (t === 'seat' || t === 'spectator') {
    send = sender;
    supported = false;
    told = null;
    streaks = false;
    toldStreak = 0;
    watching = t === 'spectator';
    // The same room again is a reconnect: its rows are sent again, and are nothing new.
    const room = (message as { room?: string }).room;
    // Another room has nothing to do with the last one's game.
    if (room === undefined || room !== roomId) rows = own = null;
    roomId = room;
  } else if (message.t === 'room') {
    send = sender;
    streaks = message.streaks !== undefined;
    tellStreak();
    if (message.ready === undefined || supported) return;
    supported = true;
    tellLevel();
    // A receipt the room may have missed goes again; it takes only the one for the game on its screen.
    if (own && send) send({ t: 'matchReceipt', gameId: own.gameId, level: profile().level, receipt: own.receipt });
  } else if (message.t === 'tableReceipts') {
    const first = rows?.gameId !== message.gameId;
    rows = { gameId: message.gameId, rows: message.rows };
    if (first && watching && message.rows.length > 0) spectatorScreens.forEach((fn) => fn(message.gameId));
    listeners.forEach((fn) => fn());
  }
});
onProfile(() => {
  tellLevel();
  tellStreak();
});
