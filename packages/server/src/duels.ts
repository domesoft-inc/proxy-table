// The two-player tables for Battleship and air hockey, held in memory only. Works like the other
// halls, but the game itself is played here.
import {
  RINK, allSunk, fleetOf, holds, isPlayerId, newRink, rinkWinner, runRink, sunkShips,
  type DuelClientMsg, type DuelGame, type DuelServerMsg, type Point, type Rink, type Ship,
} from '@proxytable/shared';
import { POOL_TABLE_TTL_MS, type PoolTimers } from './pool.js';

export interface DuelSocket {
  send(msg: DuelServerMsg): unknown;
}

export const MAX_DUEL_TABLES = 30;
export const RINK_TICK_MS = 33;

interface Seat {
  /** The last game finished in this seat. */
  last?: { match: number; won: boolean };
  playerId: string;
  /** What its owner's app alone knows: the id is seen by others, so it does not prove who is back. */
  key?: string;
  name: string;
  ready: boolean;
  fleet: Ship[];
  /** Placed for the next game: the finished one is still on show with its own. */
  next?: Ship[];
  /** Where this player has shot. */
  shots: number[];
  target: Point;
  conn: DuelSocket | null;
}

interface Table<T> {
  id: string;
  game: DuelGame;
  seats: [Seat | null, Seat | null];
  phase: 'setup' | 'playing' | 'over';
  match: number;
  wager: number;
  turn: 0 | 1;
  winner: 0 | 1 | null;
  rink: Rink;
  clock: T | undefined;
  idle: T | undefined;
  at: number;
}

const home = (seat: number): Point => ({ x: RINK.width / 2, y: seat === 0 ? RINK.height - 80 : 80 });

export class DuelHall<T> {
  private readonly tables = new Map<string, Table<T>>();
  private readonly watching = new Map<DuelSocket, DuelGame>();
  private readonly at = new Map<DuelSocket, { table: Table<T>; seat: 0 | 1 }>();
  private made = 0;

  constructor(
    private readonly timers: PoolTimers<T>,
    private readonly now: () => number = Date.now,
    private readonly random: () => number = Math.random,
  ) {}

  /** Returns false for a message that is not one, for the caller to count against the sender. */
  handle(conn: DuelSocket, raw: unknown): boolean {
    const m = raw as Partial<Record<string, unknown>> & { a?: DuelClientMsg['a'] };
    const refuse = (text: string): boolean => (conn.send({ t: 'duelError', text }), true);
    const game = m.game === 'battleship' || m.game === 'airhockey' ? m.game : null;
    if (m.a === 'list') {
      if (!game) return false;
      this.watching.set(conn, game);
      conn.send({ t: 'duelTables', game, tables: this.list(game) });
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
      let seat: 0 | 1 = 0;
      if (m.a === 'open') {
        if (!game) return false;
        if (this.tables.size >= MAX_DUEL_TABLES) return refuse('Every table is taken. Try again later.');
        // The game's letter first, so a client with a stake can tell which game to sit back down at.
        const id = `${game[0]}${++this.made}-${Math.floor(this.random() * 36 ** 4).toString(36)}`;
        table = { id, game, seats: [null, null], phase: 'setup', match: 0, wager: 0, turn: 0, winner: null, rink: newRink(), clock: undefined, idle: undefined, at: 0 };
        this.tables.set(id, table);
      } else {
        table = typeof m.table === 'string' ? this.tables.get(m.table) : undefined;
        if (!table) return refuse('That table is gone.');
        const mine = table.seats.findIndex((s) => s?.playerId === playerId);
        if (mine >= 0 && table.seats[mine]!.key !== key) return refuse('That seat is someone else’s.');
        const free = mine >= 0 ? mine : table.seats.indexOf(null);
        if (free < 0) return refuse('That table is full.');
        seat = free as 0 | 1;
      }
      const had = table.seats[seat];
      if (had) {
        if (had.conn) this.at.delete(had.conn);
        had.name = name;
      } else {
        table.seats[seat] = { playerId, key, name, ready: false, fleet: [], shots: [], target: home(seat), conn: null };
        // A newcomer finds a table waiting, not the end of someone else's game.
        if (table.phase === 'over') {
          table.phase = 'setup';
          table.winner = null;
        }
      }
      this.timers.clearTimeout(table.idle);
      table.idle = undefined;
      this.watching.delete(conn);
      table.seats[seat]!.conn = conn;
      this.at.set(conn, { table, seat });
      this.tell(table);
      this.publish(table.game);
      return true;
    }
    if (m.a !== 'wager' && m.a !== 'ready' && m.a !== 'shot' && m.a !== 'paddle') return false;
    const mine = this.at.get(conn);
    if (!mine) return refuse('You are not at a table.');
    const { table, seat } = mine;
    const me = table.seats[seat]!;
    if (m.a === 'paddle') {
      const { x, y } = m;
      if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
      me.target = { x: x as number, y: y as number };
      return true;
    }
    if (m.a === 'shot') {
      const cell = m.cell as number;
      const foe = table.seats[1 - seat];
      if (table.game !== 'battleship' || table.phase !== 'playing' || !foe) return refuse('There is nothing to shoot at.');
      if (table.turn !== seat) return refuse('It is not your turn.');
      if (!Number.isInteger(cell) || cell < 0 || cell >= 100 || me.shots.includes(cell)) return refuse('That shot cannot be made.');
      me.shots.push(cell);
      if (allSunk(foe.fleet, me.shots)) this.finish(table, seat);
      else {
        table.turn = (1 - seat) as 0 | 1;
        this.tell(table);
      }
      return true;
    }
    if (table.phase === 'playing') return refuse('The game is on.');
    if (m.a === 'wager') {
      const amount = m.amount as number;
      if (seat !== 0) return refuse('Whoever opened the table names the wager.');
      if (!Number.isSafeInteger(amount) || amount < 0 || !Number.isSafeInteger(amount * 2)) return refuse('That is not a wager.');
      if (amount === table.wager) return true;
      table.wager = amount;
      for (const s of table.seats) if (s) s.ready = false;
    } else {
      if (m.ready === true) {
        if (m.wager !== table.wager) return refuse('The wager changed. Look again, then press Ready.');
        if (table.game === 'battleship') {
          const fleet = fleetOf(m.fleet);
          if (!fleet) return refuse('Place your whole fleet first.');
          me.next = fleet;
        }
      }
      me.ready = m.ready === true;
      if (table.seats.every((s) => s?.ready && s.conn)) return this.begin(table), true;
    }
    this.tell(table);
    return true;
  }

  /** The connection is gone, or (`left`) its player got up: a game under way goes to the other. */
  close(conn: DuelSocket, left = false): void {
    this.watching.delete(conn);
    const mine = this.at.get(conn);
    if (!mine) return;
    this.at.delete(conn);
    const { table, seat } = mine;
    const me = table.seats[seat]!;
    me.conn = null;
    me.ready = false;
    if (table.phase === 'playing') this.finish(table, (1 - seat) as 0 | 1);
    if (left) table.seats[seat] = null;
    if (table.seats.every((s) => !s)) this.drop(table);
    else {
      if (table.seats.every((s) => !s?.conn)) table.idle = this.timers.setTimeout(() => this.drop(table), POOL_TABLE_TTL_MS);
      this.tell(table);
    }
    this.publish(table.game);
  }

  private begin(table: Table<T>): void {
    table.match += 1;
    table.phase = 'playing';
    table.winner = null;
    // Who shoots first changes hands from one game to the next.
    table.turn = (table.match % 2 === 1 ? 0 : 1);
    table.rink = newRink();
    table.seats.forEach((s, seat) => {
      if (!s) return;
      s.fleet = s.next ?? s.fleet;
      s.shots = [];
      s.ready = false;
      s.target = home(seat);
    });
    this.tell(table);
    if (table.game === 'airhockey') {
      table.at = this.now();
      this.beat(table);
    }
  }

  private beat(table: Table<T>): void {
    table.clock = this.timers.setTimeout(() => {
      const [a, b] = table.seats;
      if (table.phase !== 'playing' || !a || !b) return;
      const now = this.now();
      runRink(table.rink, Math.min(0.1, (now - table.at) / 1000), [a.target, b.target]);
      table.at = now;
      const winner = rinkWinner(table.rink);
      if (winner !== null) return this.finish(table, winner);
      for (const s of table.seats) s?.conn?.send({ t: 'duelRink', rink: table.rink });
      this.beat(table);
    }, RINK_TICK_MS);
  }

  private finish(table: Table<T>, winner: 0 | 1): void {
    this.timers.clearTimeout(table.clock);
    table.clock = undefined;
    table.phase = 'over';
    table.winner = winner;
    table.seats.forEach((s, seat) => {
      if (s) s.last = { match: table.match, won: seat === winner };
    });
    this.tell(table);
  }

  private drop(table: Table<T>): void {
    this.timers.clearTimeout(table.clock);
    this.timers.clearTimeout(table.idle);
    this.tables.delete(table.id);
    this.publish(table.game);
  }

  private list(game: DuelGame): { id: string; names: string[] }[] {
    return [...this.tables.values()].filter((t) => t.game === game).map((t) => ({ id: t.id, names: t.seats.map((s) => s?.name ?? '') }));
  }

  private publish(game: DuelGame): void {
    for (const [conn, watched] of this.watching) if (watched === game) conn.send({ t: 'duelTables', game, tables: this.list(game) });
  }

  private tell(table: Table<T>): void {
    const players = table.seats.map((s) => (s ? { name: s.name, ready: s.ready, here: !!s.conn } : null));
    table.seats.forEach((me, seat) => {
      if (!me?.conn) return;
      const foe = table.seats[1 - seat];
      const sea = table.game === 'battleship' && table.phase !== 'setup'
        ? {
          turn: table.turn,
          mine: me.fleet,
          incoming: foe?.shots ?? [],
          outgoing: me.shots.map((cell) => ({ cell, hit: !!foe && holds(foe.fleet, cell) })),
          theirs: !foe ? [] : table.phase === 'over' ? foe.fleet : sunkShips(foe.fleet, me.shots),
        }
        : undefined;
      me.conn.send({
        t: 'duelTable', id: table.id, game: table.game, seat: seat as 0 | 1, phase: table.phase, match: table.match, wager: table.wager, players, winner: table.winner,
        ...(sea ? { sea } : {}),
        ...(me.last ? { last: me.last } : {}),
        ...(table.game === 'airhockey' ? { rink: table.rink } : {}),
      });
    });
  }
}
