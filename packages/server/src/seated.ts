// What a seated player's message does to their room: the one place that says so, used by the server
// (server.ts) and by the room inside a page (packages/client/src/offline/offlineRoom.ts). Leaving
// is not here, since it ends a connection. Kept free of Node APIs, because it runs in the browser too.
import { parseMirror, type AnyClientMsg } from '@proxytable/shared';
import type { PlaymatPeer } from './playmats.js';
import { parseAim } from './pov.js';
import type { Peer, Room } from './rooms.js';
import { seatIn } from './validate.js';

/** How the sender is told that a message did nothing. */
export interface Tell {
  /** Refused, as may happen to anyone. */
  reply(text: string): void;
  /** Malformed or far too much: the server counts these and closes the connection at a limit. */
  abuse(text: string): void;
}

type Message = Record<string, unknown> & { t: string };

const MALFORMED = 'Malformed message.';

/** Whose hand a watcher wants to see; null: nobody's. For spectators as well. */
export function follow(room: Room, peer: Peer, seat: unknown, tell: Tell): void {
  const followed = seatIn(seat);
  if (seat !== null && followed === null) return tell.abuse(MALFORMED);
  room.pov.follow(peer, followed);
}

/** Carries out one message of the player on this connection, who has a seat, and sends everyone what changed. */
export function handleSeated(room: Room, peer: Peer & PlaymatPeer, msg: Message, tell: Tell): void {
  const seat = room.seatOf(peer);
  const say = (refused: string | null): void => {
    if (refused !== null) tell.reply(refused);
  };
  switch (msg.t) {
    // Only a watcher follows a player: one whose own game is over may (RoomPov.follow asks).
    case 'pov':
      return follow(room, peer, msg.seat, tell);
    case 'whisper':
      return say(room.whisper(seat, room.seatName(seat), peer, msg));
    case 'share':
      if (typeof msg.on !== 'boolean') return tell.abuse(MALFORMED);
      // A change is written in the log for the table to see.
      if (room.pov.share(seat, msg.on)) room.broadcast();
      return;
    case 'mirror': {
      const panels = parseMirror(msg.panels);
      return panels === undefined ? tell.abuse(MALFORMED) : room.pov.mirror(seat, panels);
    }
    case 'point': {
      const aim = parseAim(msg.aim);
      return aim === undefined ? tell.abuse(MALFORMED) : room.pov.point(seat, aim);
    }
    case 'ding':
      return room.ding(seat, msg.seat);
    case 'piles':
      return room.piles(seat, msg.fanned, msg.stacked);
    case 'pingCard':
      return room.pingCard(seat, msg.iid);
    case 'back':
      return room.backs.receive(seat, peer, msg);
    case 'playmat': {
      const refused = msg.seat === undefined ? room.playmats.receive(seat, peer, msg) : room.layBotMat(peer, seat, msg);
      if (refused) (refused.abuse ? tell.abuse : tell.reply)(refused.error);
      return;
    }
    case 'matchReceipt':
      return room.takeReceipt(seat, msg);
    case 'myLevel':
      return room.setLevel(seat, msg.level);
    case 'myEvil':
      if (room.setEvil(seat, msg.score)) room.broadcast();
      return;
    case 'myStreak':
      if (room.setStreak(seat, msg.wins)) room.broadcast();
      return;
    // Start is a vote too: the game begins when every seat has given one.
    case 'start':
      say(room.pressStart(seat));
      return room.broadcast();
    case 'ready':
      room.voteReady(seat, msg.on !== false);
      return room.broadcast();
    case 'bookie':
      say(room.tellBookie(seat, peer, msg));
      return room.broadcast();
    case 'bot':
      say(room.commandBot(seat, msg));
      return room.broadcast();
    case 'booth':
      say(room.commandBooth(seat, msg));
      return room.broadcast();
    case 'shareDeck': {
      const refused = room.shareRefusal(msg);
      if (refused !== null) return tell.reply(refused);
      break;
    }
    case 'deck':
      room.unready(seat);
      break;
    case 'settings':
    case 'rulesOverrides':
      room.unready(null);
      break;
  }
  // From here Game validates every field itself; it refuses (and reports) rather than throws.
  // A refusal queues an error for the sender only, and broadcast sends a view only where it changed.
  room.game.applyMessage(seat, msg as unknown as AnyClientMsg);
  room.broadcast();
}
