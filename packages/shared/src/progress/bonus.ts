// Bonus XP for what stood out in a rules game, read from its advanced statistics (advanced.ts). It is
// paid as it is written here: a winning streak does not multiply it. Pure.
import type { AdvancedKey, AdvancedStats } from './advanced.js';

/** What each "yes" is worth. */
const MOMENTS = [
  ['dealt10Turn', 'Dealt 10 or more damage in one turn', 50],
  ['dealt20Turn', 'Dealt 20 or more damage in one turn', 100],
  ['dealt50', 'Dealt 50 or more damage in total', 500],
  ['hitEveryone', 'Hit every opponent in one turn', 100],
  ['fellTo1', 'Fell to exactly 1 life', 50],
  ['gained20', 'Gained 20 or more life', 50],
  ['endedAbove', 'Ended above your starting life', 100],
  ['neverLostCreature', 'Never lost a creature', 1000],
  ['noCombatDamage', 'Never took combat damage', 1000],
  ['fiveColors', 'Cast spells of all five colors', 100],
  ['everyType', 'Played every main card type', 100],
  ['fiveSpells', 'Cast 5 or more spells in one turn', 500],
  ['tenCreatures', 'Had 10 or more creatures at once', 500],
  ['twentyTokens', 'Made 20 or more tokens', 200],
  ['tenLands', 'Had 10 or more lands at once', 100],
  ['drew20', 'Drew 20 or more cards', 150],
  ['ownFirstBlood', 'Drew first blood', 500],
] as const satisfies readonly (readonly [AdvancedKey, string, number])[];

/** What each one of something is worth. All of one kind together pay MOST_XP at most, or what stands last. */
const EACH = [
  ['leadTurns', 'Turns leading in life', 50],
  ['ownWipes', 'Board wipes', 15],
  ['quietStretch', 'Longest run of turns without damage', 10],
  ['knockedOut', 'Players knocked out', 100, Infinity],
  ['monarchTimes', 'Became the monarch', 50],
  ['monarchTurns', 'Turns as the monarch', 10],
  ['flipsWon', 'Coin flips won', 10],
  ['plusCounters', '+1/+1 counters placed', 2],
  ['treasures', 'Treasures made', 1, 50],
  ['stolen', 'Permanents taken', 10],
] as const satisfies readonly (readonly [AdvancedKey, string, number, number?])[];

/** An endless combo can do nearly anything any number of times. Knocking players out ends by itself. */
const MOST_XP = 100;

const WINNING_BLOW = 25;

/** Coming through unharmed is a feat only in a game that got going: an opponent may give up on turn two. */
const ROUNDS_UNHARMED = 4;
const UNHARMED: readonly string[] = ['neverLostCreature', 'noCombatDamage'];

/** What a player keeps by doing nothing: not paid to someone who gave the game up. */
const KEPT_BY_WAITING: readonly string[] = ['neverLostCreature', 'noCombatDamage', 'endedAbove', 'quietStretch'];

export interface Bonus {
  text: string;
  /** How many of them there were; absent for what either happened or did not. */
  count?: number;
  xp: number;
}

export function bonusesFor(stats: AdvancedStats, game: { won: boolean; rounds: number }): Bonus[] {
  const { values } = stats;
  const out: Bonus[] = [];
  const gaveUp = values.outHow === 'Conceded' || values.outHow === 'Left the game';
  /** Whether it was put to the test: no creature to lose, or nobody who attacked, is no feat. */
  const tested = (key: AdvancedKey): boolean =>
    !(gaveUp && KEPT_BY_WAITING.includes(key)) && !(UNHARMED.includes(key) && game.rounds < ROUNDS_UNHARMED) && !(key === 'neverLostCreature' && values.mostCreatures === 0) && !(key === 'noCombatDamage' && !values.timesAttacked);
  for (const [key, text, xp] of MOMENTS) if (values[key] === true && tested(key)) out.push({ text, xp });
  if (game.won && values.winningBlow) out.push({ text: 'Landed the winning blow', xp: WINNING_BLOW });
  for (const [key, text, each, top] of EACH) {
    const had = values[key];
    const count = typeof had === 'number' && Number.isFinite(had) ? Math.floor(had) : 0;
    if (count > 0 && tested(key)) out.push({ text, count, xp: Math.min(count * each, top ?? MOST_XP) });
  }
  return out;
}
