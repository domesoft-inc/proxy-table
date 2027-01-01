// The Bookie Zone: the two minutes between everyone being ready and the first hand, when bets are placed.
// The server knows nothing of the bets, which each player's own app keeps. It holds the clock, who
// is done, and what each player's app tells of their deck and earlier games for the odds (numbers
// only, shared/progress/scout.ts). Kept free of Node APIs, because it runs in the browser too.
import { SCOUT_LETTERS, normalizeScout, type BookieMsg, type Scout, type ServerMsg } from '@proxytable/shared';
import type { TimerId, Timers } from './clock.js';
import type { Peer } from './rooms.js';

/** What the zone needs of its room. */
export interface BookieRoom {
  /** The seats, each with its connection: undefined while away, null for a computer player. */
  seats(): (Peer | null | undefined)[];
  /** Betting is over: deal. */
  start(): void;
  broadcast(): void;
}

export class RoomBookie {
  /** The host has it switched on. */
  on = true;
  private timer: TimerId | undefined;
  /** While it is open: when it closes, and the connections that are done. */
  private open: { until: number; seats: number; locked: Set<Peer>; skipped: Set<Peer> } | null = null;
  private readonly scouts = new WeakMap<Peer, Scout>();
  /** What the host's app told of the decks it gave the computer players. */
  private readonly botScouts = new Map<number, Scout>();
  /** Counts the changes; each connection is told of each once. */
  private version = 0;
  private readonly told = new WeakMap<Peer, number>();
  private sheet: ServerMsg | null = null;

  constructor(
    private readonly room: BookieRoom,
    private readonly timers: Timers,
    private readonly now: () => number,
    /** How long it stays open; 0: this server has none. */
    private readonly ms: number,
    /** How few people it opens for. */
    private readonly fewest: number,
  ) {}

  /** For the standing `room` message; absent where there is no zone at all. */
  get info(): { betting?: { on: boolean } } {
    return this.ms > 0 ? { betting: { on: this.on } } : {};
  }

  get isOpen(): boolean {
    return this.open !== null;
  }

  private get people(): Peer[] {
    return this.room.seats().filter((p): p is Peer => !!p);
  }

  /** Everyone is ready: opens the zone, or says that the game can start right away. */
  enter(): boolean {
    if (this.ms <= 0 || !this.on || this.people.length < this.fewest) return false;
    this.open = { until: this.now() + this.ms, seats: this.room.seats().length, locked: new Set(), skipped: new Set() };
    this.timer = this.timers.setTimeout(() => {
      this.finish();
      this.room.broadcast();
    }, this.ms);
    this.changed();
    return true;
  }

  /** Back to the waiting room, or on to the game. */
  close(): void {
    if (!this.open) return;
    this.timers.clearTimeout(this.timer);
    this.timer = undefined;
    this.open = null;
    this.changed();
  }

  private finish(): void {
    this.close();
    // With nobody here there is nobody to deal to.
    if (this.people.length > 0) this.room.start();
  }

  /** Someone came, went or is done: closes when the table is another one, and deals once everybody here is done. */
  sync(): void {
    if (!this.open) return;
    const { seats, locked, skipped } = this.open;
    const people = this.people;
    // Whoever comes back on a new connection has to say so again, and the others are to see that.
    const gone = [...locked, ...skipped].filter((p) => !people.includes(p));
    for (const p of gone) {
      locked.delete(p);
      skipped.delete(p);
    }
    if (gone.length) this.changed();
    if (this.room.seats().length !== seats) this.close();
    else if (people.length > 0 && people.every((p) => locked.has(p) || skipped.has(p))) this.finish();
  }

  /** A player's word. The line for the log when there is one, `refused` in words for them, or null. */
  take(seat: number, peer: Peer, m: Record<string, unknown>, started: boolean): { refused: string } | { skipped: true } | null {
    const op = m.op as BookieMsg['op'];
    if (this.ms <= 0 || started) return null;
    switch (op) {
      case 'on':
      case 'off':
        if (seat !== 0) return { refused: 'Only the host (the first seat) can switch the Bookie Zone on or off.' };
        if (!this.open) this.on = op === 'on';
        return null;
      case 'scout': {
        const about = m.seat === undefined ? seat : m.seat;
        if (JSON.stringify(m.scout ?? null).length > SCOUT_LETTERS) return { refused: 'That is too much to tell the bookie.' };
        const scout = normalizeScout(m.scout);
        if (about === seat) this.scouts.set(peer, scout);
        else if (seat === 0 && typeof about === 'number' && this.room.seats()[about] === null) this.botScouts.set(about, scout);
        else return { refused: 'You can only tell the bookie about yourself.' };
        this.sheet = null;
        return null;
      }
      case 'lock':
      case 'unlock':
      case 'skip': {
        if (!this.open) return null;
        const { locked, skipped } = this.open;
        const again = op === 'skip' && skipped.has(peer);
        locked.delete(peer);
        skipped.delete(peer);
        if (op === 'lock') locked.add(peer);
        if (op === 'skip') skipped.add(peer);
        this.changed();
        return op === 'skip' && !again ? { skipped: true } : null;
      }
      default:
        return { refused: 'Malformed message.' };
    }
  }

  /** A seat was freed before the start, so those after it move down one. */
  removeSeat(seat: number): void {
    const moved = [...this.botScouts].filter(([s]) => s !== seat).map(([s, scout]) => [s > seat ? s - 1 : s, scout] as const);
    this.botScouts.clear();
    for (const [s, scout] of moved) this.botScouts.set(s, scout);
    this.sheet = null;
  }

  private changed(): void {
    this.version += 1;
    this.sheet = null;
  }

  /** Tells this connection how the zone stands, if it has not heard. */
  tell(peer: Peer): void {
    if (this.ms <= 0 || this.version === this.told.get(peer)) return;
    this.told.set(peer, this.version);
    const open = this.open;
    const which = (done: ReadonlySet<Peer>): number[] => this.room.seats().flatMap((p, seat) => (p && done.has(p) ? [seat] : []));
    peer.send({ t: 'bookie', open: open && { ms: Math.max(0, open.until - this.now()), locked: which(open.locked), skipped: which(open.skipped) } });
  }

  /** What is known of each seat, while bets are taken: the same object for as long as it says the same. */
  scouting(): ServerMsg | null {
    if (!this.open) return null;
    return (this.sheet ??= { t: 'scouts', scouts: this.room.seats().map((p, seat) => (p === null ? this.botScouts.get(seat) : p && this.scouts.get(p)) ?? null) });
  }
}
