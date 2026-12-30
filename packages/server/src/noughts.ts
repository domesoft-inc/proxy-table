// The tic-tac-toe tables: two seats each, held in memory only. Works like the billiards hall.
import { blankNoughts, isPlayerId, outcome, play, toMove, type Mark, type Noughts, type NoughtsClientMsg, type NoughtsServerMsg } from '@proxytable/shared';
import { POOL_TABLE_TTL_MS, type PoolTimers } from './pool.js';

export interface NoughtsSocket {
  send(msg: NoughtsServerMsg): unknown;
}

export const MAX_NOUGHTS_TABLES = 20;

interface Seat {
  playerId: string;
  /** What its owner's app alone knows: the id is seen by others, so it does not prove who is back. */
  key?: string;
  name: string;
  conn: NoughtsSocket | null;
}

interface Table<T> {
  id: string;
  seats: (Seat | null)[];
  board: Noughts;
  /** The seat that plays X, and so goes first: it swaps each game. */
  first: 0 | 1;
  timer: T | undefined;
}

export class NoughtsHall<T> {
  private readonly tables = new Map<string, Table<T>>();
  private readonly watching = new Set<NoughtsSocket>();
  private readonly at = new Map<NoughtsSocket, { table: Table<T>; seat: number }>();
  private made = 0;

  constructor(private readonly timers: PoolTimers<T>, private readonly random: () => number = Math.random) {}

  /** Returns false for a message that is not one, for the caller to count against the sender. */
  handle(conn: NoughtsSocket, raw: unknown): boolean {
    const m = raw as Partial<Record<string, unknown>> & { a?: NoughtsClientMsg['a'] };
    const refuse = (text: string): boolean => (conn.send({ t: 'tttError', text }), true);
    if (m.a === 'list') {
      this.watching.add(conn);
      conn.send({ t: 'tttTables', tables: this.list() });
      return true;
    }
    if (m.a === 'leave') return this.close(conn, true), true;
    if (m.a === 'open' || m.a === 'sit') {
      const name = typeof m.name === 'string' ? m.name.trim().slice(0, 24) : '';
      const { playerId } = m;
      const key = typeof m.key === 'string' ? m.key.slice(0, 64) : undefined;
      if (!name || !isPlayerId(playerId) || !key) return false;
      if (this.at.has(conn)) return refuse('You are already at a table.');
      if (m.a === 'open') {
        if (this.tables.size >= MAX_NOUGHTS_TABLES) return refuse('Every table is taken. Try again later.');
        const id = `n${++this.made}-${Math.floor(this.random() * 36 ** 4).toString(36)}`;
        const table: Table<T> = { id, seats: [{ playerId, key, name, conn: null }, null], board: blankNoughts(), first: 0, timer: undefined };
        this.tables.set(id, table);
        this.sit(conn, table, 0);
        return true;
      }
      const table = typeof m.table === 'string' ? this.tables.get(m.table) : undefined;
      if (!table) return refuse('That table is gone.');
      let seat = table.seats.findIndex((s) => s?.playerId === playerId);
      if (seat >= 0 && table.seats[seat]!.key !== key) return refuse('That seat is someone else’s.');
      if (seat < 0) {
        seat = table.seats.indexOf(null);
        if (seat < 0) return refuse('That table is full.');
        table.seats[seat] = { playerId, key, name, conn: null };
        // Someone new starts a fresh game.
        table.board = blankNoughts();
      }
      const old = table.seats[seat]!.conn;
      if (old) this.at.delete(old);
      table.seats[seat]!.name = name;
      this.sit(conn, table, seat);
      return true;
    }
    const mine = this.at.get(conn);
    if (m.a === 'play') {
      if (!mine) return refuse('You are not at a table.');
      const { table, seat } = mine;
      if (table.seats.some((s) => !s)) return refuse('Wait for someone to play against.');
      if (this.mark(table, seat) !== toMove(table.board)) return refuse('It is not your turn.');
      const next = play(table.board, m.at as number);
      if (!next) return refuse('That move cannot be made.');
      table.board = next;
      this.tell(table);
      return true;
    }
    if (m.a === 'again') {
      if (!mine || !outcome(mine.table.board)) return refuse('The game is not over.');
      mine.table.first = mine.table.first === 0 ? 1 : 0;
      mine.table.board = blankNoughts();
      this.tell(mine.table);
      return true;
    }
    return false;
  }

  /** The connection is gone, or (`left`) its player got up from the table. */
  close(conn: NoughtsSocket, left = false): void {
    this.watching.delete(conn);
    const mine = this.at.get(conn);
    if (!mine) return;
    this.at.delete(conn);
    const { table, seat } = mine;
    if (left) table.seats[seat] = null;
    else table.seats[seat]!.conn = null;
    if (table.seats.every((s) => !s)) this.drop(table);
    else {
      if (table.seats.every((s) => !s?.conn)) table.timer = this.timers.setTimeout(() => this.drop(table), POOL_TABLE_TTL_MS);
      this.tell(table);
    }
    this.publish();
  }

  private mark(table: Table<T>, seat: number): Mark {
    return seat === table.first ? 'X' : 'O';
  }

  private sit(conn: NoughtsSocket, table: Table<T>, seat: number): void {
    this.timers.clearTimeout(table.timer);
    table.timer = undefined;
    this.watching.delete(conn);
    table.seats[seat]!.conn = conn;
    this.at.set(conn, { table, seat });
    this.tell(table);
    this.publish();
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
    for (const conn of this.watching) conn.send({ t: 'tttTables', tables: this.list() });
  }

  private tell(table: Table<T>): void {
    const names = table.seats.map((s) => s?.name ?? '');
    const here = table.seats.map((s) => !!s?.conn);
    table.seats.forEach((s, seat) => {
      s?.conn?.send({ t: 'tttTable', id: table.id, seat, mark: this.mark(table, seat), names, here, board: table.board });
    });
  }
}
