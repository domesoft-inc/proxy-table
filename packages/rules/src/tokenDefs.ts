// Which card-database entry a token is (CR 111.4, 111.10): a token an effect or a fix makes is
// described by its values, and the library may hold a token definition (a tokens.xml or custom-set
// entry a player's client sent) that is the very same token. Finding it gives the token that
// entry's key, so every client can show the entry's picture; a token with no such entry keeps
// def null and is drawn from its values. A match never changes what an effect's token is, only
// names it. For a token the players make by hand (fix.ts) the entry, or the rules' own definition
// of a predefined token, also supplies the abilities the hand-made values left out.
import { PREDEFINED_TOKENS, TOKEN_BACKS } from './builtin.js';
import { clone } from './clone.js';
import type { AbilityIR, Quantity, TokenSpec } from './ir.js';
import type { CardDef, CardLibrary, DefKey, FaceDef } from './library.js';
import { findDef } from './library.js';
import type { CopiableValues, Seat, StatValue, TokenDef } from './state.js';

/** A database name without the " Token" that token files put after it, lower case: "Beast Token " and "Beast" are "beast". */
export function tokenBaseName(name: string): string {
  return name.trim().replace(/\s+/g, ' ').replace(/ token$/i, '').replace(/ \(token\)$/i, '').toLowerCase();
}

const sameSet = (a: readonly string[], b: readonly string[]): boolean => {
  const x = [...new Set(a.map((s) => s.toLowerCase()))].sort();
  const y = [...new Set(b.map((s) => s.toLowerCase()))].sort();
  return x.length === y.length && x.every((s, i) => s === y[i]);
};
const sameStat = (a: StatValue | null, b: StatValue | null): boolean => (a === null || b === null ? a === b : a.n === b.n && a.star === b.star);

/** An ability without where it was written and how sure the reader was: what it does. */
function meaning(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(meaning);
  if (typeof value !== 'object' || value === null) return value;
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(value).sort()) {
    // text: the words of a by-hand instruction or a target, which differ between "this token" and "this artifact".
    if (key === 'span' || key === 'conf') continue;
    out[key] = meaning((value as Record<string, unknown>)[key]);
  }
  return out;
}

/** Whether two lists of abilities do the same, in any order. An ability that was not read is the same as nothing but itself. */
export function sameAbilities(a: readonly AbilityIR[], b: readonly AbilityIR[]): boolean {
  if (a.length !== b.length) return false;
  if ([...a, ...b].some((x) => x.kind === 'unread')) return false;
  const key = (list: readonly AbilityIR[]): string[] => list.map((x) => JSON.stringify(meaning(x))).sort();
  const x = key(a);
  const y = key(b);
  return x.every((s, i) => s === y[i]);
}

export interface TokenMatch {
  /** Compare the abilities too; false for a token whose abilities the rules give (CR 111.10) or the values left out. */
  abilities: boolean;
  /** Definitions to try first, in order: the ones the creating card is linked to. */
  prefer?: readonly DefKey[];
  /** Whose definitions to try next, in order; every other seat's follow. */
  seats?: readonly Seat[];
}

function fits(face: FaceDef, v: CopiableValues, abilities: boolean): boolean {
  return tokenBaseName(face.name) === tokenBaseName(v.name)
    && sameSet(face.types, v.types) && sameSet(face.subtypes, v.subtypes) && sameSet(face.supertypes, v.supertypes) && sameSet(face.colors, v.colors)
    && sameStat(face.power, v.power) && sameStat(face.toughness, v.toughness)
    && (!abilities || sameAbilities(face.abilities, v.abilities));
}

/**
 * The token definition in the library that is this token: the same name (the database may write
 * "Beast Token" for a Beast), card types, subtypes, supertypes, colours, power and toughness and,
 * when asked, abilities. Linked definitions first, then the given seats' own, then anyone's; the
 * order is fixed, so the same state and library always give the same answer. undefined: none.
 */
export function tokenEntryFor(lib: CardLibrary, values: CopiableValues, how: TokenMatch): CardDef | undefined {
  const seen = new Set<DefKey>();
  const ordered: CardDef[] = [];
  const add = (def: CardDef | undefined): void => {
    if (def && !seen.has(def.key)) { seen.add(def.key); ordered.push(def); }
  };
  for (const key of how.prefer ?? []) add(findDef(lib, key));
  const tokens = Object.keys(lib.defs).sort().map((key) => lib.defs[key] as CardDef).filter((d) => d.isToken);
  for (const seat of how.seats ?? []) for (const d of tokens) if (d.owner === seat) add(d);
  for (const d of tokens) add(d);
  return ordered.find((d) => d.faces.length === 1 && fits(d.faces[0] as FaceDef, values, how.abilities));
}

/** What a token described by its words is (CR 111.4), or by its name alone when the rules say the rest (CR 111.10). size: its power or toughness as a number. */
export function statedToken(lib: CardLibrary, spec: TokenSpec, how: Omit<TokenMatch, 'abilities'>, size: (q: Quantity | undefined) => StatValue | null): TokenDef {
  if (spec.predefined !== undefined && Object.hasOwn(PREDEFINED_TOKENS, spec.predefined)) {
    // An entry of the same name and types only lends its picture.
    const values = clone(PREDEFINED_TOKENS[spec.predefined]) as CopiableValues;
    const back = Object.hasOwn(TOKEN_BACKS, spec.predefined) ? (clone(TOKEN_BACKS[spec.predefined]) as CopiableValues) : null;
    return { values, def: tokenEntryFor(lib, values, { ...how, abilities: false })?.key ?? null, ...(back ? { back } : {}) };
  }
  const values: CopiableValues = {
    // Its name is its subtypes unless the effect names it.
    name: spec.name ?? (spec.subtypes.length > 0 ? spec.subtypes.join(' ') : 'Token'),
    manaCost: [], colors: [...spec.colors], supertypes: [...spec.supertypes], types: [...spec.types], subtypes: [...spec.subtypes],
    power: size(spec.power), toughness: size(spec.toughness), loyalty: spec.loyalty === undefined ? null : { n: spec.loyalty, star: false }, abilities: clone(spec.abilities),
  };
  // What the text says is what the token is; a card-database entry that is the very same token
  // (name, types, colours, power and toughness, abilities) names it, so its picture can be shown.
  return { values, def: tokenEntryFor(lib, values, { ...how, abilities: true })?.key ?? null };
}

/** The predefined token (CR 111.10) these values name: an artifact with that subtype and that name. */
export function predefinedFor(values: CopiableValues): CopiableValues | null {
  const base = tokenBaseName(values.name);
  for (const [name, def] of Object.entries(PREDEFINED_TOKENS)) {
    if (name.toLowerCase() !== base) continue;
    if (values.types.includes('artifact') && values.subtypes.some((s) => s.toLowerCase() === base)) return def;
    // A Role is named for what it does, not for a subtype of it.
    if (values.subtypes.includes('Role') && def.subtypes.includes('Role')) return def;
  }
  return null;
}

/**
 * The token a fix asks for, made whole. A fix window describes a token by a name, a type line and
 * a power and toughness, and names the card-database entry it came from when there is one; it
 * cannot say what the token's abilities are. So when the values carry no abilities:
 *  - an entry the library has gives its own (the reading of its text);
 *  - a predefined token (Treasure, Food, Clue, Blood, Gold, Map: CR 111.10) gets what the rules give it;
 *  - else an entry of the library that is the same token but for its abilities gives its own.
 * Values that do carry abilities are the players' word and are left as they are. A def key the
 * library does not have is dropped, never refused: the values still say what the token is.
 */
export function completeTokenDef(lib: CardLibrary, def: TokenDef, controller: Seat): TokenDef {
  const out = clone(def);
  const known = out.def === null ? undefined : findDef(lib, out.def);
  if (!known) out.def = null;
  // A predefined token whose entry text was not read whole (a Map: "explores") is better served by the rules' own definition.
  if (out.values.abilities.some((a) => a.conf !== 'understood') && predefinedFor(out.values)) out.values.abilities = [];
  if (out.values.abilities.length > 0) return out;
  const face = known?.faces[0];
  if (known && face && face.abilities.length > 0 && !(predefinedFor(out.values) && face.abilities.some((a) => a.conf !== 'understood'))) {
    out.values.abilities = clone(face.abilities) as AbilityIR[];
    return out;
  }
  const predefined = predefinedFor(out.values);
  if (predefined) {
    out.values.abilities = clone(predefined.abilities) as AbilityIR[];
    out.def ??= tokenEntryFor(lib, out.values, { abilities: false, seats: [controller] })?.key ?? null;
    return out;
  }
  if (!known) {
    const entry = tokenEntryFor(lib, out.values, { abilities: false, seats: [controller] });
    if (entry && entry.faces[0]) {
      out.def = entry.key;
      out.values.abilities = clone(entry.faces[0].abilities) as AbilityIR[];
    }
  }
  return out;
}
