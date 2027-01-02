// The card library: what the engine knows about every card in the game (CR 108, 200-209).
//
// A CardLibrary is built once per game from the card data the players' clients send, and is
// immutable from then on. It lives OUTSIDE GameState, so it is never cloned, hashed or sent to
// anyone; state refers to it by DefKey. Every engine function takes (state, lib, ...).
import { once } from './asking.js';
import { withExceptions } from './exceptions.js';
import { dataSpan, NONBASIC_LAND_TYPES } from './ir.js';
import { parseManaCost } from '@proxytable/shared';
import type { Card, Color, CostSymbol } from '@proxytable/shared';
import type { AbilityIR, CompiledCard, ReplacedEvent } from './ir.js';
import type { CardKey, CardType, CopiableValues, GameObject, GameState, InsetSpell, LowerHalf, MergedPart, ObjId, Seat, StatValue, Supertype } from './state.js';
import type { TwoPart } from './halves.js';
import { halvesOf, isFlipCard } from './halves.js';
import { parseLoyalty, parsePT, parseTypeLine } from './typeLine.js';
import { isPrototyped, prototypeValues } from './prototype.js';

/**
 * The key of a card definition: defKey(owner, name). Each player brings their own definitions
 * (their database and their overrides may differ from another player's for the same name), so
 * the owner's seat is part of the key; built-in definitions (predefined tokens) use 'builtin'.
 */
export type DefKey = string;

export function defKey(owner: Seat | 'builtin', name: string): DefKey {
  return owner + '/' + name.trim().toLowerCase().replace(/\s+/g, ' ');
}

/**
 * The rules data of one card face as a client sends it (docs/RULES-ENGINE.md section 5.2): a
 * Cockatrice card without art or printings. related names the owner's token definitions the
 * card makes; transform names its other face.
 */
export type WireCard =
  Pick<Card, 'name' | 'text' | 'typeLine' | 'mainType' | 'manaCost' | 'colors' | 'colorIdentity' | 'pt' | 'loyalty' | 'layout' | 'side' | 'isToken'>
  & { related: string[]; transform?: string };

/** The printed characteristics of one face (CR 200-209), parsed. */
export interface FaceDef {
  name: string;
  /** Empty for a card with no mana cost, like a land (CR 202.1b); {0} also reads as empty. */
  manaCost: CostSymbol[];
  /**
   * The face has NO mana cost (CR 202.1b): nothing is written where the cost would be, or what is
   * written could not be read. That is an unpayable cost (CR 118.6), not a cost of {0}: the face
   * cannot be cast by paying it. Lands are played without paying anything (CR 305.1).
   */
  noManaCost: boolean;
  /** CR 202.3. */
  manaValue: number;
  colors: Color[];
  supertypes: Supertype[];
  types: CardType[];
  subtypes: string[];
  power: StatValue | null;
  toughness: StatValue | null;
  loyalty: StatValue | null;
  /** The rules text as written, for display and for the text compiler. */
  text: string;
  /**
   * The abilities the engine uses for this face. In Stage 1 these are exactly the "extra"
   * abilities given as data; from Stage 2 the compiler's reading of text comes first and the
   * extras follow. Intrinsic abilities of basic land types (CR 305.6) are NOT listed here:
   * characteristics.chars() adds them from the subtypes.
   */
  abilities: AbilityIR[];
  /** The prepare spell of a preparation card (CR 723.2): part of the copiable values of the card. */
  inset?: InsetSpell;
  /** The lower half of a flip card, on its upper half (CR 710.1b): part of the copiable values too. */
  lower?: LowerHalf;
}

/** Everything the engine knows about one card (or one token definition). Immutable. */
export interface CardDef {
  key: DefKey;
  /** The front face's name. */
  name: string;
  /** Whose card data this is; null for a built-in definition. */
  owner: Seat | null;
  layout: string;
  isToken: boolean;
  /** Front first; a second entry is the back face of a double-faced card (CR 712; layout says which kind, isModalDfc) or the second part of a two-part card (two). */
  faces: FaceDef[];
  /** A card written in two parts (halves.ts): its second face is the other half or the inset spell, never the back of the card. */
  two?: TwoPart;
  /** Of a split card or a Room, the two halves combined: its characteristics everywhere but on the stack (CR 709.4). */
  whole?: FaceDef;
  /** CR 903.4: both faces count (903.4d). */
  colorIdentity: Color[];
  /** Keys of the token definitions this card is linked to. */
  related: DefKey[];
  /** The text compiler's output, once there is one (Stage 2). */
  compiled: CompiledCard | null;
  /** Things worth telling the owner: an unreadable mana cost, a type line with no card type. */
  warnings: string[];
}

export interface CardLibrary {
  readonly defs: Readonly<Record<DefKey, CardDef>>;
}

/** What makeDef needs: the wire data plus abilities supplied as IR. */
export interface DefInput {
  owner: Seat | 'builtin';
  card: WireCard;
  /** The other face of a transforming card. */
  back?: WireCard;
  /** Abilities given as data, so Stage 1 needs no text reading. */
  extra?: AbilityIR[];
  extraBack?: AbilityIR[];
}

const COLOR_ORDER: readonly Color[] = ['W', 'U', 'B', 'R', 'G'];

function sortColors(found: Iterable<string>): Color[] {
  const set = new Set<string>();
  for (const c of found) set.add(c.toUpperCase());
  return COLOR_ORDER.filter((c) => set.has(c));
}

/** The mana value of a cost (CR 202.3): a hybrid symbol counts its largest part, X counts 0 (202.3e-f). */
export function manaValueOf(cost: readonly CostSymbol[]): number {
  const option = (o: Color | 'C' | number): number => (typeof o === 'number' ? o : 1);
  let total = 0;
  for (const sym of cost) {
    switch (sym.kind) {
      case 'generic': total += sym.n; break;
      case 'x': break;
      case 'hybrid': total += Math.max(0, ...sym.options.map(option)); break;
      case 'phyrexian': total += sym.options ? Math.max(0, ...sym.options.map(option)) : 1; break;
      default: total += 1;
    }
  }
  return total;
}

/** The costs of the halves of a fused card with these abilities (CR 702.102b), or null for any other card. */
export function halfCosts(abilities: readonly AbilityIR[]): CostSymbol[][] | null {
  for (const a of abilities) {
    if (a.kind !== 'spell') continue;
    for (const s of a.effect.steps) if (s.op === 'modal' && s.halves) return (s.costs ?? []).map((c) => c?.mana ?? []);
  }
  return null;
}

/** The colors of the mana symbols in a cost (CR 202.2). */
export function colorsOfCost(cost: readonly CostSymbol[]): Color[] {
  const found: string[] = [];
  for (const sym of cost) {
    if (sym.kind === 'color') found.push(sym.c);
    else if (sym.kind === 'hybrid') found.push(...sym.options.filter((o): o is Color => typeof o === 'string' && o !== 'C'));
    else if (sym.kind === 'phyrexian') {
      if (sym.c) found.push(sym.c);
      if (sym.options) found.push(...sym.options.filter((o): o is Color => typeof o === 'string' && o !== 'C'));
    }
  }
  return sortColors(found);
}

function makeFace(card: WireCard, extra: AbilityIR[], warnings: string[]): FaceDef {
  // A split card with fuse whose halves were both read is cast for no more than the halves chosen;
  // its mana value and colors are those of both (CR 709.4b, 702.102).
  const halves = extra.some((a) => a.kind === 'spell' && a.effect.steps.some((s) => s.op === 'modal' && s.halves));
  const both = halves ? parseManaCost(card.manaCost.split('//').join(' ').replace(/\s+/g, '')) : null;
  const cost = halves ? both : parseManaCost(card.manaCost);
  if (cost === null) warnings.push(card.name + ': the mana cost "' + card.manaCost + '" could not be read');
  const manaCost = cost ?? [];
  const typeLine = parseTypeLine(card.typeLine, card.mainType);
  if (typeLine.types.length === 0) warnings.push(card.name + ': the type line "' + card.typeLine + '" names no card type');
  const pt = parsePT(card.pt);
  // CR 303.4, 702.5a: only an Aura has an enchant ability. An Enchantment written with one and
  // without the subtype is played as the Aura it describes, or it would never be attached to anything.
  const subtypes = [...typeLine.subtypes];
  for (const s of ownLandTypes(extra)) if (!subtypes.includes(s)) subtypes.push(s);
  if (typeLine.types.includes('enchantment') && !typeLine.types.includes('creature') && !subtypes.includes('Aura') && extra.some((a) => a.kind === 'keyword' && a.kw === 'enchant')) {
    subtypes.push('Aura');
    warnings.push(card.name + ': has an enchant ability and no Aura subtype; it is played as an Aura');
  }
  // A DELIBERATE EXCEPTION, not leftover code: please do not remove it. Some of the group's cards are
  // typed only "Artifact" although they equip, and will be reworded later. Until every one of them
  // says Equipment, taking this out makes them come unattached the moment they are equipped.
  // CR 301.5, 702.6a: equip is an Equipment's ability. An Artifact written with one and without the
  // subtype is played as that Equipment, or it would fall off what it equips at once (CR 704.5p).
  if (typeLine.types.includes('artifact') && !typeLine.types.includes('creature') && !subtypes.includes('Equipment') && extra.some((a) => a.kind === 'keyword' && a.kw === 'equip')) {
    subtypes.push('Equipment');
    warnings.push(card.name + ': has an equip ability and no Equipment subtype; it is played as an Equipment');
  }
  if (card.pt !== undefined && card.pt.trim() !== '' && pt === null) warnings.push(card.name + ': the power/toughness "' + card.pt + '" could not be read');
  return {
    name: card.name,
    manaCost,
    noManaCost: cost === null || card.manaCost.trim() === '',
    manaValue: manaValueOf(manaCost),
    // The database's colors and the cost's colors together: hand-written sets often leave the field out.
    // "~ is all colors", "~ is colorless" defines them, wherever the card is (CR 604.3, 105.2).
    colors: ownColors(extra) ?? sortColors([...card.colors, ...colorsOfCost(manaCost)]),
    supertypes: typeLine.supertypes,
    types: typeLine.types,
    subtypes,
    power: pt?.power ?? null,
    toughness: pt?.toughness ?? null,
    loyalty: parseLoyalty(card.loyalty),
    text: card.text,
    abilities: extra,
  };
}

/** "~ is every nonbasic land type": what the card is wherever it is (CR 604.3a). */
function ownLandTypes(abilities: readonly AbilityIR[]): readonly string[] {
  const every = (subtypes: readonly string[]): boolean => subtypes.length === NONBASIC_LAND_TYPES.length && NONBASIC_LAND_TYPES.every((s) => subtypes.includes(s));
  const says = abilities.some((a) => a.kind === 'static' && a.cond === undefined && a.zone === undefined && a.mods.some((m) => !('rule' in m) && m.modify.k === 'addTypes' && 't' in m.affected && m.affected.t === 'self' && every(m.modify.subtypes)));
  return says ? NONBASIC_LAND_TYPES : [];
}

/** The colors a characteristic-defining ability of the card gives it, or null (CR 604.3a). */
function ownColors(abilities: readonly AbilityIR[]): Color[] | null {
  for (const a of abilities) if (a.kind === 'static' && a.cond === undefined && a.zone === undefined) for (const m of a.mods) if (!('rule' in m) && m.modify.k === 'setColors' && !m.modify.chosenColor && 't' in m.affected && m.affected.t === 'self') return sortColors(m.modify.colors);
  return null;
}

/** The halves of a split card combined: both costs, and every color, type and ability of either (CR 709.4b-c). */
function bothHalves(card: WireCard, [left, right]: [FaceDef, FaceDef]): FaceDef {
  const all = <T>(a: readonly T[], b: readonly T[]): T[] => [...new Set([...a, ...b])];
  return {
    name: card.name, text: card.text,
    manaCost: [...left.manaCost, ...right.manaCost], noManaCost: left.noManaCost && right.noManaCost, manaValue: left.manaValue + right.manaValue,
    colors: sortColors([...left.colors, ...right.colors]), supertypes: all(left.supertypes, right.supertypes), types: all(left.types, right.types), subtypes: all(left.subtypes, right.subtypes),
    power: null, toughness: null, loyalty: null, abilities: [...left.abilities, ...right.abilities],
  };
}

/** Parses one card's wire data into a CardDef. Pure; never throws on sloppy data (see warnings). */
export function makeDef(input: DefInput): CardDef {
  const warnings: string[] = [];
  const two = input.back ? null : halvesOf(input.card);
  const faces = two
    ? [makeFace(two.halves[0], input.extra ?? [], warnings), makeFace(two.halves[1], input.extraBack ?? [], warnings)]
    : [makeFace(input.card, input.extra ?? [], warnings)];
  if (two?.kind === 'prepare') {
    const [normal, spell] = faces as [FaceDef, FaceDef];
    normal.inset = { values: faceValues(spell), text: spell.text, noManaCost: spell.noManaCost };
  }
  if (input.back) faces.push(makeFace(input.back, input.extraBack ?? [], warnings));
  const [upper, under] = faces;
  if (input.back && upper && under && isFlipCard(input.card)) {
    upper.lower = { name: under.name, supertypes: under.supertypes, types: under.types, subtypes: under.subtypes, power: under.power, toughness: under.toughness, loyalty: under.loyalty, abilities: under.abilities };
  }
  const identity = [
    ...input.card.colorIdentity, ...(input.back?.colorIdentity ?? []),
    ...faces.flatMap((f) => f.colors),
  ];
  return {
    key: defKey(input.owner, input.card.name),
    name: input.card.name,
    owner: input.owner === 'builtin' ? null : input.owner,
    layout: input.card.layout,
    isToken: input.card.isToken,
    faces,
    colorIdentity: sortColors(identity),
    related: input.card.related.map((name) => defKey(input.owner, name)),
    compiled: null,
    warnings,
    ...(two ? { two: two.kind } : {}),
    ...(two?.kind === 'split' || two?.kind === 'room' ? { whole: bothHalves(input.card, faces as [FaceDef, FaceDef]) } : {}),
  };
}

function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const key of Object.keys(value)) deepFreeze((value as Record<string, unknown>)[key]);
  }
  return value;
}

/**
 * The immutable library of a game. A later def with the same key replaces an earlier one. The
 * defs are frozen, deeply, so no module can change a card for everyone by accident.
 */
export function makeLibrary(defs: readonly CardDef[]): CardLibrary {
  const byKey: Record<DefKey, CardDef> = {};
  for (const def of defs) byKey[def.key] = def;
  return deepFreeze({ defs: byKey });
}

/** A library with more defs (tokens met mid-game, a card re-read after an override); the original is unchanged. */
export function extendLibrary(lib: CardLibrary, defs: readonly CardDef[]): CardLibrary {
  return makeLibrary([...Object.values(lib.defs), ...defs]);
}

/** The def, or undefined when the library has none by that key. */
export function findDef(lib: CardLibrary, key: DefKey): CardDef | undefined {
  return Object.hasOwn(lib.defs, key) ? lib.defs[key] : undefined;
}

/** The def; throws when it is missing (state that names a def the library lacks is a bug). */
export function getDef(lib: CardLibrary, key: DefKey): CardDef {
  const def = findDef(lib, key);
  if (!def) throw new Error('no card definition ' + key);
  return def;
}

/** The def of a card by owner and name, or undefined. */
export function defByName(lib: CardLibrary, owner: Seat | 'builtin', name: string): CardDef | undefined {
  return findDef(lib, defKey(owner, name));
}

/**
 * A modal double-faced card (CR 712.3): the only kind whose back face may be chosen as it is cast
 * or played (CR 712.8b, 712.9). Told by the layout word of the card database ('modal_dfc'); a
 * 'transform' or 'meld' card, and any layout the engine does not know, is front face up only.
 */
export function isModalDfc(def: Pick<CardDef, 'layout' | 'faces'>): boolean {
  return def.faces.length > 1 && /^modal/i.test(def.layout.trim());
}

/** A Room: a split permanent card whose halves are doors (CR 709.5; halves.ts). */
export const isRoom = (def: Pick<CardDef, 'two'>): boolean => def.two === 'room';

/**
 * A Room's values outside the stack (CR 709.4, 709.5): a permanent has the name, cost and abilities
 * of its unlocked doors, and for each locked one the special action that unlocks it; a card that
 * is not a permanent has both halves (CardDef.whole).
 */
export function roomValues(def: CardDef, unlocked: readonly number[]): CopiableValues {
  const names = def.faces.map((f) => f.name);
  const doors = [0, 1].filter((i) => unlocked.includes(i));
  const base = faceValues(def.faces[0] as FaceDef);
  const abilities = doors.flatMap((i) => (def.faces[i] as FaceDef).abilities.map((a): AbilityIR => (a.kind === 'triggered' && a.when.ev === 'unlocks' && a.when.filter?.nameIsSelf ? { ...a, when: { ...a.when, door: i as 0 | 1 } } : a)));
  for (const i of [0, 1] as const) {
    if (unlocked.includes(i)) continue;
    const text = 'Unlock ' + (names[i] ?? 'the door');
    abilities.push({ kind: 'activated', conf: 'understood', span: dataSpan(text), cost: { parts: [], mana: [...(def.faces[i] as FaceDef).manaCost] }, mana: false, timing: 'sorcery', special: { k: 'unlock', door: i }, effect: { steps: [] } });
  }
  return {
    ...base,
    room: def.key,
    name: doors.map((i) => names[i] ?? '').join(' // '),
    manaCost: doors.flatMap((i) => (def.faces[i] as FaceDef).manaCost),
    colors: sortColors(doors.flatMap((i) => (def.faces[i] as FaceDef).colors)),
    abilities,
  };
}

/**
 * Whether the second face may be chosen as the card is cast: the other face of a modal double-faced
 * card, the other half of a split card (CR 709.3), an Adventure (CR 716.3) or an Omen (CR 721.3). A
 * prepare spell is cast only as a copy (CR 723.3).
 */
export const choosesFace = (def: Pick<CardDef, 'layout' | 'faces' | 'two'>): boolean => (def.two !== undefined ? def.two !== 'prepare' : isModalDfc(def));

/** Whether the card has a back that can be turned up: no two-part card has one (CR 709.1). */
export const hasBack = (def: Pick<CardDef, 'faces' | 'two' | 'layout'>): boolean => def.faces.length > 1 && def.two === undefined && !isFlipCard(def);

/** A face of a def; a card without a back face gives its front for 'back'. */
export function faceOf(def: CardDef, face: 'front' | 'back'): FaceDef {
  return (face === 'back' ? def.faces[1] : undefined) ?? (def.faces[0] as FaceDef);
}

export function faceValues(face: FaceDef): CopiableValues {
  return {
    name: face.name, manaCost: face.manaCost, ...(face.manaCost.length === 0 && !face.noManaCost ? { zeroCost: true as const } : {}), colors: face.colors, supertypes: face.supertypes, types: face.types,
    subtypes: face.subtypes, power: face.power, toughness: face.toughness, loyalty: face.loyalty, abilities: face.abilities,
    ...(face.inset ? { inset: face.inset } : {}),
    ...(face.lower ? { lower: face.lower } : {}),
  };
}

/** CR 710.2: of a flipped permanent the lower half counts, whatever flip card it is or has become a copy of (CR 110.5c); anything else is as it is. */
function halfUp(obj: GameObject, values: CopiableValues): CopiableValues {
  if (!obj.status.flipped || !values.lower) return values;
  const turned: CopiableValues = { ...values, ...values.lower };
  return values.except ? withExceptions(turned, values.except) ?? turned : turned;
}

/** A copy of a Room has the doors it has unlocked itself, not those of what it copied (CR 709.5, 707.2), and a copy of a flip card is flipped or not by itself. */
export function ownDoors(lib: CardLibrary, obj: GameObject, kept: CopiableValues): CopiableValues {
  // (A flipped permanent that is now a copy of a card with no lower half is that card all the same, CR 110.5c.)
  if (obj.status.flipped && kept.lower) return halfUp(obj, kept);
  if (kept.room === undefined || obj.zone !== 'battlefield') return kept;
  const doors: CopiableValues = { ...roomValues(getDef(lib, kept.room), obj.unlocked ?? []), supertypes: kept.supertypes, types: kept.types, subtypes: kept.subtypes };
  if (kept.ownName !== undefined) { doors.name = kept.ownName; doors.ownName = kept.ownName; }
  if (!kept.except) return doors;
  return { ...(withExceptions(doors, kept.except) ?? doors), except: kept.except };
}

/** The values of an object that has none: an emblem, or an ability on the stack (CR 113.7a). */
export const NO_VALUES: CopiableValues = {
  name: '', manaCost: [], colors: [], supertypes: [], types: [], subtypes: [], power: null, toughness: null, loyalty: null, abilities: [],
};

/**
 * The copiable values of an object before any layer (CR 707.2): its copy values if it is a
 * copy, else its token definition, else the face of its card that is up. null for an ability
 * or emblem, which has none. The result may share (frozen) data with the library: do not mutate.
 * characteristics.chars() builds on this; the view and tests use it for names.
 */
export function printedValues(state: GameState, lib: CardLibrary, obj: GameObject): CopiableValues | null {
  const own = ownValues(state, lib, obj);
  // CR 702.140e: a merged permanent has the abilities of every card and token it is made of.
  return obj.pile && own ? mergedValues(obj, own, (part) => ownValues(state, lib, part)) : own;
}

/** The same of the card, copy or token that is on top. */
function ownValues(state: GameState, lib: CardLibrary, obj: GameObject): CopiableValues | null {
  if (obj.copyOf) return obj.zone === 'stack' && isPrototyped(obj) ? prototypeValues(obj.copyOf) : ownDoors(lib, obj, obj.copyOf);
  if (obj.tokenDef) return ownDoors(lib, obj, obj.tokenDef.values);
  if (obj.card === null) return null;
  const card = state.cards[obj.card];
  if (!card) return null;
  const def = getDef(lib, card.def);
  if (isRoom(def) && (obj.zone === 'battlefield' || obj.zone === 'phased')) return roomValues(def, obj.unlocked ?? []);
  // CR 709.3b, 709.4: one half as it is cast, both combined anywhere else.
  const values = faceValues(def.whole && !obj.half ? def.whole : faceOf(def, obj.face));
  return isPrototyped(obj) ? prototypeValues(values) : halfUp(obj, values);   // CR 719.3b
}

/** "~'s power is equal to ...": what gives the size of the card it stands on, so a part underneath gives none (CR 731.2a). */
const sizesItself = (a: AbilityIR): boolean => a.kind === 'static' && a.mods.some((m) => !('rule' in m) && m.layer === '7a');

/** The permanent as if this part were the whole of it: what one part is, by itself. */
export function partAlone(obj: GameObject, part: MergedPart): GameObject {
  const { pile: _pile, ...rest } = obj;
  return {
    ...rest, kind: part.kind, card: part.card, tokenDef: part.tokenDef, copyOf: part.copyOf, face: part.face,
    status: { ...obj.status, faceDown: part.faceDown }, designations: part.marks ?? [],
  };
}

/**
 * The copiable values of the whole: the top's, with the abilities of every part (CR 702.140e). They are
 * listed in the order the parts came, so an ability that was there keeps its place when another part
 * comes on top. A part that lies face down in a face-up permanent has no abilities (CR 708.2a); in a
 * permanent that is face down as a whole these are the values it would have face up (CR 731.2f).
 */
function mergedValues(obj: GameObject, top: CopiableValues, valuesOf: (part: GameObject) => CopiableValues | null): CopiableValues {
  const from: { nth: number; abilities: readonly AbilityIR[] }[] = [{ nth: obj.nth ?? 0, abilities: top.abilities }];
  for (const part of obj.pile ?? []) {
    if (part.faceDown && !obj.status.faceDown) continue;
    const v = valuesOf(partAlone(obj, part));
    if (v) from.push({ nth: part.nth, abilities: v.abilities.filter((a) => !sizesItself(a)) });
  }
  return { ...top, abilities: from.sort((a, b) => a.nth - b.nth).flatMap((x) => x.abilities) };
}

/**
 * What a copy effect makes of a permanent when parts merged with it after the effect began (CR 613.2,
 * 731.2a, 731.2c): the parts that were there are what the effect says; the later ones lie on top of that
 * or under it. For any other permanent, and for a later copy effect, just the values copied.
 */
export function copiedValues(state: GameState, lib: CardLibrary, obj: GameObject, effect: string, copied: CopiableValues): CopiableValues {
  const shown = ownDoors(lib, obj, copied);
  const since = obj.copiedAt?.[effect];
  if (since === undefined || !obj.pile) return shown;
  const top = (obj.nth ?? 0) > since ? ownValues(state, lib, obj) : null;
  const later = [...(top ? [{ nth: obj.nth ?? 0, abilities: top.abilities }] : []), ...obj.pile.flatMap((part) => {
    const v = part.nth > since && !part.faceDown ? ownValues(state, lib, partAlone(obj, part)) : null;
    return v ? [{ nth: part.nth, abilities: v.abilities.filter((a) => !sizesItself(a)) }] : [];
  })].sort((a, b) => a.nth - b.nth);
  return { ...(top ?? shown), abilities: [...(top ? shown.abilities.filter((a) => !sizesItself(a)) : shown.abilities), ...later.flatMap((x) => x.abilities)] };
}

/** CR 202.3b: the back face of a transforming double-faced card has the mana value of its front; null for anything else, a copy of such a face too. */
export function frontValue(state: GameState, lib: CardLibrary, obj: GameObject): number | null {
  // The copy of such a card, itself double-faced (CR 707.8a, 707.10g).
  const front = obj.tokenDef ? obj.tokenDef.back : obj.copyOf ? obj.copyBack : undefined;
  const made = obj.tokenDef?.def ?? obj.stack?.copy?.def;
  const from = made ? findDef(lib, made) : undefined;
  if (obj.face === 'back' && front) return from && choosesFace(from) ? null : manaValueOf(front.manaCost);
  if (obj.face !== 'back' || obj.card === null || obj.copyOf || obj.melded) return null;
  const card = state.cards[obj.card];
  const def = card ? getDef(lib, card.def) : null;
  return def && hasBack(def) && !choosesFace(def) ? faceOf(def, 'front').manaValue : null;
}

/** A card's name as text says it: without the number that tells the two sides of a card apart in a card file ("Mask 1", "Mask 2"). */
export const sideless = (name: string): string => name.trim().replace(/\s+[12]$/, '');

/** The printed name of an object, or null for an ability or emblem. */
export function printedName(state: GameState, lib: CardLibrary, obj: GameObject): string | null {
  return printedValues(state, lib, obj)?.name ?? null;
}

/**
 * What any card of the game has at all, found in one pass over the library: the battlefield is only
 * searched for such a thing when some card could make it. A library is frozen when it is made, so
 * this is a constant of it, worked out once and never from the state of a game.
 */
interface LibraryFacts {
  /** A card asks whether it is the first spell its caster has cast this game. */
  cantActivate: boolean; activatesHasty: boolean; tapBonus: boolean; tapMade: boolean; daybound: boolean; storied: boolean; elsewhere: boolean; /** An ability about how others enter that works from the graveyard. */ inYard: boolean; /** "drawn this turn", said of a card. */ drawnCards: boolean; /** Whether mana was spent on what entered, and damage to a player prevented by whatever: asked by some card. */ unpaid: boolean; heedsPrevented: boolean; /** "red sources you controlled dealt ... this turn". */ colorDealt: boolean; began: boolean; since: boolean; hitInCombat: boolean;
  ascend: boolean; playerCantActivate: boolean; startEngines: boolean; battle: boolean }
const facts = new WeakMap<CardLibrary, LibraryFacts>();

/** How abilities written as JSON show that they may say a thing. Finding too much only costs time. */
const SAYS = {
  ascend: (words: string): boolean => words.includes('"ascend"'),
  storied: (words: string): boolean => words.includes('"storied"'),
  playerCantActivate: (words: string): boolean => words.includes('"playerCant"') && words.includes('"what":"activate"'),
  startEngines: (words: string): boolean => words.includes('"startEngines"'),
  /** A permanent type, or an ability that gives it. */
  battle: (words: string): boolean => words.includes('"battle"'),
};

export function libraryFacts(lib: CardLibrary): LibraryFacts {
  let found = facts.get(lib);
  if (found === undefined) {
    found = { cantActivate: false, activatesHasty: false, tapBonus: false, tapMade: false, daybound: false, storied: false, elsewhere: false, inYard: false, drawnCards: false, unpaid: false, heedsPrevented: false, colorDealt: false, began: false, since: false, hitInCombat: false, ascend: false, playerCantActivate: false, startEngines: false, battle: false };
    for (const def of Object.values(lib.defs)) {
      const words = JSON.stringify(def);
      if (words.includes('"k":"cantActivate"')) found.cantActivate = true;
      if (SAYS.ascend(words)) found.ascend = true;
      if (SAYS.playerCantActivate(words)) found.playerCantActivate = true;
      if (SAYS.startEngines(words)) found.startEngines = true;
      if (SAYS.battle(words)) found.battle = true;
      if (words.includes('"k":"activatesHasty"')) found.activatesHasty = true;
      if (words.includes('"kw":"daybound"') || words.includes('"kw":"nightbound"')) found.daybound = true;
      if (SAYS.storied(words)) found.storied = true;
      if (words.includes('"k":"tapBonus"')) found.tapBonus = true;
      if (words.includes('"k":"tapMade"')) found.tapMade = true;
      if (words.includes('"inYard":true')) found.inYard = true;
      if (words.includes('"elsewhere":') || (words.includes('"zone":"stack"') && words.includes('"k":"addTypes"'))) found.elsewhere = true;
      if (words.includes('"diedThisTurn":"drawn"')) found.drawnCards = true;
      if (words.includes('"unpaid":true')) found.unpaid = true;
      if (words.includes('"ev":"prevented","whose"')) found.heedsPrevented = true;
      if (words.includes('"k":"colorDealt"')) found.colorDealt = true;
      // What the turn began with, who fought or was hurt since a turn before, who dealt combat damage to a creature (turnFacts.ts).
      if (words.includes('"k":"began"') || words.includes('"began":')) found.began = true;
      if (words.includes('"k":"foughtSince"') || words.includes('"k":"hurtSince"')) found.since = true;
      if (/"k":"hitCreature","by":\{[^{}]*\},"combat":true/.test(words)) found.hitInCombat = true;
    }
    facts.set(lib, found);
  }
  return found;
}

/**
 * Whether any ability in this game could say it, to spare working the whole battlefield out for what
 * hardly any game has. Besides the cards that is an effect in force, and a token or copy whose
 * abilities a player's fix wrote (CR 111.4), which no card need have. true is only "perhaps".
 */
export function couldSay(state: GameState, lib: CardLibrary, what: keyof typeof SAYS): boolean {
  if (libraryFacts(lib)[what]) return true;
  const says = (x: unknown): boolean => SAYS[what](JSON.stringify(x));
  const written = (v: CopiableValues | undefined | null): boolean => !!v && ((v.abilities.length > 0 && says(v.abilities)) || (v.lower !== undefined && says(v.lower.abilities)));
  return once(state, lib, 'couldSay ' + what, () => state.effects.some((e) => says(e.modify))
    || Object.values(state.objects).some((o) => written(o.copyOf) || written(o.tokenDef?.values)));
}

/** Whether the copiable values an object carries itself, and not its card, may say it: what it is a copy of, or the token it is, and the same of what lies under it. */
function carries(o: GameObject | MergedPart, says: (words: string) => boolean): boolean {
  for (const v of [o.copyOf, o.tokenDef?.values]) {
    if (!v) continue;
    // (Most tokens have nothing but what they are.)
    const plain = v.abilities.length === 0 && v.lower === undefined && v.except === undefined && v.inset === undefined;
    if (says(JSON.stringify(plain ? v.types : v))) return true;
  }
  return 'pile' in o && o.pile !== undefined && o.pile.some((part) => carries(part, says));
}

/** Whether a permanent could have this (SAYS): a card of the game, an effect in force or a token says it. true is only "perhaps". */
export const couldBeThere = (state: GameState, lib: CardLibrary, what: 'startEngines' | 'battle'): boolean => libraryFacts(lib)[what]
  || state.effects.some((e) => SAYS[what](JSON.stringify(e.modify))) || Object.values(state.objects).some((o) => carries(o, SAYS[what]));

/** What a replacement ability is asked about: an event it watches, or one sort of those about entering. */
export type Replacing = ReplacedEvent | 'enters exiled' | 'enters as a copy of it';
const replaces = (what: Replacing) => (words: string): boolean => (what === 'enters exiled' ? words.includes('"event":"enter"') && words.includes('"k":"moveInstead"')
  : what === 'enters as a copy of it' ? words.includes('"k":"entersAsCopy"') && words.includes('"fixed":') : words.includes('"event":"' + what + '"'));

/** Remembered per card: a library is frozen when it is made, so what a card says is a constant of it. */
const REPLACES = new WeakMap<CardDef, Map<Replacing, boolean>>();
function cardReplaces(lib: CardLibrary, key: DefKey, what: Replacing): boolean {
  const def = findDef(lib, key);
  if (!def) return true;
  let known = REPLACES.get(def);
  let says = known?.get(what);
  if (says === undefined) {
    says = replaces(what)(JSON.stringify(def));
    if (Object.isFrozen(def)) { if (!known) REPLACES.set(def, known = new Map()); known.set(what, says); }
  }
  return says;
}

/**
 * Whether a permanent may have a replacement ability like that now, to spare working the whole battlefield out for each of
 * many that move or are made one after another. A permanent has the abilities of its card, or those written on it, and those
 * that effects in force or static abilities give it; static abilities work from the battlefield, the command zone and the
 * graveyards (statics.ts). What is taken from cards elsewhere is activated abilities and keywords only. true is only "perhaps".
 */
export function mayReplace(state: GameState, lib: CardLibrary, what: Replacing): boolean {
  const says = replaces(what);
  const card = (key: CardKey | null): boolean => { const of = key === null ? undefined : state.cards[key]; return of !== undefined && cardReplaces(lib, of.def, what); };
  // (The doors of a copied Room are those of its card.)
  const room = (v: CopiableValues | null | undefined): boolean => v?.room !== undefined && cardReplaces(lib, v.room, what);
  const has = (o: GameObject | MergedPart): boolean => card(o.card) || room(o.copyOf) || room(o.tokenDef?.values) || carries(o, says) || ('pile' in o && o.pile !== undefined && o.pile.some(has));
  const there = (id: ObjId): boolean => { const o = state.objects[id]; return o !== undefined && has(o); };
  const { battlefield, command, graveyard } = state.zones;
  return battlefield.some(there) || command.some(there) || graveyard.some((ids) => ids.some(there))
    || state.effects.some((e) => (e.modify.k === 'copy' && room(e.modify.values)) || says(JSON.stringify(e.modify)));
}
