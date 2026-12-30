// The billiards tables: two seats each, held in memory only. The server works out every shot.
import { isPlayerId, rack, shoot, type PoolClientMsg, type PoolServerMsg, type PoolState, type PoolTableInfo } from '@proxytable/shared';

export interface PoolSocket {
  send(msg: PoolServerMsg): unknown;
}

export interface PoolTimers<T> {
  setTimeout(run: () => void, ms: number): T;
  clearTimeout(id: T | undefined): void;
}

export const MAX_POOL_TABLES = 20;
/** How long a table nobody is connected to is kept, so a dropped line does not lose the game. */
export const POOL_TABLE_TTL_MS = 5 * 60_000;
const MAX_NAME = 24;

interface Seat {
  playerId: string;
  name: string;
  conn: PoolSocket | null;
}

interface Table<T> {
  id: string;
  seats: [Seat, Seat | null];
  state: PoolState;
  /** Who broke last: the other one does next. */
  breaker: 0 | 1;
  timer: T | undefined;
}

export class PoolHall<T> {
  private readonly tables = new Map<string, Table<T>>();
  /** Looking at the list of tables. */
  private readonly watching = new Set<PoolSocket>();
  private readonly at = new Map<PoolSocket, { table: Table<T>; seat: 0 | 1 }>();
  private made = 0;

  constructor(private readonly timers: PoolTimers<T>, private readonly random: () => number = Math.random) {}

  /** Returns false for a message that is not one, for the caller to count against the sender. */
  handle(conn: PoolSocket, raw: unknown): boolean {
    const m = raw as Partial<Record<string, unknown>> & { a?: PoolClientMsg['a'] };
    const refuse = (text: string): boolean => (conn.send({ t: 'poolError', text }), true);
    if (m.a === 'list') {
      this.watching.add(conn);
      conn.send({ t: 'poolTables', tables: this.list() });
      return true;
    }
    if (m.a === 'leave') return this.close(conn, true), true;
    if (m.a === 'open' || m.a === 'sit') {
      const name = typeof m.name === 'string' ? m.name.trim().slice(0, MAX_NAME) : '';
      const { playerId } = m;
      if (!name || !isPlayerId(playerId)) return false;
      if (this.at.has(conn)) return refuse('You are already at a table.');
      if (m.a === 'open') {
        if (this.tables.size >= MAX_POOL_TABLES) return refuse('Every table is taken. Try again later.');
        const id = `t${++this.made}-${Math.floor(this.random() * 36 ** 4).toString(36)}`;
        const table: Table<T> = { id, seats: [{ playerId, name, conn: null }, null], state: rack(0), breaker: 0, timer: undefined };
        this.tables.set(id, table);
        this.sit(conn, table, 0);
        return true;
      }
      const table = typeof m.table === 'string' ? this.tables.get(m.table) : undefined;
      if (!table) return refuse('That table is gone.');
      // Back to your own seat, else the empty one.
      let seat = table.seats.findIndex((s) => s?.playerId === playerId) as -1 | 0 | 1;
      if (seat < 0) {
        if (table.seats[1]) return refuse('That table is full.');
        table.seats[1] = { playerId, name, conn: null };
        seat = 1;
      }
      const old = table.seats[seat as 0 | 1]!.conn;
      if (old) this.at.delete(old);
      table.seats[seat as 0 | 1]!.name = name;
      this.sit(conn, table, seat as 0 | 1);
      return true;
    }
    const mine = this.at.get(conn);
    if (m.a === 'shot') {
      if (!mine) return refuse('You are not at a table.');
      const { table, seat } = mine;
      if (!table.seats[1]) return refuse('Wait for someone to sit down.');
      if (table.state.turn !== seat) return refuse('It is not your shot.');
      const shot = { vx: m.vx as number, vy: m.vy as number, ...(m.x === undefined ? {} : { x: m.x as number, y: m.y as number }) };
      const from = table.state.balls;
      const next = shoot(table.state, shot);
      if (!next) return refuse('That shot cannot be made.');
      table.state = next;
      this.tell(table, { ...shot, from });
      return true;
    }
    if (m.a === 'again') {
      if (!mine || mine.table.state.winner === null) return refuse('The game is not over.');
      mine.table.breaker = mine.table.breaker === 0 ? 1 : 0;
      mine.table.state = rack(mine.table.breaker);
      this.tell(mine.table);
      return true;
    }
    return false;
  }

  /** The connection is gone, or (`left`) its player got up from the table. */
  close(conn: PoolSocket, left = false): void {
    this.watching.delete(conn);
    const mine = this.at.get(conn);
    if (!mine) return;
    this.at.delete(conn);
    const { table, seat } = mine;
    table.seats[seat]!.conn = null;
    const empty = table.seats.every((s) => !s?.conn);
    // Nobody left who means to come back: an unstarted table, or both got up.
    if (left && empty) this.drop(table);
    else {
      if (empty) table.timer = this.timers.setTimeout(() => this.drop(table), POOL_TABLE_TTL_MS);
      this.tell(table);
    }
    this.publish();
  }

  private sit(conn: PoolSocket, table: Table<T>, seat: 0 | 1): void {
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

  private names(table: Table<T>): [string, string] {
    return [table.seats[0].name, table.seats[1]?.name ?? ''];
  }

  private list(): PoolTableInfo[] {
    return [...this.tables.values()].map((t) => ({ id: t.id, names: this.names(t) }));
  }

  private publish(): void {
    for (const conn of this.watching) conn.send({ t: 'poolTables', tables: this.list() });
  }

  private tell(table: Table<T>, shot?: Extract<PoolServerMsg, { t: 'poolTable' }>['shot']): void {
    const here: [boolean, boolean] = [!!table.seats[0].conn, !!table.seats[1]?.conn];
    table.seats.forEach((s, seat) => {
      s?.conn?.send({ t: 'poolTable', id: table.id, seat: seat as 0 | 1, names: this.names(table), here, state: table.state, ...(shot ? { shot } : {}) });
    });
  }
}
