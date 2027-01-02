// What a game at one of the casino's open tables is to the table: the rules, as pure functions over
// plain data. The table (server/src/tables.ts) keeps the chairs: whoever walks up takes an open one, or
// one the computer plays, and whoever leaves leaves it open, in the middle of a game too.

export type Random = () => number;
export type Options = Record<string, string | number>;
export interface Option {
  id: string;
  label: string;
  /** The first is what a new table has. */
  choices: readonly { value: string | number; label: string }[];
}

/** `play` may change the state as it goes: a refused or failed move is made on a copy that is thrown away. */
export interface TableGame<S = any> {
  kind: string;
  name: string;
  /** How many can play, fewest first. */
  seats: readonly number[];
  options: readonly Option[];
  deal(players: number, options: Options, random: Random): S;
  /** The seats it waits for; empty when it waits for nobody. */
  turn(s: S): readonly number[];
  /** Makes a move, or says why it cannot be made. The move may be anything at all. */
  play(s: S, seat: number, move: any, random: Random): string | void;
  /** What the computer does in that seat. */
  bot(s: S, seat: number, random: Random): unknown;
  /** What is done for a player who let their time run out, where that is not what the computer would do. */
  late?(s: S, seat: number): unknown;
  /** What is seen from a seat, or by someone who only watches: never what they may not know. */
  see(s: S, seat: number | null): object;
  /** Who won, once it is over; empty for a draw. */
  over(s: S): readonly number[] | null;
  /** Milliseconds until the game goes on by itself, by `step`; null while it waits for someone. */
  auto?(s: S): number | null;
  step?(s: S, random: Random): void;
  /** Told who the computer plays, for a game where nobody waits for a turn. */
  bots?(s: S, seats: readonly number[]): void;
  /** Milliseconds the computer takes for a move. */
  pace?: number;
  /** Seconds someone has for a move while others wait, before it is made for them. */
  clock?: number;
  /** The computer cannot play it. */
  noBots?: boolean;
  /** Played for Pizza Rolls, hand after hand, with chairs that may be empty. */
  cash?: {
    join(s: S, seat: number, chips: number): void;
    quit(s: S, seat: number): void;
    isBot(s: S, seat: number): boolean;
    configure(s: S, options: Options): void;
    least: number;
    most: number;
  };
}

export const int = (random: Random, below: number): number => Math.min(below - 1, Math.floor(random() * below));
export function shuffle<T>(list: readonly T[], random: Random): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const k = int(random, i + 1);
    [out[i], out[k]] = [out[k]!, out[i]!];
  }
  return out;
}
export const pick = <T>(list: readonly T[], random: Random): T => list[int(random, list.length)]!;
/** A whole number from `low` to `high`. */
export const whole = (v: unknown, low: number, high: number): v is number => Number.isInteger(v) && (v as number) >= low && (v as number) <= high;
/** 0 to n - 1. A plain loop: the computer players ask for it all the time, and `Array.from` with a function is several times slower. */
export function range(n: number): number[] {
  const out: number[] = [];
  for (let i = 1; i <= n; i++) out.push(i - 1);
  return out;
}
/** In what is said, `{2}` stands for the name of the player in seat 2. */
export const who = (seat: number): string => `{${seat}}`;
/** The one with the best `worth`, a tie settled by chance. */
export function best<T>(list: readonly T[], worth: (it: T) => number, random: Random): T | undefined {
  let top: T | undefined;
  let most = -Infinity;
  let ties = 0;
  for (const it of list) {
    const w = worth(it);
    if (w > most) [top, most, ties] = [it, w, 1];
    else if (w === most && random() < 1 / ++ties) top = it;
  }
  return top;
}
/** How well the computer plays, for the games where that can be chosen. */
export const LEVEL: Option = { id: 'level', label: 'Computer', choices: [{ value: 2, label: 'Normal' }, { value: 1, label: 'Easy' }, { value: 3, label: 'Hard' }] };
/** Ways to pick `k` of a list, at most `most` of them. */
export function choose2<T>(list: readonly T[], k: number, most: number): T[][] {
  const out: T[][] = [];
  const go = (from: number, got: T[]): void => {
    if (out.length >= most) return;
    if (got.length === k) return void out.push(got);
    for (let i = from; i <= list.length - (k - got.length); i++) go(i + 1, [...got, list[i]!]);
  };
  go(0, []);
  return out;
}
