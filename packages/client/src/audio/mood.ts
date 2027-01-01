// How the in-game music should feel, from what the viewer can already see. Pure: no DOM, no audio.
// Every attack, hit, card played and card put away adds heat; heat cools off as the turns go round
// (never by the clock, so a long think does not calm a fierce fight); the heat picks the level. A game
// that has turned dangerous has a floor the heat does not cool below.
import { PHASES, type PlayerSummary, type PlayerView } from '@proxytable/shared';
import { tableTurn } from '../ui/tableTurn.js';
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
  /** Cards newly on the battlefield. */
  myArrivals: number;
  otherArrivals: number;
}

export const noHeat = (): Stir => ({ attacksOnMe: 0, otherAttacks: 0, myLoss: 0, otherLoss: 0, myCards: 0, otherCards: 0, myArrivals: 0, otherArrivals: 0 });

/** How far the game has come, in phases since its start: what heat cools off by. */
export const phasesPlayed = (turn: PlayerView['turn']): number => (turn ? turn.number * PHASES.length + Math.max(0, PHASES.indexOf(turn.phase)) : 0);

/** Half of the heat is gone once the turn has gone round the table, and never sooner than in two turns. */
const halfLife = (seats: number): number => PHASES.length * Math.max(2, seats);
/** The most phases an undo is taken to go back. */
const UNDO_REACH = 2 * PHASES.length;
const MOST = 24;
/** The table turn from which a game is a long one, and never calm again. */
const LATE = 7;
/** Heat that reaches a level, and heat under which it is given up again (so it does not flicker). */
const ENTER = [0, 3, 7, 12.5, 18.5] as const;
const LEAVE = [0, 1.5, 4.5, 10, 16] as const;

/**
 * The heat a game keeps however quiet it goes: battle while a player still in it is down to a quarter
 * of the starting life, tense at half, or from the seventh table turn on. `rules`: what a rules game
 * adds, its players by seat and the offset of its turn count; a player who is out there keeps their life.
 */
export function stakesOf(
  view: Partial<Pick<PlayerView, 'started' | 'players' | 'turn' | 'settings'>>,
  rules?: { players: readonly ({ status: string } | undefined)[]; turn: { offset?: number } },
): number {
  if (!view.started || !view.players) return 0;
  const start = view.settings?.startingLife ?? 0;
  const lowest = Math.min(...view.players
    // A rules game says who is still in it; at the free table it is whoever has life left.
    .filter((p) => (rules ? rules.players[p.seat]?.status === 'playing' : p.life > 0))
    .map((p) => p.life));
  if (lowest <= start / 4) return ENTER[2];
  const late = view.turn ? tableTurn(view.turn.number, view.players.length, rules?.turn.offset) >= LATE : false;
  return lowest <= start / 2 || late ? ENTER[1] : 0;
}

export class MoodTracker {
  /** Players at the table: the more there are, the longer the heat lasts. */
  seats = 2;
  private heat = 0;
  /** The phase (phasesPlayed) it was last cooled for; -1: not yet. */
  private at = -1;
  private current: Level = 0;

  private cool(now: number): void {
    // A little backwards after an undo or a second combat: those phases have cooled it already, so the
    // mark stays. Far backwards is a new game, which is counted from its own start.
    if (now < this.at && this.at - now <= UNDO_REACH) return;
    if (this.at >= 0) this.heat *= 0.5 ** (Math.max(0, now - this.at) / halfLife(this.seats));
    this.at = now;
  }

  /** now: phasesPlayed. */
  note(s: Stir, now: number): void {
    this.cool(now);
    const added =
      s.attacksOnMe * 3 +
      s.otherAttacks * 1.2 +
      // One big hit counts for much, but not for everything.
      Math.min(8, s.myLoss * 0.6) +
      Math.min(5, s.otherLoss * 0.3) +
      s.myCards * 0.8 +
      s.otherCards * 0.6 +
      s.myArrivals * 0.5 +
      s.otherArrivals * 0.35;
    this.heat = Math.min(MOST, this.heat + added);
  }

  /** floor: stakesOf. */
  level(now: number, standing: Standing, floor = 0): Level {
    this.cool(now);
    const heat = Math.max(this.heat, floor);
    while (this.current < 4 && heat >= ENTER[this.current + 1]!) this.current++;
    while (this.current > 0 && heat < LEAVE[this.current]!) this.current--;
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

/** For each seat, the life it lost, its cards put away and its cards played between two views. */
export type Losses = ReadonlyMap<number, { life: number; cards: number; arrived: number }>;

/** Worked out once for the whole table; `stirOf` says what it is to one player. Attacks are told apart, by the server's cue. */
export function lossesOf(prev: PlayerView | null, next: PlayerView): Losses {
  const losses = new Map<number, { life: number; cards: number; arrived: number }>();
  if (!prev?.started || !next.started || prev.seat !== next.seat) return losses;
  if (isUndo(newLogLines(prev.log, next.log), next.players)) return losses;
  const before = new Set(prev.players.flatMap((p) => [...p.zones.graveyard, ...p.zones.exile].map((c) => c.iid)));
  // Every seat's battlefield: a token that changes controller has not left.
  const left = new Set(next.players.flatMap((p) => p.zones.battlefield.map((c) => c.iid)));
  const there = new Set(prev.players.flatMap((p) => p.zones.battlefield.map((c) => c.iid)));
  for (const p of next.players) {
    const old = prev.players.find((x) => x.seat === p.seat);
    if (!old) continue;
    const cards = [...p.zones.graveyard, ...p.zones.exile].filter((c) => !before.has(c.iid)).length;
    // A token that dies shows up nowhere.
    const tokens = old.zones.battlefield.filter((c) => c.token && !left.has(c.iid)).length;
    const arrived = p.zones.battlefield.filter((c) => !there.has(c.iid)).length;
    losses.set(p.seat, { life: Math.max(0, old.life - p.life), cards: cards + tokens, arrived });
  }
  return losses;
}

export function stirOf(losses: Losses, me: number | null): Stir {
  const stir = noHeat();
  for (const [seat, { life, cards, arrived }] of losses) {
    if (seat === me) {
      stir.myLoss += life;
      stir.myCards += cards;
      stir.myArrivals += arrived;
    } else {
      stir.otherLoss += life;
      stir.otherCards += cards;
      stir.otherArrivals += arrived;
    }
  }
  return stir;
}
