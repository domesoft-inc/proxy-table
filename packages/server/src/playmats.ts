// The custom playmats of the players in each room, kept apart from the game: they are never part of
// a state packet. Memory is bounded across all rooms and per room; a room's mats move with its seats
// and are dropped once nobody in it is connected (each client sends its own mat again after every
// join, see client/src/playmat/sync.ts) and when the room goes.
import { LIMITS, PLAYMAT_LIMITS, parsePlaymat, type Playmat, type ServerMsg } from '@proxytable/shared';
import { TokenBucket } from './rateLimit.js';
import { closeGap } from './seatShift.js';

/** Most picture text held for all rooms together. */
export const DEFAULT_MAX_PLAYMAT_BYTES = 64 * 1024 * 1024;
/** Most picture text one room may hold: a full table of the largest pictures. */
export const DEFAULT_MAX_PLAYMAT_BYTES_PER_ROOM = LIMITS.maxPlayers * PLAYMAT_LIMITS.maxMessageBytes;
/** Per socket: this many playmat messages at once, then one every two seconds. */
const BURST = 8;
const PER_SECOND = 0.5;

const sizeOf = (mat: Playmat | undefined): number => (mat?.kind === 'image' ? mat.data.length : 0);

/** The memory all rooms share for playmat pictures, and the most one room may take of it. */
export class PlaymatBudget {
  used = 0;

  constructor(
    readonly max: number = DEFAULT_MAX_PLAYMAT_BYTES,
    readonly perRoom: number = DEFAULT_MAX_PLAYMAT_BYTES_PER_ROOM,
  ) {}

  /** Trades `before` bytes for `after`; false (and nothing changes) when that would not fit. */
  swap(before: number, after: number): boolean {
    if (after > before && this.used - before + after > this.max) return false;
    this.used += after - before;
    return true;
  }
}

/** What the server remembers about one socket. */
export class PlaymatSocket {
  /** Set once the client has asked for the others' mats, and cleared when it hides them. */
  wants = false;
  readonly bucket: TokenBucket;

  constructor(now: () => number) {
    this.bucket = new TokenBucket(PER_SECOND, BURST, now);
  }
}

export interface PlaymatPeer {
  send(msg: ServerMsg): void;
  readonly playmat: PlaymatSocket;
}

/** One room's mats by seat. `peers` is the room's live seat -> connection map. */
export class RoomPlaymats {
  private readonly mats = new Map<number, Playmat>();
  /** Picture text this room holds, all of it counted in the budget too. */
  private used = 0;

  constructor(
    private readonly budget: PlaymatBudget,
    private readonly peers: ReadonlyMap<number, unknown>,
    private readonly spectators: ReadonlySet<unknown> = new Set(),
  ) {}

  /** A `playmat` message from a spectator: they are shown the mats and have none of their own. */
  watch(peer: PlaymatPeer, m: Record<string, unknown>): { error: string; abuse: boolean } | null {
    if (!peer.playmat.bucket.take()) return { error: 'Too many playmat changes; wait a moment.', abuse: true };
    if (typeof m.hideOthers !== 'boolean') return { error: 'Malformed playmat message.', abuse: true };
    this.subscribe(peer, m.hideOthers, null);
    return null;
  }

  /** Keeps whether this connection wants the others' mats, and sends them all when it starts to. */
  private subscribe(peer: PlaymatPeer, hideOthers: boolean, seat: number | null): void {
    const subscribed = peer.playmat.wants;
    peer.playmat.wants = !hideOthers;
    if (!subscribed && peer.playmat.wants) {
      for (const [other, stored] of this.mats) if (other !== seat) peer.send({ t: 'playmat', seat: other, mat: stored });
    }
  }

  /** A `playmat` message from the player in `seat`. Returns why it was refused, or null. */
  receive(seat: number, peer: PlaymatPeer, m: Record<string, unknown>): { error: string; abuse: boolean } | null {
    if (!peer.playmat.bucket.take()) return { error: 'Too many playmat changes; wait a moment.', abuse: true };
    if (typeof m.hideOthers !== 'boolean') return { error: 'Malformed playmat message.', abuse: true };
    let mat: Playmat | null | undefined;
    if (m.mat !== undefined) {
      mat = m.mat === null ? null : parsePlaymat(m.mat);
      if (m.mat !== null && mat === null) return { error: 'That playmat was not accepted (a picture up to 256 KB, or a moving GIF or WebP up to 4 MB).', abuse: true };
    }

    this.subscribe(peer, m.hideOthers, seat);
    return mat === undefined ? null : this.lay(seat, mat, peer);
  }

  /** The host's `playmat` message for the computer player in `seat` (the room has checked both). */
  place(seat: number, host: PlaymatPeer, value: unknown): { error: string; abuse: boolean } | null {
    if (!host.playmat.bucket.take()) return { error: 'Too many playmat changes; wait a moment.', abuse: true };
    const mat = value === null ? null : parsePlaymat(value);
    if (value !== null && mat === null) return { error: 'That playmat was not accepted (a picture up to 256 KB, or a moving GIF or WebP up to 4 MB).', abuse: true };
    return this.lay(seat, mat);
  }

  private lay(seat: number, mat: Playmat | null, owner?: PlaymatPeer): { error: string; abuse: boolean } | null {
    const before = this.mats.get(seat);
    if (before === undefined && mat === null) return null;
    const [was, now] = [sizeOf(before), sizeOf(mat ?? undefined)];
    if (now > was && this.used - was + now > this.budget.perRoom) {
      return { error: 'This room has no room for more playmat pictures. Choose a built-in mat instead.', abuse: false };
    }
    if (!this.budget.swap(was, now)) {
      return { error: 'The server has no room for more playmat pictures right now. Choose a built-in mat instead.', abuse: false };
    }
    this.used += now - was;
    if (mat) this.mats.set(seat, mat);
    else this.mats.delete(seat);
    this.tell({ t: 'playmat', seat, mat }, owner);
    return null;
  }

  /** A seat with nobody behind it (the computer player) is given a built-in mat. */
  give(seat: number, mat: Playmat): void {
    this.mats.set(seat, mat);
    this.tell({ t: 'playmat', seat, mat });
  }

  /** `seat` was freed: its mat goes and the later ones move down, here and on every screen. */
  removeSeat(seat: number): void {
    this.giveBack(sizeOf(this.mats.get(seat)));
    closeGap(this.mats, seat);
    this.tell({ t: 'playmat', seat, mat: null, removed: true });
  }

  /** The room is going away, or nobody in it is connected: its mats and their memory go, but for `keep`'s. */
  clear(keep: readonly number[] = []): void {
    for (const [seat, mat] of [...this.mats]) {
      if (keep.includes(seat)) continue;
      this.giveBack(sizeOf(mat));
      this.mats.delete(seat);
    }
  }

  private giveBack(bytes: number): void {
    this.budget.swap(bytes, 0);
    this.used -= bytes;
  }

  private tell(msg: ServerMsg, except?: PlaymatPeer): void {
    for (const holder of [...this.peers.values(), ...this.spectators]) {
      const peer = holder as PlaymatPeer;
      if (peer !== except && peer.playmat?.wants) peer.send(msg);
    }
  }
}
