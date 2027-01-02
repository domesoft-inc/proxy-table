// Floating mana: what is really in a player's mana pool in a rules game (public: CR 106.4), as one
// symbol and one count per type, however much there is. What untapped permanents could still make is
// not in the pool: castable.ts counts that, and the two are never added together on screen.
import { bigNumber } from './bigNumber.js';
import { h, symbolEl } from './dom.js';

/** One mana in the pool, as the game shows it to everyone. */
export interface PoolMana {
  type: string;
  snow: boolean;
  restricted: boolean;
}

/** The order cards write mana in. */
export const MANA_TYPES = ['W', 'U', 'B', 'R', 'G', 'C'] as const;
const WORDS: Record<string, string> = { W: 'white', U: 'blue', B: 'black', R: 'red', G: 'green', C: 'colorless' };

/** One symbol with its count for each type there is any of, in card order. */
export function manaCounts(counts: Readonly<Record<string, number>>): HTMLElement[] {
  return MANA_TYPES.filter((t) => counts[t]).map((t) => h('span.mana-bank-type', null, symbolEl(`{${t}}`), bigNumber(counts[t]!)));
}

/** The same in words: "3 green, 1 colorless". */
export function manaWords(counts: Readonly<Record<string, number>>): string {
  return MANA_TYPES.filter((t) => counts[t]).map((t) => `${counts[t]!.toLocaleString('en-US')} ${WORDS[t]}`).join(', ');
}

/** How much of each type floats. */
export function poolCounts(pool: readonly { type: string }[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const { type } of pool) counts[type] = (counts[type] ?? 0) + 1;
  return counts;
}

/** The tooltip: what floats, what is special about some of it, and how long it lasts (CR 106.4, 500.5). */
export function poolTitle(pool: readonly PoolMana[]): string {
  const restricted = pool.filter((m) => m.restricted).length;
  const snow = pool.filter((m) => m.snow).length;
  return [
    pool.length === 0 ? 'Floating mana: none. Mana shows here once a card has made it, until it is spent.' : `Floating mana, made and ready to spend: ${manaWords(poolCounts(pool))}.`,
    ...(restricted > 0 ? [`${restricted} of it can only be spent on certain things (see the card that made it).`] : []),
    ...(snow > 0 ? [`${snow} of it is snow mana.`] : []),
    'Mana that is not spent is lost when the current step or phase ends, unless a card says otherwise.',
  ].join('\n');
}
