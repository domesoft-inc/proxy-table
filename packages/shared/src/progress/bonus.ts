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
  ['noCombatDamage', 'Never took combat damage', 5000],
  ['fiveColors', 'Cast spells of all five colors', 100],
  ['everyType', 'Played every main card type', 100],
  ['fiveSpells', 'Cast 5 or more spells in one turn', 500],
  ['tenCreatures', 'Had 10 or more creatures at once', 500],
  ['twentyTokens', 'Made 20 or more tokens', 200],
  ['tenLands', 'Had 10 or more lands at once', 100],
  ['drew20', 'Drew 20 or more cards', 150],
  ['ownFirstBlood', 'Drew first blood', 500],
] as const satisfies readonly (readonly [AdvancedKey, string, number])[];

/** What each one of something is worth, and the most of them that count. */
const EACH = [
  ['leadTurns', 'Turns leading in life', 50],
  ['ownWipes', 'Board wipes', 15],
  ['quietStretch', 'Longest run of turns without damage', 10],
  ['knockedOut', 'Players knocked out', 100],
  ['monarchTimes', 'Became the monarch', 50],
  ['monarchTurns', 'Turns as the monarch', 10],
  ['flipsWon', 'Coin flips won', 10],
  ['plusCounters', '+1/+1 counters placed', 2],
  ['treasures', 'Treasures made', 1, 50],
  ['stolen', 'Permanents taken', 10],
] as const satisfies readonly (readonly [AdvancedKey, string, number, number?])[];

const WINNING_BLOW = 25;
/** Coming through unharmed is only a feat in a game that was played: these wait for this round, and are not for whoever conceded. */
const UNHARMED: readonly AdvancedKey[] = ['neverLostCreature', 'noCombatDamage'];
export const UNHARMED_ROUNDS = 5;

export interface Bonus {
  text: string;
  /** How many of them there were; absent for what either happened or did not. */
  count?: number;
  xp: number;
}

export function bonusesFor(stats: AdvancedStats, game: { won: boolean; rounds: number }): Bonus[] {
  const { values } = stats;
  const played = game.rounds >= UNHARMED_ROUNDS && values.outHow !== 'Conceded';
  const out: Bonus[] = [];
  for (const [key, text, xp] of MOMENTS) if (values[key] === true && (played || !UNHARMED.includes(key))) out.push({ text, xp });
  if (game.won && values.winningBlow) out.push({ text: 'Landed the winning blow', xp: WINNING_BLOW });
  for (const [key, text, each, top] of EACH) {
    const had = values[key];
    const count = typeof had === 'number' && Number.isFinite(had) ? Math.floor(had) : 0;
    if (count > 0) out.push({ text, count, xp: Math.min(count, top ?? Infinity) * each });
  }
  return out;
}
