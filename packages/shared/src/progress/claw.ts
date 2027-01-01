// The claw machine: capsules with the store's items in them, and a claw that hardly ever keeps its grip.
import type { Rarity } from './catalog.js';
import { FEATURED_ODDS } from './featured.js';

export const CLAW_COST = 50;
/** One good grab in how many brings the capsule home; the rarer the item, the fewer. */
export const clawOdds = (rarity: Rarity): number => Math.max(100, FEATURED_ODDS[rarity]);

/** How a grab went: the capsule home, or let go of, at a part of the way there from 0 to 1. */
export interface Grab {
  won: boolean;
  slip: number;
}
