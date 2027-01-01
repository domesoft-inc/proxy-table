// The casino's open tables: one for each table on the floor, kept in memory only. Whoever walks up sits
// down and plays, and leaves when they like. The rules are in shared/src/tables; here are the chairs,
// the clocks and the computer's players. Also runs in the page itself, for a table with no server.
import { isPlayerId } from '@proxytable/shared';
import { TABLE_GAMES, cleanOptions, isTableGame, whole, type Options, type TableGame, type TableServerMsg } from '@proxytable/shared/tables';
import type { Timers } from './clock.js';
import { cleanText } from './validate.js';

export interface TableSocket {
  send(msg: TableServerMsg): unknown;
}
/** How long a game nobody is at is kept for them to come back to. */
export const TABLE_KEPT_MS = 45 * 60_000;
const MOST_TABLES = 200;
const BOT_NAMES = ['Biscuit', 'Waffles', 'Pickles', 'Gravy', 'Nacho', 'Crouton', 'Dumpling', 'Pretzel'];

interface Seat {
  name: string;
  /** Who sits there, or sat there last. */
  playerId: string | null;
  conn: TableSocket | null;
  bot: boolean;
}
interface Table {
  key: string;
  game: TableGame;
  /** In the lobby every chair there is; in a game those that play. */
  seats: (Seat | null)[];
  bots: number;
  options: Options;
  state: unknown;
  again: Set<TableSocket>;
  /** The next thing that happens by itself. */
  timer?: unknown;
  /** Set while that is the game going on by itself: how long it took from the start. */
  auto?: number | undefined;
  /** The move of someone slow. */
  clock?: unknown;
  clockFor?: string;
  due: number;
  idle?: unknown;
  failed: number;
}

export class TableHall {
  private readonly tables = new Map<string, Table>();
  private readonly at = new Map<TableSocket, { table: Table; seat: number | null; name: string; playerId: string; /** What they bring to a game for Pizza Rolls. */ chips: number }>();

  constructor(private readonly timers: Timers, private readonly random: () => number = Math.random, private readonly now: () => number = Date.now) {}

  /** Returns false for a message that is not one, for the caller to count against the sender. */
  handle(conn: TableSocket, raw: unknown): boolean {
    const m = raw as Record<string, unknown>;
    const refuse = (text: string): boolean => (conn.send({ t: 'tableError', text }), true);
    if (m.a === 'leave') return this.close(conn), true;
    if (m.a === 'sit') return this.sit(conn, m);
    const me = this.at.get(conn);
    if (!me) return refuse('You are not at a table.');
    const { table, seat } = me;
    const { game } = table;
    if (seat === null) return refuse('Every chair is taken. You get the next one.');
    if (m.a === 'set') {
      const options = m.options === undefined ? table.options : cleanOptions(game, m.options);
      if (!options || (m.bots !== undefined && !whole(m.bots, 0, game.noBots ? 0 : game.seats.at(-1)! - 1))) return false;
      if (table.state && !game.cash) return refuse('The game has started.');
      table.options = options;
      if (m.bots !== undefined) table.bots = m.bots as number;
      game.cash?.configure(table.state, options);
      this.go(table);
      return true;
    }
    if (m.a === 'start') {
      if (table.state) return true;
      const refused = this.start(table);
      if (refused) return refuse(refused);
      this.go(table);
      return true;
    }
    if (m.a === 'fill') {
      if (game.noBots || game.cash || !table.state) return true;
      for (const s of table.seats) if (s && !s.conn) Object.assign(s, { bot: true, playerId: null, name: this.botName(table) });
      this.go(table);
      return true;
    }
    if (m.a === 'new') {
      if (!table.state || game.cash) return true;
      table.again.add(conn);
      const all = table.seats.filter((s) => s?.conn).length;
      if (game.over(table.state) || table.again.size >= all) this.reset(table);
      this.go(table);
      return true;
    }
    if (m.a !== 'move') return false;
    if (!table.state) return refuse('The game has not started.');
    if (game.over(table.state)) return refuse('The game is over.');
    const waited = game.turn(table.state).includes(seat);
    const refused = this.play(table, seat, m.move);
    if (refused) return refuse(refused);
    // Who moves and is still waited for has their time anew.
    if (waited) table.clockFor = undefined;
    this.go(table);
    return true;
  }

  private sit(conn: TableSocket, m: Record<string, unknown>): boolean {
    const name = cleanText(m.name, 1, 24);
    const game = typeof m.game === 'string' && isTableGame(m.game) ? TABLE_GAMES[m.game] : undefined;
    const { playerId, station } = m;
    if (!name || !game || !isPlayerId(playerId) || !whole(station, 0, 999) || this.at.has(conn)) return false;
    if (game.cash && !whole(m.chips, 1, 1_000_000)) return false;
    const key = `${station}:${game.kind}`;
    let table = this.tables.get(key);
    if (!table) {
      if (this.tables.size >= MOST_TABLES) return conn.send({ t: 'tableError', text: 'Every table is taken. Try again later.' }), true;
      table = { key, game, seats: Array<null>(game.seats.at(-1)!).fill(null), bots: 0, options: cleanOptions(game, {})!, state: null, again: new Set(), due: 0, failed: 0 };
      if (game.cash) table.state = game.deal(game.seats[0]!, table.options, this.random);
      this.tables.set(key, table);
    }
    this.timers.clearTimeout(table.idle as never);
    table.idle = undefined;
    // The same player on a new line: the old one is let go, and the table and the chair are kept.
    for (const [other, was] of this.at) if (was.table === table && was.playerId === playerId) this.letGo(other);
    this.at.set(conn, { table, seat: null, name, playerId, chips: game.cash ? (m.chips as number) : 0 });
    this.chair(table, conn);
    this.promote(table);
    this.go(table);
    return true;
  }

  /** Gives `conn` a chair if there is one: their own from before, an open one, or the computer's. */
  private chair(table: Table, conn: TableSocket): void {
    const me = this.at.get(conn)!;
    const { seats, game, state } = table;
    const free = (test: (s: Seat | null, i: number) => boolean): number => seats.findIndex((s, i) => !s?.conn && test(s, i));
    let seat = free((s) => s?.playerId === me.playerId);
    if (game.cash) {
      if (seat < 0) seat = free((_, i) => !(state as { p: unknown[] }).p[i]);
      if (seat < 0) seat = free(() => true);
    } else {
      if (seat < 0) seat = free((s) => (state ? !!s && !s.bot : true));
      if (seat < 0) seat = free((s) => !!s?.bot);
    }
    if (seat < 0) return;
    seats[seat] = { name: me.name, playerId: me.playerId, conn, bot: false };
    me.seat = seat;
    game.cash?.join(state, seat, me.chips);
  }

  /** Those who wait get what chairs there are. */
  private promote(table: Table): void {
    for (const [conn, me] of this.at) if (me.table === table && me.seat === null) this.chair(table, conn);
  }

  private botName(table: Table): string {
    const taken = table.seats.map((s) => s?.name);
    return BOT_NAMES.find((n) => !taken.includes(n)) ?? 'Computer';
  }

  private start(table: Table): string | null {
    const people = table.seats.filter((s): s is Seat => !!s?.conn);
    const { seats } = table.game;
    const most = seats.at(-1)!;
    const wanted = Math.min(most, people.length + table.bots);
    // Some games are for two, three, four or six: the computer makes up the number.
    const size = seats.find((n) => n >= wanted);
    if (!size || (size > wanted && !table.bots)) {
      const least = seats[0]!;
      return wanted < least ? `It takes ${least} to play. Wait for a friend, or add a computer player.` : `It is played with ${seats.join(', ')}. Add a computer player.`;
    }
    table.seats = people;
    for (const [i, s] of people.entries()) this.at.get(s.conn!)!.seat = i;
    while (table.seats.length < size) table.seats.push({ name: this.botName(table), playerId: null, conn: null, bot: true });
    table.state = table.game.deal(size, table.options, this.random);
    table.again.clear();
    table.failed = 0;
    return null;
  }

  /** Back to the lobby, everyone in their chairs, and those who wait in the free ones. */
  private reset(table: Table): void {
    const people = table.seats.filter((s): s is Seat => !!s?.conn);
    table.state = null;
    table.again.clear();
    table.seats = [...people, ...Array<null>(table.game.seats.at(-1)! - people.length).fill(null)];
    for (const [i, s] of people.entries()) this.at.get(s.conn!)!.seat = i;
    this.promote(table);
  }

  /** On a copy, so that a refused move leaves no trace. */
  private play(table: Table, seat: number, move: unknown): string | null {
    const copy = structuredClone(table.state);
    try {
      const refused = table.game.play(copy, seat, move, this.random);
      if (refused) return refused;
    } catch {
      return 'That move cannot be made.';
    }
    table.state = copy;
    return null;
  }

  /** Takes `conn` from its table, and says which that was. */
  private letGo(conn: TableSocket): Table | null {
    const me = this.at.get(conn);
    if (!me) return null;
    this.at.delete(conn);
    const { table, seat } = me;
    table.again.delete(conn);
    if (seat !== null) {
      const s = table.seats[seat]!;
      s.conn = null;
      if (table.game.cash) {
        table.game.cash.quit(table.state, seat);
        table.seats[seat] = null;
      } else if (!table.state) table.seats[seat] = null;
    }
    return table;
  }

  /** The connection is gone, or its player got up. */
  close(conn: TableSocket): void {
    const table = this.letGo(conn);
    if (!table) return;
    this.promote(table);
    if (![...this.at.values()].some((v) => v.table === table)) {
      this.stop(table);
      const over = !table.state || table.game.cash || table.game.over(table.state);
      if (over) this.tables.delete(table.key);
      else table.idle = this.timers.setTimeout(() => void this.tables.delete(table.key), TABLE_KEPT_MS);
      return;
    }
    this.go(table);
  }

  private stop(table: Table): void {
    this.timers.clearTimeout(table.timer as never);
    this.timers.clearTimeout(table.clock as never);
    table.timer = table.auto = table.clock = table.clockFor = undefined;
  }

  private isBot(table: Table, seat: number): boolean {
    return table.game.cash ? table.game.cash.isBot(table.state, seat) : !!table.seats[seat]?.bot;
  }

  /** Something changed: tell everyone, and set going what comes next. */
  private go(table: Table): void {
    const { game, state } = table;
    const over = state ? game.over(state) : null;
    const auto = state && !over ? game.auto?.(state) ?? null : null;
    // A game that is going on by itself is not held up by what the players do meanwhile.
    const going = auto !== null && table.auto === auto && table.timer !== undefined;
    if (!going) {
      this.timers.clearTimeout(table.timer as never);
      table.timer = table.auto = undefined;
    }
    if (state && !over) {
      game.bots?.(state, table.seats.flatMap((_, i) => (this.isBot(table, i) ? [i] : [])));
      const turn = game.turn(state);
      const bot = turn.find((i) => this.isBot(table, i));
      if (auto !== null) {
        table.auto = auto;
        if (!going) table.timer = this.timers.setTimeout(() => {
          table.timer = undefined;
          game.step!(table.state, this.random);
          this.go(table);
        }, auto);
      } else if (bot !== undefined) table.timer = this.timers.setTimeout(() => this.botMoves(table, bot), game.pace ?? 1100);
      // Only who keeps others waiting is hurried.
      const slow = auto === null && bot === undefined ? turn.filter((i) => table.seats[i]?.conn) : [];
      const waiting = slow.length && game.clock && table.seats.filter((s) => s?.conn).length > 1;
      const key = waiting ? slow.join() : undefined;
      if (!waiting || table.clockFor !== key) {
        this.timers.clearTimeout(table.clock as never);
        table.clock = undefined;
        table.clockFor = key;
        if (waiting) {
          table.due = this.now() + game.clock! * 1000;
          table.clock = this.timers.setTimeout(() => this.botMoves(table, slow[0]!, true), game.clock! * 1000);
        }
      }
    } else this.stop(table);
    this.tell(table);
  }

  /** `late`: for a player who let their time run out. */
  private botMoves(table: Table, seat: number, late = false): void {
    table.clockFor = undefined;
    let refused: string | null = 'none';
    for (let i = 0; refused && i < 4; i++) {
      let move: unknown;
      try {
        move = (late && table.game.late?.(table.state, seat)) || table.game.bot(table.state, seat, this.random);
      } catch {
        continue;
      }
      refused = this.play(table, seat, move);
    }
    // A game the computer cannot go on with is ended rather than left hanging.
    if (refused && ++table.failed > 2 && !table.game.cash) this.reset(table);
    this.go(table);
  }

  private tell(table: Table): void {
    const { game, state } = table;
    const winners = state ? game.over(state) : null;
    const turn = state ? game.turn(state) : [];
    const pub = state ? game.see(state, null) : null;
    const chairs = table.seats.map((s, i) => {
      if (s?.conn) return { name: s.name, is: 'player' as const };
      if (this.isBot(table, i)) return { name: game.cash ? BOT_NAMES[i % BOT_NAMES.length]! : s!.name, is: 'bot' as const };
      return s && !game.cash ? { name: s.name, is: 'open' as const } : null;
    });
    const all = table.seats.filter((s) => s?.conn).length;
    for (const [conn, me] of this.at) {
      if (me.table !== table) continue;
      conn.send({
        t: 'tableState', seat: me.seat, chairs, bots: table.bots, options: table.options,
        phase: !state ? 'lobby' : winners ? 'over' : 'playing',
        view: state ? (me.seat === null ? pub : game.see(state, me.seat)) : null,
        pub, turn, winners,
        ...(table.clock ? { left: Math.max(0, Math.round((table.due - this.now()) / 1000)) } : {}),
        ...(table.again.size ? { again: [table.again.size, all] as [number, number] } : {}),
      });
    }
  }
}
