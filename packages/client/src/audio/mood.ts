// How the in-game music should feel, from what the viewer can already see. Pure: no DOM, no audio.
// Every attack, hit and card put away adds heat; heat cools off as the turn moves on (never by the
// clock, so a long think does not calm a fierce fight); the heat picks the level.
import { PHASES, type PlayerSummary, type PlayerView } from '@proxytable/shared';
import { isUndo, newLogLines } from './events.js';

/** 0 calm, 1 tense, 2 battle, 3 onslaught, 4 cataclysm. */
export type Level = 0 | 1 | 2 | 3 | 4;

export interface Standing {
  /** Close to dying: a heartbeat. */
  heart: boolean;
  /** Past dying and still in the game: the heavenly tunes. */
  heaven: boolean;
}

export interface Mood extends Standing {
  level: Level;
}

/** What one change stirred up. */
export interface Stir {
  attacksOnMe: number;
  otherAttacks: number;
  myLoss: number;
  otherLoss: number;
  /** Cards newly in a graveyard or exile. */
  myCards: number;
  otherCards: number;
}

export const noHeat = (): Stir => ({ attacksOnMe: 0, otherAttacks: 0, myLoss: 0, otherLoss: 0, myCards: 0, otherCards: 0 });

/** How far the game has come, in phases since its start: what heat cools off by. */
export const phasesPlayed = (turn: PlayerView['turn']): number => (turn ? turn.number * PHASES.length + Math.max(0, PHASES.indexOf(turn.phase)) : 0);

/** Half of the heat is gone after this many phases: one whole turn. */
const HALF_LIFE = PHASES.length;
/** The most phases an undo is taken to go back. */
const UNDO_REACH = 2 * PHASES.length;
const MOST = 24;
/** Heat that reaches a level, and heat under which it is given up again (so it does not flicker). */
const ENTER = [0, 3, 7, 12.5, 18.5] as const;
const LEAVE = [0, 1.5, 4.5, 10, 16] as const;

export class MoodTracker {
  private heat = 0;
  /** The phase (phasesPlayed) it was last cooled for; -1: not yet. */
  private at = -1;
  private current: Level = 0;

  private cool(now: number): void {
    // A little backwards after an undo or a second combat: those phases have cooled it already, so the
    // mark stays. Far backwards is a new game, which is counted from its own start.
    if (now < this.at && this.at - now <= UNDO_REACH) return;
    if (this.at >= 0) this.heat *= 0.5 ** (Math.max(0, now - this.at) / HALF_LIFE);
    this.at = now;
  }

  /** now: phasesPlayed. */
  note(s: Stir, now: number): void {
    this.cool(now);
    const added =
      s.attacksOnMe * 2 +
      s.otherAttacks * 0.3 +
      // One big hit counts for much, but not for everything.
      Math.min(5, s.myLoss * 0.35) +
      Math.min(2, s.otherLoss * 0.08) +
      s.myCards * 0.45 +
      s.otherCards * 0.3;
    this.heat = Math.min(MOST, this.heat + added);
  }

  level(now: number, standing: Standing): Level {
    this.cool(now);
    while (this.current < 4 && this.heat >= ENTER[this.current + 1]!) this.current++;
    while (this.current > 0 && this.heat < LEAVE[this.current]!) this.current--;
    return standing.heart && this.current === 0 ? 1 : this.current;
  }
}

/**
 * `rules`: what a rules game says of this seat; the free table says nothing of the kind. Its commander
 * damage is one entry for each commander, which is how the game judges it (CR 903.10a).
 */
export function standingOf(p: Pick<PlayerSummary, 'life' | 'counters'> | undefined, rules?: { status: string; keptAliveBy?: string; commanderDamage?: Readonly<Record<string, number>> }): Standing {
  if (!p || (rules && rules.status !== 'playing')) return { heart: false, heaven: false };
  const poison = p.counters.poison ?? 0;
  const hits = rules?.commanderDamage ? Object.values(rules.commanderDamage) : Object.entries(p.counters).filter(([kind]) => kind.startsWith('cmdr:')).map(([, n]) => n);
  const commander = Math.max(0, ...hits);
  const heaven = rules?.keptAliveBy !== undefined || p.life <= 0 || poison >= 10 || commander >= 21;
  return { heaven, heart: !heaven && (p.life <= 5 || poison >= 8 || commander >= 17) };
}

/** For each seat, the life it lost and the cards of its own put away between two views. */
export type Losses = ReadonlyMap<number, { life: number; cards: number }>;

/** Worked out once for the whole table; `stirOf` says what it is to one player. Attacks are told apart, by the server's cue. */
export function lossesOf(prev: PlayerView | null, next: PlayerView): Losses {
  const losses = new Map<number, { life: number; cards: number }>();
  if (!prev?.started || !next.started || prev.seat !== next.seat) return losses;
  if (isUndo(newLogLines(prev.log, next.log), next.players)) return losses;
  const before = new Set(prev.players.flatMap((p) => [...p.zones.graveyard, ...p.zones.exile].map((c) => c.iid)));
  // Every seat's battlefield: a token that changes controller has not left.
  const left = new Set(next.players.flatMap((p) => p.zones.battlefield.map((c) => c.iid)));
  for (const p of next.players) {
    const old = prev.players.find((x) => x.seat === p.seat);
    if (!old) continue;
    const cards = [...p.zones.graveyard, ...p.zones.exile].filter((c) => !before.has(c.iid)).length;
    // A token that dies shows up nowhere.
    const tokens = old.zones.battlefield.filter((c) => c.token && !left.has(c.iid)).length;
    losses.set(p.seat, { life: Math.max(0, old.life - p.life), cards: cards + tokens });
  }
  return losses;
}

export function stirOf(losses: Losses, me: number | null): Stir {
  const stir = noHeat();
  for (const [seat, { life, cards }] of losses) {
    if (seat === me) {
      stir.myLoss += life;
      stir.myCards += cards;
    } else {
      stir.otherLoss += life;
      stir.otherCards += cards;
    }
  }
  return stir;
}
