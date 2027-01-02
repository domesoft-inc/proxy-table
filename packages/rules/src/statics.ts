// Continuous effects of static abilities (CR 604, 611.3, 613): read from the permanents on the
// battlefield every time characteristics are computed, never stored.
//
// layers.ts asks staticEffects() for the effects and files them with the stored ones, so a
// static pump, a keyword grant, a type or colour change takes its place in the layers by the
// timestamp of the permanent it comes from (CR 613.7a).
//
// Known simplifications, each flagged where it bites:
//  - A static ability is read from the copiable values of its permanent (CR 707.2). layers.ts
//    drops the effects of one whose permanent has lost its abilities (staticInfo), and asks
//    grantedStaticEffects for those another effect gave a permanent, when they work in layer 7;
//    one that would change types, colours or abilities is still not applied ("check this").
//  - "As long as" conditions and "for each" amounts are worked out from copiable values too,
//    because working them out from computed characteristics would need the layers to have run
//    (the dependency of CR 613.8). Counters and control changes are therefore not seen by them.
//  - Who "you" is for a static ability is its permanent's base controller, corrected for
//    stored control effects that name the permanent (CR 613.1b).
import type { Color } from '@proxytable/shared';
import type { AbilityIR, Comparison, ConditionIR, ObjectFilter, Trait, Quantity, StaticIR } from './ir.js';
import { askedTypes, creatureTypesOf, howManyDevoured, isOfSubtype } from './creatureTypes.js';
import { conditionOf, keywordsOfKind, worksIn } from './ir.js';
import type { CardDef, CardLibrary } from './library.js';
import { faceOf, findDef, frontValue, isRoom, manaValueOf, NO_VALUES, printedValues } from './library.js';
import { chosenFor, chosenOf, landsNamed, ofChosenLand, wordHolds } from './chosen.js';
import { countersAmong, countersOf, enteredThisTurn, inCombatWith } from './filterMore.js';
import { linkedCount, linkedIds, linkedValues } from './linked.js';
import { intrinsicAbilities } from './layers.js';
import { abilitiesOfKeyword } from './builtin.js';
import type { ContinuousEffect, CopiableValues, Derived, GameObject, GameState, ObjId, LowerHalf, Seat } from './state.js';
import { paidExtra, wasKicked } from './kicker.js';
import { forEach } from './swarm.js';
import { LAYERS, howMany, tally, countersOnPlayers, partOf, apnapOrder, happened, happenedLastTurn, isCommander, isPlaying, differentNames, mostOfAName, objectsIn, lifeAmong, opponentsOf, phaseOf, readTurnLog, sinceLastUpkeep, whereIs, yourNumber } from './state.js';
import { beganNumber, isPrime, turnFact, turnedObjects } from './turnFacts.js';
import { countsParty, kindsAmong, partySize, PERMANENT_TYPES } from './kinds.js';
import { hasBlessing, hasStory } from './blessing.js';
import { emblemIds } from './emblems.js';
import { commanderColors } from './commander.js';
import { hasCompleted, initiativeOf } from './dungeons.js';
import { attackingPlayer, monarchOf, playerIs } from './monarch.js';
import { castHow } from './foretell.js';
import { hasAdventure } from './traits.js';

const cmp = (a: number, c: Comparison, b: number): boolean =>
  c === '<' ? a < b : c === '<=' ? a <= b : c === '=' ? a === b : c === '>=' ? a >= b : c === '>' ? a > b : a !== b;

/** The controller of a permanent after stored control effects that are locked to it (CR 613.1b). */
export function quickController(state: GameState, obj: GameObject): Seat {
  let seat = obj.controller;
  let best = -1;
  for (const e of state.effects) {
    if (e.layer !== '2' || e.modify.k !== 'control' || !('locked' in e.affected) || !e.affected.locked.includes(obj.id)) continue;
    if (e.duration === 'untilEOT' && state.turn.number > e.createdTurn) continue;
    if (e.timestamp > best) { best = e.timestamp; seat = e.modify.to; }
  }
  return seat;
}

interface Printed { obj: GameObject; v: CopiableValues; controller: Seat; commander?: boolean; /** To know the cards that have an Adventure by (traits.ts). */ lib?: CardLibrary; /** It is no more: what the turn's log has of it, as it was then. */ was?: Derived }

/** The traits copiable values can tell (text/grammar/staticMore.ts SEEN_TRAITS); with any other nothing fits. */
function traitPrinted(t: Trait, p: Printed, you: Seat): boolean {
  const { transformed, nameless, colorsAll, symbol, notYours, adventure, ...others } = t;
  if (Object.keys(others).length > 0) return false;
  return (!transformed || p.obj.face === 'back') && (!nameless || p.v.name === '') && (colorsAll ?? []).every((c) => p.v.colors.includes(c)) && (!notYours || p.obj.owner !== you)
    && (!adventure || (p.lib !== undefined && hasAdventure(p.lib, p.v.name)))
    && (symbol === undefined || p.v.manaCost.some((s) => JSON.stringify(s).includes('"' + symbol + '"')));
}

/** A filter against copiable values (no layers): enough for the conditions and counts of static abilities. */
function matchesPrinted(state: GameState, f: ObjectFilter, p: Printed, you: Seat, source: ObjId | null, that?: Seat, all?: readonly Printed[]): boolean {
  const v = p.v;
  const subs = v.subtypes.map((s) => s.toLowerCase());
  if (f.types && !f.types.some((t) => v.types.includes(t))) return false;
  if (f.allTypes && !f.allTypes.every((t) => v.types.includes(t))) return false;
  if (f.subtypes && !f.subtypes.some((s) => isOfSubtype(v, s, askedTypes(f)))) return false;
  if (f.allSubtypes && !f.allSubtypes.every((s) => isOfSubtype(v, s, askedTypes(f)))) return false;
  if (f.supertypes && !f.supertypes.some((s) => v.supertypes.includes(s))) return false;
  if (f.colors && !f.colors.some((c) => v.colors.includes(c))) return false;
  if (f.colorless && v.colors.length > 0) return false;
  if (f.controller === 'you' && p.controller !== you) return false;
  if (f.controller === 'opponent' && p.controller === you) return false;
  // "That player" is somebody only inside a 'forPlayer' condition, which looks at each player in turn.
  if (f.controller === 'defendingPlayer' || f.controller === 'controllerOfIt' || (f.controller === 'thatPlayer' && (that === undefined || p.controller !== that))) return false;
  if (f.tapped !== undefined && p.obj.status.tapped !== f.tapped) return false;
  if (f.other && p.obj.id === source) return false;
  if (f.nameIsSelf && p.obj.id !== source) return false;
  if (f.namedAsSelf) { const me = all?.find((x) => x.obj.id === source)?.v.name; if (me ? v.name !== me : p.obj.id !== source) return false; }   // CR 201.2
  if (f.onSource && (p.obj.attachedTo === null || !('obj' in p.obj.attachedTo) || p.obj.attachedTo.obj !== source)) return false;
  if (f.owner === 'thatPlayer') return false;
  if (f.owner === 'you' && p.obj.owner !== you) return false;
  if (f.commander !== undefined && (p.commander === true) !== f.commander) return false;
  if (f.token !== undefined && (p.obj.kind === 'token') !== f.token) return false;
  if (f.name !== undefined && v.name.toLowerCase() !== f.name.toLowerCase()) return false;
  if (f.power && (v.power === null || !cmp(v.power.n, f.power[0], f.power[1]))) return false;
  if (f.toughness && (v.toughness === null || !cmp(v.toughness.n, f.toughness[0], f.toughness[1]))) return false;
  // Copiable values are the base ones here (CR 613.4).
  if (f.baseEither !== undefined && v.power?.n !== f.baseEither && v.toughness?.n !== f.baseEither) return false;
  if (f.plain && v.abilities.length > 0) return false;
  if (f.keyword && !v.abilities.some((a) => a.kind === 'keyword' && a.kw === f.keyword)) return false;
  if (f.zone !== undefined && f.zone !== 'battlefield' && f.zone !== p.obj.zone) return false;
  if (f.not && matchesPrinted(state, f.not, p, you, source, that, all)) return false;
  // Counters, damage and the number of colours are read as they are; what is attached, from the
  // other permanents when the caller has them. Whom it fights and comparisons with another object are
  // not judged here (the reader keeps them out of static abilities, text/settleMore.ts).
  if (f.counters) {
    const n = countersOf(p.obj.counters, f.counters.kind);
    if (f.counters.n ? !cmp(n, f.counters.n[0], f.counters.n[1]) : n < 1) return false;
  }
  if (f.damaged && p.obj.damage <= 0) return false;
  if (f.designation && !(p.obj.designations ?? []).includes(f.designation)) return false;
  if (f.colorCount && !cmp(v.colors.length, f.colorCount[0], f.colorCount[1])) return false;
  // Mana value is no layer's to change: the back face of a transformed card has its front's (CR 202.3b), what lies face down
  // has none (708.2), and a spell that was cast had the X announced for it (202.3e).
  if (f.manaValue || f.manaValueIs) {
    const n = p.was ? p.was.manaValue : p.obj.status.faceDown ? 0 : (p.lib ? frontValue(state, p.lib, p.obj) : null) ?? manaValueOf(v.manaCost);
    if (f.manaValue && !cmp(n, f.manaValue[0], f.manaValue[1])) return false;
    if (f.manaValueIs && (n % 2 === 0) !== (f.manaValueIs === 'even')) return false;
  }
  // (basePower is not judged: layer 7b may set it, and this is asked before the layers run. A description with it fits whatever its other fields say.)
  // Who attacks and blocks, and what the turn's log has of a permanent, are facts no layer changes (CR 508.1, 509.1, 400.7).
  const attacker = f.attacking === undefined && f.blocked === undefined ? undefined : state.turn.combat?.attackers.find((a) => a.id === p.obj.id);
  if (f.attacking !== undefined && (attacker !== undefined || p.was?.leftAttacking === true) !== f.attacking) return false;
  if (f.blocking !== undefined && (state.turn.combat?.blockers.some((b) => b.id === p.obj.id) || p.was?.leftBlocking === true) !== f.blocking) return false;
  if (f.blocked !== undefined && attacker?.blocked !== f.blocked) return false;
  if (f.enteredThisTurn && !((p.was ?? p.obj).zone === 'battlefield' && enteredThisTurn(state, p.obj.id))) return false;
  if (f.crewedSource && !(source !== null && readTurnLog(state)?.crewedBy?.[source]?.includes(p.obj.id))) return false;   // CR 702.122c
  if (f.attackedThisTurn && !((p.was ?? p.obj).zone === 'battlefield' && readTurnLog(state)?.attacked.includes(p.obj.id))) return false;
  if (f.attached) {
    const subtype = f.attachedKind !== undefined ? f.attachedKind.toLowerCase() : f.attached === 'equipped' ? 'equipment' : 'aura';
    if (!all || !all.some((x) => x.obj.attachedTo !== null && 'obj' in x.obj.attachedTo && x.obj.attachedTo.obj === p.obj.id && (f.attachedBy === undefined || x.controller === (f.attachedBy === 'you' ? you : p.controller)) && x.v.subtypes.some((s) => s.toLowerCase() === subtype))) return false;
  }
  if (f.attachedTo) {
    const hostOf = (x: Printed | undefined): ObjId | null => (x && x.obj.attachedTo !== null && 'obj' in x.obj.attachedTo ? x.obj.attachedTo.obj : null);
    const host = hostOf(p);
    // "Equipped creature gets +1/+0 for each Equipment attached to it".
    if (f.attachedTo === 'host') { if (host === null || hostOf(all?.find((x) => x.obj.id === source)) !== host) return false; }
    else if (f.attachedTo === 'yourCreature' || f.attachedTo === 'yourPermanent') {
      // Said of what "you" control (CR 109.5), as it is controlled by then.
      const on = host === null ? undefined : all?.find((x) => x.obj.id === host);
      if (!on || you === undefined || on.controller !== you || (f.attachedTo === 'yourCreature' && !on.v.types.includes('creature'))) return false;
    } else if (host === null || (f.attachedTo === 'creature' ? !(all?.some((x) => x.obj.id === host && x.v.types.includes('creature')) ?? false) : f.attachedTo !== 'self' || host !== source)) return false;
  }
  if (f.faceDown !== undefined && p.obj.status.faceDown !== f.faceDown) return false;
  if (f.inCombatWith || f.powerVs || f.notRef || f.sameNameAsSource || f.goaded || f.attackingYou || f.attackingFoe || f.attackingThat || f.ofEnchanted) return false;
  if (f.trait && !traitPrinted(f.trait, p, you)) return false;
  if (f.xCost && !v.manaCost.some((s) => s.kind === 'x')) return false;
  if (f.anyOf && !f.anyOf.some((g) => matchesPrinted(state, g, p, you, source, that, all))) return false;
  return true;
}

/** The devotion of a player to a colour (CR 700.5): each mana symbol of it among the costs of their permanents. */
function devotionIn(all: readonly Printed[], you: Seat, color: Color, also?: Color): number {
  let n = 0;
  for (const p of all) {
    if (p.controller !== you) continue;
    for (const a of p.v.abilities) if (a.kind === 'static' && !a.cond) for (const m of a.mods) if ('rule' in m && m.rule.k === 'moreDevotion') n += m.rule.n * howMany(p.obj);
    for (const s of p.v.manaCost) if ([color, ...(also ? [also] : [])].some((c) => ('c' in s && s.c === c) || ('options' in s && s.options?.includes(c)))) n += howMany(p.obj);   // CR 700.5a: a symbol of both counts once.
  }
  return n;
}

/** How many times this commander has been cast from the command zone (CR 903.8); null when there is no such card. */
export function castsOfThis(state: GameState, id: ObjId | null | undefined): number | null {
  const card = id == null ? null : state.objects[id]?.card ?? null;
  return card === null ? null : state.cards[card]?.castsFromCommand ?? null;
}

/** How many times a player has cast a commander of theirs from the command zone (CR 903.8). */
export function commanderCasts(state: GameState, you: Seat): number {
  return Object.values(state.cards).reduce((n, c) => (c.owner === you && c.commander ? n + c.castsFromCommand : n), 0);
}

/** The greatest mana value among the commanders a player owns, in whichever zone each is (CR 903.3, 202.3b); 0 with none. */
export function greatestCommander(state: GameState, lib: CardLibrary, you: Seat, here?: true): number {
  return Math.max(0, ...commanderValues(state, lib, you, here));
}

/** The mana value of each commander the player owns, in no order that matters. */
export function commanderValues(state: GameState, lib: CardLibrary, you: Seat, here?: true): number[] {
  const all: number[] = [];
  for (const o of Object.values(state.objects)) {
    if (o.owner !== you || !isCommander(state, o) || (here && o.zone !== 'battlefield' && o.zone !== 'command')) continue;
    const v = printedValues(state, lib, o);
    // CR 202.3e: on the stack each {X} is the X announced.
    const x = o.zone === 'stack' && o.stack?.kind === 'spell' ? o.stack.x ?? 0 : 0;
    if (v) all.push(manaValueOf(v.manaCost) + x * v.manaCost.filter((s) => s.kind === 'x').length);
  }
  return all;
}

export function devotion(state: GameState, lib: CardLibrary, you: Seat, color: Color, without?: ObjId, also?: Color): number {
  return devotionIn(everyoneOf(state, lib)().filter((p) => p.obj.id !== without), you, color, also);
}

/** The cards of a zone off the battlefield that a filter names, by their printed values (CR 208.2); their owner stands for the controller (CR 108.4a). */
function cardsIn(state: GameState, lib: CardLibrary, f: ObjectFilter, you: Seat, source: ObjId | null, that?: Seat): Printed[] {
  const out: Printed[] = [];
  for (const o of objectsIn(state, f.zone as 'graveyard' | 'hand' | 'exile')) {
    // A card exiled face down has no characteristics to count by (CR 406.3a).
    const v = o.zone === 'exile' && o.status.faceDown ? NO_VALUES : printedValues(state, lib, o);
    if (!v) continue;
    const p = { obj: o, v, controller: o.owner, commander: isCommander(state, o), lib };
    if (matchesPrinted(state, f, p, you, source, that)) out.push(p);
  }
  return out;
}

/** How many permanents or cards these are (swarm.ts). */
const counted = (found: readonly Printed[]): number => found.reduce((n, p) => n + howMany(p.obj), 0);

/** The top card of a player's library or graveyard, by its printed values (CR 109.3); the last of the zone's list. */
function topCardOf(state: GameState, lib: CardLibrary | undefined, you: Seat, zone: 'library' | 'graveyard'): Printed | null {
  const obj = state.objects[state.zones[zone][you]?.at(-1) ?? ''];
  const v = obj && lib ? printedValues(state, lib, obj) : null;
  return obj && v ? { obj, v, controller: obj.owner, commander: isCommander(state, obj), ...(lib ? { lib } : {}) } : null;
}

/** The activated abilities of a card away from the battlefield; a land card has the mana ability of each of its basic land types too (CR 305.6), and a keyword is the ability it stands for (crew, level up: builtin.ts). */
const activatedOf = (v: CopiableValues): AbilityIR[] => [...v.abilities, ...intrinsicAbilities(v).map((x) => x.ir), ...v.abilities.flatMap((a) => (a.kind === 'keyword' ? abilitiesOfKeyword(a) : []))].filter((x) => x.kind === 'activated');

/** How many those are, by name when that is what is counted ("differently named"). */
const countedAs = (q: { distinct?: true; sameName?: true }, found: readonly Printed[]): number =>
  (q.distinct ? differentNames(found.map((p) => p.v.name)) : q.sameName ? mostOfAName(found.map((p) => ({ name: p.v.name, many: howMany(p.obj) }))) : counted(found));

/** A number for a static ability; null when it cannot be worked out here. */
function quantityPrinted(state: GameState, q: Quantity, all: readonly Printed[], you: Seat, source: ObjId, that?: Seat, lib?: CardLibrary): number | null {
  if (typeof q === 'number') return q;
  if ('count' in q && q.of !== undefined) {
    // "The number of nonbasic lands the chosen player controls": nobody chosen, nothing of theirs (CR 607.2d).
    // "Creature cards in its controller's graveyard", of an Aura: whoever controls what it is on.
    const held = q.of.t === 'enchanted' ? state.objects[source]?.attachedTo : undefined;
    if (q.of.t !== 'enchanted' && (q.of.t !== 'player' || q.of.p !== 'chosenPlayer')) return null;
    const { of: _of, ...rest } = q;
    const seat = held && 'obj' in held ? all.find((p) => p.obj.id === held.obj)?.controller : q.of.t === 'enchanted' ? undefined : chosenFor(state, source).player;
    return seat === undefined ? 0 : quantityPrinted(state, { ...rest, count: { ...q.count, controller: 'thatPlayer' } }, all, you, source, seat, lib);
  }
  // "The number of lands defending player controls" (CR 508.5): while the source attacks nobody there is none.
  if ('count' in q && q.count.controller === 'defendingPlayer') {
    const seat = state.turn.combat?.attackers.find((a) => a.id === source)?.defender;
    return seat === undefined ? 0 : quantityPrinted(state, { ...q, count: { ...q.count, controller: 'thatPlayer' } }, all, you, source, seat, lib);
  }
  if ('ofEach' in q || 'ofSpell' in q) return null;
  if ('playersWho' in q) {
    const vs = apnapOrder(state).filter((s) => isPlaying(state, s) && (q.among === 'all' || s !== you)).map((seat) => conditionPrinted(state, q.playersWho, all, you, source, seat, undefined, lib));
    return vs.includes(null) ? null : vs.filter((v) => v === true).length;
  }
  if ('opponentsLife' in q) return lifeAmong(state, you, q);
  // "for each creature card exiled with ~" (CR 607.2a): the cards the source's linked ability exiled (linked.ts).
  if ('count' in q && q.count.linkedTo !== undefined) return linkedCount(state, lib, source, q.count);
  if ('count' in q && (q.count.zone === 'graveyard' || q.count.zone === 'hand' || q.count.zone === 'exile')) return lib ? countedAs(q, cardsIn(state, lib, q.count, you, source, that)) : null;
  // "For each land on the battlefield with the same name as the exiled card" (CR 201.2a, 607.2a): a card with two names has either.
  if ('count' in q && q.count.nameOfExiled) {
    const { nameOfExiled: _n, ...rest } = q.count;
    const names = (n: string): string[] => n.toLowerCase().split(' // ').filter((x) => x !== '');
    const exiled = (linkedValues(state, lib, source, { linkedTo: 'exiled' }) ?? []).flatMap((v) => names(v.name));
    return quantityPrinted(state, { ...q, count: rest }, all.filter((p) => names(p.v.name).some((x) => exiled.includes(x))), you, source, that, lib);
  }
  // "If a creature is attacking you" (CR 508.1b): who attacks whom is no value the layers change.
  if ('count' in q && q.count.attackingYou) {
    const { attackingYou: _a, ...rest } = q.count;
    const mine = new Set((state.turn.combat?.attackers ?? []).filter((a) => a.target !== null && 'player' in a.target && a.target.player === you).map((a) => a.id));
    return counted(all.filter((p) => mine.has(p.obj.id) && matchesPrinted(state, rest, p, you, source, that, all)));
  }
  // "As long as it's blocking or blocked by a Goblin" (CR 509.1g): of the source or of what it is attached to.
  if ('count' in q && q.count.inCombatWith) {
    const { inCombatWith: w, ...rest } = q.count;
    const me = all.find((x) => x.obj.id === source);
    const id = w.t === 'self' ? source : (w.t === 'equipped' || w.t === 'enchanted') && me?.obj.attachedTo && 'obj' in me.obj.attachedTo ? me.obj.attachedTo.obj : null;
    return id === null ? 0 : counted(all.filter((p) => inCombatWith(state, p.obj.id, id) && matchesPrinted(state, rest, p, you, source, that, all)));
  }
  if ('count' in q) {
    return countedAs(q, all.filter((p) => matchesPrinted(state, q.count, p, you, source, that, all)));
  }
  // Cards in exile have their printed values (CR 109.3).
  if ('colorsAmong' in q && q.colorsAmong.linkedTo !== undefined) { const seen = linkedValues(state, lib, source, q.colorsAmong); return seen && new Set(seen.flatMap((v) => v.colors)).size; }
  if ('total' in q && q.of.linkedTo !== undefined && !q.also && q.total !== 'counters') {
    const each = linkedValues(state, lib, source, q.of)?.map((v) => (q.total === 'manaValue' ? manaValueOf(v.manaCost) : (q.total === 'power' ? v.power?.n : v.toughness?.n) ?? 0));
    return each === undefined ? null : q.greatest ? Math.max(0, ...each) : each.reduce((a, b) => a + b, 0);
  }
  if ('colorsAmong' in q) return new Set(all.filter((p) => matchesPrinted(state, q.colorsAmong, p, you, source, that, all)).flatMap((p) => p.v.colors)).size;
  if ('devotion' in q) return devotionIn(all, you, q.devotion, q.also);
  if ('kindsAmong' in q) {
    const zone = q.kindsAmong.zone;
    const found = zone === 'graveyard' || zone === 'hand' || zone === 'exile' ? (lib ? cardsIn(state, lib, q.kindsAmong, you, source, that) : null) : all.filter((p) => matchesPrinted(state, q.kindsAmong, p, you, source, that, all));
    return found && kindsAmong(q.kind, found.map((p) => ({ subtypes: p.v.subtypes, types: p.v.types, abilities: p.v.abilities, colors: p.v.colors, manaCost: p.v.manaCost, ...(p.v.zeroCost ? { zeroCost: true as const } : {}), manaValue: manaValueOf(p.v.manaCost) })));
  }
  if ('party' in q) return partySize(all.filter((p) => p.controller === you && p.v.types.includes('creature')).map((p) => ({ ...p.v, many: howMany(p.obj) })));
  if ('playerCounters' in q && q.of === 'all') return countersOnPlayers(state, q.playerCounters);
  if ('playerCounters' in q) return q.of === 'thatPlayer' && that === undefined ? null : state.players[q.of === 'you' ? you : that as Seat]?.counters[q.playerCounters] ?? 0;
  if ('yours' in q) return yourNumber(state, you, q.yours);
  if ('commandersValue' in q) return lib ? greatestCommander(state, lib, you, q.here) : null;
  if ('commanderColors' in q) return lib ? commanderColors(state, lib, you) : null;
  if ('commanderCasts' in q) return q.commanderCasts !== 'you' ? null : commanderCasts(state, you);
  if ('minus' in q) {
    const a = quantityPrinted(state, q.minus[0], all, you, source, that, lib);
    const b = quantityPrinted(state, q.minus[1], all, you, source, that, lib);
    return a === null || b === null ? null : q.greater ? Math.max(a, b) : q.abs ? Math.abs(a - b) : a - b;
  }
  if ('half' in q) {
    const v = quantityPrinted(state, q.half, all, you, source, that, lib);
    return v === null ? null : partOf(q, v);
  }
  if ('mostOfOpponent' in q) return (q.fewest ? Math.min : Math.max)(...(q.fewest ? [] : [0]), ...(q.all ? [you, ...opponentsOf(state, you)] : opponentsOf(state, you)).map((seat) => counted(all.filter((p) => p.controller === seat && matchesPrinted(state, q.mostOfOpponent, p, you, source, that, all)))));
  if ('startingLife' in q) return state.settings.startingLife + q.startingLife;
  if ('total' in q && q.also) {
    const { also, ...one } = q;
    const [a, b] = [quantityPrinted(state, one, all, you, source, that, lib), quantityPrinted(state, { ...one, of: also }, all, you, source, that, lib)];
    return a === null || b === null ? null : one.greatest ? Math.max(a, b) : a + b;
  }
  if ('total' in q) {
    // "the greatest power among creature cards in your graveyard": cards outside the battlefield
    // have their printed values (CR 208.2). On the battlefield the layers would have to run first.
    const zone = q.of.zone;
    // Counters are the permanent's own: no layer has to run first.
    if (q.total === 'counters') return all.filter((p) => matchesPrinted(state, q.of, p, you, source, that, all)).reduce((n, p) => n + forEach(countersOf(p.obj.counters, '*'), p.obj), 0);
    // Mana value is no layer's either (CR 202.3).
    if (q.total === 'manaValue' && (zone === undefined || zone === 'battlefield')) {
      const those = all.filter((p) => matchesPrinted(state, q.of, p, you, source, that, all));
      return q.greatest ? Math.max(0, ...those.map((p) => manaValueOf(p.v.manaCost))) : those.reduce((n, p) => n + forEach(manaValueOf(p.v.manaCost), p.obj), 0);
    }
    if (!lib || (zone !== 'graveyard' && zone !== 'hand' && zone !== 'exile') || (q.of.controller !== 'you' && q.of.controller !== undefined)) return null;
    const { zone: _z, controller: _c, ...rest } = q.of;
    const each: number[] = [];
    for (const o of objectsIn(state, zone)) {
      if (q.of.controller === 'you' && o.owner !== you) continue;
      const v = zone === 'exile' && o.status.faceDown ? null : printedValues(state, lib, o);
      if (!v || !matchesPrinted(state, rest, { obj: o, v, controller: o.owner, commander: isCommander(state, o), lib }, you, source, that)) continue;
      each.push(q.total === 'manaValue' ? manaValueOf(v.manaCost) : (q.total === 'power' ? v.power?.n : v.toughness?.n) ?? 0);
    }
    return q.greatest ? (each.length > 0 ? Math.max(...each) : 0) : each.reduce((a, b) => a + b, 0);
  }
  if ('players' in q && q.players === 'opponents') return opponentsOf(state, you).length;
  if ('poison' in q) return q.poison === 'you' ? state.players[you]?.poison ?? null : q.poison === 'thatPlayer' && that !== undefined ? state.players[that]?.poison ?? null : null;
  if ('unspentMana' in q) return state.players[you]?.pool.length ?? null;
  if ('devoured' in q) return howManyDevoured(source === null ? undefined : state.objects[source]?.devoured, q.devoured);
  if ('opponentsWhoCouldNot' in q) return null;
  if ('playersPoisoned' in q) return opponentsOf(state, you).filter((s) => (state.players[s]?.poison ?? 0) >= q.playersPoisoned).length;
  if ('poisonOf' in q || 'poisonShortOf' in q) return null;
  if ('poisonOnOpponents' in q) return opponentsOf(state, you).reduce((n, s) => n + (state.players[s]?.poison ?? 0), 0);
  if ('othersMost' in q) {
    const vs = that === undefined ? [null] : apnapOrder(state).filter((s) => isPlaying(state, s) && s !== that).map((s) => quantityPrinted(state, q.othersMost, all, you, source, s, lib));
    return vs.includes(null) ? null : Math.max(-Infinity, ...(vs as number[]));
  }
  if ('began' in q) return beganNumber(state, q, q.of === 'you' ? you : that);
  if ('lifeOf' in q) return q.lifeOf === 'you' ? state.players[you]?.life ?? null : q.lifeOf === 'thatPlayer' && that !== undefined ? state.players[that]?.life ?? null : null;
  if ('distinctNames' in q) return differentNames(all.filter((p) => matchesPrinted(state, q.distinctNames, p, you, source, that, all)).map((p) => p.v.name));
  if ('cardTypesIn' in q && lib) {
    const types = new Set<string>();
    for (const o of objectsIn(state, 'graveyard')) {
      if (q.cardTypesIn !== 'all' && (o.owner === you) !== (q.cardTypesIn === 'you')) continue;
      for (const t of printedValues(state, lib, o)?.types ?? []) if (!q.permanent || PERMANENT_TYPES.includes(t)) types.add(t);
    }
    return types.size;
  }
  if ('countersAmong' in q) return countersAmong(all.filter((p) => matchesPrinted(state, q.countersAmong, p, you, source, that, all)).map((p) => p.obj), q.kind);
  // "The number of slime counters on" the permanent that made the token: none once it is gone.
  if ('countersOn' in q && q.countersOn.t === 'giver') return countersOf(state.objects[q.countersOn.id ?? '']?.counters ?? {}, q.kind);
  if ('countersOn' in q && q.countersOn.t === 'self') return countersOf(state.objects[source]?.counters ?? {}, q.kind);
  if ('times' in q) {
    const n = quantityPrinted(state, q.of, all, you, source, that, lib);
    return n === null ? null : n * q.times;
  }
  if ('cards' in q) return q.of === 'you' ? state.zones[q.cards][you]?.length ?? 0 : q.of === 'thatPlayer' && that !== undefined ? state.zones[q.cards][that]?.length ?? 0 : null;
  // "Two or more nonland permanents entered under your control this turn": what the turn's log says of them (state.ts asEntered).
  if ('turned' in q && q.who !== 'thatPlayer') {
    const log = readTurnLog(state);
    return tally(turnedObjects(state, q.turned).filter((d) => (q.who === 'anyone' || (q.who === 'you') === (d.controller === you)) && matchesPrinted(state, q.filter, { obj: { id: d.id, kind: d.kind } as GameObject, v: { ...d, power: null, toughness: null } as unknown as CopiableValues, controller: d.controller, was: d }, you, source)));
  }
  if ('turnEvents' in q) return null;
  if ('happened' in q) return (q.who === 'thatPlayer' || q.who === 'enchantedPlayer') ? null : happened(state, q.happened, q.who, you);
  return null;
}

/** A number as a permanent enters ("enters with a counter on it for each ...", CR 614.1c, 614.12). */
export function quantityAsEntering(state: GameState, lib: CardLibrary, q: Quantity, you: Seat, self: ObjId): number | null {
  return quantityPrinted(state, q, everyoneOf(state, lib)(), you, self, undefined, lib);
}

/** The same for many numbers of one moment: the battlefield's copiable values are read once, when first needed. */
export function quantitiesAsEntering(state: GameState, lib: CardLibrary): (q: Quantity, you: Seat, self: ObjId) => number | null {
  const everyone = everyoneOf(state, lib);
  return (q, you, self) => quantityPrinted(state, q, everyone(), you, self, undefined, lib);
}

/** Whether the "as long as" conditions of one moment hold, judged as abilityEffects judges them (CR 611.3a): one that cannot be told does not. */
export function conditionsNow(state: GameState, lib: CardLibrary): (c: ConditionIR, you: Seat, self: ObjId) => boolean {
  const everyone = everyoneOf(state, lib);
  return (c, you, self) => conditionPrinted(state, c, everyone(), you, self, undefined, undefined, lib) === true;
}

/** An "as long as" condition (CR 611.3a) from copiable values; null when it cannot be told. */
function conditionPrinted(state: GameState, c: ConditionIR, all: readonly Printed[], you: Seat, source: ObjId, that?: Seat, self?: Printed, lib?: CardLibrary): boolean | null {
  if (c.c === 'somePlayerHand') return state.players.some((p, s) => p.status === 'playing' && (state.zones.hand[s]?.length ?? 0) <= c.atMost);
  if (c.c === 'opponentPoisoned') return state.players.some((p, s) => s !== you && p.status === 'playing' && p.poison >= c.poison);
  /** What the source is attached to, if that is on the battlefield (CR 301.5, 303.4). */
  const attached = (): Printed | null => {
    const to = all.find((p) => p.obj.id === source)?.obj.attachedTo ?? null;
    return to && 'obj' in to ? all.find((p) => p.obj.id === to.obj) ?? null : null;
  };
  switch (c.c) {
    case 'controls': {
      if (c.powers) return null;   // Powers are not settled while the layers are worked out (CR 613).
      const n = counted(all.filter((p) => matchesPrinted(state, { ...c.filter, controller: c.filter.controller ?? 'you' }, p, you, source, that, all)));
      return c.n ? cmp(n, c.n[0], c.n[1]) : n >= 1;
    }
    case 'compare': {
      const a = quantityPrinted(state, c.a, all, you, source, that, lib);
      const b = quantityPrinted(state, c.b, all, you, source, that, lib);
      return a === null || b === null ? null : cmp(a, c.cmp, b);
    }
    case 'prime': {
      const n = quantityPrinted(state, c.of, all, you, source, that, lib);
      return n === null ? null : isPrime(n);
    }
    case 'commonColor': {
      const of = all.filter((p) => matchesPrinted(state, c.among, p, you, source, that, all));
      const count = (color: Color): number => counted(of.filter((p) => p.v.colors.includes(color)));
      return count(c.color) > 0 && of.flatMap((p) => p.v.colors).every((other) => count(other) <= count(c.color));
    }
    case 'topCard': {
      const top = topCardOf(state, lib, you, c.zone);
      return top !== null && matchesPrinted(state, c.filter, top, you, source, that);
    }
    case 'startingPlayer': return state.turn.startingPlayer === you;
    case 'yourTurn': return state.turn.active === you;
    case 'extraTurn': return state.turn.extra !== undefined;
    case 'sparedYou': case 'attackedYou': case 'beenAttacked': case 'sameNamed': return null;
    case 'endStep': return state.turn.step === 'end' && (state.turn.active === you) === (c.whose === 'your');
    case 'firstEndStep': return state.turn.step === 'end' && !state.turn.laterEnd;
    case 'combatPhase': return phaseOf(state.turn.step) === 'combat' && (!c.first || (state.turn.combats ?? 1) === 1) && (c.whose === undefined || state.turn.active === you);
    case 'mainPhase': return (state.turn.step === 'main1' || state.turn.step === 'main2') && (c.whose === undefined || state.turn.active === you);
    case 'not': {
      const v = conditionPrinted(state, c.cond, all, you, source, that, self, lib);
      return v === null ? null : !v;
    }
    case 'all': case 'any': {
      const vs = c.conds.map((x) => conditionPrinted(state, x, all, you, source, that, self, lib));
      if (c.c === 'all') return vs.includes(false) ? false : vs.includes(null) ? null : true;
      return vs.includes(true) ? true : vs.includes(null) ? null : false;
    }
    case 'is': {
      // "If enchanted creature is a Warrior, it has lifelink": what the source is attached to, by its copiable values.
      if (c.what.t === 'enchanted' || c.what.t === 'equipped') {
        const to = attached();
        if (!to) return false;
        const { zone: _zone, attacking: _a, blocking: _b, blocked: _c, ...rest } = c.filter;
        if (c.filter.attacking !== undefined || c.filter.blocking !== undefined || c.filter.blocked !== undefined) return null;
        return matchesPrinted(state, rest, to, you, source, that, all);
      }
      // "as long as ~ is tapped": only the source itself can be judged here.
      if (c.what.t !== 'self') return null;
      // (self: a source that is not on the battlefield, so not among all, which stays what is counted.)
      const me = all.find((p) => p.obj.id === source) ?? (self?.obj.id === source ? self : undefined);
      if (!me) return null;
      const { zone: _z, attacking, blocking, ...f } = c.filter;
      const combat = state.turn.combat;
      if (attacking !== undefined && (combat?.attackers.some((a) => a.id === source) ?? false) !== attacking) return false;
      if (blocking !== undefined && (combat?.blockers.some((b) => b.id === source) ?? false) !== blocking) return false;
      return matchesPrinted(state, f, me, you, source, undefined, all);
    }
    case 'lastTurn': return happenedLastTurn(state, c.what, c.who, you, source) >= (c.n ?? 1);
    // Of "~" and of what it is attached to; a filter cannot be asked here (copiable values only).
    case 'turnFact': return turnFact(state, c.fact, { controller: you, idOf: (ref) => (ref.t === 'self' ? source : ref.t === 'enchanted' || ref.t === 'equipped' ? attached()?.obj.id ?? null : undefined) });
    case 'happened': {
      if (c.who === 'thatPlayer' && that === undefined) return null;
      const n = c.who === 'thatPlayer' ? happened(state, c.what, 'you', that as Seat, c.of) : happened(state, c.what, c.who, you, c.of);
      return c.n ? cmp(n, c.n[0], c.n[1]) : n >= 1;
    }
    case 'attacked': {
      if (c.what.t === 'enchanted' || c.what.t === 'equipped') {
        const to = attached();
        return to ? readTurnLog(state)?.attacked.includes(to.obj.id) ?? false : false;
      }
      return c.what.t === 'self' ? readTurnLog(state)?.attacked.includes(source) ?? false : null;
    }
    case 'forPlayer': {
      let seats: Seat[];
      if (c.who === 'thatPlayer') return null;   // Only an event has one.
      if (c.who === 'defendingPlayer') {
        const seat = state.turn.combat?.attackers.find((a) => a.id === source)?.defender;
        if (seat === undefined) return null;
        seats = [seat];
      } else if (c.who === 'attachedController') {
        const host = attached();
        if (!host) return null;
        seats = [host.controller];
      } else if (c.who === 'activePlayer') {
        seats = [state.turn.active];
      } else {
        seats = apnapOrder(state).filter((s) => isPlaying(state, s) && (c.who === 'aPlayer' || c.who === 'eachPlayer' || s !== you));
      }
      const vs = seats.map((seat) => conditionPrinted(state, c.cond, all, you, source, seat, self, lib));
      if (c.who === 'anOpponent' || c.who === 'aPlayer') return vs.includes(true) ? true : vs.includes(null) ? null : false;
      return vs.includes(false) ? false : vs.includes(null) ? null : true;
    }
    // Said of a resolving effect only (effects/flow.ts).
    case 'spellTargets': case 'couldNot': case 'someoneDid': case 'castThisWay': case 'stillThere': case 'activatedTimes': case 'nobodyChosen': case 'unpaid': return null;
    case 'result': case 'dealtThisWay': case 'spentFrom': return null;
    case 'castHow': return castHow(state, state.objects[source], c);
    case 'playerIs': return playerIs(state, that ?? you, c.as, you);
    case 'attackingPlayer': return attackingPlayer(state, source, c.as);
    case 'playerChosen': return null;
    case 'extraPaid': return paidExtra(state.objects[source]);
    case 'gifted': return (state.objects[source]?.designations ?? []).includes('gifted');   // CR 702.174
    case 'halfLife': return apnapOrder(state).some((s) => (state.players[s]?.life ?? 0) * 2 <= state.settings.startingLife);
    case 'kicked': return wasKicked(state.objects[source], c.by);
    case 'where': return lib === undefined ? null : whereIs(state, state.objects[source], c, (id) => { const card = state.objects[id]; return card !== undefined && (printedValues(state, lib, card)?.types.includes('creature') ?? false); });
    case 'sinceLastUpkeep': return sinceLastUpkeep(state, state.objects[source]);
    case 'targeted': case 'controllerPoisoned': return false;
    case 'castFromZone': return state.objects[source]?.stack?.castFrom === c.zone;
    case 'escaped': return (state.objects[source]?.designations ?? []).includes('escaped');   // CR 702.138c
    case 'youCast': case 'cameFrom': return false;   // Only an ability that triggers as it enters asks (text/settleCast.ts).
    case 'opponentOfYou': return that === undefined ? null : that !== you;
    case 'theirTurn': return that === undefined ? null : state.turn.active === that;
    case 'dayNight': return (state.dayNight ?? 'neither') === c.is;
    case 'completedDungeon': return hasCompleted(state, you, c.name);
    case 'haveLost': return state.players.filter((_p, s) => !isPlaying(state, s as Seat)).length >= c.n;
    case 'designated': return c.as === 'enduringStory' ? hasStory(state, you) : c.as === 'initiative' ? initiativeOf(state) === you : c.as === 'noMonarch' ? monarchOf(state) === null : c.as === 'monarch' ? monarchOf(state) === you : hasBlessing(state, you);   // CR 726.1, 702.131c
    // CR 712.4a is asked by triggers only (compile.ts settleOwnWords).
    case 'ownAll': case 'manual': return null;
  }
}

/**
 * Where a static effect comes from, for layers.ts: which printed ability of its source (null: a
 * keyword's, or an ability the source was given), and the earliest layer any part of that
 * ability works in. An effect that has started to apply goes on in its later layers even when
 * the ability is removed meanwhile (CR 613.6); one that has not is gone with its ability.
 */
export interface StaticInfo { index: number | null; first: number }
const INFO = new WeakMap<ContinuousEffect, StaticInfo>();
export const staticInfo = (e: ContinuousEffect): StaticInfo | null => INFO.get(e) ?? null;

/** "For each time it has attacked this turn", "for each +1/+1 counter on it": what each has (CR 508.1, 122.1), for layers.ts to read of the permanent it changes. */
function eachOwn(state: GameState, q: Quantity, all: () => readonly Printed[], you: Seat, source: ObjId): Quantity {
  if (typeof q === 'number') return q;
  if ('times' in q) return { ...q, of: eachOwn(state, q.of, all, you, source) };
  if ('ofEach' in q && q.ofEach === 'counters') return { ...q, now: Object.fromEntries(all().map((p) => [p.obj.id, countersOf(p.obj.counters, q.kind)])) };
  if ('ofEach' in q && q.ofEach === 'named') {
    const fits = all().filter((p) => matchesPrinted(state, q.filter, p, you, source, undefined, all()));
    return { ...q, now: Object.fromEntries(all().map((p) => [p.obj.id, tally(fits.filter((o) => o.v.name !== '' && o.v.name === p.v.name).map((o) => o.obj)) - (p.v.name !== '' && fits.includes(p) ? 1 : 0)])) };
  }
  if (!('timesAttacked' in q)) return q;
  const log = readTurnLog(state);
  return { ...q, now: Object.fromEntries((log?.attacked ?? []).map((id) => [id, log?.attackedAgain?.[id] ?? 1])) };
}

/** Every permanent with its copiable values, built when first asked for. */
function everyoneOf(state: GameState, lib: CardLibrary): () => Printed[] {
  let all: Printed[] | null = null;
  return () => {
    if (all === null) {
      all = [];
      for (const o of objectsIn(state, 'battlefield')) {
        const v = printedValues(state, lib, o);
        if (v) all.push({ obj: o, v, controller: quickController(state, o), commander: isCommander(state, o), lib });
      }
    }
    return all;
  };
}

/** The fields the layers of types and colors settle, so that a change in a later layer may ask them. */
const SETTLED_EARLY: ReadonlySet<string> = new Set(['types', 'allTypes', 'subtypes', 'allSubtypes', 'supertypes', 'colors', 'colorless', 'colorCount', 'not', 'anyOf']);
const settledEarly = (f: ObjectFilter): boolean => Object.keys(f).every((k) => SETTLED_EARLY.has(k)) && (f.not === undefined || settledEarly(f.not)) && (f.anyOf ?? []).every(settledEarly);
/** What "as long as it is ..." asks of the one permanent the whole ability changes, where that is a type or color and the change comes in layer 6 or later. */
function judgedLater(a: Extract<AbilityIR, { kind: 'static' }>): ObjectFilter | undefined {
  // "Otherwise, ...": while it is not.
  const cond = conditionOf(a);
  const no = cond?.c === 'not';
  const c = cond?.c === 'not' ? cond.cond : cond;
  if (c?.c !== 'is' || !settledEarly(c.filter)) return undefined;
  return a.mods.every((m) => !('rule' in m) && 't' in m.affected && m.affected.t === c.what.t && (m.layer === '6' || m.layer.startsWith('7'))) && ['self', 'enchanted', 'equipped'].includes(c.what.t) ? (no ? { not: c.filter } : c.filter) : undefined;
}

/**
 * The effects of one static ability of a permanent. key names the ability within the permanent;
 * index is its place among the printed abilities (null for one it was given).
 */
function abilityEffects(
  state: GameState, lib: CardLibrary, obj: GameObject, a: Extract<AbilityIR, { kind: 'static' }>, key: string, index: number | null,
  you: Seat, everyone: () => Printed[], timestamp: number,
): ContinuousEffect[] {
  const out: ContinuousEffect[] = [];
  // CR 113.6: where the ability says it works. An emblem's work from the command zone as a permanent's do from the battlefield (CR 114.4).
  if (!worksIn(a, (obj.zone === 'command' || obj.zone === 'graveyard') && obj.kind === 'card' ? obj.zone : 'battlefield')) return out;
  if (!a.mods.some((m) => !('rule' in m))) return out;
  // CR 113.6: a card in the command zone is not among the permanents, and "as long as ~ is ..." is still said of it.
  const away = obj.zone === 'battlefield' || !a.cond ? null : printedValues(state, lib, obj);
  // "As long as equipped creature is a Human, it has vigilance": asked of that creature in the layer of the change, as it is by then (CR 613.1).
  const judged = judgedLater(a);
  const cond = conditionOf(a);
  if (cond && !judged && conditionPrinted(state, cond, everyone(), you, obj.id, undefined, away ? { obj, v: away, controller: you, commander: isCommander(state, obj) } : undefined, lib) !== true) return out;
  let first = LAYERS.length;
  for (const m of a.mods) if (!('rule' in m)) first = Math.min(first, LAYERS.indexOf(m.layer));
  for (let j = 0; j < a.mods.length; j++) {
    const mod = a.mods[j] as StaticIR;
    if ('rule' in mod) continue;
    let affected: ContinuousEffect['affected'];
    const fits = mod.fits ?? judged;
    if ('filter' in mod.affected) affected = { filter: mod.affected.filter };
    else if (mod.affected.t === 'self') affected = { locked: [obj.id] };
    else if (mod.affected.t === 'enchanted' || mod.affected.t === 'equipped') {
      if (!obj.attachedTo || !('obj' in obj.attachedTo)) continue;
      affected = { locked: [obj.attachedTo.obj] };
    } else continue;
    if (fits) affected = { ...affected, fits };
    let modify = mod.modify;
    if (modify.k === 'addLinkedActivated') {
      const wanted = modify.cards ?? 'creature';
      const theirs = linkedIds(state, obj.id, 'exiled').flatMap((id) => {
        const card = state.objects[id];
        const v = card && !card.status.faceDown ? printedValues(state, lib, card) : null;
        return v && (wanted === 'any' || v.types.includes(wanted)) ? activatedOf(v) : [];
      });
      if (theirs.length === 0) continue;
      modify = { k: 'addAbilities', abilities: theirs };
    }
    if (modify.k === 'addKeywordsOf') {
      const { of } = modify;
      const wanted = keywordsOfKind(modify.kind);
      const cards = of.linkedTo !== undefined
        ? linkedIds(state, obj.id, of.linkedTo).flatMap((id) => {
          const o = state.objects[id];
          const v = o && !o.status.faceDown ? printedValues(state, lib, o) : null;
          // The link is settled; the rest of what is said of them is asked too ("a creature card exiled with ~").
          return o && v && matchesPrinted(state, of, { obj: o, v, controller: o.zone === 'battlefield' ? quickController(state, o) : o.owner, commander: isCommander(state, o), lib }, you, obj.id) ? [v] : [];
        })
        : cardsIn(state, lib, of, you, obj.id).filter((p) => !p.obj.status.faceDown).map((p) => p.v);
      const found = new Map<string, AbilityIR>();
      // A quality chosen as the card entered has not been chosen for a card that is not there.
      for (const a of cards.flatMap((v) => v.abilities)) if (a.kind === 'keyword' && wanted.includes(a.kw) && !JSON.stringify(a.filter ?? null).includes('"chosen')) found.set(JSON.stringify([a.kw, a.filter ?? null]), a);
      if (found.size === 0) continue;
      modify = { k: 'addAbilities', abilities: [...found.values()] };
    }
    if (modify.k === 'addActivatedOf' && modify.of !== 'topCard' && (modify.of.zone === 'graveyard' || modify.of.zone === 'exile')) {
      const theirs = cardsIn(state, lib, modify.of, you, obj.id).filter((p) => !p.obj.status.faceDown).flatMap((p) => activatedOf(p.v));
      if (theirs.length === 0) continue;
      modify = { k: 'addAbilities', abilities: theirs };
    }
    if (modify.k === 'addActivatedOf' && modify.of === 'topCard') {
      const top = topCardOf(state, lib, you, 'library');
      const theirs = top ? activatedOf(top.v) : [];
      if (theirs.length === 0) continue;
      modify = { k: 'addAbilities', abilities: theirs };
    }
    if (modify.k === 'asLastExiled') {
      const last = linkedIds(state, obj.id, 'exiled').flatMap((id) => {
        const card = state.objects[id];
        const v = card && !card.status.faceDown ? printedValues(state, lib, card) : null;
        return card && v?.types.includes('creature') ? [{ card, v }] : [];
      }).pop();
      if (!last) continue;
      if (modify.what === 'creatureTypes') {
        const every = last.v.abilities.some((x) => x.kind === 'keyword' && x.kw === 'changeling');
        modify = every ? { k: 'everyCreatureType' } : { k: 'setTypes', supertypes: null, types: null, subtypes: [...new Set([...creatureTypesOf(last.v).map((s) => last.v.subtypes.find((x) => x.toLowerCase() === s) ?? s), ...(modify.keep ?? [])])], creatureTypes: true };
      } else {
        // A size the card's own text defines is defined in exile too (CR 604.3).
        const own = last.v.abilities.flatMap((x) => (x.kind === 'static' ? x.mods : [])).flatMap((m) => (!('rule' in m) && m.layer === '7a' && m.modify.k === 'setPT' ? [m.modify] : []))[0];
        const side = (printed: { n: number; star?: boolean } | null, q: Quantity | null | undefined): number | null =>
          (printed === null ? null : !printed.star ? printed.n : q === undefined || q === null ? null : quantityPrinted(state, q, everyone(), last.card.owner, last.card.id, undefined, lib));
        const [power, toughness] = [side(last.v.power, own?.power), side(last.v.toughness, own?.toughness)];
        if (power === null || toughness === null) continue;
        modify = { k: 'setPT', power, toughness };
      }
    }
    // "You control enchanted creature" (CR 613.1b): the controller of the ability's source, whoever that is now.
    // "Protection from the chosen color": the choice of the object that gives it (CR 702.16, 614.12).
    if (modify.k === 'addAbilities' && modify.abilities.some((a) => a.kind === 'keyword' && a.kw === 'protection' && a.filter?.chosenColor)) {
      const colour = chosenFor(state, obj.id).color;
      modify = { k: 'addAbilities', abilities: modify.abilities.map((a) => (a.kind === 'keyword' && a.kw === 'protection' && a.filter?.chosenColor ? { ...a, filter: { colors: colour ? [colour] : [] } } : a)) };
    }
    // "Landwalk of the chosen type": the same, a land type (CR 702.14a).
    if (modify.k === 'addAbilities' && modify.abilities.some(ofChosenLand)) modify = { k: 'addAbilities', abilities: landsNamed(modify.abilities, chosenFor(state, obj.id).types) };
    // "Creatures you control are the chosen type": the type chosen for this object, put in here for whatever it is said of (CR 614.12).
    if ((modify.k === 'addTypes' || modify.k === 'setTypes') && modify.chosen && ('filter' in affected || ('t' in mod.affected && mod.affected.t === 'enchanted'))) {
      const types = chosenFor(state, obj.id).types ?? [];
      if (types.length === 0) continue;
      const { chosen: _chosen, ...rest } = modify;
      modify = rest.k === 'addTypes' ? { ...rest, subtypes: [...rest.subtypes, ...types] } : { ...rest, subtypes: types };
    }
    if ((modify.k === 'setColors' || modify.k === 'addColors') && modify.chosenColor) {
      const color = chosenFor(state, obj.id).color;
      if (color === undefined) continue;
      modify = { k: modify.k, colors: [color] };
    }
    if (modify.k === 'control') {
      const to = modify.who === 'monarch' ? monarchOf(state) : you;
      if (to === null) continue;
      modify = { k: 'control', to };
    }
    if (modify.k === 'addAbilities') modify = byGiver(chosenQuality(modify, obj, you), obj.id);
    // "Each equal to its mana value" is the affected permanent's own, which layers.ts reads for each.
    const ofEach = (q: unknown): boolean => typeof q === 'object' && q !== null && 'stat' in q && (q as { stat: unknown }).stat === 'manaValue' && (q as { of?: { t?: unknown } }).of?.t === 'self';
    if (modify.k === 'addPT' && /"(?:timesAttacked|ofEach)"/.test(JSON.stringify(modify))) modify = { k: 'addPT', power: eachOwn(state, modify.power, everyone, you, obj.id), toughness: eachOwn(state, modify.toughness, everyone, you, obj.id) };
    else if (modify.k === 'addPT' || (modify.k === 'setPT' && !ofEach(modify.power))) {
      // CR 613.4: a number that depends on the game is worked out each time.
      const side = (q: Quantity | null): Quantity | null => (q === null || countsParty(q) ? q : quantityPrinted(state, q, everyone(), you, obj.id, undefined, lib));
      const [p, t] = [side(modify.power), side(modify.toughness)];
      if ((modify.power !== null && p === null) || (modify.toughness !== null && t === null)) continue;
      modify = modify.k === 'addPT' ? { k: 'addPT', power: p ?? 0, toughness: t ?? 0 } : { k: 'setPT', power: p, toughness: t };
    }
    const put = (part: string, to: typeof affected, what: typeof modify): void => {
      const e = effect(obj, key + '/' + j + part, mod.layer, to, what, you, false);
      e.timestamp = timestamp;
      INFO.set(e, { index, first });
      out.push(e);
    };
    // Each of a swarm has the ability (swarm.ts): what it adds, it adds so many times; to "other creatures" also to its own, from all but itself.
    const many = howMany(obj);
    const filter = 'filter' in affected ? affected.filter : null;
    // (A number that layers.ts works out for each permanent is so many times that.)
    const so = (q: Quantity, n: number): Quantity => (typeof q === 'number' ? q * n : { times: n, of: q });
    const by = (n: number): typeof modify => (modify.k === 'addPT' ? { ...modify, power: so(modify.power, n), toughness: so(modify.toughness, n) } : modify);
    if (many === 1 || filter === null) put('', affected, modify);
    else {
      put('', affected, by(many));
      if (filter.other) {
        const { other: _o, ...rest } = filter;
        put('own', { ...affected, filter: { ...rest, nameIsSelf: true } }, by(many - 1));
      } else if (JSON.stringify(filter).includes('"other":true')) {
        // "Skeletons you control and other Zombies you control": only where the whole of it leaves its own out.
        const any = JSON.parse(JSON.stringify(filter, (k, v: unknown) => (k === 'other' ? undefined : v))) as typeof filter;
        put('own', { ...affected, filter: { nameIsSelf: true, anyOf: [any], not: filter } }, by(many - 1));
      }
    }
  }
  return out;
}

/**
 * The continuous effects of the static abilities on the battlefield right now, as
 * ContinuousEffects for layers.ts: timestamp of the permanent (CR 613.7a), affected set either a
 * filter (read again in each layer, CR 613.5) or the one object the ability names (itself, what
 * it is attached to). An ability whose condition is false or unknown makes nothing; an amount
 * that cannot be worked out is left to the players.
 */
export function staticEffects(state: GameState, lib: CardLibrary): ContinuousEffect[] {
  const out: ContinuousEffect[] = [];
  const sources = sourcesOf(state, lib);
  if (sources.length === 0) return out;
  const everyone = everyoneOf(state, lib);
  for (const id of sources) {
    const obj = state.objects[id] as GameObject;
    const values = printedValues(state, lib, obj);
    if (!values) continue;
    for (let i = 0; i < values.abilities.length; i++) {
      const a = values.abilities[i];
      // (An anchor word's ability only while that word was chosen for the permanent, CR 614.12b.)
      if (!a || !wordHolds(a, chosenOf(obj))) continue;
      if (a.kind === 'keyword') {
        // CR 702.114a: devoid is a characteristic-defining ability, "this object is colorless".
        if (a.kw === 'devoid') out.push(effect(obj, 'k' + i, '5', { locked: [obj.id] }, { k: 'setColors', colors: [] }, obj.controller, true));
        continue;
      }
      if (a.kind !== 'static') continue;
      out.push(...abilityEffects(state, lib, obj, a, String(i), i, quickController(state, obj), everyone, obj.timestamp));
    }
  }
  return out;
}

/**
 * The effects of a static ability a permanent was given by another effect ('Creatures you control
 * have "Other creatures get +1/+1"'): as its own would be, for the controller it has now. Its
 * timestamp is the later of the permanent's and of the effect that gave it (CR 613.7a). layers.ts
 * asks once layer 6 has said which abilities each permanent has.
 */
export function grantedStaticEffects(
  state: GameState, lib: CardLibrary, id: ObjId, controller: Seat, a: AbilityIR, key: string, grantedAt: number,
): ContinuousEffect[] {
  const obj = state.objects[id];
  if (!obj || a.kind !== 'static') return [];
  return abilityEffects(state, lib, obj, a, 'g' + key, null, controller, everyoneOf(state, lib), Math.max(obj.timestamp, grantedAt));
}

/**
 * The permanents that have an effect-making static ability. This is asked for every object
 * whose characteristics are computed, so the answer is remembered for a state as long as
 * nothing entered, left, turned over or was fixed: every one of those takes a timestamp
 * (state.stamp) or emits an event. Only the list of sources is remembered, never an effect.
 */
interface Sources { ts: number; seq: number; n: number; ids: ObjId[]; lends: boolean }
const SOURCES = new WeakMap<GameState, Sources>();
const sourcesOf = (state: GameState, lib: CardLibrary): ObjId[] => sources(state, lib).ids;
function sources(state: GameState, lib: CardLibrary): Sources {
  const known = SOURCES.get(state);
  const n = state.zones.battlefield.length;
  if (known && known.ts === state.nextTimestamp && known.seq === state.eventSeq && known.n === n) return known;
  // (And the emblems, whose abilities work from the command zone, CR 114.4.)
  const ids = [...state.zones.battlefield, ...emblemIds(state)].filter((id) => {
    const o = state.objects[id];
    return o !== undefined && !o.status.faceDown && makesEffects(abilitiesOf(state, lib, o));
  });
  // And the cards in the command zone and the graveyards with a static ability that says it works from there (CR 113.6, 113.6b, 903).
  for (const id of [...state.zones.command, ...state.zones.graveyard.flat()]) {
    const o = state.objects[id];
    if (o !== undefined && o.kind === 'card' && abilitiesOf(state, lib, o).some((a) => a.kind === 'static' && worksIn(a, o.zone) && a.mods.some((m) => !('rule' in m)))) ids.push(id);
  }
  const lends = [...state.zones.battlefield, ...emblemIds(state), ...state.zones.command, ...state.zones.graveyard.flat()].some((id) => {
    const o = state.objects[id];
    return o !== undefined && lendsKeywords(abilitiesOf(state, lib, o));
  });
  const found = { ts: state.nextTimestamp, seq: state.eventSeq, n, ids, lends };
  SOURCES.set(state, found);
  return found;
}

/** Whether there may be a rule that gives abilities to spells or to cards in a hand or graveyard (spellKeywords.ts): asked for each such object, so without looking at the board where there is none. */
export const mayLend = (state: GameState, lib: CardLibrary): boolean =>
  sources(state, lib).lends || state.effects.some((e) => e.modify.k === 'addAbilities' && lendsKeywords(e.modify.abilities));

/** Remembered as makesEffects is. An ability that gives a permanent such an ability counts too. */
const LENDS = new WeakMap<readonly AbilityIR[], boolean>();
function lendsKeywords(abilities: readonly AbilityIR[]): boolean {
  if (abilities.length === 0) return false;
  let known = LENDS.get(abilities);
  if (known === undefined) {
    known = abilities.some((a) => a.kind === 'static' && a.mods.some((m) => ('rule' in m ? m.rule.k === 'spellsHave' || m.rule.k === 'cardsHave' : m.modify.k === 'addAbilities' && lendsKeywords(m.modify.abilities))));
    // (What an effect gives is in the state of a game, which may be changed: that is read each time.)
    if (Object.isFrozen(abilities)) LENDS.set(abilities, known);
  }
  return known;
}

/** The abilities among an object's copiable values, without building anything. */
function abilitiesOf(state: GameState, lib: CardLibrary, o: GameObject): readonly AbilityIR[] {
  if (o.pile) return printedValues(state, lib, o)?.abilities ?? NONE;
  // Either door of a Room may hold the ability (CR 709.5): which are unlocked is asked of its values afterwards.
  const room = (o.copyOf ?? o.tokenDef?.values)?.room;
  if (room !== undefined) return doors(findDef(lib, room));
  const up = (values: { abilities: readonly AbilityIR[]; lower?: LowerHalf }): readonly AbilityIR[] => (o.status.flipped && values.lower ? values.lower : values).abilities;   // CR 710.2
  if (o.copyOf) return up(o.copyOf);
  if (o.tokenDef) return up(o.tokenDef.values);
  const card = o.card === null ? undefined : state.cards[o.card];
  const def = card ? findDef(lib, card.def) : undefined;
  if (def && isRoom(def)) return doors(def);
  return def ? up(faceOf(def, o.face)) : NONE;
}

const DOORS = new WeakMap<CardDef, readonly AbilityIR[]>();
function doors(def: CardDef | undefined): readonly AbilityIR[] {
  if (!def) return NONE;
  let both = DOORS.get(def);
  if (both === undefined) DOORS.set(def, both = def.faces.flatMap((f) => f.abilities));
  return both;
}
const NONE: readonly AbilityIR[] = [];

/** Remembered per abilities list: library data is frozen and shared, so most lookups hit. */
const MAKES = new WeakMap<readonly AbilityIR[], boolean>();
function makesEffects(abilities: readonly AbilityIR[]): boolean {
  if (abilities.length === 0) return false;
  let known = MAKES.get(abilities);
  if (known === undefined) {
    known = abilities.some((a) => (a.kind === 'keyword' && a.kw === 'devoid')
      || (a.kind === 'static' && worksIn(a, 'battlefield') && a.mods.some((m) => !('rule' in m))));
    MAKES.set(abilities, known);
  }
  return known;
}

/** Whether a static ability changes who controls something (CR 613.1b): characteristics.controllerOf must then run the layers. */
export function staticControl(state: GameState, lib: CardLibrary): boolean {
  return staticEffects(state, lib).some((e) => e.layer === '2');
}

const naming = new WeakMap<object, boolean>();
/** Abilities that call the permanent giving them by name (CR 201.5a), with which permanent that is. */
export function byGiver<M extends object>(m: M, id: string): M {
  let names = naming.get(m);
  if (names === undefined) naming.set(m, (names = JSON.stringify(m).includes('"giver"')));
  return names ? JSON.parse(JSON.stringify(m).split('{"t":"giver"}').join(JSON.stringify({ t: 'giver', id })).split('"giver":true').join('"giver":' + JSON.stringify(id))) as M : m;
}

/**
 * "Protection from the chosen color" (CR 614.12, 607.2d): the quality is the choice of the
 * permanent that gives it, so what is given names it outright; with nothing chosen nothing is given.
 */
function chosenQuality(m: Extract<ContinuousEffect['modify'], { k: 'addAbilities' }>, obj: GameObject, you: Seat): ContinuousEffect['modify'] {
  if (!m.abilities.some((a) => a.kind === 'keyword' && a.kw === 'protection' && (a.filter?.chosenColor || a.spares === true || a.sparesAll === 'yours'))) return m;
  const color = chosenOf(obj).color;
  return { k: 'addAbilities', abilities: m.abilities.flatMap((a): AbilityIR[] => {
    if (a.kind !== 'keyword' || a.kw !== 'protection') return [a];
    const { spares, filter, ...rest } = a;
    if (filter?.chosenColor && color === undefined) return [];
    return [{ ...rest, ...(filter?.chosenColor ? { filter: { colors: [color as Color] } } : filter ? { filter } : {}), ...(spares ? { spares: obj.id } : {}), ...(a.sparesAll === 'yours' ? { sparesOf: you } : {}) }];
  }) };
}

function effect(
  obj: GameObject, key: string, layer: ContinuousEffect['layer'], affected: ContinuousEffect['affected'],
  modify: ContinuousEffect['modify'], controller: Seat, cda: boolean,
): ContinuousEffect {
  return {
    id: 's:' + obj.id + ':' + key, layer, timestamp: obj.timestamp, source: obj.id, controller, affected, modify, cda,
    duration: 'permanent', createdTurn: 0, origin: 'static',
  };
}
