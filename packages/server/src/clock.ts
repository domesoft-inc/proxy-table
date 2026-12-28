// Where the server's timers come from. Production uses the real ones (unref'd, so a pending
// countdown never keeps the process alive); tests pass a ManualClock and move time themselves.

/** An opaque handle from setTimeout or setInterval. */
export type TimerId = unknown;

export interface Timers {
  setTimeout(fn: () => void, ms: number): TimerId;
  /** Accepts undefined, like the global one. */
  clearTimeout(id: TimerId | undefined): void;
  setInterval(fn: () => void, ms: number): TimerId;
  clearInterval(id: TimerId | undefined): void;
}

type NodeTimer = ReturnType<typeof setTimeout>;

/** The global timers, looked up at each call (so test fake timers apply), never holding the process open. */
export const realTimers: Timers = {
  setTimeout(fn, ms) {
    const timer = setTimeout(fn, ms);
    (timer as { unref?(): void }).unref?.();
    return timer;
  },
  clearTimeout: (id) => clearTimeout(id as NodeTimer | undefined),
  setInterval(fn, ms) {
    const timer = setInterval(fn, ms);
    (timer as { unref?(): void }).unref?.();
    return timer;
  },
  clearInterval: (id) => clearInterval(id as NodeTimer | undefined),
};

interface Scheduled {
  at: number;
  fn: () => void;
  /** Set for an interval. */
  every?: number;
}

/**
 * Time that moves only when told. `now` and the timers agree, so pass both:
 * `startServer({ now: clock.now, timers: clock })`.
 */
export class ManualClock implements Timers {
  private time: number;
  private nextId = 1;
  private readonly scheduled = new Map<number, Scheduled>();

  constructor(start = 1_000_000) {
    this.time = start;
  }

  readonly now = (): number => this.time;

  /** Timers and intervals still waiting to run. */
  get pending(): number {
    return this.scheduled.size;
  }

  setTimeout(fn: () => void, ms: number): TimerId {
    return this.add({ at: this.time + Math.max(0, ms), fn });
  }

  setInterval(fn: () => void, ms: number): TimerId {
    const every = Math.max(1, ms);
    return this.add({ at: this.time + every, fn, every });
  }

  clearTimeout(id: TimerId | undefined): void {
    if (typeof id === 'number') this.scheduled.delete(id);
  }

  clearInterval(id: TimerId | undefined): void {
    this.clearTimeout(id);
  }

  /** Moves time forward by `ms`, running everything that falls due on the way, in order. */
  advance(ms: number): void {
    const end = this.time + ms;
    for (;;) {
      let nextId = -1;
      let next: Scheduled | undefined;
      for (const [id, s] of this.scheduled) if (s.at <= end && (!next || s.at < next.at)) [nextId, next] = [id, s];
      if (!next) break;
      this.time = next.at;
      if (next.every === undefined) this.scheduled.delete(nextId);
      else next.at += next.every;
      next.fn();
    }
    this.time = end;
  }

  private add(s: Scheduled): number {
    const id = this.nextId++;
    this.scheduled.set(id, s);
    return id;
  }
}
