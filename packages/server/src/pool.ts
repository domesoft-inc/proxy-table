// The billiards tables: two to four seats each, held in memory only. The server works out every shot.
import { POOL_SEATS, isPlayerId, rack, readAim, shoot, type PoolClientMsg, type PoolServerMsg, type PoolState, type PoolTableInfo } from '@proxytable/shared';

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
  /** What its owner's app alone knows: the id is seen by others, so it does not prove who is back. */
  key?: string;
  name: string;
  conn: PoolSocket | null;
}

interface Table<T> {
  id: string;
  /** By seat: even seats are one side, odd the other. */
  seats: (Seat | null)[];
  /** The seat that shot last for each side (-1: none yet), for whose turn it is between partners. */
  last: [number, number];
  state: PoolState;
  /** Who broke last: the other one does next. */
  breaker: 0 | 1;
  timer: T | undefined;
}

export class PoolHall<T> {
  private readonly tables = new Map<string, Table<T>>();
  /** Looking at the list of tables. */
  private readonly watching = new Set<PoolSocket>();
  private readonly at = new Map<PoolSocket, { table: Table<T>; seat: number }>();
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
      const key = typeof m.key === 'string' ? m.key.slice(0, 64) : undefined;
      if (!name || !isPlayerId(playerId) || !key) return false;
      if (this.at.has(conn)) return refuse('You are already at a table.');
      if (m.a === 'open') {
        if (this.tables.size >= MAX_POOL_TABLES) return refuse('Every table is taken. Try again later.');
        const id = `t${++this.made}-${Math.floor(this.random() * 36 ** 4).toString(36)}`;
        const table: Table<T> = { id, seats: [{ playerId, key, name, conn: null }, ...Array<null>(POOL_SEATS - 1).fill(null)], last: [-1, -1], state: rack(0), breaker: 0, timer: undefined };
        this.tables.set(id, table);
        this.sit(conn, table, 0);
        return true;
      }
      const table = typeof m.table === 'string' ? this.tables.get(m.table) : undefined;
      if (!table) return refuse('That table is gone.');
      // Back to your own seat, else the first empty one.
      let seat = table.seats.findIndex((s) => s?.playerId === playerId);
      if (seat >= 0 && table.seats[seat]!.key !== key) return refuse('That seat is someone else’s.');
      if (seat < 0) {
        seat = table.seats.indexOf(null);
        if (seat < 0) return refuse('That table is full.');
        table.seats[seat] = { playerId, key, name, conn: null };
      }
      const old = table.seats[seat]!.conn;
      if (old) this.at.delete(old);
      table.seats[seat]!.name = name;
      this.sit(conn, table, seat);
      return true;
    }
    const mine = this.at.get(conn);
    if (m.a === 'shot') {
      if (!mine) return refuse('You are not at a table.');
      const { table, seat } = mine;
      if (!this.playable(table)) return refuse('Wait for someone to play against.');
      if (this.shooter(table) !== seat) return refuse('It is not your shot.');
      const shot = { vx: m.vx as number, vy: m.vy as number, ...(m.x === undefined ? {} : { x: m.x as number, y: m.y as number }) };
      const from = table.state.balls;
      const next = shoot(table.state, shot);
      if (!next) return refuse('That shot cannot be made.');
      table.last[table.state.turn] = seat;
      table.state = next;
      this.tell(table, { ...shot, from });
      return true;
    }
    if (m.a === 'aim') {
      // Too late or out of turn is no fault of the sender's: the table moved on while it was on its way.
      if (!mine || this.shooter(mine.table) !== mine.seat || mine.table.state.winner !== null) return true;
      const aim = readAim(m.aim);
      for (const s of mine.table.seats) if (s?.conn && s.conn !== conn) s.conn.send({ t: 'poolAim', seat: mine.seat, aim });
      return true;
    }
    if (m.a === 'again') {
      if (!mine || mine.table.state.winner === null) return refuse('The game is not over.');
      mine.table.breaker = mine.table.breaker === 0 ? 1 : 0;
      mine.table.state = rack(mine.table.breaker);
      mine.table.last = [-1, -1];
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
    // Getting up frees the seat for someone else; a dropped line keeps it.
    if (left) table.seats[seat] = null;
    else table.seats[seat]!.conn = null;
    const empty = table.seats.every((s) => !s?.conn);
    if (table.seats.every((s) => !s)) this.drop(table);
    else {
      if (empty) table.timer = this.timers.setTimeout(() => this.drop(table), POOL_TABLE_TTL_MS);
      this.tell(table);
    }
    this.publish();
  }

  /** Someone sits on each side. */
  private playable(table: Table<T>): boolean {
    return [0, 1].every((side) => table.seats.some((s, i) => s && i % 2 === side));
  }

  /** Whose shot it is: the side's players in turn, passing over one who is not connected. */
  private shooter(table: Table<T>): number {
    const side = table.state.turn;
    const members = table.seats.flatMap((s, i) => (s && i % 2 === side ? [i] : []));
    if (!members.length) return side;
    const after = members.findIndex((i) => i > table.last[side]!);
    const from = after < 0 ? 0 : after;
    const order = [...members.slice(from), ...members.slice(0, from)];
    return order.find((i) => table.seats[i]!.conn) ?? order[0]!;
  }

  private sit(conn: PoolSocket, table: Table<T>, seat: number): void {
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

  private names(table: Table<T>): string[] {
    return table.seats.map((s) => s?.name ?? '');
  }

  private list(): PoolTableInfo[] {
    return [...this.tables.values()].map((t) => ({ id: t.id, names: this.names(t) }));
  }

  private publish(): void {
    for (const conn of this.watching) conn.send({ t: 'poolTables', tables: this.list() });
  }

  private tell(table: Table<T>, shot?: Extract<PoolServerMsg, { t: 'poolTable' }>['shot']): void {
    const here = table.seats.map((s) => !!s?.conn);
    const shooter = this.shooter(table);
    table.seats.forEach((s, seat) => {
      s?.conn?.send({ t: 'poolTable', id: table.id, seat, names: this.names(table), here, shooter, state: table.state, aims: true, ...(shot ? { shot } : {}) });
    });
  }
}
