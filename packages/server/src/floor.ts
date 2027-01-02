// The casino floor: passes each walker's place, and what their machine shows, on to the others. Held in memory only, and gone with
// the connection.
import { FLOOR_LOOK_MAX, FLOOR_TVS, LAST_BETS_MS, VIDEO_ID, readCard, spinRoulette, type FloorServerMsg, type FloorShow, type FloorWalker, type ScoreCard } from '@proxytable/shared';
import { realTimers, type Timers } from './clock.js';
import { cleanText } from './validate.js';

export interface FloorSocket {
  send(msg: FloorServerMsg): unknown;
}

export const MAX_WALKERS = 40;
/** Further than any hall reaches. */
const FAR = 200;

const place = (v: unknown): number | null => (typeof v === 'number' && Math.abs(v) <= FAR ? v : null);

/** Undefined for what is not one. */
function shown(v: unknown): FloorShow | null | undefined {
  if (v === null) return null;
  const { station, look } = (v ?? {}) as Record<string, unknown>;
  if (typeof station !== 'number' || !Number.isInteger(station) || station < 0 || station > 999) return undefined;
  return typeof look === 'string' && look.length <= FLOOR_LOOK_MAX ? { station, look } : undefined;
}

export class FloorHall {
  private readonly walkers = new Map<FloorSocket, FloorWalker>();
  /** Kept for those who come in later. */
  private readonly shows = new Map<FloorSocket, FloorShow>();
  /** The machines whose wheel is about to be spun. */
  private readonly spinning = new Set<number>();
  private made = 0;
  /** Each walker's numbers for the monitors: passed on, and forgotten when they go. */
  private readonly scores = new Map<FloorSocket, ScoreCard>();
  /** What is on each TV, and when it was put on. */
  private readonly videos = new Map<number, { v: string; title: string; by: string; from: number }>();

  constructor(private readonly timers: Timers = realTimers, private readonly random: () => number = Math.random, private readonly now: () => number = Date.now) {}

  /** Returns false for a message that is not one, for the caller to count against the sender. */
  handle(conn: FloorSocket, raw: unknown): boolean {
    const m = raw as Record<string, unknown>;
    if (m.a === 'show') {
      const show = shown(m.show);
      const walker = this.walkers.get(conn);
      if (!walker || show === undefined) return false;
      if (show) this.shows.set(conn, show);
      else this.shows.delete(conn);
      this.tell(conn, { t: 'floorShow', id: walker.id, show });
      return true;
    }
    if (m.a === 'scores') {
      const walker = this.walkers.get(conn);
      const scores = readCard(m.scores);
      if (!walker || !scores) return false;
      this.scores.set(conn, scores);
      this.tell(conn, { t: 'floorScores', id: walker.id, scores });
      return true;
    }
    if (m.a === 'spin') {
      const station = this.shows.get(conn)?.station;
      if (station === undefined || m.station !== station) return false;
      this.spin(station);
      return true;
    }
    if (m.a === 'tv' || m.a === 'tvOff') {
      const walker = this.walkers.get(conn);
      const { v, title } = (m.a === 'tv' ? (m.video ?? {}) : m) as Record<string, unknown>;
      const at = m.n ?? 0;
      if (!walker || typeof v !== 'string' || !VIDEO_ID.test(v) || typeof at !== 'number' || !Number.isInteger(at) || at < 0 || at >= FLOOR_TVS) return false;
      if (m.a === 'tv') this.videos.set(at, { v, title: cleanText(title, 1, 120) ?? 'A video', by: walker.name, from: this.now() });
      else if (this.videos.get(at)?.v === v) this.videos.delete(at);
      else return true;
      for (const to of this.walkers.keys()) this.tellVideo(to, at);
      return true;
    }
    const x = place(m.x);
    const z = place(m.z);
    const yaw = place(m.yaw);
    if (x === null || z === null || yaw === null) return false;
    const here = this.walkers.get(conn);
    if (m.a === 'enter') {
      const name = cleanText(m.name, 1, 24);
      if (!name || here) return false;
      if (this.walkers.size >= MAX_WALKERS) {
        conn.send({ t: 'floorError', text: 'The casino is full.' });
        return true;
      }
      const look = typeof m.look === 'number' && Number.isInteger(m.look) && m.look >= 0 && m.look < 2 ** 32 ? { look: m.look } : {};
      const walker: FloorWalker = { id: ++this.made, name, ...look, x, z, yaw, game: null };
      conn.send({ t: 'floorIn', you: walker.id, walkers: [...this.walkers.values()] });
      for (const [other, show] of this.shows) conn.send({ t: 'floorShow', id: this.walkers.get(other)!.id, show });
      for (const [other, scores] of this.scores) conn.send({ t: 'floorScores', id: this.walkers.get(other)!.id, scores });
      for (const at of this.videos.keys()) this.tellVideo(conn, at);
      this.walkers.set(conn, walker);
      this.tell(conn, { t: 'floorAt', walker });
      return true;
    }
    if (m.a === 'at') {
      const game = m.game === undefined || m.game === null ? null : typeof m.game === 'string' && /^[a-z]{1,20}$/.test(m.game) ? m.game : undefined;
      if (!here || game === undefined) return false;
      Object.assign(here, { x, z, yaw, game });
      if (game !== null && (m.place === 'own' || m.place === 'stands')) here.place = m.place;
      else delete here.place;
      this.tell(conn, { t: 'floorAt', walker: here });
      return true;
    }
    return false;
  }

  /** One number for everyone at the machine, after a moment for their last bets if there are others. */
  private spin(station: number): void {
    if (this.spinning.has(station)) return;
    this.spinning.add(station);
    const there = (): FloorSocket[] => [...this.shows].flatMap(([conn, show]) => (show.station === station ? [conn] : []));
    const fall = (): void => {
      this.spinning.delete(station);
      const at = spinRoulette(this.random);
      for (const conn of there()) conn.send({ t: 'floorSpun', station, at });
    };
    if (there().length < 2) return fall();
    for (const conn of there()) conn.send({ t: 'floorBets', station, ms: LAST_BETS_MS });
    this.timers.setTimeout(fall, LAST_BETS_MS);
  }

  private tellVideo(conn: FloorSocket, n: number): void {
    const { from, ...video } = this.videos.get(n) ?? { from: 0 };
    // The first goes unnumbered, as it did when it was the only one.
    conn.send({ t: 'floorTv', ...(n ? { n } : {}), video: 'v' in video ? { ...video, s: Math.round((this.now() - from) / 1000) } : null });
  }

  close(conn: FloorSocket): void {
    const walker = this.walkers.get(conn);
    if (!walker) return;
    this.walkers.delete(conn);
    this.shows.delete(conn);
    this.scores.delete(conn);
    if (!this.walkers.size) this.videos.clear();
    this.tell(conn, { t: 'floorOut', id: walker.id });
  }

  private tell(from: FloorSocket, msg: FloorServerMsg): void {
    for (const conn of this.walkers.keys()) if (conn !== from) conn.send(msg);
  }
}
