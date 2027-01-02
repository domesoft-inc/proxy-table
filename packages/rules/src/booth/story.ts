// What the two in the booth remember of the game so far, so that a line can be about more than the
// moment itself: who owes whom, who was nearly dead, who was in front. Pure.
import type { Seat } from '../state.js';
import type { Moment } from './booth.js';

/** What may stand behind the ? of a line. */
export type Then = 'first' | 'revenge' | 'picked' | 'low' | 'early' | 'leader' | 'comeback' | 'close' | 'quick' | 'long';

export class Story {
  /** victim>taker: the last card of the victim's that the taker got rid of, until it is paid back. */
  private readonly owed = new Map<string, string>();
  private readonly lost = new Map<Seat, number>();
  private readonly nearlyDead = new Set<Seat>();
  private leader: Seat | undefined;
  private blood = false;

  constructor(private readonly players: number) {}

  /** The card `v` took from `a`. */
  debt(m: Moment): string | undefined {
    return m.a === undefined || m.v === undefined ? undefined : this.owed.get(m.a + '>' + m.v);
  }

  /** What is so about this moment, given what went before it. */
  about(m: Moment): ReadonlySet<Then> {
    const is = new Set<Then>(), round = this.players;
    const say = (then: Then, so: boolean): void => void (so && is.add(then));
    if (m.kind === 'hit' || m.kind === 'bigHit') {
      say('first', !this.blood);
      say('low', (m.life ?? 99) <= 10);
    }
    say('revenge', this.debt(m) !== undefined);
    if (m.v !== undefined) {
      say('picked', (this.lost.get(m.v) ?? 0) >= 2);
      say('early', m.turn <= round * 5);
      say('leader', m.v === this.leader);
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
      this.blood = true;
      if (m.v !== undefined && (m.life ?? 99) <= 8) this.nearlyDead.add(m.v);
    } else if (m.kind === 'lead') this.leader = m.a;
    else if ((m.kind === 'killed' || m.kind === 'killedCommander') && m.a !== undefined && m.v !== undefined) {
      this.lost.set(m.v, (this.lost.get(m.v) ?? 0) + 1);
      this.owed.delete(m.a + '>' + m.v);
      if (m.c !== undefined) this.owed.set(m.v + '>' + m.a, m.c);
    }
  }
}
