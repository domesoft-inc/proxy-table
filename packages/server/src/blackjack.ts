// The blackjack tables: up to four seats and one dealer, held in memory only. A table stands at its
// place on the casino floor, and whoever walks up sits down at it. The cards are dealt here, so nobody
// is sent what is still face down.
import {
  BLACKJACK_BET_SECONDS, BLACKJACK_SEATS, BLACKJACK_TURN_SECONDS, handValue, isNatural, isPlayerId, shuffled,
  type BlackjackClientMsg, type BlackjackServerMsg, type Outcome,
} from '@proxytable/shared';
import { whole } from '@proxytable/shared/tables';
import { POOL_TABLE_TTL_MS, type PoolTimers } from './pool.js';

export interface BlackjackSocket {
  send(msg: BlackjackServerMsg): unknown;
}

export const MAX_BLACKJACK_TABLES = 20;

interface Seat {
  playerId: string;
  /** What its owner's app alone knows: the id is seen by others, so it does not prove who is back. */
  key?: string;
  name: string;
  bet: number;
  cards: number[];
  /** Nothing more to choose this round. */
  stood: boolean;
  outcome: Outcome | undefined;
  /** The hand before this one, once the table has moved on. */
  last?: { round: number; outcome: Outcome; bet: number };
  conn: BlackjackSocket | null;
}

interface Table<T> {
  id: string;
  /** Its place on the casino floor. */
  station: number | undefined;
  seats: (Seat | null)[];
  round: number;
  phase: 'betting' | 'playing' | 'done';
  turn: number | null;
  dealer: number[];
  deck: number[];
  /** The deadline for betting or for a move. */
  clock: T | undefined;
  /** Set when everyone has gone. */
  idle: T | undefined;
}

export class BlackjackHall<T> {
  private readonly tables = new Map<string, Table<T>>();
  private readonly at = new Map<BlackjackSocket, { table: Table<T>; seat: number }>();
  private made = 0;

  constructor(private readonly timers: PoolTimers<T>, private readonly random: () => number = Math.random) {}

  /** Returns false for a message that is not one, for the caller to count against the sender. */
  handle(conn: BlackjackSocket, raw: unknown): boolean {
    const m = raw as Partial<Record<string, unknown>> & { a?: BlackjackClientMsg['a'] };
    const refuse = (text: string): boolean => (conn.send({ t: 'blackjackError', text }), true);
    if (m.a === 'leave') return this.close(conn, true), true;
    if (m.a === 'open' || m.a === 'sit') {
      const name = typeof m.name === 'string' ? m.name.trim().slice(0, 24) : '';
      const { playerId } = m;
      const key = typeof m.key === 'string' ? m.key.slice(0, 64) : undefined;
      const { station } = m;
      if (!name || !isPlayerId(playerId) || !key || (station !== undefined && !whole(station, 0, 999))) return false;
      if (this.at.has(conn)) return refuse('You are already at a table.');
      let table: Table<T> | undefined;
      let seat = 0;
      const there = m.a === 'open' && station !== undefined ? [...this.tables.values()].find((t) => t.station === station) : undefined;
      if (there) {
        table = there;
        const own = there.seats.findIndex((s) => s?.playerId === playerId);
        const was = there.seats[own];
        // Back with a new key and nothing at stake: the old chair is simply theirs again.
        if (was && !was.conn && (!was.bet || there.phase === 'done')) was.key = key;
        seat = was?.key === key ? own : there.seats.indexOf(null);
        if (seat < 0) return refuse('That table is full.');
      } else if (m.a === 'open') {
        if (this.tables.size >= MAX_BLACKJACK_TABLES) return refuse('Every table is taken. Try again later.');
        const id = `bj${++this.made}-${Math.floor(this.random() * 36 ** 4).toString(36)}`;
        table = { id, station, seats: Array<null>(BLACKJACK_SEATS).fill(null), round: 1, phase: 'betting', turn: null, dealer: [], deck: [], clock: undefined, idle: undefined };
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
      } else table.seats[seat] = { playerId, key, name, bet: 0, cards: [], stood: true, outcome: undefined, conn: null };
      this.timers.clearTimeout(table.idle);
      table.idle = undefined;
      table.seats[seat]!.conn = conn;
      this.at.set(conn, { table, seat });
      this.tell(table);
      return true;
    }
    if (m.a !== 'bet' && m.a !== 'move') return false;
    const mine = this.at.get(conn);
    if (!mine) return refuse('You are not at a table.');
    const { table, seat } = mine;
    const me = table.seats[seat]!;
    if (m.a === 'bet') {
      const amount = m.amount as number;
      if (!Number.isSafeInteger(amount) || amount < 1 || !Number.isSafeInteger(amount * 4)) return refuse('That is not a bet.');
      if (table.phase === 'playing') return refuse('Wait for the next hand.');
      if (table.phase === 'done') this.clearRound(table);
      if (me.bet) return refuse('Your bet is already down.');
      me.bet = amount;
      if (table.seats.every((s) => !s?.conn || s.bet)) this.deal(table);
      else {
        table.clock ??= this.timers.setTimeout(() => this.deal(table), BLACKJACK_BET_SECONDS * 1000);
        this.tell(table);
      }
      return true;
    }
    if (m.move !== 'hit' && m.move !== 'stand' && m.move !== 'double') return false;
    if (table.phase !== 'playing' || table.turn !== seat) return refuse('It is not your turn.');
    if (m.move === 'double') {
      if (me.cards.length !== 2) return refuse('You can only double on your first two cards.');
      me.bet *= 2;
    }
    if (m.move !== 'stand') me.cards.push(table.deck.shift()!);
    const { total } = handValue(me.cards);
    if (m.move !== 'hit' || total >= 21) me.stood = true;
    if (total > 21) me.outcome = 'bust';
    this.next(table);
    return true;
  }

  /** The connection is gone, or (`left`) its player got up from the table. */
  close(conn: BlackjackSocket, left = false): void {
    const mine = this.at.get(conn);
    if (!mine) return;
    this.at.delete(conn);
    const { table, seat } = mine;
    const me = table.seats[seat]!;
    me.conn = null;
    // Whoever goes in the middle of a hand stands on what they have.
    me.stood = true;
    if (left) table.seats[seat] = null;
    // The last bet went with its player: the next one starts its own countdown.
    if (table.phase === 'betting' && !table.seats.some((s) => s?.bet)) {
      this.timers.clearTimeout(table.clock);
      table.clock = undefined;
    }
    if (table.seats.every((s) => !s)) this.drop(table);
    else {
      if (table.seats.every((s) => !s?.conn)) table.idle = this.timers.setTimeout(() => this.drop(table), POOL_TABLE_TTL_MS);
      if (table.phase === 'playing' && table.turn === seat) this.next(table);
      else if (table.phase === 'betting' && table.seats.some((s) => s?.bet) && table.seats.every((s) => !s?.conn || s.bet)) this.deal(table);
      else this.tell(table);
    }
  }

  private clearRound(table: Table<T>): void {
    for (const s of table.seats) if (s?.bet && s.outcome) s.last = { round: table.round, outcome: s.outcome, bet: s.bet };
    table.round += 1;
    table.phase = 'betting';
    table.dealer = [];
    for (const s of table.seats) if (s) Object.assign(s, { bet: 0, cards: [], stood: true, outcome: undefined });
  }

  private deal(table: Table<T>): void {
    this.timers.clearTimeout(table.clock);
    table.clock = undefined;
    const playing = table.seats.filter((s): s is Seat => !!s && s.bet > 0);
    if (table.phase !== 'betting' || !playing.length) return;
    table.deck = shuffled(this.random);
    table.phase = 'playing';
    for (const s of playing) s.cards = [table.deck.shift()!];
    table.dealer = [table.deck.shift()!];
    for (const s of playing) s.cards.push(table.deck.shift()!);
    table.dealer.push(table.deck.shift()!);
    const dealerHasIt = isNatural(table.dealer);
    for (const s of playing) {
      const has = isNatural(s.cards);
      s.stood = has || dealerHasIt || !s.conn;
      if (has) s.outcome = dealerHasIt ? 'push' : 'blackjack';
      else if (dealerHasIt) s.outcome = 'lose';
    }
    this.next(table);
  }

  /** Whose move it is now; when nobody's, the dealer plays and the hands are compared. */
  private next(table: Table<T>): void {
    this.timers.clearTimeout(table.clock);
    table.clock = undefined;
    const turn = table.seats.findIndex((s) => s && s.bet > 0 && !s.stood);
    if (turn >= 0) {
      table.turn = turn;
      table.clock = this.timers.setTimeout(() => {
        const slow = table.seats[turn];
        if (slow) slow.stood = true;
        this.next(table);
      }, BLACKJACK_TURN_SECONDS * 1000);
    } else {
      table.turn = null;
      table.phase = 'done';
      const open = table.seats.filter((s): s is Seat => !!s && s.bet > 0 && !s.outcome);
      // Nobody left to beat: the dealer does not draw.
      while (open.length && handValue(table.dealer).total < 17) table.dealer.push(table.deck.shift()!);
      const theirs = handValue(table.dealer).total;
      for (const s of open) {
        const total = handValue(s.cards).total;
        s.outcome = theirs > 21 || total > theirs ? 'win' : total === theirs ? 'push' : 'lose';
      }
    }
    this.tell(table);
  }

  private drop(table: Table<T>): void {
    this.timers.clearTimeout(table.clock);
    this.timers.clearTimeout(table.idle);
    this.tables.delete(table.id);
  }

  private tell(table: Table<T>): void {
    const players = table.seats.map((s) => (s
      ? { name: s.name, bet: s.bet, cards: [...s.cards], ...(s.outcome ? { outcome: s.outcome } : {}), here: !!s.conn }
      : null));
    const dealer = table.phase === 'playing' ? table.dealer.slice(0, 1) : [...table.dealer];
    table.seats.forEach((s, seat) => {
      s?.conn?.send({ t: 'blackjackTable', id: table.id, seat, round: table.round, phase: table.phase, turn: table.turn, dealer, players, ...(s.last ? { last: s.last } : {}) });
    });
  }
}
