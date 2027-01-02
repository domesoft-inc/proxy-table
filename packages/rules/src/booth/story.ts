// What the two in the booth remember of the game so far, so that a line can be about more than the
// moment itself: who owes whom, who was nearly dead, who was in front. Pure. Everything is kept with the
// turn it happened on, so that an undo can take it back.
import type { Seat } from '../state.js';
import type { Moment } from './booth.js';

/** What may stand behind the ? of a line. */
export type Then = 'first' | 'revenge' | 'picked' | 'low' | 'early' | 'leader' | 'comeback' | 'close' | 'quick' | 'long';

export class Story {
  /** victim>taker: the last card of the victim's that the taker got rid of, until it is paid back. */
  private readonly owed = new Map<string, { card: string; turn: number }>();
  /** The turns on which a player lost something. */
  private readonly lost = new Map<Seat, number[]>();
  private readonly nearlyDead = new Map<Seat, number>();
  private inFront: { seat: Seat; turn: number } | null = null;
  /** The turn of the first hit in combat. */
  private blood: number | null = null;

  constructor(private readonly players: number) {}

  /** The card `v` took from `a`. */
  debt(m: Moment): string | undefined {
    return m.a === undefined || m.v === undefined ? undefined : this.owed.get(m.a + '>' + m.v)?.card;
  }

  /** What is so about this moment, given what went before it. */
  about(m: Moment): ReadonlySet<Then> {
    const is = new Set<Then>(), round = this.players;
    const say = (then: Then, so: boolean): void => void (so && is.add(then));
    if (m.kind === 'hit' || m.kind === 'bigHit') {
      say('first', this.blood === null);
      say('low', (m.life ?? 99) <= 10);
    }
    say('revenge', this.debt(m) !== undefined);
    if (m.v !== undefined) {
      say('picked', (this.lost.get(m.v)?.length ?? 0) >= 2);
      say('early', m.turn <= round * 5);
      say('leader', m.v === this.inFront?.seat);
    }
    if (m.kind === 'win' && m.a !== undefined) {
      say('comeback', this.nearlyDead.has(m.a));
      say('close', (m.life ?? 99) <= 5);
      say('quick', m.turn <= round * 6);
      say('long', m.turn >= round * 14);
    }
    return is;
  }

  /** It has happened, whether anybody talks about it or not. */
  happened(m: Moment): void {
    if (m.kind === 'hit' || m.kind === 'bigHit') {
      this.bled(m.turn);
      if (m.v !== undefined && (m.life ?? 99) <= 8 && !this.nearlyDead.has(m.v)) this.nearlyDead.set(m.v, m.turn);
    } else if ((m.kind === 'killed' || m.kind === 'killedCommander') && m.a !== undefined && m.v !== undefined) {
      this.lost.set(m.v, [...(this.lost.get(m.v) ?? []), m.turn]);
      this.owed.delete(m.a + '>' + m.v);
      if (m.c !== undefined) this.owed.set(m.v + '>' + m.a, { card: m.c, turn: m.turn });
    }
  }

  /** Somebody was hit in combat: also when it killed them, and there was no more to say about the hit. */
  bled(turn: number): void {
    this.blood ??= turn;
  }

  leads(seat: Seat, turn: number): void {
    this.inFront = { seat, turn };
  }

  /** An action was taken back, and the game stands in this turn again. What was learned in it or later may not be so: better forgotten. True: also who is in front. */
  takeBack(turn: number): boolean {
    for (const [key, { turn: when }] of this.owed) if (when >= turn) this.owed.delete(key);
    for (const [seat, turns] of this.lost) this.lost.set(seat, turns.filter((when) => when < turn));
    for (const [seat, when] of this.nearlyDead) if (when >= turn) this.nearlyDead.delete(seat);
    if (this.blood !== null && this.blood >= turn) this.blood = null;
    if (this.inFront === null || this.inFront.turn < turn) return false;
    this.inFront = null;
    return true;
  }
}
