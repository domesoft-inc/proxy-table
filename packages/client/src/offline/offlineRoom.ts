// A rules room inside the page, for playing the computer with no game server: the server's own Room,
// Game, rules engine and computer player, reached through the same Connection a socket gives. One
// person sits at it. Loaded only when such a game is started. Keep the imported server files free of
// Node APIs. Nothing is saved: a reload ends the game.
import type { AnyClientMsg, AnyServerMsg, ServerMsg } from '@proxytable/shared';
import { Game } from '../../../server/src/game.js';
import type { Timers } from '../../../server/src/clock.js';
import { RulesRoom } from '../../../server/src/game/rules/host.js';
import { randomInt, randomUUID } from '../../../server/src/ids.js';
import { PlaymatSocket, type PlaymatPeer } from '../../../server/src/playmats.js';
import { Room, type Peer } from '../../../server/src/rooms.js';
import type { Connection, ConnectionStatus } from '../net/connection.js';
import { isRulesMessage, type ClientOut, type ServerIn } from '../net/rulesTypes.js';

const browserTimers: Timers = {
  setTimeout: (fn, ms) => globalThis.setTimeout(fn, ms),
  clearTimeout: (id) => globalThis.clearTimeout(id as number | undefined),
  setInterval: (fn, ms) => globalThis.setInterval(fn, ms),
  clearInterval: (id) => globalThis.clearInterval(id as number | undefined),
};

/** Nobody can lose a seat here, so the lobby's countdown is as long as a timer can be. */
const NEVER_MS = 2 ** 31 - 1;

export interface OfflineOptions {
  timers?: Timers;
  /** Uniform [0, 1). */
  rng?: () => number;
}

/** Opens a room of one and seats `name` as its host. */
export function connectOffline(name: string, roomName: string, options: OfflineOptions = {}): Connection {
  const rng = options.rng ?? (() => randomInt(2 ** 31) / 2 ** 31);
  const room = new Room('SOLO', new Game({ rng, mode: 'rules', newSeatKey: randomUUID, rulesHost: (g) => new RulesRoom(g) }), NEVER_MS, undefined, options.timers ?? browserTimers, Date.now, rng);
  room.label = roomName;

  const listeners = new Set<(m: ServerIn) => void>();
  const statusListeners = new Set<(s: ConnectionStatus) => void>();
  let status: ConnectionStatus = { state: 'joined' };
  let open = true;

  const peer: Peer & PlaymatPeer = {
    playmat: new PlaymatSocket(Date.now),
    send(msg: AnyServerMsg) {
      if (!open) return false;
      // Through JSON, as over a socket: the page never holds the room's own objects.
      const copy = JSON.parse(JSON.stringify(msg)) as ServerIn;
      for (const cb of [...listeners]) cb(copy);
      return true;
    },
    evict() {},
  };
  const error = (text: string): void => void peer.send({ t: 'error', text });

  /** What server.ts does with a seated player's message, less what only other people need. */
  function apply(m: ClientOut): void {
    const msg = m as unknown as Record<string, unknown> & { t: string };
    const seat = room.seatOf(peer);
    if (msg.t === 'leave' || msg.t === 'share' || msg.t === 'point' || msg.t === 'mirror' || msg.t === 'shareDeck' || msg.t === 'whisper') return;
    if (msg.t === 'pov') return void room.pov.follow(peer, msg.seat as number | null);
    if (msg.t === 'ding') return void room.ding(seat, msg.seat as number);
    if (msg.t === 'back') return void room.backs.receive(seat, peer, msg);
    if (msg.t === 'playmat') {
      const refused = msg.seat === undefined ? room.playmats.receive(seat, peer, msg) : room.layBotMat(peer, seat, msg);
      if (refused) error(refused.error);
      return;
    }
    if (msg.t === 'ready' || msg.t === 'start') room.voteReady(seat, msg.t === 'start' || msg.on !== false);
    else if (msg.t === 'myLevel') room.setLevel(seat, msg.level);
    else if (msg.t === 'matchReceipt') room.takeReceipt(seat, msg);
    else if (msg.t === 'bot') {
      const refused = room.commandBot(seat, msg);
      if (refused !== null) error(refused);
    } else {
      if (msg.t === 'deck') room.unready(seat);
      if (msg.t === 'settings' || msg.t === 'rulesOverrides') room.unready(null);
      room.game.applyMessage(seat, m as unknown as AnyClientMsg);
    }
    room.broadcast();
  }

  const joined = room.game.join(name);
  if ('error' in joined) throw new Error(joined.error);
  // As over a socket, nothing arrives before the caller has had the chance to listen.
  queueMicrotask(() => {
    if (!open) return;
    room.attach(joined.seat, peer);
    room.game.takeAllMessages(joined.seat);
    peer.send({ t: 'seat', seatKey: joined.seatKey, seat: joined.seat, room: room.code });
    room.sendState(joined.seat, peer);
    room.broadcast(peer);
  });

  return {
    room: room.code,
    name,
    replacedSeat: false,
    spectator: false,
    get status() {
      return status;
    },
    send(m) {
      if (!open) return false;
      const copy = JSON.parse(JSON.stringify(m)) as ClientOut;
      queueMicrotask(() => {
        if (open) apply(copy);
      });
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
    close() {
      if (!open) return;
      open = false;
      status = { state: 'closed' };
      for (const cb of statusListeners) cb(status);
      room.dispose();
    },
  };
}
