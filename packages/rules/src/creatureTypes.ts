// Creature types (CR 205.3m) as the engine asks about them: which subtypes of an object are
// creature types, whether two objects share one, and changeling (CR 702.73), which makes an
// object every creature type wherever it is.
import type { AbilityIR } from './ir.js';
import { OTHER_SUBTYPES } from './ir.js';

/** The subtypes of instants and sorceries (CR 205.3k), lower case: never creature types. */
const SPELL_SUBTYPES: ReadonlySet<string> = new Set(['adventure', 'arcane', 'chorus', 'lesson', 'omen', 'trap']);

/**
 * Some planeswalker types of the printed game (CR 205.3j), lower case. The list is neither
 * complete nor checked, and a homemade set invents its own, so nothing should rest on it alone:
 * it only answers for a description that names no card type at all ("an Ugin card"). Where a
 * description says "planeswalker", isOfSubtype goes by that word instead.
 */
const PLANESWALKER_SUBTYPES: ReadonlySet<string> = new Set([
  'ajani', 'aminatou', 'angrath', 'arlinn', 'ashiok', 'bahamut', 'basri', 'bolas', 'calix', 'chandra', 'comet', 'dack', 'dakkon', 'daretti',
  'davriel', 'dihada', 'domri', 'dovin', 'ellywick', 'elminster', 'elspeth', 'estrid', 'freyalise', 'garruk', 'gideon', 'grist', 'guff',
  'huatli', 'jace', 'jared', 'jaya', 'jeska', 'kaito', 'karn', 'kasmina', 'kaya', 'kiora', 'koth', 'liliana', 'lolth', 'lukka', 'minsc',
  'mordenkainen', 'nahiri', 'narset', 'niko', 'nissa', 'nixilis', 'oko', 'quintorius', 'ral', 'rowan', 'saheeli', 'samut', 'sarkhan', 'serra',
  'sivitri', 'sorin', 'szat', 'tamiyo', 'tasha', 'teferi', 'teyo', 'tezzeret', 'tibalt', 'tyvar', 'ugin', 'urza', 'venser', 'vivien', 'vraska',
  'vronos', 'will', 'windgrace', 'wrenn', 'xenagos', 'yanggu', 'yanling', 'zariel',
]);

/**
 * Whether a subtype is a creature type: any subtype that is not an artifact, enchantment, land,
 * battle, spell or known planeswalker type.
 */
export function isCreatureType(subtype: string): boolean {
  const s = subtype.toLowerCase();
  return !OTHER_SUBTYPES.has(s) && !SPELL_SUBTYPES.has(s) && !PLANESWALKER_SUBTYPES.has(s);
}

/**
 * What the questions here need of an object: chars() gives keywords, copiable values give the
 * abilities. types: its card types, when the caller has them. everyCreatureType: what the layers
 * worked out for a permanent, when that is not what its keywords say (Derived.everyCreatureType).
 */
export interface Typed { subtypes: readonly string[]; types?: readonly string[]; keywords?: readonly string[]; abilities?: readonly unknown[]; everyCreatureType?: boolean }

/**
 * Whether the object is every creature type by changeling (CR 702.73a), in every zone (CR 604.3).
 * Only a creature or a kindred has creature types at all (CR 205.3d, 205.3m). For a permanent the
 * layers say (changeling sets types in layer 4, before abilities are removed in layer 6: CR
 * 613.1d, 613.1f, 613.6); anywhere else the object has the ability or it does not.
 */
export function everyCreatureType(d: Typed): boolean {
  if (d.types !== undefined && !d.types.includes('creature') && !d.types.includes('kindred')) return false;
  if (typeof d.everyCreatureType === 'boolean') return d.everyCreatureType;
  if (d.keywords !== undefined) return d.keywords.includes('changeling');
  return (d.abilities ?? []).some((a) => {
    const ir = (a !== null && typeof a === 'object' && 'ir' in a ? (a as { ir: unknown }).ir : a) as AbilityIR | undefined;
    return ir !== undefined && ir !== null && ir.kind === 'keyword' && ir.kw === 'changeling';
  });
}

/** The card types a description names next to a subtype ("Ugin planeswalker": planeswalker), for isOfSubtype. */
export const askedTypes = (f: { types?: readonly string[]; allTypes?: readonly string[] }): string[] => [...(f.types ?? []), ...(f.allTypes ?? [])];

/**
 * Whether the object has the subtype, as written or through changeling. Case-insensitive.
 *
 * asked: the card types the description names with the subtype. Changeling gives creature types
 * only (CR 702.73a), and a subtype goes with one card type (CR 205.3): in "a Zorbo planeswalker"
 * the word is a planeswalker type, whatever it is, so a changeling is not one for being every
 * creature type. That needs no list of planeswalker types. Artifact, enchantment, land and spell
 * types are closed lists in the rules, so with those card types any other word is a creature type.
 */
export function isOfSubtype(d: Typed, subtype: string, asked: readonly string[] = []): boolean {
  const want = subtype.toLowerCase();
  if (d.subtypes.some((s) => s.toLowerCase() === want)) return true;
  const walkerType = asked.includes('planeswalker') && !asked.includes('creature') && !asked.includes('kindred');
  return !walkerType && isCreatureType(want) && everyCreatureType(d);
}

/**
 * The creature types an object has written on it, lower case. Only creatures and kindreds have
 * creature types (CR 205.3d, 205.3m): the subtypes of an object known to be neither (a planeswalker's
 * "Daretti", which no list here tells from a creature type) are none.
 */
export function creatureTypesOf(d: Typed): string[] {
  if (d.types !== undefined && !d.types.includes('creature') && !d.types.includes('kindred')) return [];
  return d.subtypes.filter(isCreatureType).map((s) => s.toLowerCase());
}

/**
 * Whether a and b share at least one creature type (CR 205.3m). An object with none shares none;
 * one that is every creature type shares with any object that has one.
 */
export function shareCreatureType(a: Typed, b: Typed): boolean {
  const mine = creatureTypesOf(a);
  const theirs = creatureTypesOf(b);
  const allA = everyCreatureType(a);
  const allB = everyCreatureType(b);
  if (allA && allB) return true;
  if (allA) return theirs.length > 0;
  if (allB) return mine.length > 0;
  return theirs.some((s) => mine.includes(s));
}

/** The greatest number of these that have one creature type in common (CR 205.3m): what is every creature type is of each of them. */
export function mostOfOneType(of: readonly (Typed & { many?: number })[]): number {
  // One object may stand for many tokens (swarm.ts): each counts. (Not state.ts tally, which would import in a circle.)
  const size = (d: { many?: number }): number => d.many ?? 1;
  const all = of.filter(everyCreatureType).reduce((sum, d) => sum + size(d), 0);
  const n = new Map<string, number>();
  for (const d of of) if (!everyCreatureType(d)) for (const s of new Set(creatureTypesOf(d))) n.set(s, (n.get(s) ?? 0) + size(d));
  return Math.min(Number.MAX_SAFE_INTEGER, all + Math.max(0, ...n.values()));
}

/** How many of what it devoured are of that kind (CR 702.82b). */
export const howManyDevoured = (eaten: readonly (Typed & { types: readonly string[] })[] | undefined, f: { types?: readonly string[]; subtypes?: readonly string[] }): number =>
  (eaten ?? []).filter((x) => (f.types ?? []).some((t) => x.types.includes(t)) || (f.subtypes ?? []).some((t) => isOfSubtype(x, t))).length;
