// The Marble Race tables: up to four seats each, held in memory only. Works like the billiards hall.
import { BETS, MARBLE_SEATS, MOST_MARBLES, isPlayerId, marbleBet, marbleLength, type MarbleClientMsg, type MarbleLength, type MarbleServerMsg } from '@proxytable/shared';
import { POOL_TABLE_TTL_MS, type PoolTimers } from './pool.js';

export interface MarbleSocket {
  send(msg: MarbleServerMsg): unknown;
}

export const MAX_MARBLE_TABLES = 20;

interface Seat {
  playerId: string;
  /** What its owner's app alone knows: the id is seen by others, so it does not prove who is back. */
  key?: string;
  name: string;
  marble: number;
  bet: number;
  ready: boolean;
  conn: MarbleSocket | null;
}

interface Table<T> {
  id: string;
  seats: (Seat | null)[];
  marbles: number;
  length: MarbleLength;
  timer: T | undefined;
}

export class MarbleHall<T> {
  private readonly tables = new Map<string, Table<T>>();
  private readonly watching = new Set<MarbleSocket>();
  private readonly at = new Map<MarbleSocket, { table: Table<T>; seat: number }>();
  private made = 0;

  constructor(private readonly timers: PoolTimers<T>, private readonly random: () => number = Math.random) {}

  /** Returns false for a message that is not one, for the caller to count against the sender. */
  handle(conn: MarbleSocket, raw: unknown): boolean {
    const m = raw as Partial<Record<string, unknown>> & { a?: MarbleClientMsg['a'] };
    const refuse = (text: string): boolean => (conn.send({ t: 'marbleError', text }), true);
    if (m.a === 'list') {
      this.watching.add(conn);
      conn.send({ t: 'marbleTables', tables: this.list() });
      return true;
    }
    if (m.a === 'leave') return this.close(conn, true), true;
    if (m.a === 'open' || m.a === 'sit') {
      const name = typeof m.name === 'string' ? m.name.trim().slice(0, 24) : '';
      const { playerId } = m;
      const key = typeof m.key === 'string' ? m.key.slice(0, 64) : undefined;
      if (!name || !isPlayerId(playerId) || !key) return false;
      if (this.at.has(conn)) return refuse('You are already at a table.');
      let table: Table<T> | undefined;
      let seat = 0;
      if (m.a === 'open') {
        if (this.tables.size >= MAX_MARBLE_TABLES) return refuse('Every table is taken. Try again later.');
        const id = `m${++this.made}-${Math.floor(this.random() * 36 ** 4).toString(36)}`;
        table = { id, seats: Array<null>(MARBLE_SEATS).fill(null), marbles: 10, length: 'short', timer: undefined };
        this.tables.set(id, table);
      } else {
        table = typeof m.table === 'string' ? this.tables.get(m.table) : undefined;
        if (!table) return refuse('That table is gone.');
        seat = table.seats.findIndex((s) => s?.playerId === playerId);
        if (seat >= 0 && table.seats[seat]!.key !== key) return refuse('That seat is someone else’s.');
        if (seat < 0) seat = table.seats.indexOf(null);
        if (seat < 0) return refuse('That table is full.');
      }
      const had = table.seats[seat];
      if (had) {
        if (had.conn) this.at.delete(had.conn);
        had.name = name;
      } else {
        // Everyone seated needs a marble of their own.
        const taken = table.seats.filter(Boolean).length + 1;
        if (taken > table.marbles) this.resize(table, taken);
        table.seats[seat] = { playerId, key, name, marble: this.free(table, 1), bet: BETS[1], ready: false, conn: null };
      }
      this.timers.clearTimeout(table.timer);
      table.timer = undefined;
      this.watching.delete(conn);
      table.seats[seat]!.conn = conn;
      this.at.set(conn, { table, seat });
      this.tell(table);
      this.publish();
      return true;
    }
    const mine = this.at.get(conn);
    if (m.a !== 'set' && m.a !== 'pick' && m.a !== 'ready') return false;
    if (!mine) return refuse('You are not at a table.');
    const { table } = mine;
    const me = table.seats[mine.seat]!;
    if (m.a === 'set') {
      const seated = table.seats.filter(Boolean).length;
      const length = marbleLength(m.length);
      const marbles = m.marbles as number;
      if (!length || !Number.isInteger(marbles) || marbles < Math.max(2, seated) || marbles > MOST_MARBLES) return refuse('That race cannot be set up.');
      if (marbles === table.marbles && length.id === table.length) return true;
      table.length = length.id;
      this.resize(table, marbles);
    } else if (m.a === 'pick') {
      const marble = m.marble as number;
      const bet = m.bet as number;
      if (!Number.isInteger(marble) || marble < 1 || marble > table.marbles || !marbleBet(bet, table.marbles)) return refuse('That pick cannot be made.');
      if (table.seats.some((s) => s && s !== me && s.marble === marble)) return refuse('Someone else has that marble.');
      me.marble = marble;
      me.bet = bet;
      me.ready = false;
    } else {
      me.ready = m.ready === true;
      if (this.allReady(table)) return this.go(table), true;
    }
    this.tell(table);
    return true;
  }

  /** The connection is gone, or (`left`) its player got up from the table. */
  close(conn: MarbleSocket, left = false): void {
    this.watching.delete(conn);
    const mine = this.at.get(conn);
    if (!mine) return;
    this.at.delete(conn);
    const { table, seat } = mine;
    if (left) table.seats[seat] = null;
    else {
      table.seats[seat]!.conn = null;
      table.seats[seat]!.ready = false;
    }
    if (table.seats.every((s) => !s)) this.drop(table);
    else {
      if (table.seats.every((s) => !s?.conn)) table.timer = this.timers.setTimeout(() => this.drop(table), POOL_TABLE_TTL_MS);
      if (this.allReady(table)) this.go(table);
      else this.tell(table);
    }
    this.publish();
  }

  private allReady(table: Table<T>): boolean {
    const seated = table.seats.filter((s): s is Seat => !!s);
    return seated.length >= 2 && seated.every((s) => s.ready && s.conn);
  }

  /** A new number of marbles: every ready is taken back, and no pick or bet is left that it does not allow. */
  private resize(table: Table<T>, marbles: number): void {
    table.marbles = marbles;
    for (const s of table.seats) {
      if (!s) continue;
      s.ready = false;
      // A marble that is no longer in the race is swapped for a free one.
      if (s.marble > marbles) s.marble = this.free(table, 1);
      if (!marbleBet(s.bet, marbles)) s.bet = BETS[1];
    }
  }

  /** Everyone is ready: the same seed to all, and ready starts over for the next race. */
  private go(table: Table<T>): void {
    const seed = Math.floor(this.random() * 2 ** 32);
    const players = table.seats.flatMap((s, seat) => (s ? [{ seat, name: s.name, marble: s.marble, bet: s.bet }] : []));
    for (const s of table.seats) {
      if (!s) continue;
      s.ready = false;
      s.conn?.send({ t: 'marbleGo', seed, marbles: table.marbles, length: table.length, players });
    }
    this.tell(table);
  }

  /** The first marble from `from` that nobody has. */
  private free(table: Table<T>, from: number): number {
    let marble = from;
    while (table.seats.some((s) => s?.marble === marble)) marble += 1;
    return marble;
  }

  private drop(table: Table<T>): void {
    this.timers.clearTimeout(table.timer);
    this.tables.delete(table.id);
    this.publish();
  }

  private list(): { id: string; names: string[] }[] {
    return [...this.tables.values()].map((t) => ({ id: t.id, names: t.seats.map((s) => s?.name ?? '') }));
  }

  private publish(): void {
    for (const conn of this.watching) conn.send({ t: 'marbleTables', tables: this.list() });
  }

  private tell(table: Table<T>): void {
    const players = table.seats.map((s) => (s ? { name: s.name, marble: s.marble, bet: s.bet, ready: s.ready, here: !!s.conn } : null));
    table.seats.forEach((s, seat) => {
      s?.conn?.send({ t: 'marbleTable', id: table.id, seat, marbles: table.marbles, length: table.length, players });
    });
  }
}
