// How many different kinds there are among some objects, for amounts the cards count by kind: different
// mana values (CR 202.3), different powers (CR 208.1) and basic land types ("domain", an ability word, CR 207.2c, 305.6); and how many creatures a party has (CR 700.8). Asked by every place that works out an amount:
// statics.ts from copiable values, triggers.ts, playerRules.ts and effects/context.ts from the layers.
import type { Quantity } from './ir.js';
import type { GameState, Seat } from './state.js';
import { howMany, readTurnLog } from './state.js';
import type { Typed } from './creatureTypes.js';
import { creatureTypesOf, everyCreatureType, isOfSubtype } from './creatureTypes.js';

export type KindCounted = /** Which symbols, whatever their order; what has no mana cost has none to be different (CR 202.1b). */ 'manaCost' | /** CR 205.3j. */ 'planeswalkerType' | 'manaValue' | 'basicLandType' | 'power' | /** CR 205.3m. */ 'creatureType' | /** CR 205.2a. */ 'cardType' | /** Of what is exactly two colors: which two (CR 105.2). */ 'colorPair';
export interface OfKind extends Typed { manaValue: number; power?: number | null; colors?: readonly string[]; manaCost?: readonly unknown[]; /** Its mana cost is {0}, which an empty manaCost alone does not tell from none (CR 202.1b). */ zeroCost?: true }

const BASIC = ['plains', 'island', 'swamp', 'mountain', 'forest'];

/** The card types a permanent can have (CR 110.4). */
export const PERMANENT_TYPES: readonly string[] = ['artifact', 'battle', 'creature', 'enchantment', 'land', 'planeswalker'];

/** How many creature types there are (CR 205.3m), which is what something with changeling has (CR 702.73a). */
export const CREATURE_TYPES = 367;

export function kindsAmong(kind: KindCounted, all: readonly OfKind[]): number {
  if (kind === 'manaValue') return new Set(all.map((d) => d.manaValue)).size;
  if (kind === 'creatureType') {
    const written = new Set(all.flatMap(creatureTypesOf));
    return all.some(everyCreatureType) ? Math.max(CREATURE_TYPES, written.size) : written.size;
  }
  if (kind === 'cardType') return new Set(all.flatMap((d) => d.types ?? [])).size;
  if (kind === 'planeswalkerType') return new Set(all.flatMap((d) => { if (!(d.types ?? []).includes('planeswalker')) return []; const beings = creatureTypesOf(d); return d.subtypes.map((s) => s.toLowerCase()).filter((s) => !beings.includes(s)); })).size;
  if (kind === 'manaCost') return new Set(all.flatMap((d) => (d.manaCost?.length || d.zeroCost ? [(d.manaCost ?? []).map((s) => JSON.stringify(s)).sort().join('')] : []))).size;
  if (kind === 'colorPair') return new Set(all.flatMap((d) => (d.colors?.length === 2 ? [[...d.colors].sort().join('')] : []))).size;
  if (kind === 'power') return new Set(all.flatMap((d) => (typeof d.power === 'number' ? [d.power] : []))).size;
  return new Set(all.flatMap((d) => d.subtypes).map((s) => s.toLowerCase()).filter((s) => BASIC.includes(s))).size;
}

/** Card types among the spells that player has cast this turn (CR 205.2a, 601.2i), as each was cast. */
export const castTypes = (state: GameState, seat: Seat): number => new Set((readTurnLog(state)?.asCast ?? []).flatMap((d) => (d.controller === seat ? d.types : []))).size;

/** Whether an amount is the size of a party, or so many times it: layers.ts works it out for a power or toughness, from the types the creatures have by then (CR 613.4). */
export const countsParty = (q: Quantity): boolean => typeof q === 'object' && ('party' in q || ('times' in q && countsParty(q.of)));

const ROLES = ['Cleric', 'Rogue', 'Warrior', 'Wizard'];
/** The most of these creatures that can each stand for a different one of the four (CR 700.8a-b). */
export function partySize(creatures: readonly (Typed & { many?: number })[]): number {
  // One object may stand for many tokens (swarm.ts): each can fill a role, and there are four.
  const can = creatures.flatMap((d) => { const roles = ROLES.filter((r) => isOfSubtype(d, r, ['creature'])); return roles.length > 0 ? Array.from({ length: Math.min(howMany(d), ROLES.length) }, () => roles) : []; });
  const holds = new Map<string, number>();
  const place = (i: number, tried: Set<string>): boolean => (can[i] ?? []).some((role) => {
    if (tried.has(role)) return false;
    tried.add(role);
    const now = holds.get(role);
    if (now !== undefined && !place(now, tried)) return false;
    holds.set(role, i);
    return true;
  });
  return can.filter((_, i) => place(i, new Set())).length;
}
