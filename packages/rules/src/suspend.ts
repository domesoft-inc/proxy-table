// Suspend (CR 702.62): "Suspend N—cost" is three abilities. keywordCrewSuspend.ts builds them as
// ability IR; this file is what they need from the engine.
//
//  - The first is a special action (CR 116.2f, 702.62a): any time the card's owner has priority and
//    could begin to cast the card from their hand, they may pay the suspend cost and exile it with N
//    time counters. It is offered and paid like an activated ability of the card in hand (the pay
//    task and "cancel" are the ones casting.ts has), but nothing waits on the stack: the moment the
//    cost is paid the card is exiled (finishSpecial), nobody can respond, and nothing was cast or
//    activated as far as triggers go.
//  - The other two trigger from exile (triggers.ts looks at exiled cards with such abilities): at
//    the owner's upkeep a time counter comes off; when the last one does, the owner may cast the
//    card without paying its mana cost if able; else it stays exiled (the 'castSuspended' step, effects/suspend.ts, through
//    casting.castDuringResolution), and a creature cast that way has haste (hasteFromSuspend).
//
// A suspended card is exiled face up (CR 702.62 says no different; CR 406.3): it is public, and
// so are its counters.
//
// A card that an effect gives suspend in exile ("If it doesn't have suspend, it gains suspend")
// keeps the mark GAINED among its object's designations: a new object after any zone change has
// none (CR 400.7), which is exactly how long the card has the ability.
import { controllerOf } from './characteristics.js';
import { flashPermitted } from './castWays.js';
import { endCast } from './casting.js';
import { changeCounters } from './effects/counters.js';
import { emit } from './events.js';
import type { AbilityIR } from './ir.js';
import { keywordAbility } from './ir.js';
import { SUSPENDED } from './keywordCrewSuspend.js';
import type { CardLibrary } from './library.js';
import type { EffectDuration } from './state.js';
import { printedName } from './library.js';
import { castForbidden } from './playerRules.js';
import { givePriority } from './priority.js';
import { turnUp } from './cloak.js';
import { plot } from './plot.js';
import { foretell } from './foretell.js';
import { castOnlyProblem } from './restrictions.js';
import { newId } from './rng.js';
import type { Derived, GameObject, GameState, ObjId, Seat } from './state.js';
import { findObject, makeMoveRequest, stamp } from './state.js';
import * as zones from './zones.js';

/** The designation of an exiled card that was given suspend (GameObject.designations). */
export const GAINED = 'suspend';
/** How a spell cast by suspend's last ability is marked (StackData.way.tag). */
export const SUSPEND_TAG = 'suspend';

const TIME = 'time';

/**
 * Why seat cannot suspend this card of their hand now, or null (CR 702.62a, 116.2f): they must be
 * able to begin to cast it, so the timing of its card type holds (CR 307.1; flash and instants at
 * any time they have priority, CR 117.1a) and so does anything that says it can't be cast (CR
 * 601.3, 101.2). What casting it would cost does not matter. casting.activateProblem has checked
 * priority, the zone and whose card it is.
 */
export function suspendProblem(state: GameState, lib: CardLibrary, seat: Seat, obj: GameObject, d: Derived): string | null {
  if (obj.kind !== 'card' || obj.zone !== 'hand' || obj.owner !== seat) return 'A card is suspended only from its owner\'s hand.';
  if (d.types.includes('land') || d.types.length === 0) return d.name + ' cannot be cast, so it cannot be suspended.';
  const banned = castForbidden(state, lib, seat, d, obj.zone);
  if (banned !== null) return banned;
  const only = castOnlyProblem(state, lib, seat, obj, d.name, d.abilities.map((a) => a.ir));
  if (only !== null) return only;
  if (d.types.includes('instant') || d.keywords.includes('flash') || flashPermitted(state, lib, seat, d)) return null;
  const t = state.turn;
  if (t.active !== seat) return 'You can suspend ' + d.name + ' only when you could cast it: on your own turn.';
  if (t.step !== 'main1' && t.step !== 'main2') return 'You can suspend ' + d.name + ' only when you could cast it: during a main phase.';
  if (state.zones.stack.length > 0) return 'You can suspend ' + d.name + ' only when you could cast it: while the stack is empty.';
  return null;
}

/** Exiles a card with n time counters on it; returns the exiled object, or null when it went elsewhere (a commander, CR 903.9b) or nowhere. */
export function exileWithTime(state: GameState, lib: CardLibrary, id: ObjId, n: number, by: Seat): GameObject | null {
  const there = findObject(state, id);
  // A card an instruction before exiled already ("put two time counters on that card") stays the object it is.
  const moved = there?.zone === 'exile' ? null : zones.moveObject(state, lib, makeMoveRequest(id, 'exile', 'effect'));
  const now = moved === null ? there : moved.k === 'moved' && moved.obj !== null ? findObject(state, moved.obj) : undefined;
  if (!now || now.zone !== 'exile') return null;
  // CR 406.3: exiled face up, for everyone to see.
  now.revealedTo = 'all';
  if (n > 0) changeCounters(state, { obj: now.id }, TIME, n, by);
  return now;
}

/**
 * Called as an "activation" is complete (casting.ts, CR 602.2 would give priority to respond): for
 * the special action of suspend, the stand-in on the stack is removed, the card is exiled from the
 * hand with its time counters, and its owner has priority again (CR 117.3c). True when it was one.
 */
export function finishSpecial(state: GameState, lib: CardLibrary, obj: GameObject): boolean {
  const st = obj.stack;
  const ability = st?.ability;
  if (!st || !ability || ability.kind !== 'activated' || ability.special === undefined) return false;
  const seat = obj.controller;
  const special = ability.special;
  const card = st.source === null ? undefined : findObject(state, st.source);
  // The stand-in ceases to exist: nothing was activated, nothing resolves. The event of that names its source as it
  // was, which for a card being foretold only its owner may know: that one goes without an event.
  if (special.k === 'foretell') {
    state.zones.stack = state.zones.stack.filter((id) => id !== obj.id);
    delete state.objects[obj.id];
  } else zones.moveObject(state, lib, makeMoveRequest(obj.id, 'graveyard', 'resolve'));
  if (state.casting?.obj === obj.id) endCast(state, 'finished');
  if (special.k === 'turnUp') {
    // The players may have given it to somebody else meanwhile: then it is no longer this player's to turn up.
    if (card && controllerOf(state, lib, card) === seat) turnUp(state, lib, card, special.mega, st.x, seat);
  } else if (special.k === 'foretell') {
    if (card && card.zone === 'hand') foretell(state, lib, card, seat);
  } else if (special.k === 'plot') {
    if (card && card.zone === 'hand') plot(state, lib, card);
  } else if (special.k === 'unlock') {
    if (card && card.zone === 'battlefield' && !(card.unlocked ?? []).includes(special.door)) {
      card.unlocked = [...(card.unlocked ?? []), special.door];
      emit(state, 'public', { k: 'unlocked', obj: card.id, door: special.door, ...(card.unlocked.length > 1 ? { full: true as const } : {}) });
    }
  } else if (card && card.zone === 'hand') {
    const n = special.n === 'x' ? st.x ?? 0 : special.n;
    const exiled = exileWithTime(state, lib, card.id, n, seat);
    if (exiled) emit(state, 'public', { k: 'note', text: 'Seat ' + (seat + 1) + ' suspends ' + (printedName(state, lib, exiled) ?? 'a card') + ' with ' + n + ' time counter' + (n === 1 ? '' : 's') + '.' });
  }
  givePriority(state, seat);
  return true;
}

/** Marks an exiled card as having been given suspend (CR 702.62): it has the two abilities that count down and cast it. */
export function giveSuspend(obj: GameObject): void {
  if (!(obj.designations ?? []).includes(GAINED)) obj.designations = [...(obj.designations ?? []), GAINED];
}

/**
 * Adds, for an exiled card that was given suspend and has none of its own, the abilities suspend
 * has in exile. Called by characteristics after the keywords were expanded, so the indexes of the
 * card's own abilities do not move.
 */
export function gainedSuspend(state: GameState, d: Derived): void {
  if (d.zone !== 'exile' || d.keywords.includes('suspend')) return;
  const obj = state.objects[d.id];
  if (!obj || !(obj.designations ?? []).includes(GAINED)) return;
  d.abilities = [...d.abilities, { ir: keywordAbility('suspend'), origin: { k: 'rule', rule: 'suspend' } }, ...SUSPENDED.map((ir) => ({ ir, origin: { k: 'rule' as const, rule: 'suspend' } }))];
  d.keywords = [...d.keywords, 'suspend'];
}

/** "If you do, it gains ..." of a card played by a permission: for as long as it stays (CR 611.2c). */
export function gainsFrom(state: GameState, now: GameObject, abilities: readonly AbilityIR[], duration: EffectDuration = 'permanent', tied: { youControl?: true } = {}): void {
  if (now.zone !== 'battlefield') return;
  state.effects.push({
    id: newId(state, 'e', (x) => state.effects.some((e) => e.id === x)),
    layer: '6', timestamp: stamp(state), source: now.id, controller: now.controller,
    affected: { locked: [now.id] }, modify: { k: 'addAbilities', abilities: [...abilities] },
    cda: false, duration, createdTurn: state.turn.number, origin: 'resolved', ...tied,
  });
}

/** "It ... is a Vampire in addition to its other types" (CR 205.1b, 611.2c), of the permanent a spell became. */
export function ofKindToo(state: GameState, now: GameObject, subtypes: readonly string[]): void {
  state.effects.push({
    id: newId(state, 'e', (x) => state.effects.some((e) => e.id === x)),
    layer: '4', timestamp: stamp(state), source: now.id, controller: now.controller,
    affected: { locked: [now.id] }, modify: { k: 'addTypes', supertypes: [], types: [], subtypes: [...subtypes] },
    cda: false, duration: 'permanent', createdTurn: state.turn.number, origin: 'resolved',
  });
}

/**
 * CR 702.62a: a creature spell cast by suspend's last ability has haste, and so has the permanent
 * it becomes, until its caster loses control of it. stack.ts calls this as that spell becomes a
 * permanent. (The spell on the stack has no use for haste.) Once lost the haste stays lost, also when
 * that player has the creature back (control.ts).
 */
export function hasteFromSuspend(state: GameState, now: GameObject): void {
  gainsFrom(state, now, [keywordAbility('haste')], 'whileSource', { youControl: true });
}

/** "If you cast a creature spell this way, it gains haste until end of turn", whoever controls it (CR 611.2c). */
export function hasteThisTurn(state: GameState, now: GameObject): void {
  gainsFrom(state, now, [keywordAbility('haste')], 'untilEOT');
}
