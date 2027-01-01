// Small rules of playback: which file to pick, and when to stay quiet.

/** A random index below `count`, never `last` again when there is a choice. */
export function pickIndex(count: number, last: number | undefined, rng: () => number = Math.random): number {
  if (count <= 1) return 0;
  const avoid = last !== undefined && last >= 0 && last < count;
  const choices = avoid ? count - 1 : count;
  const i = Math.min(choices - 1, Math.floor(rng() * choices));
  return avoid && i >= last ? i + 1 : i;
}

interface Booking {
  key: string;
  start: number;
  end: number;
}
/** No sound is booked further ahead than this, so one that ended this long before a new one no longer matters. */
const AHEAD_MS = 10_000;

/** A per-slot cooldown and a cap on sounds playing at once. Times are in milliseconds, and may be booked ahead and out of order. */
export class Throttle {
  private booked: Booking[] = [];

  constructor(
    private readonly cooldownMs = 250,
    private readonly maxVoices = 4,
  ) {}

  /** True, and the sound is booked, if it may start at `at`. */
  take(key: string, at: number, durationMs: number): boolean {
    this.booked = this.booked.filter((b) => Math.max(b.end, b.start + this.cooldownMs) > at - AHEAD_MS);
    const end = at + durationMs;
    if (this.booked.some((b) => b.key === key && Math.abs(at - b.start) < this.cooldownMs)) return false;
    if (this.mostAtOnce(at, end) >= this.maxVoices) return false;
    this.booked.push({ key, start: at, end });
    return true;
  }

  /** The most booked sounds playing at one moment from `at` until `end`. The number only grows where one starts. */
  private mostAtOnce(at: number, end: number): number {
    const during = this.booked.filter((b) => b.end > at && (b.start <= at || b.start < end));
    const moments = [at, ...during.map((b) => b.start).filter((start) => start > at)];
    return Math.max(...moments.map((t) => during.filter((b) => b.start <= t && b.end > t).length));
  }
}
