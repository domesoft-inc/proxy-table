// Computed characteristics of objects (CR 109.3, 613, 305.6).
//
// chars() starts from the copiable values (library.printedValues: a copy's values, a token's
// definition, or the face of the card that is up; CR 613.1, 707.2), adds the intrinsic mana
// abilities of basic land types (CR 305.6), then runs the layers. No characteristic is cached: the
// draft state changes many times within one state.v, so a cache could only be keyed by something
// as expensive to compute as the result. (statics.ts remembers which permanents have static
// abilities, nothing more.) The cost is one pass over the effects per call; use allChars to
// compute many objects with one pass.
import { once } from './asking.js';
import { sortColors } from './layers.js';
import type { Color } from '@proxytable/shared';
import { encodedAbilities } from './effects/cipher.js';
import { applyBestow, isBestowed } from './bestow.js';
import type { CharacteristicsModule } from './contracts.js';
import type { AbilityIR, ObjectFilter, Quantity } from './ir.js';
import { expandKeywords } from './builtin.js';
import { cloakAbilities } from './cloak.js';
import { gainedSuspend } from './suspend.js';
import { givenAbilities, giftsIn, readingGifts } from './spellKeywords.js';
import { applyChosen, chosenFor } from './chosen.js';
import { saysChosenColor } from './commander.js';
import { creatureTypesOf } from './creatureTypes.js';
import { timesPaid } from './kicker.js';
import { applyLayers, applyLayersAmong, matchesObjectFilter, setCopiable } from './layers.js';
import type { CardLibrary } from './library.js';
import { colorsOfCost, frontValue, halfCosts, libraryFacts, manaValueOf, NO_VALUES, printedValues } from './library.js';
import type { ContinuousEffect, CopiableValues, Derived, GameObject, GameState, ObjId, Seat, ZoneName } from './state.js';
import { cardOf, getObject, isCommander, objectsIn } from './state.js';
import { conditionsNow, quantitiesAsEntering, staticControl } from './statics.js';

/** An object before any continuous effect (CR 613.1). Fresh arrays and objects only: layers and callers may change them. */
function baseDerived(state: GameState, lib: CardLibrary, obj: GameObject): Derived {
  const card = cardOf(state, obj);
  const d: Derived = {
    id: obj.id,
    kind: obj.kind,
    card: obj.card,
    def: obj.tokenDef ? obj.tokenDef.def : card?.def ?? null,
    face: obj.face,
    zone: obj.zone,
    owner: obj.owner,
    controller: obj.controller,
    commander: isCommander(state, obj),
    name: '',
    manaCost: [],
    manaValue: 0,
    colors: [],
    supertypes: [],
    types: [],
    subtypes: [],
    power: null,
    toughness: null,
    basePower: null,
    baseToughness: null,
    loyalty: null,
    abilities: [],
    keywords: [],
    tapped: obj.status.tapped,
    faceDown: obj.status.faceDown,
    counters: { ...obj.counters },
    damage: obj.damage,
    ...(obj.many === undefined ? {} : { many: obj.many }),
    attachedTo: obj.attachedTo ? { ...obj.attachedTo } : null,
    partial: false,
    ...(obj.mutated === undefined ? {} : { mutated: obj.mutated }),
    ...(obj.zone === 'battlefield' && timesPaid(obj) > 0 ? { kicks: timesPaid(obj) } : {}),
    ...(obj.madeBy === undefined ? {} : { madeBy: obj.madeBy }),
    ...(obj.devoured === undefined ? {} : { devoured: obj.devoured.map((x) => ({ types: [...x.types], subtypes: [...x.subtypes], everyCreatureType: x.everyCreatureType })) }),
  };
  setCopiable(d, printedValues(state, lib, obj) ?? NO_VALUES);
  const front = frontValue(state, lib, obj);
  if (front !== null) d.manaValue = front;
  // A fused card on the stack has the characteristics of the halves chosen only (CR 709.3b, 702.102c).
  const halves = obj.zone === 'stack' && obj.stack && obj.stack.modes.length > 0 ? halfCosts(d.abilities.map((a) => a.ir)) : null;
  if (halves && obj.stack) {
    d.manaCost = obj.stack.modes.flatMap((i) => halves[i] ?? []);
    d.manaValue = manaValueOf(d.manaCost);
    d.colors = colorsOfCost(d.manaCost);
  }
  // On the stack each {X} of the mana cost is the X announced (CR 202.3e); anywhere else it is 0.
  if (obj.zone === 'stack' && obj.stack?.kind === 'spell' && obj.stack.x) d.manaValue += obj.stack.x * d.manaCost.filter((s) => s.kind === 'x').length;
  // The color chosen for a commander before the game: a characteristic-defining ability, in every zone (CR 604.3, 613.3, 903.4b).
  if (card?.color !== undefined && obj.kind === 'card' && d.abilities.some((a) => saysChosenColor(a.ir))) d.colors = [card.color];
  // What was chosen for it as it entered: an anchor word's abilities, and the choice for last known information (chosen.ts).
  applyChosen(d, obj);
  if (obj.encoded && obj.zone === 'battlefield') d.abilities = [...d.abilities, ...encodedAbilities(state, obj).map((ir) => ({ ir, origin: { k: 'rule' as const, rule: 'cipher' } }))];
  if (isBestowed(obj)) applyBestow(d);   // CR 702.103b
  // An ability on the stack is named after its source as it was (CR 113.7a).
  if (obj.kind === 'ability' && obj.stack?.sourceLki) d.name = obj.stack.sourceLki.name;
  return d;
}

type Wide = Extract<ContinuousEffect['modify'], { k: 'everyCreatureType' | 'addTypes' | 'setTypes' | 'setColors' | 'addColors' }>;
/** What a permanent says of its controller's cards elsewhere as well ("the same is true for creature spells you control and creature cards you own ..."). */
const wideOf = (abilities: readonly AbilityIR[]): { modify: Wide; spells?: readonly ObjectFilter[] }[] =>
  abilities.flatMap((a) => (a.kind === 'static' ? a.mods : [])).flatMap((m) => {
    if (!('modify' in m) || (m.modify.k !== 'everyCreatureType' && m.modify.k !== 'addTypes' && m.modify.k !== 'setTypes' && m.modify.k !== 'setColors' && m.modify.k !== 'addColors')) return [];
    if (m.modify.elsewhere) return [{ modify: m.modify }];
    // "Nonland permanents you control and permanent spells you control are enchantments": one of its parts speaks of spells.
    if (m.modify.k !== 'addTypes' || !('filter' in m.affected)) return [];
    const { filter } = m.affected;
    const spells = (filter.anyOf ?? [filter]).filter((f) => f.zone === 'stack');
    return spells.length > 0 ? [{ modify: m.modify, spells }] : [];
  });

/** Remembered per printed abilities list: library data is frozen and shared, so most lookups hit (as statics.ts does). */
const SAYS = new WeakMap<readonly AbilityIR[], boolean>();
function printedWide(abilities: readonly AbilityIR[]): boolean {
  let says = SAYS.get(abilities);
  if (says === undefined) {
    says = wideOf(abilities).length > 0;
    if (Object.isFrozen(abilities)) SAYS.set(abilities, says);
  }
  return says;
}

interface SaidWide { seat: Seat; source: ObjId; /** Only of spells like these. */ spells?: readonly ObjectFilter[]; modify: Wide; types: readonly string[]; color: Color | undefined }
/** What the permanents say of cards elsewhere, in the order they came: whose cards, and the type chosen for the one that says it. */
function saidWide(state: GameState, lib: CardLibrary): SaidWide[] {
  const out: SaidWide[] = [];
  const holds = conditionsNow(state, lib);
  for (const o of objectsIn(state, 'battlefield')) {
    // Printed first: hardly any game has such a permanent, and then no layers are worked out here.
    if (!printedWide(printedValues(state, lib, o)?.abilities ?? [])) continue;
    const source = chars(state, lib, o.id);
    const { types, color } = chosenFor(state, o.id);
    // "As long as ...": said only while that is so, as of the permanents it speaks of (CR 611.3a).
    const inForce = source.abilities.map((x) => x.ir).filter((ir) => ir.kind !== 'static' || !ir.cond || holds(ir.cond, source.controller, o.id));
    for (const said of wideOf(inForce)) out.push({ seat: source.controller, source: o.id, ...said, types: types ?? [], color });
  }
  return out;
}

/** What the cards off the battlefield ask of it, read once for however many cards ask (allChars). */
interface Elsewhere {
  /** What permanents say of their controller's cards and spells there. */
  said(): readonly SaidWide[];
  /** A number counted on the battlefield for a card's own size (CR 604.3). */
  size(q: Quantity, you: Seat, self: ObjId): number | null;
}

function elsewhere(state: GameState, lib: CardLibrary): Elsewhere {
  let said: SaidWide[] | null = null;
  let size: ReturnType<typeof quantitiesAsEntering> | null = null;
  return {
    said: () => (said ??= libraryFacts(lib).elsewhere ? saidWide(state, lib) : []),
    size: (q, you, self) => (size ??= quantitiesAsEntering(state, lib))(q, you, self),
  };
}

const NOT_PERMANENT: readonly string[] = ['instant', 'sorcery'];
function widelySaid(state: GameState, id: ObjId, d: Derived, from: Elsewhere): void {
  const obj = getObject(state, id);
  if (obj.zone === 'battlefield' || d.types.length === 0) return;
  const seat = obj.zone === 'stack' ? obj.controller : obj.owner;
  // (Asked of the card as it was before any of this: an artifact by one of them is no creature by the next.)
  const kinds = { creature: d.types.includes('creature'), land: d.types.includes('land'), nonlandPermanent: !d.types.includes('land') && !d.types.some((t) => NOT_PERMANENT.includes(t)) };
  for (const { seat: whose, source, spells, modify: m, types, color } of from.said()) {
    if (m.k === 'setColors' || m.k === 'addColors') {
      const colors = m.chosenColor ? (color === undefined ? null : [color]) : m.colors;
      if (colors) d.colors = sortColors(m.k === 'addColors' ? [...d.colors, ...colors] : [...colors]);
      continue;
    }
    if (spells ? !spells.some((f) => matchesObjectFilter(state, f, d, whose, source)) : whose !== seat || (m.elsewhere === 'graveyard' && obj.zone !== 'graveyard') || !kinds[m.elsewhere === 'graveyard' ? 'creature' : typeof m.elsewhere === 'string' ? m.elsewhere : 'creature']) continue;
    if (m.k === 'everyCreatureType') { d.everyCreatureType = true; continue; }
    if (m.chosen && types.length === 0) continue;
    if (m.k === 'addTypes') {
      d.types = [...new Set([...d.types, ...m.types])];
      d.subtypes = [...new Set([...d.subtypes, ...m.subtypes, ...(m.chosen ? types : [])])];
    } else {
      // "Are the chosen type": its other creature types go (CR 205.1a), changeling's with them.
      const gone = new Set(creatureTypesOf(d));
      d.subtypes = [...d.subtypes.filter((s) => !gone.has(s.toLowerCase())), ...types];
      if (d.keywords.includes('changeling')) d.everyCreatureType = false;
    }
  }
}

/** A power or toughness the card's own text defines is defined in every zone, not only on the battlefield (CR 604.3). */
function definedSizeElsewhere(state: GameState, id: ObjId, d: Derived, from: Elsewhere): void {
  const obj = getObject(state, id);
  // (A Vehicle card has the power and toughness printed on it in any other zone, CR 208.3.)
  if (obj.zone === 'battlefield' || (!d.types.includes('creature') && d.power === null && d.toughness === null)) return;
  for (const a of d.abilities) {
    if (a.ir.kind !== 'static') continue;
    for (const m of a.ir.mods) {
      if ('rule' in m || m.layer !== '7a' || !('t' in m.affected) || m.affected.t !== 'self' || m.modify.k !== 'setPT') continue;
      const size = (q: Quantity | null): number | null => (q === null ? null : from.size(q, obj.zone === 'stack' ? obj.controller : obj.owner, id));
      const power = size(m.modify.power);
      const toughness = size(m.modify.toughness);
      if (power !== null) d.power = power;
      if (toughness !== null) d.toughness = toughness;
    }
  }
}

/** While the rules about cards elsewhere are read, a card has only its own abilities (spellKeywords.ts): that is kept apart from what it is otherwise. */
const asRead = (key: string): string => (readingGifts() ? 'gifts ' + key : key);

// (Within one question that changes nothing, each is worked out once: asking.ts.)
export const chars: CharacteristicsModule['chars'] = (state, lib, id) => once(state, lib, asRead('chars ') + id, () => charsNow(state, lib, id));

const charsNow: CharacteristicsModule['chars'] = (state, lib, id) => {
  const d = baseDerived(state, lib, getObject(state, id));
  // The other permanents are worked out too only when the answer depends on them (CR 613.8, layers.ts).
  applyLayersAmong(state, lib, { [id]: d }, () => objectsIn(state, 'battlefield').filter((o) => o.id !== id).map((o) => baseDerived(state, lib, o)));
  // CR 702: the abilities keywords stand for (ward, prowess, equip, ...), after the layers.
  cloakAbilities(state, lib, d, (s, x) => chars(s, lib, x));   // CR 701.58
  givenAbilities(state, lib, d, (x) => chars(state, lib, x), giftsIn(state, lib));
  expandKeywords(d);
  const from = elsewhere(state, lib);
  widelySaid(state, id, d, from);
  definedSizeElsewhere(state, id, d, from);
  gainedSuspend(state, d);   // CR 702.62: an exiled card that was given suspend
  return d;
};

/**
 * Who controls an object now (CR 108.4): for a permanent, after control-changing effects
 * (layer 2, CR 613.1b). GameObject.controller is the BASE controller, the one it has with no
 * such effect; every rules decision about a permanent's controller goes through here or
 * through chars().controller. Off the battlefield it is GameObject.controller.
 */
export function controllerOf(state: GameState, lib: CardLibrary, obj: GameObject): Seat {
  if (obj.zone !== 'battlefield' || !(state.effects.some((e) => e.layer === '2') || staticControl(state, lib))) return obj.controller;
  return chars(state, lib, obj.id).controller;
}

/** The same for what is counted, compared or added up: a card exiled face down has no characteristics (CR 406.3a), so the answer tells nobody what it is. */
export const countedChars: CharacteristicsModule['allChars'] = (state, lib, zone = 'battlefield') => {
  const all = allChars(state, lib, zone);
  return zone === 'exile' ? all.map((d) => (d.faceDown ? unknownCard(d) : d)) : all;
};

/** An object of which only is known that it is there, whose it is and what lies on it. */
function unknownCard(d: Derived): Derived {
  const bare: Derived = { ...d, kind: 'card', keywords: [], manaValue: 0, power: null, toughness: null, basePower: null, baseToughness: null, loyalty: null };
  setCopiable(bare, NO_VALUES);
  return bare;
}

/** The permanents a seat controls now (controllerOf), in battlefield order. */
export function controlledBy(state: GameState, lib: CardLibrary, seat: Seat): GameObject[] {
  const all = objectsIn(state, 'battlefield');
  if (!(state.effects.some((e) => e.layer === '2') || staticControl(state, lib))) return all.filter((o) => o.controller === seat);
  return all.filter((o) => chars(state, lib, o.id).controller === seat);
}

export const allChars: CharacteristicsModule['allChars'] = (state, lib, zone = 'battlefield') =>
  // The list is the caller's own, what is in it is shared.
  [...once(state, lib, asRead('allChars ') + zone, () => allCharsNow(state, lib, zone))];

const allCharsNow = (state: GameState, lib: CardLibrary, zone: ZoneName): Derived[] => {
  // (What holds the place of a spell whose card went elsewhere while it resolves is no spell, and nothing on the stack: effects.ts goesOn.)
  const objects = objectsIn(state, zone).filter((obj) => !obj.stack?.left);
  const base: Record<ObjId, Derived> = {};
  const out = objects.map((obj) => (base[obj.id] = baseDerived(state, lib, obj)));
  applyLayers(state, lib, base);
  // What the battlefield says of cards elsewhere is read once for all of them, and only when one asks.
  const from = elsewhere(state, lib);
  const gifts = giftsIn(state, lib);
  for (const d of out) { cloakAbilities(state, lib, d, (s, x) => chars(s, lib, x)); givenAbilities(state, lib, d, (x) => chars(state, lib, x), gifts); expandKeywords(d); widelySaid(state, d.id, d, from); definedSizeElsewhere(state, d.id, d, from); gainedSuspend(state, d); }
  return out;
};
