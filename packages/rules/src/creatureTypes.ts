// Creature types (CR 205.3m) as the engine asks about them: which subtypes of an object are
// creature types, whether two objects share one, and changeling (CR 702.73), which makes an
// object every creature type wherever it is.
import type { AbilityIR } from './ir.js';
import { OTHER_SUBTYPES } from './ir.js';

/** The subtypes of instants and sorceries (CR 205.3k), lower case: never creature types. */
const SPELL_SUBTYPES: ReadonlySet<string> = new Set(['adventure', 'arcane', 'chorus', 'lesson', 'omen', 'trap']);

/**
 * The planeswalker types of the printed game (CR 205.3j), lower case: never creature types, so
 * changeling does not make its object one of them (CR 702.73a). A planeswalker type a homemade set
 * invents is not known here and is still taken for a creature type.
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
 * abilities. types: its card types, when the caller has them.
 */
export interface Typed { subtypes: readonly string[]; types?: readonly string[]; keywords?: readonly string[]; abilities?: readonly unknown[] }

/** Whether the object has changeling (CR 702.73a): it is every creature type, in every zone (CR 604.3). */
export function everyCreatureType(d: Typed): boolean {
  if (d.keywords !== undefined) return d.keywords.includes('changeling');
  return (d.abilities ?? []).some((a) => {
    const ir = (a !== null && typeof a === 'object' && 'ir' in a ? (a as { ir: unknown }).ir : a) as AbilityIR | undefined;
    return ir !== undefined && ir !== null && ir.kind === 'keyword' && ir.kw === 'changeling';
  });
}

/** Whether the object has the subtype, as written or through changeling. Case-insensitive. */
export function isOfSubtype(d: Typed, subtype: string): boolean {
  const want = subtype.toLowerCase();
  return d.subtypes.some((s) => s.toLowerCase() === want) || (isCreatureType(want) && everyCreatureType(d));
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
