// The database tab's quick filters: mana value, card type and the job a card does. Pure, and made
// for a database of tens of thousands of cards: one pass, and each card's answers kept.
import type { DbCard } from './cardDb.js';
import { CURVE_TOP, rolesOf, typeKeyOf, type Role, type TypeKey } from './deckReport.js';

export interface Facets {
  /** Mana values 0..CURVE_TOP; the last one holds everything above it. Spells only. */
  manaValues: Set<number>;
  types: Set<TypeKey>;
  jobs: Set<Role>;
}

export const noFacets = (): Facets => ({ manaValues: new Set(), types: new Set(), jobs: new Set() });
export const facetCount = (f: Facets): number => f.manaValues.size + f.types.size + f.jobs.size;

const typeCache = new WeakMap<DbCard, TypeKey>();
const jobCache = new WeakMap<DbCard, readonly Role[]>();

function typeOf(card: DbCard): TypeKey {
  let type = typeCache.get(card);
  if (type === undefined) typeCache.set(card, (type = typeKeyOf(card.card)));
  return type;
}

export function jobsOf(card: DbCard): readonly Role[] {
  let jobs = jobCache.get(card);
  if (jobs === undefined) jobCache.set(card, (jobs = rolesOf(card.card)));
  return jobs;
}

export interface Refined {
  results: DbCard[];
  /** Spells at each mana value, among what the other quick filters keep. */
  manaValues: number[];
  types: Map<TypeKey, number>;
}

export function refine(cards: DbCard[], facets: Facets): Refined {
  const manaValues = Array.from({ length: CURVE_TOP + 1 }, () => 0);
  const types = new Map<TypeKey, number>();
  const results: DbCard[] | null = facetCount(facets) === 0 ? null : [];
  const { jobs } = facets;
  for (const card of cards) {
    if (jobs.size > 0 && !jobsOf(card).some((job) => jobs.has(job))) continue;
    const type = typeOf(card);
    const value = type === 'Land' ? -1 : Math.max(0, Math.min(CURVE_TOP, card.cmc));
    const valueFits = facets.manaValues.size === 0 || facets.manaValues.has(value);
    const typeFits = facets.types.size === 0 || facets.types.has(type);
    // Each count leaves its own choice out, so that the other values stay there to be picked.
    if (typeFits && value >= 0) manaValues[value] = (manaValues[value] ?? 0) + 1;
    if (valueFits) types.set(type, (types.get(type) ?? 0) + 1);
    if (valueFits && typeFits) results?.push(card);
  }
  return { results: results ?? cards, manaValues, types };
}
