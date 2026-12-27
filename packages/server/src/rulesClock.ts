// The away and turn timers of a rules room. When the engine waits on a seat whose player has been
// disconnected for the room's away time (settings.absentSeconds), or, with a turn timer on
// (settings.turnTimerSeconds), on any seat that takes longer than that over one decision, the seat's
// default answer is given (engine.defaultAnswer). Nobody is answered for while no seat is
// connected, and that time counts against nobody: the clock is paused, and goes on from where it
// was when somebody is back. A present player is only ever answered for by the turn timer.
import type { TimerId, Timers } from './clock.js';
import type { RulesWaiting } from './game/rulesApi.js';

/** The one clock of a room. v: the table version whose decision is being waited on. */
type ClockState =
  /** The game waits on nobody it may answer for. */
  | { k: 'idle' }
  /** Somebody is here. since: when the wait began, moved on by any time the clock was paused. key and timer: the countdown set, if any. */
  | { k: 'counting'; v: number; since: number; key: string; timer: TimerId | undefined }
  /** Nobody is connected. spent: how long the decision had been waited on when the last one went. */
  | { k: 'paused'; v: number; spent: number };

export class RulesClock {
  private state: ClockState = { k: 'idle' };

  constructor(
    private readonly timers: Timers,
    private readonly now: () => number,
    /** The timer for this seat ran out at table version v; present: the seat is connected. */
    private readonly fire: (seat: number, v: number, present: boolean) => void,
  ) {}

  /**
   * Brings the one countdown up to date with what the game waits for. anyoneHere: some seat is
   * connected; connected(seat): this one is; awaySince(seat): when it lost its connection, not
   * counting time nobody was connected (undefined: unknown, count from now).
   */
  sync(
    waiting: RulesWaiting | null,
    anyoneHere: boolean,
    connected: (seat: number) => boolean,
    awaySince: (seat: number) => number | undefined,
  ): void {
    if (!waiting) return this.clear();
    const now = this.now();
    const before = this.state;
    const same = before.k !== 'idle' && before.v === waiting.v;
    if (!anyoneHere) {
      if (before.k === 'paused' && same) return;
      this.stop();
      this.state = { k: 'paused', v: waiting.v, spent: before.k === 'counting' && same ? now - before.since : 0 };
      return;
    }
    const since = !same ? now : before.k === 'paused' ? now - before.spent : before.since;
    let best: { at: number; seat: number; present: boolean } | null = null;
    for (const seat of waiting.seats) {
      const present = connected(seat);
      let at = Infinity;
      if (!present && waiting.absentMs > 0) at = Math.max(since, (awaySince(seat) ?? since) + waiting.absentMs);
      if (waiting.turnMs > 0) at = Math.min(at, since + waiting.turnMs);
      if (at < (best?.at ?? Infinity)) best = { at, seat, present };
    }
    const key = best ? waiting.v + '/' + best.seat + '/' + best.at : '';
    if (before.k === 'counting' && same && before.key === key) return;
    this.stop();
    const v = waiting.v;
    let timer: TimerId | undefined;
    if (best) {
      const { seat, present } = best;
      timer = this.timers.setTimeout(() => {
        // The wait itself goes on: only its countdown is spent.
        if (this.state.k === 'counting' && this.state.timer === timer) this.state = { ...this.state, key: '', timer: undefined };
        this.fire(seat, v, present);
      }, Math.max(0, best.at - now));
    }
    this.state = { k: 'counting', v, since, key, timer };
  }

  private stop(): void {
    if (this.state.k === 'counting') this.timers.clearTimeout(this.state.timer);
  }

  clear(): void {
    this.stop();
    this.state = { k: 'idle' };
  }
}
