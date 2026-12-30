// The Wheel of Fortune's prize on display: one item of the store, the same for everyone, changing with
// the clock. Pure.
import { ITEM_ENTRIES, type ItemEntry, type Rarity } from './catalog.js';

export const FEATURED_HOURS = 6;
const EVERY = FEATURED_HOURS * 60 * 60 * 1000;

/** One spin in how many wins the item: the rarer, the slimmer. */
export const FEATURED_ODDS: Record<Rarity, number> = {
  generic: 50, common: 75, uncommon: 100, rare: 150, epic: 200, 'super-epic': 250, legendary: 350, 'super-legendary': 500, 'super-epic-legendary': 750,
};

/** The place a window's number lands on, mixed well, so that one window says nothing about the next. */
function mixed(window: number): number {
  let x = window >>> 0;
  x = Math.imul(x ^ (x >>> 16), 0x45d9f3b) >>> 0;
  x = Math.imul(x ^ (x >>> 16), 0x45d9f3b) >>> 0;
  return ((x ^ (x >>> 16)) >>> 0) % ITEM_ENTRIES.length;
}

/** Never the item of the window before. Even windows take what they land on, and odd ones step past both neighbours'. */
export function featuredItem(now: number): ItemEntry {
  const window = Math.floor(now / EVERY);
  let at = mixed(window);
  if (window % 2) while (at === mixed(window - 1) || at === mixed(window + 1)) at = (at + 1) % ITEM_ENTRIES.length;
  return ITEM_ENTRIES[at]!;
}

/** When the item on display now gives way to the next. */
export const featuredEnds = (now: number): number => (Math.floor(now / EVERY) + 1) * EVERY;
