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
import { applyBestow, isBestowed } from './bestow.js';
import type { CharacteristicsModule } from './contracts.js';
import type { AbilityIR, Quantity } from './ir.js';
import { expandKeywords } from './builtin.js';
import { cloakAbilities } from './cloak.js';
import { gainedSuspend } from './suspend.js';
import { givenToSpell } from './spellKeywords.js';
import { applyChosen } from './chosen.js';
import { applyLayers, applyLayersAmong, setCopiable } from './layers.js';
import type { CardLibrary } from './library.js';
import { colorsOfCost, halfCosts, manaValueOf, printedValues } from './library.js';
import type { CopiableValues, Derived, GameObject, GameState, ObjId, Seat, ZoneName } from './state.js';
import { cardOf, getObject, isCommander, objectsIn } from './state.js';
import { quantitiesAsEntering, staticControl } from './statics.js';

/** The values of an object that has none: an emblem, or an ability on the stack (CR 113.7a). */
const NO_VALUES: CopiableValues = {
  name: '', manaCost: [], colors: [], supertypes: [], types: [], subtypes: [], power: null, toughness: null, loyalty: null, abilities: [],
};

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
  };
  setCopiable(d, printedValues(state, lib, obj) ?? NO_VALUES);
  // A fused card on the stack has the characteristics of the halves chosen only (CR 709.3b, 702.102c).
  const halves = obj.zone === 'stack' && obj.stack && obj.stack.modes.length > 0 ? halfCosts(d.abilities.map((a) => a.ir)) : null;
  if (halves && obj.stack) {
    d.manaCost = obj.stack.modes.flatMap((i) => halves[i] ?? []);
    d.manaValue = manaValueOf(d.manaCost);
    d.colors = colorsOfCost(d.manaCost);
  }
  // On the stack each {X} of the mana cost is the X announced (CR 202.3e); anywhere else it is 0.
  if (obj.zone === 'stack' && obj.stack?.kind === 'spell' && obj.stack.x) d.manaValue += obj.stack.x * d.manaCost.filter((s) => s.kind === 'x').length;
  // What was chosen for it as it entered: an anchor word's abilities, and the choice for last known information (chosen.ts).
  applyChosen(d, obj);
  if (isBestowed(obj)) applyBestow(d);   // CR 702.103b
  // An ability on the stack is named after its source as it was (CR 113.7a).
  if (obj.kind === 'ability' && obj.stack?.sourceLki) d.name = obj.stack.sourceLki.name;
  return d;
}

const saysEveryType = (abilities: readonly AbilityIR[]): boolean =>
  abilities.some((a) => a.kind === 'static' && a.mods.some((m) => 'modify' in m && m.modify.k === 'everyCreatureType' && m.modify.elsewhere === true));

/** Remembered per printed abilities list: library data is frozen and shared, so most lookups hit (as statics.ts does). */
const SAYS = new WeakMap<readonly AbilityIR[], boolean>();
function printedSaysEveryType(abilities: readonly AbilityIR[]): boolean {
  let says = SAYS.get(abilities);
  if (says === undefined) {
    says = saysEveryType(abilities);
    if (Object.isFrozen(abilities)) SAYS.set(abilities, says);
  }
  return says;
}

/** The players a permanent of theirs says it for: "the same is true for creature spells you control and creature cards you own that aren't on the battlefield." */
function everyTypeSeats(state: GameState, lib: CardLibrary): Seat[] {
  const seats: Seat[] = [];
  for (const o of objectsIn(state, 'battlefield')) {
    // Printed first: hardly any game has such a permanent, and then no layers are worked out here.
    if (!printedSaysEveryType(printedValues(state, lib, o)?.abilities ?? [])) continue;
    const source = chars(state, lib, o.id);
    if (!seats.includes(source.controller) && saysEveryType(source.abilities.map((x) => x.ir))) seats.push(source.controller);
  }
  return seats;
}

/** What the cards off the battlefield ask of it, read once for however many cards ask (allChars). */
interface Elsewhere {
  /** The players whose creature cards and spells are every creature type. */
  everyType(): readonly Seat[];
  /** A number counted on the battlefield for a card's own size (CR 604.3). */
  size(q: Quantity, you: Seat, self: ObjId): number | null;
}

function elsewhere(state: GameState, lib: CardLibrary): Elsewhere {
  let seats: Seat[] | null = null;
  let size: ReturnType<typeof quantitiesAsEntering> | null = null;
  return {
    everyType: () => (seats ??= once(state, lib, 'everyTypeSeats', () => everyTypeSeats(state, lib))),
    size: (q, you, self) => (size ??= quantitiesAsEntering(state, lib))(q, you, self),
  };
}

function everyTypeElsewhere(state: GameState, id: ObjId, d: Derived, from: Elsewhere): void {
  const obj = getObject(state, id);
  if (obj.zone === 'battlefield' || !d.types.includes('creature')) return;
  if (from.everyType().includes(obj.zone === 'stack' ? obj.controller : obj.owner)) d.everyCreatureType = true;
}

/** A power or toughness the card's own text defines is defined in every zone, not only on the battlefield (CR 604.3). */
function definedSizeElsewhere(state: GameState, id: ObjId, d: Derived, from: Elsewhere): void {
  const obj = getObject(state, id);
  if (obj.zone === 'battlefield' || !d.types.includes('creature')) return;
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

// (Within one question that changes nothing, each is worked out once: asking.ts.)
export const chars: CharacteristicsModule['chars'] = (state, lib, id) => once(state, lib, 'chars ' + id, () => charsNow(state, lib, id));

const charsNow: CharacteristicsModule['chars'] = (state, lib, id) => {
  const d = baseDerived(state, lib, getObject(state, id));
  // The other permanents are worked out too only when the answer depends on them (CR 613.8, layers.ts).
  applyLayersAmong(state, lib, { [id]: d }, () => objectsIn(state, 'battlefield').filter((o) => o.id !== id).map((o) => baseDerived(state, lib, o)));
  // CR 702: the abilities keywords stand for (ward, prowess, equip, ...), after the layers.
  cloakAbilities(state, lib, d, (s, x) => chars(s, lib, x));   // CR 701.58
  givenToSpell(state, lib, d, (x) => chars(state, lib, x));
  expandKeywords(d);
  const from = elsewhere(state, lib);
  everyTypeElsewhere(state, id, d, from);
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

/** The permanents a seat controls now (controllerOf), in battlefield order. */
export function controlledBy(state: GameState, lib: CardLibrary, seat: Seat): GameObject[] {
  const all = objectsIn(state, 'battlefield');
  if (!(state.effects.some((e) => e.layer === '2') || staticControl(state, lib))) return all.filter((o) => o.controller === seat);
  return all.filter((o) => chars(state, lib, o.id).controller === seat);
}

export const allChars: CharacteristicsModule['allChars'] = (state, lib, zone = 'battlefield') =>
  // The list is the caller's own, what is in it is shared.
  [...once(state, lib, 'allChars ' + zone, () => allCharsNow(state, lib, zone))];

const allCharsNow = (state: GameState, lib: CardLibrary, zone: ZoneName): Derived[] => {
  const objects = objectsIn(state, zone);
  const base: Record<ObjId, Derived> = {};
  const out = objects.map((obj) => (base[obj.id] = baseDerived(state, lib, obj)));
  applyLayers(state, lib, base);
  // What the battlefield says of cards elsewhere is read once for all of them, and only when one asks.
  const from = elsewhere(state, lib);
  for (const d of out) { cloakAbilities(state, lib, d, (s, x) => chars(s, lib, x)); givenToSpell(state, lib, d, (x) => chars(state, lib, x)); expandKeywords(d); everyTypeElsewhere(state, d.id, d, from); definedSizeElsewhere(state, d.id, d, from); gainedSuspend(state, d); }
  return out;
};
