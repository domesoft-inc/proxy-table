// What the little monitor beside each of the casino's machines counts, and how players are ranked on it.
// Each player's numbers come from their own profile; the server only passes them on. Pure.
import { bestOf, type ArcadeGame, isArcade } from './arcade.js';
import { CASINO_GAMES, type CasinoStats } from './casino.js';
import { debtOf, type Loan } from './loans.js';

/** The best score; Pizza Rolls up or down; games won; Pizza Rolls owed. */
export type Measure = 'score' | 'money' | 'wins' | 'debt';
/** A player's number for each game, by its `kind` on the floor. */
export type ScoreCard = Record<string, number>;
/** Two machines whose money is counted together. */
const SAME: Readonly<Record<string, string>> = { ogre: 'slots' };
/** What a machine's number is kept under. */
export const scoreKey = (kind: string): string => SAME[kind] ?? kind;
export const DEBT_KIND = 'shark';

export function measureOf(kind: string): Measure {
  const key = scoreKey(kind);
  if (key === DEBT_KIND) return 'debt';
  if (isArcade(key)) return 'score';
  return key !== 'mines' && (CASINO_GAMES as readonly string[]).includes(key) ? 'money' : 'wins';
}

/** A player's numbers; what they have not played is left out. */
export function scoreCard(p: { casinoStats?: CasinoStats; wins?: Partial<Record<string, number>>; loans?: readonly Loan[] }, now: number): ScoreCard {
  const card: ScoreCard = {};
  for (const game of CASINO_GAMES) {
    const stats = p.casinoStats?.[game];
    if (!stats?.plays) continue;
    const what = measureOf(game);
    const value = what === 'score' ? bestOf(game as ArcadeGame, stats) : what === 'money' ? stats.gained - stats.spent : (stats.money ?? 0);
    if (value || what === 'money') card[game] = value;
  }
  for (const [kind, won] of Object.entries(p.wins ?? {})) if (won) card[kind] = won;
  const debt = debtOf(p.loans, now);
  if (debt) card[DEBT_KIND] = debt;
  return card;
}

export const SCORE_KIND = /^[a-z][a-z0-9]{0,19}$/;
export const SCORES_MOST = 120;
/** The card in something another player sent: null when it is none. */
export function readCard(raw: unknown): ScoreCard | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const all = Object.entries(raw);
  if (all.length > SCORES_MOST || !all.every(([kind, v]) => SCORE_KIND.test(kind) && Number.isSafeInteger(v))) return null;
  return Object.fromEntries(all) as ScoreCard;
}

export interface Ranked { name: string; value: number }
/** The best first; for money also who lost the most, the worst first. Nobody stands in both. */
export function rank(kind: string, players: readonly { name: string; card: ScoreCard }[], rows = 3): { best: Ranked[]; worst: Ranked[] } {
  const key = scoreKey(kind);
  const all = players.flatMap(({ name, card }) => (Object.hasOwn(card, key) ? [{ name, value: card[key]! }] : [])).sort((a, b) => b.value - a.value);
  if (measureOf(kind) !== 'money') return { best: all.filter((r) => r.value > 0).slice(0, rows), worst: [] };
  return { best: all.filter((r) => r.value > 0).slice(0, rows), worst: all.filter((r) => r.value < 0).reverse().slice(0, rows) };
}
