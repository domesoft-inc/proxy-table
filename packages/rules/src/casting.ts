// Casting spells, activating abilities, playing lands, cancelling (CR 601, 602, 116, 305, 734).
//
// Casting is a resumable sequence of 'cast' tasks, one per sub-step of CR 601.2b-i, so that a
// prompt (modes, X, targets, payment) can wait in the middle and the state stays plain JSON.
// Before the first step the whole state is saved in state.casting.checkpoint: cancelling, or
// finding the spell illegal (CR 601.2e), puts everything back exactly (CR 734.1).
//
// The caster keeps turn.priority while casting (CR 117.3c gives it back anyway); nothing else
// can be started meanwhile because the agenda is not empty.
import { noteBend } from './bends.js';
import { linkedIds } from './linked.js';
import { putCounters } from './replaceTasks.js';
import type { CostSymbol } from '@proxytable/shared';
import { askedTypes, isOfSubtype } from './creatureTypes.js';
import type { FilterEnv } from './filterMore.js';
import { hasMore, matchesMore, kindOnStack } from './filterMore.js';
import { ask, dropPending, makePrompt, openPrompts, pushTask, pushTasks, takeAnswer, takeAnswers } from './agenda.js';
import { nextAim, opponentAims, takeAim } from './aims.js';
import { chars, controlledBy, controllerOf } from './characteristics.js';
import { lifeColors, paidThisWay } from './anyMana.js';
import { clone } from './clone.js';
import { showInHand } from './hidden.js';
import { tax as commanderTax } from './commander.js';
import type { ActionHint, CastingModule, Outcome, Refusal } from './contracts.js';
import * as costs from './costs.js';
import { reducedActivation } from './costs.js';
import { announcedReqs, applyDivision, divisionPrompt } from './division.js';
import { emit } from './events.js';
import { randomModes } from './random.js';
import type { Modal, ModeLists } from './modes.js';
import { chosenSteps, modalsOf, modeLists, modesFor, nextList, onlyModes, settleModes } from './modes.js';
import type { AbilityIR, AbilityOf, Comparison, Confidence, CostIR, CostPart, KeywordId, ObjectFilter, Quantity, RuleModIR, StepIR, TargetReq } from './ir.js';
import { minConfidence, namesObjects } from './ir.js';
import type { CardLibrary } from './library.js';
import { choosesFace, faceOf, getDef, halfCosts, manaValueOf, printedValues } from './library.js';
import type { TwoPart } from './halves.js';
import { copiableValuesOf } from './copyValues.js';
import { isEquip, manaSources, manaSourcesDetailed, paidManaSources, sickForTap, slowMana, xManaSources } from './mana.js';
import { addsMana } from './text/grammar/addsMana.js';
import { lifeBarred, activateForbidden, castForbidden, xAllowed, enterForbidden, ignoresHexproof, objectCant, landDropsFromEffects, nextSpellGets, playLandForbidden, reductionAims, reductionTargets, rulesInForce, targetForbidden } from './playerRules.js';
import { givePriority } from './priority.js';
import { NO_TARGET_NOTE } from './promptTitles.js';
import { activationLimitProblem, asksHowOften, castOnlyProblem, mayActivate } from './restrictions.js';
import { manaSpentTriggers } from './spentRiders.js';
import { extraLandDrops, ruleBoard, untargetable, withOneBoard } from './rules.js';
import type { CardType, CastStage, CastWay, CopiableValues, Derived, GameObject, GameState, InsetSpell, ObjId, Seat, StackData, Target, Task, ZoneName } from './state.js';
import {
  cardOf, castTaskOf, findObject, getObject, isCommander, isPlaying, isSummoningSick, livingSeats, makeMoveRequest, makeStackData, objectsIn,
  permanentsOf, playerOf, sameTarget, readTurnLog, tally, task, turnLog,
} from './state.js';
import { ownWords } from './ownWords.js';
import { costText, effectText } from './text/explain.js';
import { syncTurnLog, collect, condition, itOf, quantity as amountOf } from './triggers.js';
import { chosenModes, noModeLeft, noteActivated, noteModes } from './turnFacts.js';
import type { Prompt } from './prompts.js';
import * as zones from './zones.js';
import { firstTargets } from './targetChoice.js';
import { assistPayers, assistTask, runAssist } from './assist.js';
import { convokeTask, convokeWays, helped, helpers, helpWords, runConvoke, runWaterbend, waterbendReduce, waterbendTask } from './convoke.js';
import { eitherOf, eitherTask, runEither, giftOf, giftTask, runGift, kickerTask, leastKickedX, leastSpellX, runKicker, runTimes, timesTask, settleKicked, withKicker } from './kicker.js';
import { lifeTask, runLife } from './lifeForLess.js';
import type { WayOption } from './castWays.js';
import { finishSpecial, gainsFrom, suspendProblem } from './suspend.js';
import { MUTATE_TARGET, isMutating, mutateCosts, mutateWay, MUTATE_TAG } from './mutate.js';
import { BESTOW_TAG, asBestowed, bestowWay, bestowWays } from './bestow.js';
import { FACE_DOWN_TAG, asFaceDown, faceDownKeywords, faceDownWays } from './faceDown.js';
import { plotProblem } from './plot.js';
import { foretellProblem, isForetold, noteAsCast, settleCastInMain } from './foretell.js';
import { SNEAK_TAG } from './dash.js';
import { OVERLOAD_TAG, sneakTime, castWays, disturbCost, turnedCost, castableElsewhere, extraForFlash, extraTask, flashPermitted, freeWay, mayBeCastBy, landPermission, mayPlayLandFrom, runExtra, runWay, timelyAnyway, usePermission, wayCost, wayTask, yardOnly, zonePermits } from './castWays.js';
import { alsoPrototype, prototypeCosts, prototypeWay, prototypeWays } from './castPrototyped.js';
import { asPrototyped, byPrototype } from './prototype.js';
import { runSplice, spliceTask, withSpliced } from './splice.js';
import { loosenTargets, single } from './swarm.js';

const no = (reason: string): Refusal => ({ ok: false, reason, fix: null });

// ---------------------------------------------------------------------------------------------
// When a player may act (CR 117.1, 307.1)
// ---------------------------------------------------------------------------------------------

/** Whether it is cast in its caster's main phase, for a card that asks ("if you cast this spell during your main phase"). */
function castInMain(state: GameState, lib: CardLibrary, spell: GameObject): boolean {
  if (state.turn.active !== spell.controller || (state.turn.step !== 'main1' && state.turn.step !== 'main2')) return false;
  return JSON.stringify(chars(state, lib, spell.id).abilities).includes('"yourMain"');
}

/** Whether it is cast at a time a sorcery couldn't have been (CR 307.1), for a card that asks. The spell itself is on the stack by now. */
function castLate(state: GameState, lib: CardLibrary, spell: GameObject): boolean {
  if (state.turn.active === spell.controller && (state.turn.step === 'main1' || state.turn.step === 'main2') && state.zones.stack.every((id) => id === spell.id)) return false;
  return chars(state, lib, spell.id).abilities.some((a) => a.ir.kind === 'static' && a.ir.mods.some((m) => 'rule' in m && m.rule.k === 'flashIf' && m.rule.ifLate !== undefined));
}

/** Why the seat cannot start anything that needs priority right now, or null. */
export function priorityProblem(state: GameState, seat: Seat): string | null {
  if (state.stage !== 'playing') return 'The game is not being played right now.';
  if (state.casting !== null) return state.casting.seat === seat ? 'Finish or cancel what you are casting first.' : 'Another player is in the middle of casting.';
  if (state.pending !== null || state.agenda.length > 0) return 'The game is waiting for a decision first.';
  if (state.turn.priority !== seat) return 'You do not have priority.';
  return null;
}

/** CR 307.1, 307.5: the seat's own main phase with an empty stack. doing reads "cast this", "play a land". */
function sorcerySpeedProblem(state: GameState, seat: Seat, doing: string): string | null {
  const t = state.turn;
  if (t.active !== seat) return 'You can ' + doing + ' only on your own turn.';
  if (t.step !== 'main1' && t.step !== 'main2') return 'You can ' + doing + ' only during a main phase.';
  if (state.zones.stack.length > 0) return 'You can ' + doing + ' only while the stack is empty.';
  return null;
}

/** CR 110.4: the card types of permanents. */
const PERMANENT_TYPES: readonly CardType[] = ['artifact', 'battle', 'creature', 'enchantment', 'land', 'planeswalker'];

/** Whether a spell with these characteristics becomes a permanent when it resolves (CR 608.3). */
export function isPermanentSpell(d: { types: CardType[] }): boolean {
  return d.types.some((type) => PERMANENT_TYPES.includes(type));
}

/** What casting or playing needs to know about one face of a card. */
interface FaceInfo {
  name: string; types: CardType[]; keywords: KeywordId[]; manaCost: CostSymbol[]; text: string; confidence: Confidence;
  /** The face has no mana cost at all (CR 202.1b): an unpayable cost (CR 118.6), not a free one. */
  noManaCost: boolean;
}

/**
 * The face a card would be cast or played as. The face that is up comes from chars(), so
 * effects count; the other face of a two-faced card comes from its printed values. null when
 * the card has no such face.
 */
function faceInfo(state: GameState, lib: CardLibrary, obj: GameObject, face: 'front' | 'back'): FaceInfo | null {
  const card = cardOf(state, obj);
  if (!card) return null;
  const def = getDef(lib, card.def);
  if (face === 'back' && def.faces.length < 2) return null;
  const printed = faceOf(def, face);
  // A split card is, where it is, both halves (CR 709.4); only the one chosen is looked at to cast it (CR 709.3a).
  const d = face === obj.face && !def.whole ? chars(state, lib, obj.id) : null;
  const abilities = d ? d.abilities.map((a) => a.ir) : printed.abilities;
  const types = d ? d.types : printed.types;
  // How a spell resolves: a permanent spell just enters (CR 608.3); an instant or sorcery is as
  // well understood as the least understood part of its text.
  let confidence: Confidence = 'understood';
  if (!isPermanentSpell({ types })) {
    for (const a of abilities) if (a.kind === 'spell' || a.kind === 'unread') confidence = minConfidence(confidence, a.conf);
  }
  return {
    name: d ? d.name : printed.name,
    types,
    keywords: d ? d.keywords : printed.abilities.flatMap((a) => (a.kind === 'keyword' ? [a.kw] : [])),
    // A fused card is cast for the halves chosen, which join the cost as modes' costs do (CR 702.102b).
    manaCost: halfCosts(abilities) ? [] : d ? d.manaCost : printed.manaCost,
    noManaCost: printed.noManaCost,
    // The printed rules text; a card that came as data only is described by its abilities.
    text: printed.text !== '' ? printed.text : abilities.map((a) => a.span.text).join('\n'),
    confidence,
  };
}

/**
 * Why this face of the card can be neither cast nor played from anywhere, or null. Only a modal
 * double-faced card lets its player choose the back face (CR 712.8b, 712.9); any other two-faced
 * card is cast and played front face up (CR 712.8), its back face coming up only by transforming
 * or by an effect that says "transformed" (CR 712.8a). A token is not a card (CR 108.2b, 111.1),
 * even when a deck list names one. These are refusals like any other: the fix that does it
 * anyway is still offered (engine.apply, fix.fixFor).
 */
function faceProblem(state: GameState, lib: CardLibrary, obj: GameObject, face: 'front' | 'back'): string | null {
  const card = cardOf(state, obj);
  if (!card) return null;
  const def = getDef(lib, card.def);
  if (def.isToken) return def.name + ' is a token, not a card: it can be neither cast nor played.';
  if (def.two === 'prepare' && face === 'back') return 'The spell of ' + def.name + ' is cast only while a permanent with it is prepared.';   // CR 723.3
  if (face === 'back' && def.faces.length > 1 && !choosesFace(def) && turnedCost(state, lib, obj) === null) {
    return def.name + ' is cast and played front face up only: its other face comes up when it transforms.';
  }
  return null;
}

/** Whether the card is cast as one of its two parts (halves.ts); with kind, whether it is that kind of card. */
export function castAsPart(state: GameState, lib: CardLibrary, card: GameObject, kind?: TwoPart): boolean {
  const own = cardOf(state, card);
  const two = own ? getDef(lib, own.def).two : undefined;
  return two !== undefined && (kind === undefined || two === kind || (kind === 'split' && two === 'room'));
}

/** What to say of a card whose type line gave the engine no card type (CR 205.2a): sloppy data, so it is not offered. */
const noCardType = (name: string): string => name + ' has no card type the engine can read, so it can be neither cast nor played.';

/** Whether this way casts the card face down (faceDown.ts). */
const turnedDown = (way: WayOption['way']): boolean => way?.tag === FACE_DOWN_TAG;

/** Why the seat cannot begin casting the card now, or null: face up, or face down where its card allows that (faceDown.ts). */
export function castProblem(state: GameState, lib: CardLibrary, seat: Seat, id: ObjId, face: 'front' | 'back'): string | null {
  const up = castUpProblem(state, lib, seat, id, face);
  if (up === null || priorityProblem(state, seat) !== null) return up;
  const obj = findObject(state, id);
  return obj && face === 'front' && (ownTimedWays(state, lib, seat, obj).length > 0 || downWays(state, lib, seat, obj).length > 0 || auraWays(state, lib, seat, obj).length > 0 || insetWays(state, lib, seat, obj).length > 0) ? null : up;
}

/**
 * The ways seat could cast this card face down now (CR 702.37c, 708.4): whether a rule forbids it,
 * when it may be cast and where from are asked of the 2/2 creature spell it would be, which has none
 * of the card's own words.
 */
function downWays(state: GameState, lib: CardLibrary, seat: Seat, obj: GameObject): WayOption[] {
  const own = cardOf(state, obj);
  if (obj.kind !== 'card' || obj.face !== 'front' || !own || !mayBeCastBy(state, seat, obj, lib) || !zonePermits(state, lib, seat, obj)) return [];
  const def = getDef(lib, own.def);
  const d = chars(state, lib, obj.id);
  const abilities = d.abilities.map((a) => a.ir);
  if (def.isToken || def.whole || faceDownKeywords(abilities).length === 0) return [];
  const down = asFaceDown(d);
  if (castForbidden(state, lib, seat, down, obj.zone) !== null) return [];
  if (!flashPermitted(state, lib, seat, down) && sorcerySpeedProblem(state, seat, 'cast this') !== null) return [];
  return faceDownWays(state, lib, seat, obj, abilities, down);
}

/** Whether a card of these abilities has a way to be cast that may be used at times its other ways may not. */
const ownTimed = (state: GameState, seat: Seat, abilities: readonly AbilityIR[]): boolean => abilities.some((a) => (a.kind === 'keyword' ? a.kw === 'sneak' && sneakTime(state, seat)
  : a.kind === 'static' && a.mods.some((m) => 'rule' in m && (m.rule.k === 'offering' || (m.rule.k === 'altCost' && m.rule.quick === true)))));

/** The ways seat could cast this card at a time when it could not be cast otherwise: for its sneak cost (CR 702.190a), by an offering (CR 702.48a), or by a cost that gives it flash. What else forbids it still does. */
function ownTimedWays(state: GameState, lib: CardLibrary, seat: Seat, obj: GameObject): WayOption[] {
  if (obj.kind !== 'card' || obj.face !== 'front' || !mayBeCastBy(state, seat, obj, lib) || !zonePermits(state, lib, seat, obj)) return [];
  const info = faceInfo(state, lib, obj, 'front');
  if (info === null) return [];
  const { d, abilities } = faceChars(state, lib, obj, 'front', info);
  if (!ownTimed(state, seat, abilities)) return [];
  if (castForbidden(state, lib, seat, d, obj.zone) !== null || castOnlyProblem(state, lib, seat, obj, d.name, abilities) !== null) return [];
  return castWays(state, lib, seat, obj, d, abilities, info.manaCost, info.noManaCost).filter((w) => w.way?.tag === SNEAK_TAG || w.way?.quick === true);
}

/** The ways seat could cast this card bestowed now (CR 702.103): what forbids it, when and at what is asked of the Aura spell it would be (CR 702.103d). */
function auraWays(state: GameState, lib: CardLibrary, seat: Seat, obj: GameObject): WayOption[] {
  if (obj.kind !== 'card' || obj.face !== 'front' || !mayBeCastBy(state, seat, obj, lib) || !zonePermits(state, lib, seat, obj)) return [];
  const d = chars(state, lib, obj.id);
  const abilities = d.abilities.map((a) => a.ir);
  if (!abilities.some((a) => a.kind === 'keyword' && a.kw === 'bestow')) return [];
  const aura = asBestowed(d);
  if (castForbidden(state, lib, seat, aura, obj.zone) !== null || castOnlyProblem(state, lib, seat, obj, d.name, abilities) !== null) return [];
  if (!aura.keywords.includes('flash') && !flashPermitted(state, lib, seat, aura) && sorcerySpeedProblem(state, seat, 'cast this') !== null) return [];
  const ways = bestowWays(state, lib, seat, obj, abilities, aura);
  return ways.length > 0 && couldEnchant(state, lib, seat, obj) ? ways : [];
}

/** CR 702.140a: whether there is a creature the card could be cast mutating onto (castWays.ts). */
export const couldMutate = (state: GameState, lib: CardLibrary, seat: Seat, obj: GameObject): boolean => couldEnchant(state, lib, seat, obj, MUTATE_TAG);

/** The ways seat could cast this card prototyped now: what forbids it and when is asked of the spell it would be (CR 719.3a). */
function insetWays(state: GameState, lib: CardLibrary, seat: Seat, obj: GameObject): WayOption[] {
  if (obj.kind !== 'card' || obj.face !== 'front' || !mayBeCastBy(state, seat, obj, lib) || !zonePermits(state, lib, seat, obj)) return [];
  const d = chars(state, lib, obj.id);
  const abilities = d.abilities.map((a) => a.ir);
  if (prototypeCosts(abilities).length === 0) return [];
  const spell = asPrototyped(d);
  if (castForbidden(state, lib, seat, spell, obj.zone) !== null || castOnlyProblem(state, lib, seat, obj, d.name, abilities) !== null) return [];
  if (!spell.keywords.includes('flash') && !flashPermitted(state, lib, seat, spell) && sorcerySpeedProblem(state, seat, 'cast this') !== null) return [];
  return prototypeWays(state, lib, seat, obj, abilities, spell);
}

/** CR 601.2c, 702.103b, 702.140a: with nothing it could enchant a card cannot be cast bestowed, nor mutating with nothing to merge with. */
function couldEnchant(state: GameState, lib: CardLibrary, seat: Seat, obj: GameObject, tag = BESTOW_TAG): boolean {
  const asSpell: GameObject = { ...obj, zone: 'stack', controller: seat, stack: { ...makeStackData({ kind: 'spell', text: '', confidence: 'understood', castFrom: obj.zone }), way: { cost: 'alt', tag, label: '' } } };
  return targetsThere({ ...state, objects: { ...state.objects, [obj.id]: asSpell } }, lib, seat, asSpell);
}

/** Why the seat cannot begin casting the card face up now, or null (CR 601.2a, 117.1a, 307.1, 903.8). */
function castUpProblem(state: GameState, lib: CardLibrary, seat: Seat, id: ObjId, face: 'front' | 'back'): string | null {
  const busy = priorityProblem(state, seat);
  if (busy !== null) return busy;
  const obj = findObject(state, id);
  if (obj && face === 'back' && obj.zone === 'battlefield' && preparedSpell(state, lib, obj)) return preparedProblem(state, lib, seat, obj);
  if (!obj || obj.kind !== 'card' || !mayBeCastBy(state, seat, obj, lib)) return 'That is not a card you can cast.';
  // From hand, a commander from the command zone (CR 903.8), or from wherever something lets this
  // player cast it (castWays.ts): flashback and escape from the graveyard (CR 702.34a, 702.138a),
  // a static ability ("from the top of your library"), an effect ("you may play it this turn").
  if (!zonePermits(state, lib, seat, obj)) return 'You can cast a card only from your hand, or your commander from the command zone.';
  const wrongFace = faceProblem(state, lib, obj, face);
  if (wrongFace !== null) return wrongFace;
  const info = faceInfo(state, lib, obj, face);
  if (info === null) return 'That card has no such face.';
  if (info.types.length === 0) return noCardType(info.name);
  // CR 305.9: a land is played, never cast.
  if (info.types.includes('land')) return 'A land is played, not cast.';
  const { d, abilities } = faceChars(state, lib, obj, face, info);
  if (obj.zone !== 'graveyard' && yardOnly(abilities)) return info.name + ' can be cast only from a graveyard.';   // CR 702.127a
  // CR 601.2a-b, 118.9: with what it may be cast from there. No mana cost is a cost nobody can
  // pay, not a cost of nothing (CR 118.6, 202.1b; {0} is CR 118.5): only another cost a rule
  // gives the spell lets it be cast then (flashback, "without paying its mana cost").
  if (castWays(state, lib, seat, obj, d, abilities, info.manaCost, info.noManaCost).length === 0) {
    if (info.noManaCost && castWays(state, lib, seat, obj, d, abilities, info.manaCost, false).length > 0) return info.name + ' has no mana cost, so it cannot be cast by paying for it.';
    return 'You can cast a card only from your hand, or your commander from the command zone.';
  }
  // CR 601.3, 101.2: a rule in force that says this player can't cast it.
  const banned = castForbidden(state, lib, seat, d, obj.zone);
  if (banned !== null) return banned;
  // CR 601.3: the card's own "Cast this spell only if ...", "only during combat".
  const only = castOnlyProblem(state, lib, seat, obj, info.name, abilities);
  if (only !== null) return only;
  // CR 117.1a: an instant any time with priority; CR 702.8a: flash the same; CR 601.3b: "as though it had flash".
  if (info.types.includes('instant') || info.keywords.includes('flash') || flashPermitted(state, lib, seat, d) || paysForFlash(abilities)) return null;
  return sorcerySpeedProblem(state, seat, 'cast ' + info.name);
}

// ---- prepare spells (CR 723) ----

/** The prepare spell of a permanent that is prepared (CR 723.3a), or null. */
function preparedSpell(state: GameState, lib: CardLibrary, obj: GameObject): InsetSpell | null {
  return (obj.designations ?? []).includes('prepared') ? copiableValuesOf(state, lib, obj)?.inset ?? null : null;
}

/**
 * The copy of a permanent's prepare spell that its controller may cast (CR 723.3c), looked at as it
 * lies in exile: a state with that object in it, the object and what casting needs to know of it.
 * The game keeps no such object: while the permanent is prepared the copy is there to be cast, and
 * it is made as its caster begins to cast it (startPrepared).
 */
function preparedCopy(state: GameState, lib: CardLibrary, seat: Seat, from: GameObject, spell: InsetSpell): { state: GameState; copy: GameObject; info: FaceInfo } {
  const copy: GameObject = {
    ...from, id: 'prepared:' + from.id, kind: 'spellCopy', card: null, tokenDef: null, zone: 'exile', face: 'front', owner: seat, controller: seat, copyOf: spell.values,
    status: { ...from.status, tapped: false, faceDown: false }, counters: {}, damage: 0, attachedTo: null, stack: null, revealedTo: 'all', designations: [], usedAbilities: [],
  };
  const there: GameState = { ...state, objects: { ...state.objects, [copy.id]: copy } };
  const d = chars(there, lib, copy.id);
  const abilities = d.abilities.map((a) => a.ir);
  const confidence = abilities.reduce<Confidence>((c, a) => (a.kind === 'spell' || a.kind === 'unread' ? minConfidence(c, a.conf) : c), 'understood');
  return { state: there, copy, info: { name: d.name, types: d.types, keywords: d.keywords, manaCost: d.manaCost, noManaCost: spell.noManaCost, text: spell.text.trim(), confidence } };
}

/** Why the seat cannot begin casting the prepare spell of this permanent now, or null (CR 723.3c, 601.3). */
function preparedProblem(state: GameState, lib: CardLibrary, seat: Seat, from: GameObject): string | null {
  const spell = preparedSpell(state, lib, from);
  if (!spell || controllerOf(state, lib, from) !== seat) return 'That is not a spell you can cast.';
  const { state: there, copy, info } = preparedCopy(state, lib, seat, from, spell);
  const d = chars(there, lib, copy.id);
  if (castWays(there, lib, seat, copy, d, d.abilities.map((a) => a.ir), info.manaCost, info.noManaCost).length === 0) return info.name + ' has no mana cost, so it cannot be cast by paying for it.';
  const banned = castForbidden(state, lib, seat, d, 'exile') ?? castOnlyProblem(there, lib, seat, copy, info.name, d.abilities.map((a) => a.ir));
  if (banned !== null) return banned;
  if (info.types.includes('instant') || info.keywords.includes('flash') || flashPermitted(state, lib, seat, d)) return null;
  return sorcerySpeedProblem(state, seat, 'cast ' + info.name);
}

/** Begins casting the copy (CR 723.3c): a spell from exile that is no card, paid for like any other. The permanent is prepared no longer. */
function startPrepared(state: GameState, lib: CardLibrary, seat: Seat, from: GameObject): Outcome {
  const spell = preparedSpell(state, lib, from) as InsetSpell;
  const { state: there, copy, info } = preparedCopy(state, lib, seat, from, spell);
  const d = chars(there, lib, copy.id);
  const ways = castWays(there, lib, seat, copy, d, d.abilities.map((a) => a.ir), info.manaCost, info.noManaCost);
  const checkpoint = clone(state);
  from.designations = (from.designations ?? []).filter((x) => x !== 'prepared');
  const stack = makeStackData({ kind: 'spell', text: info.text, confidence: info.confidence, castFrom: 'exile' });
  stack.castCopy = true;
  stack.copy = { def: cardOf(state, from)?.def ?? from.tokenDef?.def ?? null };
  const only = ways.length === 1 ? ways[0]?.way : null;
  if (only) stack.way = clone(only);
  const made = zones.createSpellCopy(state, { values: spell.values, face: 'front', controller: seat, stack });
  state.casting = { obj: made, seat, checkpoint };
  queueCast(state, lib, made, ways);
  return { ok: true };
}

/** The prepare spells the seat could cast now: offered on the permanents that are prepared. */
function preparedHints(state: GameState, lib: CardLibrary, seat: Seat): ActionHint[] {
  const out: ActionHint[] = [];
  for (const from of objectsIn(state, 'battlefield')) {
    const spell = preparedSpell(state, lib, from);
    if (!spell || preparedProblem(state, lib, seat, from) !== null) continue;
    const { state: there, copy, info } = preparedCopy(state, lib, seat, from, spell);
    const asSpell: GameObject = { ...copy, stack: { ...makeStackData({ kind: 'spell', text: info.text, confidence: info.confidence, castFrom: 'exile' }), castCopy: true } };
    if (!couldPayToCast(there, lib, seat, copy, 'front', info, chars(there, lib, copy.id), 0) || !targetsThere(there, lib, seat, asSpell)) continue;
    out.push({ action: { t: 'cast', obj: from.id, face: 'back' }, obj: from.id, label: 'Cast ' + info.name });
  }
  return out;
}

/** "You may cast this spell as though it had flash if you pay more" (CR 601.3c). */
const paysForFlash = (abilities: readonly AbilityIR[]): boolean => abilities.some((a) => a.kind === 'static' && a.mods.some((m) => 'rule' in m && ((m.rule.k === 'additionalCost' && m.rule.forFlash === true) || m.rule.k === 'flashIfTargets'))) || extraForFlash(abilities);

/** The values and abilities of the face a card would be cast as: as it is when that face is up, else as printed. */
function faceChars(state: GameState, lib: CardLibrary, obj: GameObject, face: 'front' | 'back', info: FaceInfo): { d: Derived; abilities: AbilityIR[] } {
  const base = chars(state, lib, obj.id);
  const own = cardOf(state, obj);
  const def = own ? getDef(lib, own.def) : null;
  if (face === obj.face && !def?.whole) return { d: base, abilities: base.abilities.map((a) => a.ir) };
  if (!def) return { d: { ...base, name: info.name, types: info.types, keywords: info.keywords, manaCost: info.manaCost }, abilities: [] };
  // Only the face or half to cast is looked at (CR 709.3a, 712.11b, 716.3a): what a permission or a rule asks of the spell is asked of it.
  const f = faceOf(def, face);
  return { d: { ...base, face, name: info.name, types: info.types, subtypes: f.subtypes, supertypes: f.supertypes, colors: f.colors, manaValue: f.manaValue, keywords: info.keywords, manaCost: info.manaCost }, abilities: f.abilities };
}

/** The state with the card as the face or half it would be cast as: what looks at it by its id then sees that spell. */
function turnedTo(state: GameState, lib: CardLibrary, card: GameObject, face: 'front' | 'back'): GameState {
  const own = cardOf(state, card);
  const half = own && getDef(lib, own.def).whole ? { half: true as const } : {};
  return face === card.face && !('half' in half) ? state : { ...state, objects: { ...state.objects, [card.id]: { ...card, face, ...half } } };
}

/** The ways seat could cast the card now (castWays.ts), for a card castProblem has let through. */
function waysOf(state: GameState, lib: CardLibrary, seat: Seat, obj: GameObject, face: 'front' | 'back', info: FaceInfo): WayOption[] {
  const { d, abilities } = faceChars(state, lib, obj, face, info);
  const up = (): WayOption[] => castWays(state, lib, seat, obj, d, abilities, info.manaCost, info.noManaCost);
  const down = face === 'front' ? downWays(state, lib, seat, obj) : [];
  const aura = face === 'front' ? auraWays(state, lib, seat, obj) : [];
  const inset = face === 'front' ? insetWays(state, lib, seat, obj) : [];
  const sneaking = face === 'front' ? ownTimedWays(state, lib, seat, obj) : [];
  if (down.length + aura.length + inset.length + sneaking.length === 0) return up();
  // (Among the ways of the card face up these are there already.)
  return [...(castUpProblem(state, lib, seat, obj.id, face) === null ? up() : sneaking), ...down, ...aura, ...inset];
}

/** Why the seat cannot play the land now, or null (CR 116.2a, 305.1-305.3). */
export function playLandProblem(state: GameState, lib: CardLibrary, seat: Seat, id: ObjId, face: 'front' | 'back'): string | null {
  const busy = priorityProblem(state, seat);
  if (busy !== null) return busy;
  const obj = findObject(state, id);
  // From hand, or from where an effect or a static ability lets this player play it (CR 305.1; castWays.ts).
  if (!obj || obj.kind !== 'card' || !mayBeCastBy(state, seat, obj, lib) || !zonePermits(state, lib, seat, obj)) return 'You can play a land only from your hand.';
  const wrongFace = faceProblem(state, lib, obj, face);
  if (wrongFace !== null) return wrongFace;
  const info = faceInfo(state, lib, obj, face);
  if (info === null) return 'That card has no such face.';
  if (info.types.length === 0) return noCardType(info.name);
  if (!info.types.includes('land')) return info.name + ' is not a land.';
  if (!mayPlayLandFrom(state, lib, seat, obj, faceChars(state, lib, obj, face, info).d)) return 'You can play a land only from your hand.';
  const timing = sorcerySpeedProblem(state, seat, 'play a land');
  if (timing !== null) return timing;
  return landDropProblem(state, lib, seat, obj, info.name, faceChars(state, lib, obj, face, info).d);
}

/** What keeps a land from being played whenever it is tried: the count for this turn, and effects that forbid it. */
function landDropProblem(state: GameState, lib: CardLibrary, seat: Seat, obj: GameObject, name: string, land?: Derived): string | null {
  const player = state.players[seat];
  // CR 305.2: compare the lands played this turn with the number allowed.
  if (!player || player.landsPlayed >= player.landDrops + extraLandDrops(state, lib, seat) + landDropsFromEffects(state, seat)) return 'You have already played a land this turn.';
  // CR 614.17a: what can't enter from there can't be played from there.
  if (enterForbidden(state, lib, obj, seat)) return name + " can't enter the battlefield from there now.";
  return playLandForbidden(state, lib, seat, obj.zone, land);
}

/**
 * Why the seat cannot play this land WHILE AN EFFECT RESOLVES ("you may play the exiled card"), or
 * null: it is still a land played, so only in that player's own turn and only within the number
 * allowed (CR 305.2b, 305.3); the phase and the stack do not matter (CR 608.2g).
 */
export function playLandNowProblem(state: GameState, lib: CardLibrary, seat: Seat, id: ObjId, face: 'front' | 'back' = 'front'): string | null {
  const obj = findObject(state, id);
  if (!obj || obj.kind !== 'card' || obj.zone === 'battlefield' || obj.zone === 'stack') return 'That is not a card that can be played.';
  const wrongFace = faceProblem(state, lib, obj, face);
  if (wrongFace !== null) return wrongFace;
  const info = faceInfo(state, lib, obj, face);
  if (info === null || !info.types.includes('land')) return 'That is not a land.';
  if (state.turn.active !== seat) return 'You can play a land only during your own turn.';
  return landDropProblem(state, lib, seat, obj, info.name, faceChars(state, lib, obj, face, info).d);
}

/** The land put onto the battlefield as a land played (CR 305.1); used by playLand and by effects that let one be played as they resolve. */
export function putPlayedLand(state: GameState, lib: CardLibrary, seat: Seat, id: ObjId, face: 'front' | 'back'): ObjId | null {
  const moved = zones.moveObject(state, lib, makeMoveRequest(id, 'battlefield', 'play', { controller: seat, ...(face === 'back' ? { face } : {}) }));
  const player = state.players[seat];
  // It was played all the same, whatever is settled first (enterInstead.ts); zones.ts says so once it is where it goes.
  if (moved.k === 'deferred') { if (player) player.landsPlayed += 1; return null; }
  if (moved.k !== 'moved' || moved.obj === null) throw new Error('playLand: ' + id + ' did not move to the battlefield');
  if (moved.to === 'battlefield') getObject(state, moved.obj).face = face;
  if (player) player.landsPlayed += 1;
  emit(state, 'public', { k: 'landPlayed', obj: moved.obj, seat });
  return moved.obj;
}

/** What is in force about the loyalty abilities of every planeswalker its controller has (CR 606.3). */
const loyaltyRules = (state: GameState, lib: CardLibrary, d: Derived): RuleModIR[] => (!d.types.includes('planeswalker') ? []
  : rulesInForce(state, lib).filter((f) => f.controller === d.controller && !(f.rule.k === 'loyaltyTwice' && f.rule.self && f.source !== d.id)).map((f) => f.rule).filter((r) => r.k === 'loyaltyTwice' || r.k === 'loyaltyAgain' || (r.k === 'loyaltyAnyTime' && r.yours === true)));
/** How many times loyalty abilities of a permanent may be activated in a turn: once, or twice, and once more for each effect that says so (CR 606.3). */
const loyaltyTimes = (state: GameState, lib: CardLibrary, d: Derived): number => {
  const rules = loyaltyRules(state, lib, d);
  return (rules.some((r) => r.k === 'loyaltyTwice') ? 2 : 1) + rules.filter((r) => r.k === 'loyaltyAgain').length;
};

/** Whether an ability that may be activated once has no use left (CR 702.177a, 702.193): each rule that gives one more counts. */
function usedUp(state: GameState, lib: CardLibrary, seat: Seat, ability: AbilityOf<'activated'>, times: number): boolean {
  if (times === 0) return false;
  const sort = ability.exhaust ? 'exhaust' : ability.powerUp ? 'powerUp' : null;
  const more = sort === null ? [] : ruleBoard(state, lib).mods.flatMap((m) => (m.rule.k === 'onceMore' && m.rule.sort === sort && m.src.controller === seat ? [m.rule] : []));
  if (sort === 'exhaust' && more.some((r) => r.fresh) && (readTurnLog(state)?.sorts?.exhaust?.[seat] ?? 0) === 0) return false;
  return times > more.filter((r) => !r.fresh).length;
}

/** Whether the permanent says its loyalty abilities may be activated any time its controller could cast an instant, and what that asks holds (CR 606.3). */
function loyaltyAnyTime(state: GameState, lib: CardLibrary, d: Derived): boolean {
  return loyaltyRules(state, lib, d).some((r) => r.k === 'loyaltyAnyTime') || d.abilities.some((a) => a.ir.kind === 'static' && a.ir.mods.some((m) => 'rule' in m && m.rule.k === 'loyaltyAnyTime')
    && (a.ir.cond === undefined || condition(state, lib, a.ir.cond, { controller: d.controller, source: d.id }) === true));
}

/** Why the seat cannot begin activating the ability now, or null (CR 602.1-602.5, 606.3, 302.6). */
export function activateProblem(state: GameState, lib: CardLibrary, seat: Seat, id: ObjId, index: number): string | null {
  const busy = priorityProblem(state, seat);
  if (busy !== null) return busy;
  const obj = findObject(state, id);
  if (!obj) return 'That object is no longer there.';
  const d = chars(state, lib, id);
  const ability = d.abilities[index]?.ir;
  // The same answer whether the hidden card has one or not (CR 708.5).
  const hidden = ability?.kind === 'activated' && ability.special?.k === 'turnUp' && controllerOf(state, lib, obj) !== seat;
  if (!ability || ability.kind !== 'activated' || hidden) return 'That is not an ability you can activate.';
  if (ability.mana && !slowMana(state, lib, d, index)) return 'A mana ability does not use the stack: activate it as a mana ability.';
  if (obj.zone !== (ability.zone ?? 'battlefield') && !(ability.yardToo && obj.zone === 'graveyard')) return 'That ability cannot be activated from there.';
  // CR 602.2: the controller of the source, or its owner where it has no controller.
  // Or whoever the ability says may activate it ("any player may activate this ability").
  const who = mayActivate(ability, seat, obj.zone === 'battlefield' ? controllerOf(state, lib, obj) : obj.owner);
  if (who !== null) return who;
  // CR 116.2f, 702.62a: a special action written as an ability (suspend) has its own timing, that of casting the card.
  // CR 116.2b: turning a permanent face up, any time its controller has priority.
  // CR 709.5e: a door is unlocked any time its controller could cast a sorcery.
  if (ability.special?.k === 'unlock') return sorcerySpeedProblem(state, seat, 'unlock a door');
  if (ability.special) return ability.special.k === 'turnUp' ? (objectCant(state, lib, id, 'beTurnedUp') ? 'It cannot be turned face up now.' : null) : ability.special.k === 'foretell' ? foretellProblem(state, seat, costs.atAnyTime(state, lib, seat, ability)) : ability.special.k === 'plot' ? plotProblem(state, seat) : suspendProblem(state, lib, seat, obj, d);
  if (ability.cond && condition(state, lib, ability.cond, { controller: seat, source: id }) === false) return 'That ability cannot be activated now: its condition does not hold.';
  // CR 602.5, 101.2: a rule in force that says this player can't activate it.
  const banned = activateForbidden(state, lib, seat, d, ability.mana, ability.loyalty !== undefined, ability);
  if (banned !== null) return banned;
  if (ability.loyalty !== undefined ? !loyaltyAnyTime(state, lib, d) : ability.timing === 'sorcery' && !costs.atAnyTime(state, lib, seat, ability)) {
    // CR 602.5d, 606.3.
    const timing = sorcerySpeedProblem(state, seat, 'activate that');
    if (timing !== null) return timing;
  }
  if (ability.loyalty !== undefined) {
    // CR 606.3: one loyalty ability of a permanent each turn.
    const used = obj.usedAbilities.filter((i) => { const was = d.abilities[i]?.ir; return was?.kind === 'activated' && was.loyalty !== undefined; }).length;
    if (used > 0 && used >= loyaltyTimes(state, lib, d)) {
      return 'A loyalty ability of ' + d.name + ' was already activated this turn.';
    }
    // CR 606.6: a minus ability needs that many loyalty counters.
    const have = obj.counters.loyalty ?? 0;
    if (ability.loyalty < 0 && have < -ability.loyalty) return d.name + ' has ' + have + ' loyalty, not the ' + -ability.loyalty + ' that ability costs.';
  } else if (ability.limit === 'oncePerTurn' && obj.usedAbilities.includes(index)) {
    return 'That ability can be activated only once each turn.';
  }
  if ((ability.exhaust || ability.powerUp || ability.onlyOnce) && usedUp(state, lib, seat, ability, (obj.exhausted ?? []).filter((i) => i === index).length)) return ability.exhaust ? 'That exhaust ability has already been activated.' : 'That ability can be activated only once.';
  // CR 602.5b: "Activate only during combat", "only twice each turn".
  const limit = activationLimitProblem(state, ability, index, obj.usedAbilities);
  if (limit !== null) return limit;
  // "Choose one that hasn't been chosen this turn" with every mode chosen (CR 700.2, 602.2; turnFacts.ts).
  if (noModeLeft(state, id, index, ability)) return 'Every mode of that ability has already been chosen' + (JSON.stringify(ability).includes('"unchosenEver":true') ? '.' : ' this turn.');
  if (ability.cost.tap || ability.cost.untap) {
    // CR 302.6, 602.5a.
    if (sickForTap(state, obj, d, lib)) {
      return d.name + ' has summoning sickness: it came under your control this turn.';
    }
    if (ability.cost.tap && obj.status.tapped) return d.name + ' is already tapped.';
    if (ability.cost.untap && !obj.status.tapped) return d.name + ' is not tapped.';
  }
  return null;
}

// ---------------------------------------------------------------------------------------------
// Starting (CR 601.2a, 602.2a) and playing lands (CR 116.2a)
// ---------------------------------------------------------------------------------------------

export const startCast: CastingModule['startCast'] = (state, lib, seat, id, face) => {
  const problem = castProblem(state, lib, seat, id, face);
  if (problem !== null) return no(problem);
  const prepared = getObject(state, id);
  if (prepared.zone === 'battlefield') return startPrepared(state, lib, seat, prepared);
  const card = prepared;
  const info = faceInfo(state, lib, card, face) as FaceInfo;
  const from = card.zone;
  const foretold = isForetold(card);
  // CR 601.2b: the ways it may be cast, worked out while the card is still where it is cast from.
  // One whose sacrifice, discard, life or the like nobody could pay is none of them (CR 601.2h, 118.3); with no other the spell is not begun.
  const all = waysOf(state, lib, seat, card, face, info);
  let ways = all.filter((w) => wayProblem(state, lib, seat, card, face, info, w.way) === null);
  if (ways.length === 0 && all[0]) return no(wayProblem(state, lib, seat, card, face, info, all[0].way) ?? 'You cannot pay for that spell.');

  // The way suggested is the first that can be paid as things stand.
  const taxed = from === 'command' ? commanderTax(state, cardOf(state, card)?.key ?? '') : 0;
  const payable = (w: WayOption): boolean => couldPayToCast(state, lib, seat, card, face, info, chars(turnedTo(state, lib, card, face), lib, card.id), taxed, state, (x) => JSON.stringify(x) === JSON.stringify(w.way));
  // CR 601.2b: a cost that cannot be paid is no choice. Said only where the spell can be had for nothing, and where no
  // permanent makes mana that the engine leaves to its player (a card drawn with it, a die: payment.ts).
  if (ways.some((w) => freeWay(w.way) && payable(w)) && manaSourcesDetailed(state, lib, seat).every((s) => s.plain)) ways = ways.filter((w) => freeWay(w.way) || payable(w));
  const best = ways.length < 2 ? 0 : Math.max(0, ways.findIndex(payable));

  // That a way is missing only for want of a card in the hand is the caster's to know (CR 400.2, hidden.ts): asked all the same, with what is left.
  // So is that a card cast face down could be cast no other way: it would be told to be a land (CR 708.4).
  const short = all.some((w) => wayShort(state, lib, seat, card, face, info, w.way));

  // CR 734.1: what to go back to. Taken before anything moves.
  const checkpoint = clone(state);
  // CR 601.2a: the card goes to the stack. (The commander zone-change choice is about hand and library only.)
  // CR 702.37c: turned face down before it is put there; also while its caster has yet to say which way (faceDown.ts).
  const down = ways.some((w) => turnedDown(w.way));
  const moved = zones.moveObject(state, lib, makeMoveRequest(id, 'stack', 'cast', { commanderChoiceMade: true, faceDown: down }));
  if (moved.k !== 'moved' || moved.obj === null) throw new Error('startCast: ' + id + ' did not move to the stack');
  const spell = getObject(state, moved.obj);
  spell.face = face;
  if (castAsPart(state, lib, spell, 'split')) spell.half = true;
  spell.controller = seat;
  spell.stack = makeStackData({ kind: 'spell', text: info.text, confidence: info.confidence, castFrom: from });
  if (foretold) spell.stack.foretold = true;
  if (castInMain(state, lib, spell)) spell.stack.castInMain = true;
  if (castLate(state, lib, spell)) spell.stack.castLate = true;
  // One way only: that is how it is cast. Several: the caster says which first (CR 601.2b, 118.9a).
  const only = ways.length === 1 ? ways[0]?.way : null;
  if (only) spell.stack.way = clone(only);
  state.casting = { obj: spell.id, seat, checkpoint };
  if (down) {
    // What else is asked follows from whether it is face up, so it is worked out once that is settled.
    spell.stack.text = 'A face-down 2/2 creature spell.';
    spell.stack.confidence = 'understood';
    const chosen = wayTask(spell.id, ways, best, true);
    pushTasks(state, [...(chosen ? [chosen] : []), { k: 'custom', module: 'casting', name: 'turned', stage: 0, memo: { obj: spell.id, text: info.text, confidence: info.confidence } }]);
  } else queueCast(state, lib, spell.id, ways, best, short);
  return { ok: true };
};

/**
 * Queues what is asked as a spell begins to be cast (CR 601.2b), in order: which way it is cast
 * (an alternative cost, castWays.ts), whether its optional additional costs and its kicker are
 * paid (CR 118.8, 702.33a), then the sub-steps from the modes on, which follow from those answers.
 */
function queueCast(state: GameState, lib: CardLibrary, spell: ObjId, ways: readonly WayOption[], best = 0, always = false): void {
  const first = [wayTask(spell, ways, best, always), extraTask(state, lib, spell), kickerTask(state, lib, spell), giftTask(state, lib, spell), eitherTask(state, lib, spell), timesTask(state, lib, spell), spliceTask(state, lib, spell), lifeTask(state, lib, spell)].filter((t): t is Task => t !== null);
  pushTasks(state, [...first, task({ k: 'cast', obj: spell, sub: 'modes' })]);
}

/**
 * Why seat cannot cast this card while a spell or ability resolves, or null (CR 608.2g): timing
 * by card type does not matter then, everything else does. free: without paying its mana cost,
 * so a card with no mana cost can be cast too (CR 118.9; a cost of nothing in its place).
 */
export function castNowProblem(state: GameState, lib: CardLibrary, seat: Seat, id: ObjId, opts: { free?: boolean; face?: 'front' | 'back'; transformed?: boolean; /** What the effect asks of the spell. */ fits?: (spell: Derived) => boolean } = {}): string | null {
  const face = opts.face ?? 'front';
  if (state.casting !== null) return 'Another spell is in the middle of being cast.';
  const obj = findObject(state, id);
  if (!obj || obj.kind !== 'card' || obj.zone === 'stack' || obj.zone === 'battlefield') return 'That is not a card that can be cast.';
  // An effect that says "transformed" reaches the back face of any two-faced card (CR 712.8a).
  const wrongFace = opts.transformed ? null : faceProblem(state, lib, obj, face);
  if (wrongFace !== null) return wrongFace;
  const info = faceInfo(state, lib, obj, face);
  if (info === null) return 'That card has no such face.';
  if (info.types.length === 0) return noCardType(info.name);
  if (info.types.includes('land')) return 'A land is played, not cast.';
  const { d, abilities } = faceChars(state, lib, obj, face, info);
  if (obj.zone !== 'graveyard' && yardOnly(abilities)) return info.name + ' can be cast only from a graveyard.';   // CR 702.127a
  // CR 719.3a: a card with prototype is asked about as the prototyped spell too.
  const banned = castForbidden(state, lib, seat, d, obj.zone);
  if (banned !== null && !(face === 'front' && mayBePrototyped(state, lib, seat, d, obj.zone, opts.fits))) return banned;
  const only = castOnlyProblem(state, lib, seat, obj, info.name, abilities);
  if (only !== null) return only;
  if (!opts.free && info.noManaCost) return info.name + ' has no mana cost, so it cannot be cast by paying for it.';
  // CR 118.9d, 601.2h: what the card itself or a rule adds is paid also when its mana cost is not.
  const unpayable = costs.partsProblem(state, lib, seat, { parts: [...ownAdditional(d).parts, ...costs.changedParts(state, lib, seat, d)] }, face === obj.face ? obj.id : null);
  if (unpayable !== null) return unpayable;
  const barred = eitherBarred(state, lib, seat, d);
  if (barred !== null) return barred;
  // CR 601.2c: what it would need to target must be there.
  const asSpell: GameObject = { ...obj, face, controller: seat, stack: makeStackData({ kind: 'spell', text: info.text, confidence: info.confidence, castFrom: obj.zone }) };
  if ((face === obj.face || castAsPart(state, lib, obj)) && !targetsThere(turnedTo(state, lib, obj, face), lib, seat, asSpell)) return 'There is no legal target for ' + info.name + '.';
  return null;
}

/** Whether the card could be cast prototyped now: no rule forbids that spell, and it is one the effect speaks of (CR 719.3a). */
function mayBePrototyped(state: GameState, lib: CardLibrary, seat: Seat, d: Derived, from: ZoneName, fits?: (spell: Derived) => boolean): boolean {
  if (prototypeCosts(d.abilities.map((a) => a.ir)).length === 0) return false;
  const small = asPrototyped(d);
  return castForbidden(state, lib, seat, small, from) === null && (fits?.(small) ?? true);
}

/**
 * The parts a split, adventurer or omen card can be cast as now, by an effect that lets it be cast
 * (CR 709.3, 716.3, 721.3), or null for any other card. below: the spell's mana value must be less
 * than this ("if the resulting spell's mana value is less", CR 702.85a). Without it, an inset spell
 * that costs more than its card is not among them: what the effect asked of the card's cost may not hold for it.
 */
export function castParts(state: GameState, lib: CardLibrary, seat: Seat, id: ObjId, opts: { free?: boolean; below?: number } = {}): ('front' | 'back')[] | null {
  const obj = findObject(state, id);
  const card = obj ? cardOf(state, obj) : undefined;
  const def = card ? getDef(lib, card.def) : undefined;
  if (def?.two === undefined || def.two === 'prepare') return null;
  const most = opts.below ?? (def.whole ?? faceOf(def, 'front')).manaValue + 1;
  return (['front', 'back'] as const).filter((face) => faceOf(def, face).manaValue < most && castNowProblem(state, lib, seat, id, { free: opts.free === true, face }) === null);
}

/** The question which of those parts is cast. how: "without paying its mana cost" and the like, after the name. */
export function partPrompt(state: GameState, lib: CardLibrary, seat: Seat, id: ObjId, source: ObjId, parts: readonly ('front' | 'back')[], how: string): Prompt {
  const card = cardOf(state, getObject(state, id));
  return makePrompt(state, {
    seat, for: source, title: 'choosing which part of a card to cast', private: true,
    body: { k: 'modes', min: 1, max: 1, texts: parts.map((f) => 'Cast ' + (card ? faceOf(getDef(lib, card.def), f).name : 'it') + how) }, default: { k: 'modes', modes: [0] },
  });
}

/**
 * Begins casting a card WHILE A SPELL OR ABILITY RESOLVES (CR 608.2g): "you may cast that card
 * without paying its mana cost", and what cascade, suspend and the like will call. The card goes
 * to the stack and the usual sub-steps follow (modes, targets, additional costs, the payment: CR
 * 601.2b-h); when it has been cast (CR 601.2i) nobody receives priority, and the task resume(spell)
 * runs: the effect that asked goes on, with the new spell above it on the stack.
 *
 *  - free: without paying its mana cost: an alternative cost of nothing (CR 118.9), so no other
 *    alternative cost can be chosen, X is 0 (CR 107.3b), and additional costs, cost increases and
 *    the commander tax are still paid (CR 118.9d, 601.2f, 903.8). Not free: its mana cost.
 *    Bestow is such another cost: free, it cannot be chosen; for its mana cost it can, when what the
 *    effect asks for (fits) is true of the Aura spell too (CR 702.103a, 702.103d, 601.2b).
 *  - via: the object that lets it be cast, for "a spell cast this way" (StackData.way.via).
 *  - declined: the task to run when the cast is taken back (the player cancels, or it turns out
 *    illegal, CR 601.2e, 734.1): the state is put back to how it was at this call, with declined
 *    queued, so the effect goes on as though the card had not been cast.
 *
 * Call castNowProblem first; this refuses the same things. seat need not own the card (the spell
 * is theirs to control, CR 108.4; where it goes afterwards is its owner's zone), but only casts
 * of a player's own cards are played in tests so far. Nothing here asks whether seat wants to:
 * the caller has asked.
 */
export function castDuringResolution(
  state: GameState, lib: CardLibrary, seat: Seat, id: ObjId, opts: { free?: boolean; anyMana?: boolean; exile?: boolean; via?: ObjId | null; face?: 'front' | 'back'; transformed?: boolean; fits?: (spell: Derived) => boolean; /** A copy of the card is cast, not the card (CR 707.12). */ copy?: boolean; /** Paid in place of its mana cost (CR 118.9); as: the keyword it is the cost of, or that lets it be cast for nothing. */ instead?: CostIR; as?: string; /** What its mana cost is less (CR 601.2f). */ less?: CostSymbol[] },
  resume: (spell: ObjId) => Task, declined: Task,
): Refusal | { ok: true; spell: ObjId } {
  const problem = castNowProblem(state, lib, seat, id, { ...opts, free: opts.free === true || opts.instead !== undefined });
  if (problem !== null) return no(problem);
  const face = opts.face ?? 'front';
  const card = getObject(state, id);
  const info = faceInfo(state, lib, card, face) as FaceInfo;
  const from = card.zone;
  const foretold = isForetold(card);
  const printed = chars(state, lib, id);
  const aura = asBestowed(printed);
  const bestowed = opts.free || opts.instead || opts.copy || face !== 'front' || castForbidden(state, lib, seat, aura, from) !== null || !(opts.fits?.(aura) ?? true) || !couldEnchant(state, lib, seat, card) ? []
    : printed.abilities.flatMap((a) => (a.ir.kind === 'keyword' && a.ir.kw === 'bestow' && a.ir.cost ? [a.ir.cost] : []));
  // For its mutate cost likewise (CR 702.140a).
  const merging = opts.free || opts.instead || opts.copy || face !== 'front' || !couldMutate(state, lib, seat, card) ? [] : mutateCosts(printed.abilities.map((a) => a.ir));
  // Prototyped too, when what the effect asks for is true of that spell (CR 719.3a).
  const inset = face !== 'front' || !mayBePrototyped(state, lib, seat, printed, from, opts.fits) ? [] : prototypeCosts(printed.abilities.map((a) => a.ir));
  const asItIs = (opts.fits?.(printed) ?? true) && castForbidden(state, lib, seat, printed, from) === null;
  // What has happened in this resolution so far is looked at for triggers now (CR 603.2): taking
  // the cast back skips the trigger cursor past the undone events (endCast), and must not skip these.
  collect(state, lib);
  // CR 734.1: what to go back to: this very moment, with the effect set to go on without the cast.
  pushTask(state, declined);
  const checkpoint = clone(state);
  state.agenda.pop();
  const stack = makeStackData({ kind: 'spell', text: info.text, confidence: info.confidence, castFrom: from });
  let made: ObjId;
  if (opts.copy) {
    // CR 707.12: the copy is made where the card is and cast from there; its caster owns it (CR 108.3a). Of a split card only the half that is cast.
    const values = printedValues(state, lib, { ...card, face, ...(castAsPart(state, lib, card, 'split') ? { half: true as const } : {}) }) as CopiableValues;
    made = zones.createSpellCopy(state, { values, face, controller: seat, stack: { ...stack, castCopy: true, copy: { def: cardOf(state, card)?.def ?? null } } });
  } else {
    const moved = zones.moveObject(state, lib, makeMoveRequest(id, 'stack', 'cast', { commanderChoiceMade: true }));
    if (moved.k !== 'moved' || moved.obj === null) throw new Error('castDuringResolution: ' + id + ' did not move to the stack');
    made = moved.obj;
  }
  const spell = getObject(state, made);
  spell.face = face;
  if (!opts.copy && castAsPart(state, lib, spell, 'split')) spell.half = true;
  spell.controller = seat;
  if (!opts.copy) spell.stack = stack;
  const said = spell.stack as StackData;
  if (foretold && !opts.copy) said.foretold = true;
  if (castInMain(state, lib, spell)) said.castInMain = true;
  const via = opts.via ?? undefined;
  if (opts.instead) said.way = { cost: 'alt', alt: clone(opts.instead), tag: opts.as ?? 'alternative', label: 'for ' + costText(opts.instead) + ' rather than its mana cost', ...(via !== undefined ? { via } : {}) };
  else if (opts.free) said.way = { cost: 'free', ...(opts.as ? { tag: opts.as } : {}), label: 'without paying its mana cost', ...(via !== undefined ? { via } : {}) };
  else if (via !== undefined || opts.exile || opts.anyMana) said.way = { cost: 'normal', label: opts.anyMana ? 'mana of any type can be spent' : '', ...(via !== undefined ? { via } : {}), ...(opts.anyMana ? { anyMana: true as const } : {}) };
  if (opts.less) said.way = { ...(said.way ?? { cost: 'normal', label: '' }), less: clone(opts.less) };
  if (opts.exile && said.way) said.way.exile = true;
  state.casting = { obj: spell.id, seat, checkpoint, nested: true };
  pushTask(state, resume(spell.id));
  const usual = said.way ?? null;
  // Too much as the card is, or forbidden, and allowed as the prototyped spell (CR 719.3a): that is the only way.
  const elsewise = opts.free === true || opts.instead !== undefined;
  const only = inset[0] && !asItIs ? (elsewise && usual ? alsoPrototype(usual, inset[0]) : prototypeWay(usual, inset[0])) : null;
  if (only) { said.way = only.way as CastWay; queueCast(state, lib, spell.id, []); return { ok: true, spell: spell.id }; }
  queueCast(state, lib, spell.id, bestowed.length + inset.length + merging.length === 0 ? [] : [{ way: usual, text: opts.free ? 'Cast it without paying its mana cost' : opts.instead ? 'Cast it ' + (usual?.label ?? '') : 'Cast it for its mana cost ' + info.manaCost }, ...bestowed.map((cost) => bestowWay(usual, cost)), ...inset.map((c) => (elsewise && usual ? alsoPrototype(usual, c) : prototypeWay(usual, c))), ...merging.map((c) => mutateWay(usual, c))]);
  return { ok: true, spell: spell.id };
}

export const startActivate: CastingModule['startActivate'] = (state, lib, seat, id, index) => {
  const problem = activateProblem(state, lib, seat, id, index);
  if (problem !== null) return no(problem);
  const source = chars(state, lib, id);
  const ability = source.abilities[index]?.ir as AbilityOf<'activated'>;
  // CR 602.2b, 601.2h: a sacrifice, a discard or the like that cannot be made is known before anything is asked.
  // Or {0} is paid in its place (CR 118.9), when a rule in force lets them.
  const nothing = costs.nothingInstead(state, lib, seat, ability);
  const unpayable = costs.partsProblem(state, lib, seat, ability.special ? costs.freed((nothing ?? ability).cost) : (nothing ?? ability).cost, id);
  if (unpayable !== null) return no(unpayable);
  // {0} is better than an amount of mana whatever they want; with an {X} or something that is no mana in the cost they are asked.
  const asks = nothing !== null && !nothing.must && ((ability.cost.mana ?? []).some((s) => s.kind === 'x') || ability.cost.parts.length > nothing.cost.parts.length);

  const checkpoint = clone(state);
  // CR 602.2a: the ability is created on the stack, independent of its source (CR 113.7a).
  const made = zones.createStackAbility(state, lib, {
    kind: 'activated', controller: seat, source: id, ability: clone(nothing && !asks ? { ...ability, cost: nothing.cost } : ability), abilityIndex: index,
    text: ability.span.text, confidence: ability.conf, bindings: {}, sourceLki: null,
  });
  state.casting = { obj: made, seat, checkpoint };
  pushTask(state, task({ k: 'cast', obj: made, sub: 'modes' }));
  if (asks) pushTask(state, { k: 'custom', module: 'casting', name: 'nothing', stage: 0, memo: { obj: made } });
  return { ok: true };
};

export const playLand: CastingModule['playLand'] = (state, lib, seat, id, face) => {
  const problem = playLandProblem(state, lib, seat, id, face);
  if (problem !== null) return no(problem);
  // CR 305.1: the land is simply put onto the battlefield; it never uses the stack.
  const from = getObject(state, id);
  const info = faceInfo(state, lib, from, face);
  const by = info === null ? null : landPermission(state, lib, seat, from, faceChars(state, lib, from, face, info).d);
  const land = putPlayedLand(state, lib, seat, id, face);
  // "Once during each of your turns, you may play a land from your graveyard. If you do, it gains ..." (castWays.ts).
  if (by) { usePermission(state, by); if (by.gains && land !== null) gainsFrom(state, getObject(state, land), by.gains); }
  // CR 117.3c: the player has priority after a special action; nobody has passed since.
  givePriority(state, seat);
  return { ok: true };
};

// ---------------------------------------------------------------------------------------------
// The sub-steps (CR 601.2b-i, 602.2b)
// ---------------------------------------------------------------------------------------------

/** The questions asked as a spell is cast that are custom tasks of this module, by the name they are queued with. */
const CAST_QUESTIONS: Readonly<Record<string, (state: GameState, lib: CardLibrary, t: Task) => void>> = {
  waterbend: runWaterbend,
  // "You may pay {0} rather than pay the equip cost ...", of a cost they might rather pay (CR 118.9, 601.2b).
  nothing: (state, lib, t) => {
    const ability = findObject(state, String(t.memo.obj))?.stack?.ability;
    const nothing = ability?.kind === 'activated' && state.casting ? costs.nothingInstead(state, lib, state.casting.seat, ability) : null;
    if (t.stage === 0) {
      if (ability?.kind !== 'activated' || !nothing || !state.casting) return;
      ask(state, makePrompt(state, {
        seat: state.casting.seat, for: String(t.memo.obj), title: 'choosing what to pay',
        body: { k: 'yesNo', text: 'Pay {0} rather than ' + costText({ ...ability.cost, parts: ability.cost.parts.filter((p) => p.k !== 'discard' || !p.cycling) }) + '?' }, default: { k: 'yesNo', yes: true },
      }), { ...t, stage: 1 });
      return;
    }
    if (takeAnswer(state, 'yesNo').yes && ability?.kind === 'activated' && nothing) ability.cost = nothing.cost;
  },
  way: runWay,         // castWays.ts: which way it is cast
  // A card that could have been cast face down: what it is on the stack is settled, so the rest is asked of that (faceDown.ts).
  turned: (state, lib, t) => {
    const id = String(t.memo.obj);
    const st = findObject(state, id)?.stack;
    if (!st || state.casting?.obj !== id) return;
    if (!getObject(state, id).status.faceDown) {
      st.text = String(t.memo.text);
      st.confidence = t.memo.confidence as Confidence;
      if (castInMain(state, lib, getObject(state, id))) st.castInMain = true;
    }
    queueCast(state, lib, id, []);
  },
  extra: runExtra,     // castWays.ts: whether an optional additional cost is paid
  kicker: runKicker,   // kicker.ts
  times: runTimes,
  gift: runGift,
  splice: runSplice,   // splice.ts
  either: runEither,
  lifeForLess: runLife,
  assist: runAssist,
  convoke: (state, lib, t) => {
    const spell = findObject(state, String(t.memo.obj));
    const cost = spell?.stack ? wholeCost(state, lib, spell, effectSteps(state, lib, spell)) : { parts: [] };
    runConvoke(state, lib, t, cost.mana ?? [], (mana, tapped) => {
      if (!spell?.stack) return false;
      const then = tapped.length > 0 ? clone(state) : state;
      for (const id of tapped) getObject(then, id).status.tapped = true;
      return costs.couldPayFor(then, lib, spell.controller, { ...cost, mana }, spell.id, spell.stack.x ?? 0);
    });
  },
};

export const continueCast: CastingModule['continueCast'] = (state, lib, t) => {
  // The custom task is the question whether the spell is kicked (kicker.ts).
  // Or which way it is cast, or whether an optional additional cost is paid (castWays.ts).
  const asked = t as Task;
  if (asked.k === 'custom') {
    const run = Object.hasOwn(CAST_QUESTIONS, asked.name) ? CAST_QUESTIONS[asked.name] : undefined;
    // A name no question has is a mistake in the code that queued it: said at once (apply refuses the
    // action and leaves the game as it was), not answered as if it were the kicker question.
    if (!run) throw new Error('casting: no question named ' + asked.name);
    return run(state, lib, asked);
  }
  const obj = findObject(state, t.obj);
  const st = obj?.stack;
  if (!obj || !st) {
    // The spell or ability is gone (a fix took it, its controller left): nothing to carry on.
    if (state.pending !== null && t.stage > 0) state.pending = null;
    if (state.casting?.obj === t.obj) endCast(state, 'abandoned');
    return;
  }
  const seat = obj.controller;
  const next = (sub: CastStage): void => { pushTask(state, task({ k: 'cast', obj: obj.id, sub })); };
  const steps = effectSteps(state, lib, obj);

  switch (t.sub) {
    case 'modes': {
      // CR 601.2b: modes first, then the value of X.
      // Each list of modes is asked about in turn (CR 700.2, modes.ts); the answer is for the one asked last.
      let stage = t.stage;
      if (stage === 1) {
        const list = nextList(steps, st);
        settleModes(steps, st, list, takeAnswer(state, 'modes').modes);
        // Another list is asked about next: a choice of this one that needs a target there is not is said at once (CR 601.2c, 601.2e).
        if (nextList(steps, st) >= 0) {
          const own = targetReqs(steps, modalsOf(steps).map((_m, k) => (k === list ? modesFor(st, k) : [])));
          if (!own.every((req) => targetsFor(state, lib, obj, req))) {
            endCast(state, 'cancelled');
            return;
          }
        }
        stage = 0;
      }
      if (stage === 0) {
        for (let list = nextList(steps, st); list >= 0; list = nextList(steps, st)) {
          const modal = modalsOf(steps)[list] as Modal;
          // "Choose one at random": nobody is asked (random.ts).
          if (modal.random) {
            settleModes(steps, st, list, randomModes(state, lib, obj, steps, modal));
            continue;
          }
          const min = modalMin(state, lib, obj, modal);
          const prompt = makePrompt(state, {
            seat, for: obj.id, title: 'choosing modes',
            body: { k: 'modes', min, max: modalMax(state, lib, obj, modal), ...(modal.worth ? { worth: [...modal.worth] } : {}), texts: markDeadModes(state, lib, obj, steps, modal, min, modeTexts(state, lib, obj, modal).map((text, i) => text + modeCostNote(state, lib, obj, modal, i) + (modal.max > 1 ? escalateNote(state, lib, obj) : '') + (modal.entwine ? ' (with every other mode, additional cost: ' + costText(modal.entwine) + ')' : ''))) },
            // A mode whose only targets would cost more than can be paid is not the one suggested (dearTargets).
            default: { k: 'modes', modes: suggestedModes(state, lib, obj, steps, modal, st.kind === 'spell' ? dearTargets(state, lib, seat, obj, steps) : []) },
          });
          ask(state, prompt, { ...t, stage: 1 });
          return;
        }
        stage = 2;
      }
      // "X is the mana value of that card": nothing to choose (CR 107.3i).
      if (stage === 2 && steps.some((s) => s.op === 'xOfExiled')) {
        const card = linkedIds(state, st.source, 'exiled')[0];
        st.x = card === undefined ? 0 : chars(state, lib, card).manaValue;
      } else if (stage === 2 && st.ability?.kind === 'activated' && st.source !== null && st.ability.cost.parts.some((p) => p.k === 'removeCounters' && p.all)) {
        // "Remove all charge counters from ~": X is how many there are (CR 118.3).
        const part = st.ability.cost.parts.find((p) => p.k === 'removeCounters' && p.all) as { kind: string };
        st.x = findObject(state, st.source)?.counters[part.kind] ?? 0;
      } else if (stage === 2) {
        // Cast without paying its mana cost X is 0 (CR 107.3b): one whose X can't be 0 can't be cast so.
        if (!hasX(state, lib, obj) && (leastSpellX(state, lib, obj) ?? 0) > 0) { endCast(state, 'cancelled'); return; }
        if (hasX(state, lib, obj)) {
          // CR 107.3a, 601.2h: X is bounded by what the player could pay as things stand, so that
          // any X that may be announced can be paid (mana made by hand first counts: it is in the pool).
          // CR 606.6: "-X" can take no more loyalty counters than the planeswalker has; "+X" is asked up to MAX_PLUS_X.
          const source = st.source === null ? undefined : findObject(state, st.source);
          const could = st.ability?.kind === 'activated' && st.ability.loyaltyX === '-' ? source?.counters.loyalty ?? 0
            : st.ability?.kind === 'activated' && st.ability.loyaltyX === '+' ? MAX_PLUS_X : maxX(state, lib, seat, obj, steps);
          // "Discard a card with mana value X": X is one of the mana values there are to give, and nothing in between.
          const asked = st.ability?.kind === 'activated' ? st.ability.cost : st.kind === 'spell' ? wholeCost(state, lib, obj, steps) : undefined;
          const valued = asked && costs.asksValueX(asked) ? valuedXs(state, lib, seat, obj, steps, asked) : undefined;
          // "Can't cast spells with even mana values": only the X that make it another one (CR 601.3a, 202.3e).
          const top = Math.min(valued ? Math.max(0, ...valued) : could, ...mostXs(state, lib, seat, obj));
          const left = st.kind === 'spell' ? xAllowed(state, lib, seat, chars(state, lib, obj.id), st.castFrom ?? 'hand', top) : null;
          // "X can't be 0", and nothing more can be paid: it can't be activated (CR 602.2b, 601.2b).
          const least = st.ability?.kind === 'activated' ? st.ability.xMin : leastSpellX(state, lib, obj) ?? leastKickedX(state, lib, obj);
          // Every bound holds of each value offered, also where only some values are.
          const only = (valued ?? left)?.filter((x) => x >= (least ?? 0) && x <= top && (left?.includes(x) ?? true));
          if (only?.length === 0) { endCast(state, 'cancelled'); return; }
          const max = only ? Math.max(...only) : top;
          if ((least ?? 0) > max) { endCast(state, 'cancelled'); return; }
          const prompt = makePrompt(state, { seat, for: obj.id, title: 'choosing a value for X', ...(valued ? { private: true as const } : {}), body: { k: 'x', max, ...(only ? { min: only[0] as number, only } : least !== undefined ? { min: least } : {}) }, default: { k: 'x', x: only ? only[0] as number : least ?? 0 } });
          ask(state, prompt, { ...t, stage: 3 });
          return;
        }
      } else {
        st.x = takeAnswer(state, 'x').x;
      }
      return next('targets');
    }
    case 'targets': {
      // CR 601.2c.
      let reqs = announcedReqs(state, lib, obj);
      const shared = opponentAims(reqs);
      if (t.stage > 0 && !shared) {
        st.targets = takeAnswer(state, 'targets').chosen;
        return next('divide');
      }
      if (t.stage > 0) takeAim(obj, reqs, takeAnswers(state).answers[0]);
      if (reqs.length === 0) return next('divide');
      if (loosenTargets(state, reqs, reqs.map((req) => (req.max === 0 ? [] : targetCandidates(state, lib, obj, req))))) reqs = announcedReqs(state, lib, obj);
      // CR 601.2f-h: what would make the spell cost more than its caster could pay is not offered (dearTargets).
      const dear = st.kind === 'spell' ? dearTargets(state, lib, seat, obj, steps) : [];
      const legal = reqs.map((req) => (req.max === 0 ? [] : castTargets(state, lib, obj, req)).filter((c) => !('obj' in c && dear.includes(c.obj))));
      const first = firstTargets(reqs, legal);
      if (first === null) {
        // CR 601.2c, 601.2e: a target it requires cannot be chosen, so it cannot be cast: back to before (CR 734.1).
        endCast(state, 'cancelled');
        return;
      }
      if (shared) {
        // "... of an opponent's choice": one question after the other (aims.ts).
        const asked = nextAim(state, lib, obj, namedReqs(state, lib, obj, reqs), legal, first);
        if (asked === null) return next('divide');
        if (asked === 'none') endCast(state, 'cancelled');
        else ask(state, asked, { ...t, stage: 1 });
        return;
      }
      const prompt = makePrompt(state, {
        seat, for: obj.id, title: 'choosing targets',
        body: { k: 'targets', reqs: namedReqs(state, lib, obj, reqs), legal },
        default: { k: 'targets', chosen: first },
      });
      ask(state, prompt, { ...t, stage: 1 });
      return;
    }
    case 'divide': {
      // CR 601.2d: how a divided amount is split among the targets (division.ts).
      if (t.stage > 0) {
        applyDivision(state, lib, obj, takeAnswer(state, 'divide').amounts);
        return next('legality');
      }
      const dividing = divisionPrompt(state, lib, obj);
      if (dividing) {
        ask(state, dividing, { ...t, stage: 1 });
        return;
      }
      return next('legality');
    }
    case 'legality':
      // CR 601.2e: nothing chosen so far can make a Stage 1 spell illegal.
      return next('totalCost');
    case 'totalCost': {
      // CR 601.2f: the total cost is locked in; 601.2g-h: costs.ts takes the payment.
      // CR 702.51a: the creatures that convoke it are asked for first, then this stage runs again.
      const convoke = convokeTask(state, lib, obj.id);
      if (convoke) {
        pushTasks(state, [convoke, task({ k: 'cast', obj: obj.id, sub: 'totalCost' })]);
        return;
      }
      const cost = wholeCost(state, lib, obj, steps);
      // CR 702.132a: another player may be asked to pay some of it, then this stage runs again.
      const assist = assistTask(state, lib, obj.id, cost.mana ?? [], (n) => {
        const then: GameObject = { ...obj, stack: { ...st, genericHelp: (st.genericHelp ?? 0) + n } };
        const game = { ...state, objects: { ...state.objects, [obj.id]: then } };
        return costs.couldPayFor(game, lib, obj.controller, wholeCost(game, lib, then, steps), obj.id, st.x ?? 0);
      });
      if (assist) {
        pushTasks(state, [assist, task({ k: 'cast', obj: obj.id, sub: 'totalCost' })]);
        return;
      }
      // CR 701.67a: what is tapped to waterbend is asked for first, then this stage runs again.
      const bend = waterbendTask(state, lib, obj.id, cost);
      if (bend) {
        pushTasks(state, [bend, task({ k: 'cast', obj: obj.id, sub: 'totalCost' })]);
        return;
      }
      if (cost.waterbend || obj.stack?.waterbent !== undefined) noteBend(state, seat, 'water');
      pushTasks(state, [task({ k: 'pay', obj: obj.id, seat, cost }), task({ k: 'cast', obj: obj.id, sub: 'finish' })]);
      return;
    }
    case 'pay':
      // The payment itself is the 'pay' task queued by totalCost.
      return next('finish');
    case 'finish': {
      // CR 116.2f: a special action (suspend) happens now, and nothing was cast or activated (suspend.ts).
      if (finishSpecial(state, lib, obj)) return;
      // CR 601.2i: the spell becomes cast, the ability activated.
      st.complete = true;
      // CR 611.2a: what lasted until this card was cast from exile is over (zones.ts).
      if (state.effects.some((e) => e.untilCast === obj.id)) state.effects = state.effects.filter((e) => e.untilCast !== obj.id);
      announceTargets(state, obj);
      if (st.kind === 'spell') {
        noteAsCast(state, lib, obj);
        const card = cardOf(state, obj);
        // CR 903.8: each cast from the command zone raises the tax of that commander.
        if (card && card.commander && st.castFrom === 'command') card.castsFromCommand += 1;
        if ((state.playerRules ?? []).some((e) => e.rule.k === 'nextSpell')) {
          syncTurnLog(state, lib);
          if (nextSpellGets(state, seat, chars(state, lib, obj.id), 'uncounterable')) st.uncounterable = true;
        }
        const cast = emit(state, 'public', { k: 'cast', obj: obj.id, controller: seat, ...(typeof st.x === 'number' ? { x: st.x } : {}) });
        // "When that mana is spent to cast ...": what the mana that paid for it carries (spentRiders.ts).
        manaSpentTriggers(state, lib, obj, seat, cast.seq);
        // "Once during each of your turns, you may cast ...": that permission is used up (castWays.ts).
        usePermission(state, st.way);
      } else {
        const sort = st.ability?.kind === 'activated' ? costs.countedSort(st.ability) : null;
        if (sort !== null) costs.noteSort(state, seat, sort);
        costs.noteSource(state, seat, st.sourceLki);
        const source = st.source === null ? undefined : findObject(state, st.source);
        const limited = st.ability?.kind === 'activated' && (st.ability.limit === 'oncePerTurn' || st.ability.loyalty !== undefined);
        // CR 606.4: the cost of a loyalty ability with a plus is to put that many loyalty counters on its source.
        const plus = st.ability?.kind === 'activated' && st.ability.loyalty !== undefined ? (st.ability.loyaltyX === '+' ? st.x ?? 0 : st.ability.loyaltyX === '-' ? 0 : st.ability.loyalty) : 0;
        if (source && source.zone === 'battlefield' && plus > 0) {
          // "If you would put counters", "if counters would be put": a cost puts them too, but it is no effect (CR 606.4, 614.1a).
          putCounters(state, lib, source.id, 'loyalty', plus, seat, 0, undefined, true);
        }
        // CR 602.5b, 606.3: remember once-per-turn abilities on the source.
        // An ability with a number of times a turn is noted every time (restrictions.ts counts them).
        if (st.ability) noteActivated(state, st);
        const counted = st.ability?.kind === 'activated' && (st.ability.perTurn !== undefined || st.ability.loyalty !== undefined || asksHowOften(st.ability));
        if (source && st.abilityIndex !== null && (counted || (limited && !source.usedAbilities.includes(st.abilityIndex)))) source.usedAbilities.push(st.abilityIndex);
        // "If you didn't activate a loyalty ability of a planeswalker this turn."
        if (source && st.ability?.kind === 'activated' && st.ability.loyalty !== undefined && chars(state, lib, source.id).types.includes('planeswalker')) {
          const by = (turnLog(state).loyaltyActivated ??= state.players.map(() => 0));
          by[seat] = (by[seat] ?? 0) + 1;
        }
        if (source && st.abilityIndex !== null && st.ability?.kind === 'activated' && (st.ability.exhaust || st.ability.powerUp || st.ability.onlyOnce)) source.exhausted = [...(source.exhausted ?? []), st.abilityIndex];
        noteModes(state, st);
        // CR 702.49a: the card is revealed from the hand to activate its ability, so everyone learns which it is.
        if (source && source.zone === 'hand' && st.ability?.kind === 'activated' && st.ability.shown) {
          emit(state, 'public', { k: 'reveal', to: 'all', objs: [source.id] });
          // CR 702.57b: a forecast card lies open until a step that is no upkeep begins.
          if (st.ability.during?.join() === 'upkeep') showInHand(state, source.id, 'all', 'upkeep');
        }
        const activated = emit(state, 'public', { k: 'activate', obj: obj.id, controller: seat });
        manaSpentTriggers(state, lib, obj, seat, activated.seq);
      }
      const nested = state.casting?.obj === obj.id && state.casting.nested === true;
      if (state.casting?.obj === obj.id) endCast(state, 'finished');
      // CR 117.3c: the player who cast it receives priority. CR 608.2g: not one cast while
      // something resolves; that effect goes on (castDuringResolution).
      if (!nested) givePriority(state, seat);
      if (st.ability?.kind === 'activated' && st.ability.mana) {
        // CR 605.3b: a mana ability resolves as soon as it is activated; nobody can answer it.
        st.atOnce = true;
        pushTask(state, { k: 'resolveTop', phase: 'effects', step: 0, stage: 0, memo: { obj: obj.id } });
      }
      return;
    }
  }
};

/**
 * Each mode of a modal effect in words, for the prompt that asks which (CR 700.2): the words of
 * the card where the compiler kept them, else the instructions of the mode explained. "~" is
 * written out as the name of the spell or of the ability's source.
 */
export function modeTexts(state: GameState, lib: CardLibrary, obj: GameObject, modal: Extract<StepIR, { op: 'modal' }>): string[] {
  const name = sourceDerivedOf(state, lib, obj)?.name ?? '';
  const spent = modal.unchosenThisTurn ? chosenModes(state, obj.stack?.source ?? null, obj.stack?.abilityIndex ?? null, obj.stack?.ability) : [];
  return modal.modes.map((mode, i) => {
    let text = modal.texts?.[i]?.trim() ?? '';
    if (text === '') {
      try {
        text = effectText(mode);
      } catch {
        text = '';
      }
    }
    if (text === '') text = 'Mode ' + (i + 1);
    else if (name !== '') text = text.replaceAll('~', name);
    return spent.includes(i) ? text + (modal.unchosenEver ? ' (already chosen)' : ' (already chosen this turn)') : text;
  });
}

/** The targets of a question in the words of the card, with the name of the spell or of the ability's source for "~" ("target card exiled with ~"). */
export function namedReqs(state: GameState, lib: CardLibrary, obj: GameObject, reqs: TargetReq[]): TargetReq[] {
  const name = sourceDerivedOf(state, lib, obj)?.name ?? '';
  return name === '' ? reqs : reqs.map((req) => (req.text.includes('~') ? { ...req, text: req.text.replace(/~( (?='s))?/g, () => name) } : req));
}


/** Whether enough of these modes could be chosen now: not one that needs a target there is not, nor one already used up (CR 700.2b, 603.3c). */
export function enoughModes(state: GameState, lib: CardLibrary, obj: GameObject, steps: readonly StepIR[], modal: Extract<StepIR, { op: 'modal' }>): boolean {
  const spent = modal.unchosenThisTurn ? chosenModes(state, obj.stack?.source ?? null, obj.stack?.abilityIndex ?? null, obj.stack?.ability) : [];
  const live = modal.modes.filter((_m, i) => !spent.includes(i) && targetReqs(steps, onlyModes(steps, modal, [i])).every((req) => targetsFor(state, lib, obj, req)));
  return live.length >= Math.max(1, Math.min(modal.min, modal.modes.length));
}

/** The words of the modes for the question which, those that need a target there is not marked as such, as long as enough others are left to choose. */
export function markDeadModes(state: GameState, lib: CardLibrary, obj: GameObject, steps: readonly StepIR[], modal: Extract<StepIR, { op: 'modal' }>, min: number, texts: string[]): string[] {
  const dead = modal.modes.map((_m, i) => !targetReqs(steps, onlyModes(steps, modal, [i])).every((req) => targetsFor(state, lib, obj, req)));
  return dead.filter((d) => !d).length < Math.max(1, min) ? texts : texts.map((text, i) => (dead[i] ? text + NO_TARGET_NOTE : text));
}

/** " (additional cost: {1})" for a mode with an additional cost that has to be paid now (CR 601.2b, 700.2h). */
function modeCostNote(state: GameState, lib: CardLibrary, obj: GameObject, modal: Extract<StepIR, { op: 'modal' }>, i: number): string {
  const cost = modal.costs?.[i];
  if (!cost || ((cost.mana ?? []).length === 0 && cost.parts.length === 0)) return '';
  return modeCostsWaived(state, lib, obj, modal) ? '' : ' (additional cost: ' + costText(cost) + ')';
}

/** " (each mode beyond the first: {G})" on a spell with escalate (CR 702.120a). */
function escalateNote(state: GameState, lib: CardLibrary, obj: GameObject): string {
  const extra = obj.stack?.kind === 'spell' ? escalations(state, lib, obj) : [];
  return extra.length === 0 ? '' : ' (each mode beyond the first: ' + extra.map((c) => costText(c)).join(' and ') + ')';
}

function modeCostsWaived(state: GameState, lib: CardLibrary, obj: GameObject, modal: Extract<StepIR, { op: 'modal' }>): boolean {
  // A fused card's halves are not additional costs: a free cast waives them (CR 709.4d).
  if (modal.halves && obj.stack?.way?.cost === 'free') return true;
  return modal.freeIf !== undefined && condition(state, lib, modal.freeIf, { controller: obj.controller, source: obj.id }) === true;
}

/** The total cost with what the modes and the kickers chosen add (CR 601.2f), as mana of any type pays it when that is allowed (CR 609.4b). */
function wholeCost(state: GameState, lib: CardLibrary, obj: GameObject, steps: readonly StepIR[]): ReturnType<typeof costs.totalCost> {
  const cost = summedCost(state, lib, obj, steps);
  // A special action is no ability being activated (CR 116.2).
  return obj.stack?.ability?.kind === 'activated' && obj.stack.ability.special ? costs.freed(cost) : cost;
}

function summedCost(state: GameState, lib: CardLibrary, obj: GameObject, steps: readonly StepIR[]): ReturnType<typeof costs.totalCost> {
  const total = costs.totalCost(state, lib, obj.id, (base) => withKicker(state, lib, obj, withModeCosts(state, lib, obj, steps, base)));
  // CR 701.67a: what was tapped to waterbend is no longer paid with mana.
  const cost = obj.stack?.waterbent ? waterbendReduce(total, obj.stack.waterbent.length, obj.stack.x ?? 0).cost : total;
  // CR 702.51a: what the creatures tapped for convoke pay for is no longer paid with mana.
  const creatures = helped(state, lib, obj);
  if (creatures.length > 0 && cost.mana) {
    // Every creature tapped (and artifact, or card exiled, CR 702.126a, 702.66a) pays for something; of the ways to share it out, the first whose rest can be paid.
    const ways = convokeWays(obj.stack?.way?.anyMana ? paidThisWay(state, lib, obj.controller, obj.stack.way, cost.mana) : cost.mana, creatures, lifeColors(state, lib, obj.controller)).filter((w) => w.paid.length === creatures.length);
    const rest = ways.map((w) => ({ ...cost, mana: w.mana }));
    return rest.find((left) => costs.couldPayFor(state, lib, obj.controller, left, obj.id, obj.stack?.x ?? 0)) ?? rest[0] ?? cost;
  }
  return obj.stack?.way?.anyMana && cost.mana ? { ...cost, mana: paidThisWay(state, lib, obj.controller, obj.stack.way, cost.mana) } : cost;
}

/** CR 601.2b, 601.2f: the additional costs of the modes chosen join the total cost. */
function withModeCosts(state: GameState, lib: CardLibrary, obj: GameObject, steps: readonly StepIR[], cost: ReturnType<typeof costs.totalCost>): ReturnType<typeof costs.totalCost> {
  if (!obj.stack) return cost;
  const extras = extraModeCosts(state, lib, obj, obj.stack, steps);
  const mana: CostSymbol[] = clone(cost.mana ?? []);
  const parts = [...cost.parts];
  for (const extra of extras) {
    for (const s of extra.mana ?? []) {
      const generic = s.kind === 'generic' ? mana.find((m) => m.kind === 'generic') : undefined;
      if (s.kind === 'generic' && generic && generic.kind === 'generic') generic.n += s.n;
      else if (s.kind === 'generic') mana.unshift(clone(s));
      else mana.push(clone(s));
    }
    parts.push(...clone(extra.parts));
  }
  return extras.length > 0 ? { ...cost, mana, parts } : cost;
}

/** The additional costs of the modes chosen, of every list of modes, that have to be paid now. */
function extraModeCosts(state: GameState, lib: CardLibrary, obj: GameObject, st: StackData, steps: readonly StepIR[]): CostIR[] {
  const lists = modeLists(steps, st);
  return modalsOf(steps).flatMap((modal, k) => {
    const chosen = lists[k] ?? [];
    const own = modal.costs === undefined || modeCostsWaived(state, lib, obj, modal) ? [] : chosen.flatMap((i) => modal.costs?.[i] ?? []);
    const again = chosen.length > 1 && st.kind === 'spell' ? escalations(state, lib, obj).map((c) => timesCost(c, chosen.length - 1)) : [];
    return [...own, ...again, ...(modal.entwine && chosen.length === modal.modes.length ? [modal.entwine] : [])];
  });
}

/** CR 702.120a: what each mode chosen beyond the first costs, for each escalate the spell has. */
function escalations(state: GameState, lib: CardLibrary, obj: GameObject): CostIR[] {
  return chars(state, lib, obj.id).abilities.flatMap((a) => (a.ir.kind === 'keyword' && a.ir.kw === 'escalate' && a.ir.cost ? [a.ir.cost] : []));
}

/** A cost to be paid n times, as one cost: two creatures to tap are two different ones. */
function timesCost(cost: CostIR, n: number): CostIR {
  const mana = Array.from({ length: n }, () => clone(cost.mana ?? [])).flat();
  return { ...clone(cost), ...(cost.mana ? { mana } : {}), parts: cost.parts.flatMap((p) => ('n' in p && typeof p.n === 'number' ? [{ ...clone(p), n: p.n * n }] : Array.from({ length: n }, () => clone(p)))) };
}

/** The permanents a rule in force makes a spell cost more for targeting ("Spells your opponents cast that target ~ cost an additional 3 life to cast", CR 601.2f). */
function costlySources(state: GameState, lib: CardLibrary): ObjId[] {
  const out: ObjId[] = [];
  for (const f of rulesInForce(state, lib)) {
    if (f.rule.k === 'costChange' && f.rule.targetsSelf && !f.rule.reduce && f.source !== null && !out.includes(f.source)) out.push(f.source);
  }
  return out;
}

/**
 * The sets of targets a permanent is judged with, for what targeting it would make the spell cost
 * (dearTargets, dearBefore): by itself; or, when a reduction in force asks the spell to target a
 * chosen player (reductionAims), with each such player the spell could target along with it, once
 * for each requirement the permanent could answer. The permanent is costly only if every set is:
 * a set the player could not really choose errs towards offering it, and the payment then says no.
 */
function aimedWith(state: GameState, lib: CardLibrary, as: GameObject, reqs: readonly TargetReq[], id: ObjId): Target[][][] {
  const alone: Target[][][] = [[[{ obj: id }]]];
  const players = reductionAims(state, lib);
  if (players.length === 0) return alone;
  const legal = reqs.map((req) => targetCandidates(state, lib, as, req));
  const out: Target[][][] = [];
  reqs.forEach((req, i) => {
    if (req.max < 1 || !(legal[i] ?? []).some((c) => 'obj' in c && c.obj === id)) return;
    const targets: Target[][] = reqs.map((_r, j) => (j === i ? [{ obj: id }] : []));
    for (const player of players) {
      const j = reqs.findIndex((r, k) => r.max > (targets[k]?.length ?? 0) && (legal[k] ?? []).some((c) => 'player' in c && c.player === player));
      if (j >= 0) targets[j]?.push({ player });
    }
    out.push(targets);
  });
  return out.length > 0 ? out : alone;
}

/**
 * Of those, the ones the caster of this spell could not pay for targeting, though they could pay
 * for the spell aimed elsewhere (CR 601.2f-h, 119.4): asked as its targets are chosen, so that a
 * choice which could only be taken back is not offered. Each is judged as the spell's only target,
 * or with the other targets that would bring the cost back down (aimedWith); a spell the caster
 * could not pay for anyway is left alone (that is the payment's to say).
 */
function dearTargets(state: GameState, lib: CardLibrary, seat: Seat, obj: GameObject, steps: readonly StepIR[]): ObjId[] {
  const st = obj.stack;
  const sources = st ? costlySources(state, lib) : [];
  if (!st || sources.length === 0) return [];
  const aimed = st.targets;
  const payable = (targets: Target[][]): boolean => {
    st.targets = targets;
    const cost = wholeCost(state, lib, obj, steps);
    return costs.couldPayFor(state, lib, seat, cost, obj.id, st.x ?? 0);
  };
  const reqs = announcedReqs(state, lib, obj);
  const sets = sources.map((id) => aimedWith(state, lib, obj, reqs, id));
  const out = payable([]) ? sources.filter((_id, i) => !(sets[i] ?? []).some(payable)) : [];
  st.targets = aimed;
  return out;
}

/** The most a loyalty ability with "+X" is asked for (its cost puts counters on, so nothing in the game bounds it), and the most any X is. */
const MAX_PLUS_X = 99;

/** What the spell itself says its X can't be greater than (CR 107.3a, 601.2b); an amount the engine cannot work out bounds nothing. */
function mostXs(state: GameState, lib: CardLibrary, seat: Seat, obj: GameObject): number[] {
  if (obj.stack?.kind !== 'spell') return [];
  const d = chars(state, lib, obj.id);
  return d.abilities.flatMap(({ ir }) => (ir.kind !== 'static' ? [] : ir.mods.flatMap((m) => {
    // "As though it had flash if X is 3 or less": cast at a time when only that allows it (CR 601.3b).
    if ('rule' in m && m.rule.k === 'flashIf' && m.rule.xMost !== undefined) return timelyAnyway(state, lib, seat, { ...d, abilities: d.abilities.filter((a) => a.ir !== ir) }) ? [] : [m.rule.xMost];
    const n = 'rule' in m && m.rule.k === 'mostX' ? amountOf(state, lib, m.rule.n, { controller: seat, source: obj.id, lki: null, lib }) : null;
    return n === null ? [] : [Math.max(0, n)];
  })));
}

/**
 * The most X can be for the spell or ability being cast (CR 107.3a): the largest X whose total
 * cost (CR 601.2f, as far as it is known before targets are chosen) the player could pay as
 * things stand; 0 when not even that can be paid (the payment then has no proposal, and the way
 * on is to cancel). The cost only grows with X, so the largest is found by halving.
 *
 * A reduction for spells that target a chosen player is counted when this one could be aimed at
 * that player: the targets come after X (CR 601.2b-c), and the payment is checked again once
 * they are chosen, so an X that needs the reduction is not refused before it could be had.
 */
function maxX(state: GameState, lib: CardLibrary, seat: Seat, obj: GameObject, steps: readonly StepIR[]): number {
  const st = obj.stack;
  if (!st) return 0;
  const was = st.x;
  const aimed = st.targets;
  const reqs = announcedReqs(state, lib, obj);
  const aims: Target[][][] = [];
  for (const player of reductionAims(state, lib)) {
    const i = reqs.findIndex((req) => req.max > 0 && targetCandidates(state, lib, obj, req).some((c) => 'player' in c && c.player === player));
    if (i >= 0) aims.push(reqs.map((_r, j) => (j === i ? [{ player }] : [])));
  }
  for (const fits of reductionTargets(state, lib, chars(state, lib, obj.id), seat)) {
    reqs.forEach((req, i) => {
      const aim = req.max > 0 ? targetCandidates(state, lib, obj, req).find((c) => 'obj' in c && findObject(state, c.obj) !== undefined && fits(chars(state, lib, c.obj))) : undefined;
      if (aim) aims.push(reqs.map((_r, j) => (j === i ? [aim] : [])));
    });
  }
  const payable = (x: number): boolean => {
    st.x = x;
    const cost = wholeCost(state, lib, obj, steps);
    // CR 702.51a: untapped creatures may pay part of it, X included.
    const spell = chars(state, lib, obj.id);
    const help = [...helpers(state, lib, seat, helpWords(state, lib, seat, spell), obj.id, st.way?.tag), ...assistPayers(state, lib, seat, spell, x)];
    const manas = cost.mana && help.length > 0 ? convokeWays(cost.mana, help, lifeColors(state, lib, seat)).map((w) => w.mana) : [cost.mana];
    return manas.some((mana) => costs.couldPayFor(state, lib, seat, mana ? { ...cost, mana } : cost, obj.id, x));
  };
  // Seldom is X above the mana there could be and a little that cost reductions take off: looked for there first.
  const made = manaSources(state, lib, seat).reduce((n, s) => n + Math.max(0, ...s.produces.map((p) => p.length)), 0);
  const near = Math.min(MAX_PLUS_X, playerOf(state, seat).pool.length + made + 20);
  const most = (): number => {
    if (!payable(0)) return 0;
    let lo = 0;
    let hi = near;
    if (payable(hi)) {
      // Reductions took off more than that: up to the most any X is asked for.
      if (hi === MAX_PLUS_X || payable(MAX_PLUS_X)) return MAX_PLUS_X;
      lo = hi;
      hi = MAX_PLUS_X;
    }
    while (hi - lo > 1) {
      const mid = Math.floor((lo + hi) / 2);
      if (payable(mid)) lo = mid; else hi = mid;
    }
    return lo;
  };
  try {
    let best = most();
    for (const aim of aims) {
      st.targets = aim;
      best = Math.max(best, most());
    }
    return best;
  } finally {
    st.x = was;
    st.targets = aimed;
  }
}

/** The mana cost being paid has {X} in it (CR 107.3). */
/** The values X may have where it is the mana value of what is given ("sacrifice an artifact with mana value X"), those that can be paid (CR 107.3a). */
function valuedXs(state: GameState, lib: CardLibrary, seat: Seat, obj: GameObject, steps: readonly StepIR[], cost: CostIR): number[] {
  const st = obj.stack;
  if (!st) return [];
  const was = st.x;
  try {
    return costs.valuesForX(state, lib, seat, cost, st.source).filter((x) => { st.x = x; return costs.couldPayFor(state, lib, seat, wholeCost(state, lib, obj, steps), obj.id, x); });
  } finally {
    st.x = was;
  }
}

function hasX(state: GameState, lib: CardLibrary, obj: GameObject): boolean {
  const st = obj.stack;
  if (!st) return false;
  // CR 107.3b: a spell cast without paying its mana cost, or for another cost without X, has an X of 0 and nobody is asked.
  const d = st.kind === 'spell' ? chars(state, lib, obj.id) : null;
  const ofModes = extraModeCosts(state, lib, obj, st, effectSteps(state, lib, obj)).flatMap((extra) => extra.mana ?? []);
  // "Kicker {X}": asked for when it was kicked, for whatever the spell itself is cast (CR 107.3a, 601.2b).
  const kicked = d ? withKicker<CostIR>(state, lib, obj, { mana: [], parts: [] }).mana ?? [] : [];
  // "As an additional cost to cast this spell, waterbend {X}": paid whatever the spell itself is cast for (CR 118.8, 601.2b).
  const mana = d ? [...kicked, ...ownAdditional(d).mana, ...(wayCost(st.way, halfCosts(d.abilities.map((a) => a.ir)) ? [] : d.manaCost).mana ?? []), ...ofModes] : st.ability?.kind === 'activated' ? st.ability.cost.mana ?? [] : [];
  // CR 107.3: X in a mana cost, a loyalty cost of X counters, or X of anything else in a cost ("sacrifice X creatures").
  return mana.some((sym) => sym.kind === 'x') || (st.ability?.kind === 'activated' && (st.ability.loyaltyX !== undefined || costs.asksValueX(st.ability.cost)))
    || (st.kind === 'spell' && costs.asksValueX(wholeCost(state, lib, obj, [])))
    || wholeCost(state, lib, obj, []).parts.some((p) => ('n' in p && typeof p.n === 'object' && p.n !== null && 'x' in p.n) || (p.k === 'counterOn' && typeof p.counter?.n === 'object'));
}

// ---------------------------------------------------------------------------------------------
// Cancelling (CR 734.1)
// ---------------------------------------------------------------------------------------------

export const canCancel: CastingModule['canCancel'] = (state, seat) =>
  state.casting !== null && state.casting.seat === seat;

/** The ways a cast in progress ends (endCast). */
export type CastEnd = 'finished' | 'cancelled' | 'abandoned';

/**
 * Ends the cast in progress: THE ONLY WAY OUT of state.casting, whoever ends it. While it is set
 * the sub-steps of the cast are queued on the agenda and the spell or ability waits on the stack,
 * not yet cast (state.invariants checks both, and the other way round); every way out leaves
 * neither behind. Nothing happens when nothing is being cast, except for 'cancelled', which throws.
 *
 *  - 'finished': it has become cast or activated (CR 601.2i, 602.2b), or the special action it
 *    stood for is done (CR 116.2f). Its sub-steps have all run; the caller says what follows.
 *  - 'cancelled': the state is put back to the checkpoint taken when the cast began (CR 734.1):
 *    the card is where it was, mana abilities activated for it are undone, prompts and tasks are
 *    as they were. Done in place, so it works on the draft from anywhere. Emits 'cancelled'.
 *  - 'abandoned': forgotten WITHOUT putting anything back, for when its object was taken away (a
 *    fix, its controller leaving). Drops its queued sub-steps, its payment and its prompt.
 */
export function endCast(state: GameState, how: CastEnd): void {
  const casting = state.casting;
  if (!casting) {
    if (how === 'cancelled') throw new Error('endCast: nothing is being cast');
    return;
  }
  if (how === 'cancelled') {
    // What is NOT put back: v, and the event history. A seq already handed to clients is never
    // reused, so the events of the undone cast stay in the ring and a 'cancelled' event follows
    // them. Triggers must not see undone events (CR 734.1), so the cursor skips past them.
    const { v, events, eventSeq } = state;
    const target = state as unknown as Record<string, unknown>;
    for (const key of Object.keys(target)) delete target[key];
    // The checkpoint was taken before the cast began: its own casting is null.
    Object.assign(target, casting.checkpoint);
    state.v = v;
    state.events = events;
    state.eventSeq = eventSeq;
    emit(state, 'public', { k: 'cancelled', seat: casting.seat, obj: casting.obj });
    state.triggerCursor = state.eventSeq;
    return;
  }
  if (how === 'abandoned') {
    const mine = (t: Task | undefined): boolean => t !== undefined && castTaskOf(t) === casting.obj;
    if (state.pending !== null && mine(state.agenda[state.agenda.length - 1])) dropPending(state);
    state.agenda = state.agenda.filter((t) => !mine(t));
  }
  state.casting = null;
}

// ---------------------------------------------------------------------------------------------
// Effects and targets (CR 115, 601.2c, 608.2b)
// ---------------------------------------------------------------------------------------------

/**
 * The instructions a stack object carries out when it resolves: a spell's come from its
 * 'spell' abilities (none for a permanent spell), an ability's from the copy it carries.
 */
export function effectSteps(state: GameState, lib: CardLibrary, obj: GameObject): StepIR[] {
  const st = obj.stack;
  if (!st) return [];
  if (st.kind === 'spell') {
    const d = chars(state, lib, obj.id);
    if (isPermanentSpell(d)) {
      // CR 303.4a, 702.5a: an Aura spell targets what its enchant ability names; it enters
      // attached to that (stack.ts, CR 608.3b).
      if (isMutating(obj)) return [{ op: 'attach', what: { t: 'self' }, to: { t: 'target', i: 0, req: MUTATE_TARGET } }];   // CR 702.140a
      if (!d.subtypes.includes('Aura')) return [];
      return [{ op: 'attach', what: { t: 'self' }, to: { t: 'target', i: 0, req: auraTarget(d) } }];
    }
    // CR 702.33g: "if it was kicked" is answered as the spell is cast.
    // Cleave: the spell's text is another when cast for that cost (CR 702.148a).
    // CR 702.96a: with its overload cost paid the text says "each" for "target", so it has no targets (CR 702.96b).
    const overloaded = st.way?.tag === OVERLOAD_TAG;
    return withSpliced(st, settleCastInMain(obj, settleKicked(obj, d.abilities.flatMap((a) => (a.ir.kind === 'spell' && a.ir.way === (st.way?.tag === 'cleave' || st.way?.tag === 'awaken' ? st.way.tag : undefined) ? ((overloaded && a.ir.overload) || a.ir.effect).steps : [])), giftOf(d.abilities.map((a) => a.ir)).steps)));
  }
  const ability = st.ability;
  return ability && (ability.kind === 'activated' || ability.kind === 'triggered') ? ability.effect.steps : [];
}

/** The targets of instructions with nothing chosen from any list of modes yet. */
export const spellTargetSlots = (steps: readonly StepIR[]): TargetReq[] => targetReqs(steps, []);

/**
 * The target requirements of an effect, in order of their index (CR 601.2c); of a modal
 * effect, only those of the chosen modes (CR 700.2).
 *
 * Only the instructions of the object itself count. An ability an instruction hands out (the
 * quoted ability of a token or of "gains ...", CR 113.3) and one it sets up for later (a
 * reflexive or delayed trigger, CR 603.12, 603.7) are objects of their own: their targets are
 * chosen when THEY are activated or put on the stack (CR 602.2b, 603.3d), so they are not walked.
 */
export function targetReqs(steps: readonly StepIR[], lists: ModeLists): TargetReq[] {
  return targetSlots(steps, lists).map((slot) => slot.req);
}

/**
 * The same requirements with the number each has in the instructions (a target reference's i).
 * The targets chosen are kept in this order (StackData.targets), so of a modal effect the list
 * holds only those of the chosen modes: a reference finds its own by its number, not by position.
 */
export function targetSlots(steps: readonly StepIR[], lists: ModeLists): { i: number; req: TargetReq }[] {
  const found = new Map<number, TargetReq>();
  const walk = (value: unknown): void => {
    if (typeof value !== 'object' || value === null) return;
    if (Array.isArray(value)) {
      value.forEach(walk);
      return;
    }
    const rec = value as Record<string, unknown>;
    if (typeof rec.op === 'string') {
      for (const [key, part] of Object.entries(rec)) if (!LATER_ABILITIES[rec.op]?.includes(key)) walk(part);
      return;
    }
    // What a permanent, a player's emblem or a token is given is an ability of its own, which is aimed when it is used (CR 115.1, 603.3d).
    if (typeof rec.kind === 'string' && ABILITY_KINDS.has(rec.kind)) return;
    // A token's own abilities (TokenSpec.abilities).
    if (Array.isArray(rec.abilities) && Array.isArray(rec.types) && Array.isArray(rec.subtypes)) {
      for (const [key, part] of Object.entries(rec)) if (key !== 'abilities') walk(part);
      return;
    }
    if (rec.t === 'target' && typeof rec.i === 'number' && typeof rec.req === 'object' && rec.req !== null) {
      if (!found.has(rec.i)) found.set(rec.i, rec.req as TargetReq);
      return;
    }
    Object.values(rec).forEach(walk);
  };
  walk(chosenSteps(steps, lists));
  return [...found.keys()].sort((a, b) => a - b).map((i) => ({ i, req: found.get(i) as TargetReq }));
}

/**
 * The most modes that may be chosen now (CR 700.2): more when the card says so and its condition
 * holds as the modes are chosen ("If you control a Plains, you may choose both", CR 601.2b). A
 * condition the engine cannot tell leaves the printed number.
 */
export function modalMax(state: GameState, lib: CardLibrary, obj: GameObject, modal: Extract<StepIR, { op: 'modal' }>): number {
  // CR 702.42a: for the entwine cost, all of them.
  if (modal.entwine) return modal.modes.length;
  const more = modal.maxIf !== undefined && condition(state, lib, modal.maxIf.cond, { controller: obj.controller, source: obj.id }) === true;
  // CR 702.102a: both halves only from the hand.
  if (modal.halves && obj.stack?.castFrom !== 'hand') return 1;
  // Of modes worth so much each it is what they may be worth together, not how many (CR 700.2i).
  if (modal.worth) return modal.max;
  return Math.min(more && modal.maxIf ? Math.max(modal.max, modal.maxIf.max) : modal.max, modal.modes.length, modal.upToX ? obj.stack?.x ?? 0 : modal.modes.length);
}

/** The fewest: as printed, or all of "choose both instead" while its condition holds. */
export function modalMin(state: GameState, lib: CardLibrary, obj: GameObject, modal: Extract<StepIR, { op: 'modal' }>): number {
  const all = modal.maxIf?.min;
  const min = all !== undefined && modalMax(state, lib, obj, modal) >= all && condition(state, lib, (modal.maxIf as NonNullable<typeof modal.maxIf>).cond, { controller: obj.controller, source: obj.id }) === true ? all : modal.min;
  return Math.min(min, modal.modes.length);
}

/**
 * Whether what a requirement needs is there to be targeted (CR 601.2c). without: what its caster
 * could not pay for targeting (dearTargets, dearBefore) is no target to count on. "For each
 * opponent, ... target ..." needs one for each such player who has a legal one, so nothing when
 * nobody has (division.ts announcedReqs asks for that many).
 */
export function targetsFor(state: GameState, lib: CardLibrary, as: GameObject, req: TargetReq, without: readonly ObjId[] = []): boolean {
  if (req.min === 0) return true;
  const legal = castTargets(state, lib, as, req);
  const open = legal.filter((c) => !('obj' in c && without.includes(c.obj)));
  // Each token of a stack is one to choose: they are taken out of it once the question is asked (swarm.ts loosenTargets).
  if (!req.onePer) return tally(open.map((c) => ('obj' in c ? findObject(state, c.obj) ?? {} : {}))) >= req.min;
  const players = (list: readonly Target[]): number => new Set(list.flatMap((c) => ('obj' in c ? [chars(state, lib, c.obj).controller] : []))).size;
  return players(open) === players(legal);
}

/**
 * The modes the suggestion takes (CR 700.2): the first ones whose own targets are there, so that
 * the default answer can be carried through whenever any choice can; else simply the first.
 */
export function suggestedModes(state: GameState, lib: CardLibrary, as: GameObject, steps: readonly StepIR[], modal: Extract<StepIR, { op: 'modal' }>, without: readonly ObjId[] = []): number[] {
  const min = modalMin(state, lib, as, modal);
  const there = (mode: number): boolean => targetReqs(steps, onlyModes(steps, modal, [mode])).every((req) => targetsFor(state, lib, as, req, without));
  const spent = modal.unchosenThisTurn ? chosenModes(state, as.stack?.source ?? null, as.stack?.abilityIndex ?? null, as.stack?.ability) : [];
  const able = modal.modes.map((_, i) => i).filter((i) => !spent.includes(i)).filter(there);
  // CR 700.2i: the last mode written that can be carried out, and what still fits beside it.
  if (modal.worth) {
    let left = modal.max;
    return [...able].reverse().filter((i) => { const fits = (modal.worth?.[i] ?? 0) <= left; if (fits) left -= modal.worth?.[i] ?? 0; return fits; }).sort((a, b) => a - b);
  }
  if (able.length >= min) return able.slice(0, min);
  const open = modal.modes.map((_, i) => i).filter((i) => !spent.includes(i));
  return (open.length >= min ? open : modal.modes.map((_, i) => i)).slice(0, min);
}

const ABILITY_KINDS: ReadonlySet<string> = new Set<AbilityIR['kind']>(['triggered', 'activated', 'static', 'replacement', 'spell', 'keyword']);

/** The parts of an instruction that are abilities of another object, now or later: see targetReqs. */
const LATER_ABILITIES: Readonly<Record<string, readonly string[]>> = {
  grant: ['abilities'], delayed: ['body'], may: ['whenYouDo'], _reflexive: ['effect'],
};

/** What an Aura spell targets (CR 702.5a). An Aura whose enchant line was not read may target any permanent. */
function auraTarget(d: Derived): TargetReq {
  const found = d.abilities.find((a) => a.ir.kind === 'keyword' && a.ir.kw === 'enchant')?.ir;
  const enchant = found && found.kind === 'keyword' ? found : null;
  const arg = (enchant?.arg ?? '').toLowerCase();
  if (enchant && !enchant.filter && (arg.includes('player') || arg.includes('opponent'))) {
    return { what: 'player', players: arg.includes('opponent') ? 'opponent' : 'any', min: 1, max: 1, text: enchant.span.text };
  }
  return { what: 'object', filter: enchant?.filter ?? {}, min: 1, max: 1, text: enchant ? enchant.span.text : 'what this Aura enchants' };
}

/** The source of a stack object as it is, or as it last was: the spell itself, or the ability's source (CR 113.7a). */
export function sourceDerivedOf(state: GameState, lib: CardLibrary, obj: GameObject): Derived | null {
  const st = obj.stack;
  if (!st || st.kind === 'spell') return chars(state, lib, obj.id);
  if (st.source !== null && findObject(state, st.source)) return chars(state, lib, st.source);
  return st.sourceLki;
}

/** Says what a complete spell or ability targets (the 'target' event): "becomes the target" triggers and ward read it. */
export function announceTargets(state: GameState, obj: GameObject, except: readonly Target[] = []): void {
  const had = new Set(except.map((t) => JSON.stringify(t)));
  const targets = (obj.stack?.targets ?? []).flat().filter((t) => !had.has(JSON.stringify(t)));
  // A target is one permanent: one out of a swarm (swarm.ts).
  for (const t of targets) if ('obj' in t) single(state, t.obj);
  if (targets.length > 0) emit(state, 'public', { k: 'target', obj: obj.id, controller: obj.controller, targets: clone(targets) });
}

const compare = (a: number | null, [cmp, b]: [Comparison, number]): boolean => {
  if (a === null) return false;
  switch (cmp) {
    case '<': return a < b;
    case '<=': return a <= b;
    case '=': return a === b;
    case '>=': return a >= b;
    case '>': return a > b;
    case '!=': return a !== b;
  }
};

/** Whether an object (as chars() gives it) fits a filter, for the player "you" and the source of the ability. */
export function matchesFilter(state: GameState, d: Derived, f: ObjectFilter, you: Seat, source: ObjId | null, env?: FilterEnv): boolean {
  const lower = (list: readonly string[]): string[] => list.map((s) => s.toLowerCase());
  if (d.zone === 'stack' && !kindOnStack(state, f, d)) return false;
  if (f.types && !f.types.some((x) => d.types.includes(x))) return false;
  if (f.allTypes && !f.allTypes.every((x) => d.types.includes(x))) return false;
  if (f.allSubtypes && !f.allSubtypes.every((x) => isOfSubtype(d, x, askedTypes(f)))) return false;
  if (f.subtypes && !f.subtypes.some((x) => isOfSubtype(d, x, askedTypes(f)))) return false;
  if (f.supertypes && !f.supertypes.some((x) => d.supertypes.includes(x))) return false;
  if (f.colors && !f.colors.some((x) => d.colors.includes(x))) return false;
  if (f.colorless && d.colors.length > 0) return false;
  if (f.not && matchesFilter(state, d, { ...f.not, zone: f.not.zone ?? d.zone }, you, source, env)) return false;
  // Counters, damage, attachments, combat and comparisons with another object (filterMore.ts).
  if (hasMore(f) && !matchesMore(state, f, d, source, env, (g, o = d) => matchesFilter(state, o, { ...g, zone: g.zone ?? o.zone }, you, source, env), you)) return false;
  if (f.controller === 'you' && d.controller !== you) return false;
  if (f.controller === 'opponent' && d.controller === you) return false;
  if (f.controller === 'defendingPlayer' || f.controller === 'thatPlayer' || f.controller === 'controllerOfIt') return false;
  if (f.tapped !== undefined && d.tapped !== f.tapped) return false;
  if (f.other && d.id === source) return false;
  if (f.token !== undefined && (d.kind === 'token') !== f.token) return false;
  if (f.attacking !== undefined && (state.turn.combat?.attackers.some((a) => a.id === d.id) ?? false) !== f.attacking) return false;
  if (f.blocked !== undefined && state.turn.combat?.attackers.find((a) => a.id === d.id)?.blocked !== f.blocked) return false;   // CR 509.1h
  if (f.blocking !== undefined && (state.turn.combat?.blockers.some((b) => b.id === d.id) ?? false) !== f.blocking) return false;
  if (f.commander !== undefined && d.commander !== f.commander) return false;
  if (f.owner === 'thatPlayer') return false;
  if (f.owner === 'you' && (state.objects[d.id]?.owner ?? you) !== you) return false;
  if (f.keyword && !d.keywords.includes(f.keyword)) return false;
  if (f.plain && d.abilities.length > 0) return false;   // CR 113.3
  if (f.power && !compare(d.power, f.power)) return false;
  if (f.toughness && !compare(d.toughness, f.toughness)) return false;
  if (f.manaValue && !compare(d.manaValue, f.manaValue)) return false;
  if (d.zone !== (f.zone ?? 'battlefield')) return false;
  if (f.nameIsSelf && d.id !== source) return false;
  if (f.name !== undefined && d.name.toLowerCase() !== f.name.toLowerCase()) return false;
  return true;
}

/** The player a stack object means by "defending player" (CR 506.2) or "that player" (its trigger event), or null. */
export function spokenPlayer(state: GameState, obj: GameObject, who: 'defendingPlayer' | 'thatPlayer'): Seat | null {
  const b = obj.stack?.bindings[who === 'thatPlayer' ? 'player' : 'defender'];
  if (b && 'player' in b) return b.player;
  if (who === 'thatPlayer') return null;
  const src = obj.stack && obj.stack.kind !== 'spell' ? obj.stack.source : obj.id;
  return state.turn.combat?.attackers.find((x) => x.id === src)?.defender ?? null;
}

/**
 * What a target's description may ask about besides the object itself (filterMore.ts): "~" is the
 * source as it is or last was, "it" what the trigger event was about; nothing else is known as
 * targets are chosen (CR 601.2c).
 */
function targetEnv(state: GameState, lib: CardLibrary, obj: GameObject): FilterEnv {
  return {
    lib,
    // "target creature that's attacking that player": the player the event was about.
    that: () => spokenPlayer(state, obj, 'thatPlayer') ?? spokenPlayer(state, obj, 'defendingPlayer') ?? undefined,
    // "target Dragon card with mana value X or less": X is announced before targets are chosen (CR 601.2b-c).
    ...(typeof obj.stack?.x === 'number' ? { x: obj.stack.x } : {}),
    // "with mana value less than or equal to ~'s power", "... to that damage": as things stand, with what the ability was put on the stack with.
    amount: (q) => {
      const st = obj.stack;
      if (typeof q === 'object' && 'bound' in q) { const b = st?.bindings[q.bound]; return b && 'n' in b ? b.n : null; }
      const last = st?.bindings.itLki;
      return amountOf(state, lib, q, { controller: obj.controller, source: sourceOf(obj), lki: st?.sourceLki ?? null, lib, it: st ? itOf(state, lib, st.bindings) ?? (last && 'lki' in last ? last.lki : null) : null });
    },
    look: (ref) => {
      if (ref.t === 'self') return sourceDerivedOf(state, lib, obj);
      if (ref.t === 'enchanted' || ref.t === 'equipped') {
        const to = sourceDerivedOf(state, lib, obj)?.attachedTo ?? null;
        return to && 'obj' in to && findObject(state, to.obj) ? chars(state, lib, to.obj) : null;
      }
      if (ref.t !== 'it' || !obj.stack) return null;
      // What died is compared as it last was on the battlefield (CR 608.2h); "other than it" is about the card it is now.
      const it = itOf(state, lib, obj.stack.bindings) ?? null;
      const now = obj.stack.bindings.it;
      return it && now && 'obj' in now && findObject(state, now.obj) ? { ...it, id: now.obj } : it;
    },
  };
}

/** The source an ability on the stack speaks of as "this": the spell itself, or the ability's source. */
function sourceOf(obj: GameObject): ObjId | null {
  return obj.stack && obj.stack.kind !== 'spell' ? obj.stack.source : obj.id;
}

/** What a description of a spell or ability says of its own targets, asked of an ability: "if that target is you", "that targets only ~" (CR 115.7, 115.9). The rest of it is said of spells. */
function aimedAsSaid(state: GameState, lib: CardLibrary, obj: GameObject, req: TargetReq, ability: ObjId): boolean {
  const { targets, targetsYou } = req.filter ?? {};
  if (targets === undefined && targetsYou === undefined) return true;
  return matchesFilter(state, chars(state, lib, ability), { zone: 'stack', onStack: ['activated', 'triggered'], ...(targets ? { targets } : {}), ...(targetsYou ? { targetsYou } : {}) }, obj.controller, sourceOf(obj), targetEnv(state, lib, obj));
}

/**
 * Whether target fits a requirement of the stack object right now (CR 115.1, 115.4, 608.2b).
 * An object must still exist (its id changes with every zone change, CR 400.7), a player must
 * still be in the game. req null: only that is checked. Hexproof, shroud and protection are
 * asked of rules.ts; ward is a triggered ability (builtin.ts).
 */
export function isLegalTarget(state: GameState, lib: CardLibrary, obj: GameObject, req: TargetReq | null, target: Target): boolean {
  const you = obj.controller;
  if ('player' in target) {
    if (!isPlaying(state, target.player)) return false;
    if (req === null) return true;
    if (targetForbidden(state, lib, target, obj)) return false;   // CR 702.11d, 702.18: a player with hexproof or shroud
    if (req.what === 'object') return false;
    if (req.onTurn && target.player !== state.turn.active) return false;
    if (req.beside) {
      const by = spokenPlayer(state, obj, 'thatPlayer');
      if (by === null || by === target.player) return false;
      const of = (seat: Seat): number | null => amountOf(state, lib, (req.beside as { of: Quantity }).of, { controller: you, source: sourceOf(obj), lki: obj.stack?.sourceLki ?? null, lib, that: seat });
      const [theirs, own] = [of(target.player), of(by)];
      if (theirs === null || own === null || (req.beside.cmp === '>' ? theirs <= own : theirs >= own)) return false;
    }
    if (req.notOfEvent) { const about = obj.stack?.bindings.player; if (about && 'player' in about && about.player === target.player) return false; }
    if (req.hitBySelf) { syncTurnLog(state, lib); if (!turnLog(state).combatDamagedPlayers?.[sourceOf(obj) ?? '']?.includes(target.player)) return false; }
    if (req.who && condition(state, lib, req.who, { controller: you, source: obj.stack?.source ?? obj.id, that: target.player }) !== true) return false;
    const who = req.players ?? 'any';
    return who === 'any' || (who === 'you') === (target.player === you);
  }
  const it = findObject(state, target.obj);
  // CR 115.5: a spell or ability cannot target itself.
  if (!it || it.id === obj.id) return false;
  if (req === null) return true;
  if (req.what === 'player') return false;
  // A spell is a spell whatever it is made of; an ability on the stack is none (CR 112.1).
  if (req.orAbility && it.zone === 'stack' && it.kind === 'ability') return aimedAsSaid(state, lib, obj, req, it.id) && (!req.singleTargetSpell || it.stack?.targets.flat().length === 1) && (!req.withTargets || (it.stack?.targets.flat().length ?? 0) > 0) && !targetForbidden(state, lib, target, obj);
  // "target spell or creature": whichever filter is about the zone it is in (CR 115.2).
  if (req.or) {
    const { or, orToo, ...plain } = req;
    return isLegalTarget(state, lib, obj, plain, target) || (orToo !== undefined && isLegalTarget(state, lib, obj, { ...plain, filter: orToo }, target)) || isLegalTarget(state, lib, obj, { ...plain, filter: or }, target);
  }
  if (req.sameOwner && it.owner !== obj.owner) return false;
  const filter = req.filter ?? {};
  // Targets are chosen among public objects only (CR 115.1).
  if (it.zone === 'hand' || it.zone === 'library') return false;
  const d = chars(state, lib, it.id);
  if (req.ofPicker && obj.stack?.picker !== undefined && d.controller !== obj.stack.picker) return false;
  if (req.ofItsController) {
    const about = itOf(state, lib, obj.stack?.bindings ?? {});
    if (!about || d.controller === about.controller || !d.types.some((type) => about.types.includes(type))) return false;
  }
  // CR 115.4: "any target" is a creature, a planeswalker, a battle or a player.
  if (req.what === 'any' && !req.permanent && !d.types.some((type) => type === 'creature' || type === 'planeswalker' || type === 'battle')) return false;
  if (filter.controller === 'defendingPlayer' || filter.controller === 'thatPlayer') {
    // "target creature defending player controls", "... that player controls": the player the ability speaks of.
    const seat = spokenPlayer(state, obj, filter.controller);
    if (seat === null || d.controller !== seat) return false;
    const { controller: _c, ...rest } = filter;
    if (!matchesFilter(state, d, rest, you, sourceOf(obj), targetEnv(state, lib, obj))) return false;
  } else if (!matchesFilter(state, d, filter, you, sourceOf(obj), targetEnv(state, lib, obj))) return false;
  // CR 702.11b hexproof, 702.18a shroud, 702.16b protection from the spell or the ability's source.
  if (req.singleTargetSpell && findObject(state, d.id)?.stack?.targets.flat().length !== 1) return false;
  if (req.withTargets && (findObject(state, d.id)?.stack?.targets.flat().length ?? 0) === 0) return false;
  const seen = d.keywords.includes('hexproof') && d.controller !== you && ignoresHexproof(state, lib, you, d) ? { ...d, keywords: d.keywords.filter((k) => k !== 'hexproof') } : d;
  return untargetable(state, seen, you, sourceDerivedOf(state, lib, obj)) === null && !targetForbidden(state, lib, target, obj);
}

/** Everything a requirement of the stack object could target right now, objects in zone order, then players. */
// (One question: what is on the table is worked out once for all of them.)
export const targetCandidates = (state: GameState, lib: CardLibrary, obj: GameObject, req: TargetReq): Target[] => withOneBoard(state, lib, () => candidatesNow(state, lib, obj, req));

function candidatesNow(state: GameState, lib: CardLibrary, obj: GameObject, req: TargetReq): Target[] {
  const out: Target[] = [];
  if (req.what !== 'player') {
    const zones_ = new Set([req.filter?.zone ?? 'battlefield', ...(req.or ? [req.or.zone ?? 'battlefield'] : []), ...(req.orToo ? [req.orToo.zone ?? 'battlefield'] : [])]);
    for (const zone of zones_) {
      if (zone === 'hand' || zone === 'library') continue;
      for (const it of objectsIn(state, zone)) {
        const target = { obj: it.id };
        if (isLegalTarget(state, lib, obj, req, target)) out.push(target);
      }
    }
  }
  if (req.what !== 'object') {
    for (const seat of livingSeats(state)) {
      const target = { player: seat };
      if (isLegalTarget(state, lib, obj, req, target)) out.push(target);
    }
  }
  return out;
}

/** The same as the spell is cast: "you can't choose an untapped creature as ~'s target as you cast it" takes some away, then only (CR 601.2c). */
function castTargets(state: GameState, lib: CardLibrary, obj: GameObject, req: TargetReq): Target[] {
  const all = targetCandidates(state, lib, obj, req);
  const never = obj.stack?.kind === 'spell' && all.some((c) => 'obj' in c) ? chars(state, lib, obj.id).abilities.flatMap(({ ir }) => (ir.kind === 'static' && ir.conf === 'understood' ? ir.mods.flatMap((m) => ('rule' in m && m.rule.k === 'neverAimed' ? [m.rule.filter] : [])) : [])) : [];
  return never.length === 0 ? all : all.filter((c) => !('obj' in c) || !never.some((f) => matchesFilter(state, chars(state, lib, c.obj), f, obj.controller, obj.id, targetEnv(state, lib, obj))));
}

/**
 * What a card itself adds to any way it is cast ("As an additional cost to cast this spell, ...",
 * CR 601.2b, 118.8), for the question whether it could be paid before it is cast: the mana, and
 * the parts that can be judged then (life, and things to choose: a sacrifice, a discard). One that
 * may be declined is left out, and so is one the engine does not read or whose amount is not a
 * number yet: those are settled as the spell is paid for (costs.totalCost has all of them).
 */
function ownAdditional(d: Derived, early = false): { mana: CostSymbol[]; parts: CostPart[]; waterbend: CostSymbol[] } {
  const mana: CostSymbol[] = [];
  const parts: CostPart[] = [];
  const waterbend: CostSymbol[] = [];
  const owed = early && extraForFlash(d.abilities.map((a) => a.ir));
  for (const a of d.abilities) {
    if (a.ir.kind !== 'static') continue;
    for (const m of a.ir.mods) {
      if (!('rule' in m) || m.rule.k !== 'additionalCost' || (m.rule.optional && !owed) || m.rule.or) continue;
      if (m.rule.forFlash && !early) continue;
      mana.push(...clone(m.rule.cost.mana ?? []));
      waterbend.push(...clone(m.rule.cost.waterbend ?? []));
      for (const part of m.rule.cost.parts) {
        if (part.k === 'unread' || part.k === 'removeCounters' || part.k === 'putCounters' || part.k === 'mill' || part.k === 'exert' || part.k === 'energy' || part.k === 'givesLife' || typeof part.n !== 'number') continue;
        if (namesObjects(part) && part.what.t === 'self') continue;
        parts.push(clone(part));
      }
    }
  }
  return { mana, parts, waterbend };
}

/**
 * Whether what a spell or ability would need to target is there (CR 601.2c): asked before a cast
 * or an activation is offered, with the object as it would be on the stack. Of a modal effect
 * the modes the default answer takes are looked at, so that what is offered can be carried through.
 */
function targetsThere(state: GameState, lib: CardLibrary, seat: Seat, as: GameObject, without: readonly ObjId[] = []): boolean {
  const steps = effectSteps(state, lib, as);
  const caster = { ...as, controller: seat };
  const lists = modalsOf(steps).map((modal) => suggestedModes(state, lib, caster, steps, modal, without));
  const reqs = targetReqs(steps, lists);
  if (!reqs.every((req) => targetsFor(state, lib, caster, req, without))) return false;
  if (!reqs.some((req) => req.apart || req.share || (req.equal && req.min > 1))) return true;
  // CR 601.2c, 115.3: with "another target", there must be different ones to choose; with "that share a creature type", ones that do.
  const candidates = (req: TargetReq): Target[] => {
    const all = castTargets(state, lib, caster, req);
    return without.length === 0 ? all : all.filter((c) => !('obj' in c && without.includes(c.obj)));
  };
  // "For each opponent, ... another target ...": as many as there are opponents with a legal one (division.ts).
  // What the targets share is told by announcedReqs too.
  const announced = reqs.some((req) => req.onePer || req.share || req.equal) && caster.stack ? announcedReqs(state, lib, { ...caster, stack: { ...caster.stack, modes: lists[0] ?? [], ...(lists.length > 1 ? { moreModes: lists.slice(1) } : {}) } }) : reqs;
  const needed = reqs.map((req, i) => (req.onePer || req.share || req.equal ? announced[i] ?? req : req));
  return firstTargets(needed, needed.map((req) => (req.min === 0 ? [] : candidates(req)))) !== null;
}

/** Whether this way of casting a spell changes what its text says, and so what it targets: cleave (CR 702.148a), overload (CR 702.96a). */
const rewords = (way: WayOption['way']): way is CastWay => way?.tag === 'cleave' || way?.tag === OVERLOAD_TAG;
const rewordedWays = (state: GameState, lib: CardLibrary, seat: Seat, card: GameObject, face: 'front' | 'back', info: FaceInfo): CastWay[] => waysOf(state, lib, seat, card, face, info).map((w) => w.way).filter(rewords);
/** The spell as it would be on the stack, cast this way. */
const castFor = (spell: GameObject, way: CastWay): GameObject => (spell.stack ? { ...spell, stack: { ...spell.stack, way } } : spell);

/** The spell the card is when cast this way: an Aura bestowed (CR 702.103b), with other numbers prototyped (CR 719.3a). */
const spellBy = (up: Derived, way: WayOption['way']): Derived => (way?.tag === BESTOW_TAG ? asBestowed(up) : byPrototype(way) ? asPrototyped(up) : up);

/** What a way of casting this card has its caster pay besides mana: its own cost, what the card adds and what the rules in force add (CR 601.2f, 118.8). */
const partsOfWay = (at: GameState, lib: CardLibrary, seat: Seat, way: WayOption['way'], info: FaceInfo, asCast: Derived): CostPart[] =>
  [...wayCost(way, info.manaCost).parts, ...ownAdditional(asCast, !timelyAnyway(at, lib, seat, asCast)).parts, ...costs.changedParts(at, lib, seat, asCast)];

/** The card as that way of casting it makes it. */
function castAs(state: GameState, lib: CardLibrary, card: GameObject, face: 'front' | 'back', way: WayOption['way']): Derived {
  const up = chars(turnedTo(state, lib, card, face), lib, card.id);
  return turnedDown(way) ? asFaceDown(up) : spellBy(up, way);
}

/** What this way of casting the card asks for besides mana, of the spell it would be. */
function partsNow(state: GameState, lib: CardLibrary, seat: Seat, card: GameObject, face: 'front' | 'back', info: FaceInfo, way: WayOption['way']): CostPart[] {
  return partsOfWay(state, lib, seat, way, info, castAs(state, lib, card, face, way));
}

/** "Sacrifice a creature or pay 3 life", and a rule in force bars every one of them (CR 101.2, 601.2h): why, or null. */
function eitherBarred(state: GameState, lib: CardLibrary, seat: Seat, d: Derived): string | null {
  const ways = eitherOf(d);
  return ways?.every((way) => costs.costBarred(state, lib, seat, way, null)) ? costs.partsProblem(state, lib, seat, ways[0] as CostIR, null) : null;
}

/** Why this way of casting the card could not be paid for whatever mana there is, or null (costs.partsProblem). */
const wayProblem = (state: GameState, lib: CardLibrary, seat: Seat, card: GameObject, face: 'front' | 'back', info: FaceInfo, way: WayOption['way']): string | null =>
  costs.partsProblem(state, lib, seat, { parts: partsNow(state, lib, seat, card, face, info, way) }, face === card.face ? card.id : null)
  ?? (turnedDown(way) ? null : eitherBarred(state, lib, seat, chars(turnedTo(state, lib, card, face), lib, card.id)))
  ?? (tooDear(state, lib, seat, castAs(state, lib, card, face, way), info, way) ? TOO_MUCH : null);
/** Whether it costs too many symbols to be worked out (costs.TOO_MANY), with what the card itself adds; of two halves, each of them. */
function tooDear(state: GameState, lib: CardLibrary, seat: Seat, d: Derived, info: FaceInfo, way: WayOption['way']): boolean {
  const halves = way?.cost === 'free' ? null : halfCosts(d.abilities.map((x) => x.ir));
  const mana = [...(wayCost(way, info.manaCost).mana ?? []), ...ownAdditional(d, !timelyAnyway(state, lib, seat, d)).mana];
  return (halves ?? [[]]).every((half) => costs.changedMana(state, lib, seat, d, [...mana, ...half], way?.less ?? [], true).length === 0);
}
/** (The refusal comes with its fix, "Do it anyway": the card goes on the stack and the players settle the rest.) */
const TOO_MUCH = 'This costs more mana than the game can work out. Pay for it by hand.';

/** Whether it cannot only because of which cards are in the caster's hand (costs.secretlyShort). */
const wayShort = (state: GameState, lib: CardLibrary, seat: Seat, card: GameObject, face: 'front' | 'back', info: FaceInfo, way: WayOption['way']): boolean =>
  costs.secretlyShort(state, lib, seat, { parts: partsNow(state, lib, seat, card, face, info, way) }, card.id);

/**
 * Whether seat could pay for casting this face of a card by one of the ways it may be cast, as far
 * as that is known before it is cast (CR 601.2b, 118.9): its mana cost, an alternative cost, or
 * nothing; with the commander tax (CR 903.8), what the card itself adds (CR 118.8) and the cost
 * changes in force (CR 601.2f). asCast: the card as that face. at: the state the cost changes are
 * read in, which is the game's, or one in which the card already has a target (dearBefore).
 */
function couldPayToCast(state: GameState, lib: CardLibrary, seat: Seat, card: GameObject, face: 'front' | 'back', info: FaceInfo, faceUp: Derived, tax: number, at: GameState = state, only: (way: WayOption['way']) => boolean = () => true): boolean {
  return waysOf(state, lib, seat, card, face, info).some(({ way }) => {
    if (!only(way)) return false;
    const isDown = turnedDown(way);
    // CR 708.4: cast face down it is a spell with none of the card's own words.
    const asCast = isDown ? asFaceDown(faceUp) : spellBy(faceUp, way);
    if (eitherBarred(state, lib, seat, asCast) !== null) return false;
    // CR 601.2b, 118.8: what the card itself adds to any way it is cast.
    const own = ownAdditional(asCast, !timelyAnyway(state, lib, seat, asCast));
    const base = wayCost(way, info.manaCost);
    // One cost, or each cost a colored-only reduction on hybrid symbols may leave (costs.changedMana): any of them will do.
    // A fused card may be cast as either half alone (CR 702.102a).
    const halves = way?.cost === 'free' ? null : halfCosts(asCast.abilities.map((x) => x.ir));
    const manas: CostSymbol[][] = (halves ?? [[]]).flatMap((half) => costs.changedMana(at, lib, seat, asCast, [...(base.mana ?? []), ...half, ...own.mana, ...(tax > 0 ? [{ kind: 'generic', n: tax } as CostSymbol] : [])], way?.less ?? []));
    // Mana that may only be spent on some spells counts for the card it could pay for (CR 106.6).
    // Life and the like that a rule in force adds to every such spell count too.
    const parts = partsOfWay(at, lib, seat, way, info, asCast);
    // CR 702.51a: untapped creatures may pay part of a spell with convoke.
    const help = [...helpers(at, lib, seat, helpWords(at, lib, seat, asCast), card.id, way?.tag), ...assistPayers(state, lib, seat, asCast, 0)];
    return manas.flatMap((mana) => (help.length > 0 ? convokeWays(mana, help, lifeColors(state, lib, seat)).map((w) => w.mana) : [mana])).some((mana) => costs.canPayFor(state, lib, seat, { mana: paidThisWay(state, lib, seat, way, mana), parts, ...(own.waterbend.length > 0 ? { waterbend: own.waterbend } : {}) }, card.id, face === card.face ? card.id : null, null,
      // The other face is paid for as the spell it would be (CR 712.8c).
      face === card.face ? undefined : { kind: 'spell', d: asCast, from: card.zone, disturb: card.zone === 'graveyard' && disturbCost(at, lib, card) !== null }));
  });
}

/**
 * The permanents that a card, were it cast, could not be paid for targeting, though it could be
 * paid for aimed elsewhere ("Spells your opponents cast that target ~ cost an additional 3 life to
 * cast", CR 601.2f-h, 119.4): the card is offered only when its targets can be found among the
 * rest. Each is judged as dearTargets does as the spell is cast (aimedWith); of a modal spell
 * every mode's targets are looked at, since no mode is chosen yet.
 */
function dearBefore(state: GameState, lib: CardLibrary, seat: Seat, card: GameObject, face: 'front' | 'back', info: FaceInfo, asCast: Derived, tax: number, asSpell: GameObject): ObjId[] {
  const sources = costlySources(state, lib);
  if (sources.length === 0) return [];
  const caster = { ...asSpell, controller: seat };
  const steps = effectSteps(state, lib, caster);
  const reqs = targetReqs(steps, modalsOf(steps).map((modal) => modal.modes.map((_m, i) => i)));
  return sources.filter((id) => !aimedWith(state, lib, caster, reqs, id).some((targets) => {
    const aimed: GameObject = { ...asSpell, stack: asSpell.stack ? { ...asSpell.stack, targets } : null };
    return couldPayToCast(state, lib, seat, card, face, info, asCast, tax, { ...state, objects: { ...state.objects, [card.id]: aimed } }, (w) => !turnedDown(w));
  }));
}

export const checkAnswer: CastingModule['checkAnswer'] = (state, lib, prompt, answer) => {
  if (prompt.body.k === 'modes' && answer.k === 'modes') {
    const { texts } = prompt.body;
    const dead = answer.modes.map((m) => texts[m] ?? '').find((text) => text.endsWith(NO_TARGET_NOTE));
    // (A spell or ability being cast or activated is refused as a whole, by endCast.)
    if (dead !== undefined && state.casting?.obj !== prompt.for) return 'There is no legal target for "' + dead.slice(0, -NO_TARGET_NOTE.length) + '".';
    // CR 700.2: a mode chosen earlier this turn is not offered again by "that hasn't been chosen this turn".
    // Only the choice made as the ability is activated (CR 602.2b): a later choice inside its effect is another matter.
    const st = prompt.for === null || state.casting?.obj !== prompt.for ? undefined : findObject(state, prompt.for)?.stack;
    // It is the first list that says so (turnFacts.ts), and only its own choice is held to it.
    const spent = st?.ability?.kind === 'activated' && nextList(st.ability.effect.steps, st) === 0 ? chosenModes(state, st.source, st.abilityIndex, st.ability) : [];
    return answer.modes.some((m) => spent.includes(m)) ? 'That mode was already chosen' + (JSON.stringify(st?.ability).includes('"unchosenEver":true') ? '.' : ' this turn.') : null;
  }
  if (prompt.body.k !== 'targets' || answer.k !== 'targets') return null;
  const obj = prompt.for === null ? undefined : findObject(state, prompt.for);
  if (!obj) return 'The spell or ability is no longer on the stack.';
  const { reqs, legal, now } = prompt.body;
  for (let i = 0; i < reqs.length; i++) {
    const req = reqs[i] as TargetReq;
    const chosen = answer.chosen[i] ?? [];
    if (chosen.length < req.min || chosen.length > req.max) {
      const many = req.min === req.max ? String(req.min) : req.min + ' to ' + req.max;
      return 'Choose ' + many + ' for "' + req.text + '".';
    }
    for (let a = 0; a < chosen.length; a++) {
      const target = chosen[a] as Target;
      // CR 115.3: the same target only once for one instance of the word "target".
      if (chosen.slice(0, a).some((other) => sameTarget(other, target))) return 'The same target cannot be chosen twice for "' + req.text + '".';
      if ((now?.[i] ?? []).some((kept) => sameTarget(kept, target))) continue;   // One that stays as it is (CR 115.7d).
      if (!(legal[i] ?? []).some((offered) => sameTarget(offered, target)) || !isLegalTarget(state, lib, obj, req, target)) {
        return 'That is not a legal target for ' + req.text + '.';
      }
    }
  }
  return null;
};

// ---------------------------------------------------------------------------------------------
// What a seat could do (engine.legalActions, and the opt-in "nothing to do" auto-pass)
// ---------------------------------------------------------------------------------------------

/**
 * Pass, lands to play, spells to cast, abilities to activate, mana abilities and cancel, as far
 * as the timing rules and the quick affordability check (costs.canPay) allow. Pure.
 */
export function playableActions(state: GameState, lib: CardLibrary, seat: Seat): ActionHint[] {
  return withOneBoard(state, lib, () => offered(state, lib, seat));
}

function offered(state: GameState, lib: CardLibrary, seat: Seat): ActionHint[] {
  const hints: ActionHint[] = [];
  if (state.stage !== 'playing' || !isPlaying(state, seat)) return hints;
  if (canCancel(state, seat)) hints.push({ action: { t: 'cancel' }, obj: state.casting?.obj ?? null, label: 'Cancel' });
  const paying = openPrompts(state, seat).some((p) => p.body.k === 'pay');
  const free = priorityProblem(state, seat) === null;

  if (free) {
    hints.push({ action: { t: 'pass' }, obj: null, label: 'Pass' });
    const cards = [
      ...objectsIn(state, 'hand', seat), ...objectsIn(state, 'command').filter((o) => o.owner === seat && isCommander(state, o)),
      // Cards something lets this player cast or play from a graveyard, from exile or from the top of
      // their library (castWays.ts): only ever a card this player may see (CR 401.2).
      ...castableElsewhere(state, lib, seat),
    ];
    for (const card of cards) {
      const def = cardOf(state, card);
      // CR 712.8b, 712.9: only a modal double-faced card offers its back face.
      // CR 709.3, 716.3, 721.3: so do a split card its other half, and an adventurer or omen card its inset spell.
      const faces: ('front' | 'back')[] = def && choosesFace(getDef(lib, def.def)) || turnedCost(state, lib, card) !== null ? ['front', 'back'] : ['front'];
      for (const face of faces) {
        if (playLandProblem(state, lib, seat, card.id, face) === null) {
          hints.push({ action: { t: 'playLand', obj: card.id, face }, obj: card.id, label: 'Play' });
        }
        // (A land with morph may be played, or cast face down: CR 702.37c.)
        if (castProblem(state, lib, seat, card.id, face) === null) {
          const info = faceInfo(state, lib, card, face) as FaceInfo;
          const tax = def && card.zone === 'command' ? commanderTax(state, def.key) : 0;
          // Offered when one of the ways it may be cast can be paid (CR 601.2b, 118.9): its mana cost,
          // an alternative cost, or nothing. CR 903.8: the commander tax is added to any of them.
          // CR 601.2f: with the cost changes in force (those that count targets are settled when it is cast).
          // The other face of a modal double-faced card is looked at as the card turned over: that
          // is the spell the changes would apply to (CR 712.8b, 712.11b).
          const turned = turnedTo(state, lib, card, face);
          const part = castAsPart(state, lib, card);
          const asCast = chars(turned, lib, card.id);
          const payable = couldPayToCast(state, lib, seat, card, face, info, asCast, tax, state, (w) => !turnedDown(w) && !rewords(w));
          const asSpell: GameObject = { ...card, face, controller: seat, stack: makeStackData({ kind: 'spell', text: info.text, confidence: info.confidence, castFrom: card.zone }) };
          // What it would cost more to target than its caster could pay is not counted among its targets.
          // Face down it needs no target.
          const aimable = (as: GameObject): boolean => targetsThere(turned, lib, seat, as, dearBefore(turned, lib, seat, card, face, info, asCast, tax, as));
          if (couldPayToCast(state, lib, seat, card, face, info, asCast, tax, state, turnedDown) || payable && ((face === 'back' && !part && card.zone !== 'graveyard') || aimable(asSpell))
            // Cast for a cost that changes its text it has other targets, or none.
            || asCast.abilities.some(({ ir }) => ir.kind === 'keyword' && (ir.kw === 'cleave' || ir.kw === 'overload')) && rewordedWays(state, lib, seat, card, face, info).some((way) => couldPayToCast(state, lib, seat, card, face, info, asCast, tax, state, (w) => w?.tag === way.tag) && aimable(castFor(asSpell, way)))) {
            // The parts of a card are told apart by their names.
            hints.push({ action: { t: 'cast', obj: card.id, face }, obj: card.id, label: part ? 'Cast ' + info.name : 'Cast' });
          }
        }
      }
    }
    hints.push(...preparedHints(state, lib, seat));
    // Abilities of permanents, and of cards in hand that work from there (cycling, CR 702.29a).
    // Also of cards in the seat's graveyard that work from there (CR 113.6), and of other players'
    // permanents that say any player, or any opponent, may activate them (CR 602.2): activateProblem tells.
    const others = objectsIn(state, 'battlefield').filter((o) => controllerOf(state, lib, o) !== seat);
    for (const perm of [...controlledBy(state, lib, seat), ...objectsIn(state, 'hand', seat), ...objectsIn(state, 'graveyard', seat), ...objectsIn(state, 'exile', seat), ...objectsIn(state, 'command', seat), ...others]) {
      const d = chars(state, lib, perm.id);
      d.abilities.forEach((a, i) => {
        if (a.ir.kind !== 'activated' || (a.ir.mana && !slowMana(state, lib, d, i))) return;
        if (activateProblem(state, lib, seat, perm.id, i) !== null) return;
        if (!costs.canPayAbility(state, lib, seat, a.ir.special ? costs.freed(withLeastX(reducedActivation(state, lib, seat, perm.id, a.ir), a.ir.xMin)) : withLeastX(reducedActivation(state, lib, seat, perm.id, a.ir), a.ir.xMin), d, a.ir)) return;
        // The ability as it would be on the stack: an object of its own, whose source is the permanent (CR 113.7a).
        const asAbility: GameObject = {
          ...perm, id: '', controller: seat,
          stack: makeStackData({ kind: 'activated', source: perm.id, ability: a.ir, abilityIndex: i, text: a.ir.span.text, confidence: a.ir.conf }),
        };
        if (targetsThere(state, lib, seat, asAbility)) hints.push({ action: { t: 'activate', obj: perm.id, ability: i }, obj: perm.id, label: ownWords(a.ir.span.text, d) });
      });
    }
  }
  if (free) {
    // CR 107.3a, 605.3a: a mana ability with X in its cost asks for X, so it is offered with priority only.
    for (const src of xManaSources(state, lib, seat)) hints.push({ action: { t: 'manaAbility', obj: src.source, ability: src.ability, choice: null }, obj: src.source, label: src.text });
  }
  if (free || paying) {
    // CR 605.3a: mana abilities with priority, or while paying.
    // (With priority, one that is offered above as it is with its cost still to pay is not offered twice.)
    const paid = paidManaSources(state, lib, seat).filter((src) => !free || !slowMana(state, lib, chars(state, lib, src.source), src.ability));
    for (const src of [...manaSources(state, lib, seat), ...paid]) {
      const maker = findObject(state, src.source) ? chars(state, lib, src.source) : undefined;
      const text = maker ? ownWords(maker.abilities[src.ability]?.ir.span.text ?? 'Add mana', maker) : 'Add mana';
      if (src.produces.length <= 1) {
        hints.push({ action: { t: 'manaAbility', obj: src.source, ability: src.ability, choice: null }, obj: src.source, label: text });
      } else {
        // What comes with the mana is said on each of its buttons (CR 605.3b).
        const ir = maker?.abilities[src.ability]?.ir;
        const rest = ir?.kind === 'activated' && !ir.effect.steps.every(addsMana) && text.includes('. ') ? '. ' + text.slice(text.indexOf('. ') + 2) : '';
        src.produces.forEach((made, choice) => {
          hints.push({ action: { t: 'manaAbility', obj: src.source, ability: src.ability, choice }, obj: src.source, label: 'Add ' + made.map((m) => '{' + m + '}').join('') + rest });
        });
      }
    }
  }
  return hints;
}

// ---------------------------------------------------------------------------------------------
// Why not (the players' checklist)
// ---------------------------------------------------------------------------------------------

/** "X can't be 0" (CR 107.3a): what it costs with the least X there may be, to know whether it can be paid at all. */
const withLeastX = (cost: CostIR, least: number | undefined): CostIR => (least === undefined || !cost.mana ? cost
  : { ...cost, mana: cost.mana.map((s) => (s.kind === 'x' ? { kind: 'generic' as const, n: least } : s)) });

/**
 * Every reason the card cannot be played now, not just the first one found: whose priority and
 * timing, then what is in force against it, then mana and targets (CR 601.2). Empty for a card that
 * can be played. Asked for one card at a time: working it out for every card in every view is slow.
 */
export function whyNot(state: GameState, lib: CardLibrary, seat: Seat, id: ObjId): string[] {
  const card = findObject(state, id);
  // Only ever about a card in the seat's own hand, or its own commander: anything else would tell what it may not see.
  if (!card || card.kind !== 'card' || card.owner !== seat || (card.zone !== 'hand' && card.zone !== 'command') || state.stage !== 'playing') return [];
  if (playableActions(state, lib, seat).some((h) => h.obj === id && (h.action.t === 'cast' || h.action.t === 'playLand'))) return [];
  const info = faceInfo(state, lib, card, 'front');
  if (info === null) return [];
  if (info.types.length === 0) return [noCardType(info.name)];
  const reasons: string[] = [];
  const add = (reason: string | null): void => {
    if (reason !== null && !reasons.includes(reason)) reasons.push(reason);
  };
  const busy = priorityProblem(state, seat);
  add(busy);
  if (info.types.includes('land')) {
    add(busy === null ? playLandProblem(state, lib, seat, id, 'front') : sorcerySpeedProblem(state, seat, 'play a land'));
    return reasons;
  }
  const { d, abilities } = faceChars(state, lib, card, 'front', info);
  if (busy === null) add(castProblem(state, lib, seat, id, 'front'));
  else {
    add(castForbidden(state, lib, seat, d, card.zone));
    add(castOnlyProblem(state, lib, seat, card, info.name, abilities));
    const quick = info.types.includes('instant') || info.keywords.includes('flash') || flashPermitted(state, lib, seat, d) || paysForFlash(abilities);
    if (!quick) add(sorcerySpeedProblem(state, seat, 'cast ' + info.name));
  }
  const def = cardOf(state, card);
  const tax = def && card.zone === 'command' ? commanderTax(state, def.key) : 0;
  const ways = waysOf(state, lib, seat, card, 'front', info);
  const own = ownAdditional(d, !timelyAnyway(state, lib, seat, d));
  const costsOf = ways.flatMap(({ way }) => {
    const base = wayCost(way, info.manaCost);
    const halves = way?.cost === 'free' ? null : halfCosts(d.abilities.map((x) => x.ir));
    const manas = (halves ?? [[]]).flatMap((half) => costs.changedMana(state, lib, seat, chars(state, lib, id), [...(base.mana ?? []), ...half, ...own.mana, ...(tax > 0 ? [{ kind: 'generic', n: tax } as CostSymbol] : [])], way?.less ?? []));
    return manas.map((mana) => ({ mana: paidThisWay(state, lib, seat, way, mana), parts: [...base.parts, ...own.parts, ...costs.changedParts(state, lib, seat, chars(state, lib, id))] }));
  });
  const [first] = costsOf;
  if (!first && ways[0]) add(wayProblem(state, lib, seat, card, 'front', info, ways[0].way));
  // A cost that is no mana (CR 118.8, 119.4: life the player does not have) is said by itself: the mana may well be there.
  const life = first ? first.parts.reduce((sum, part) => sum + (part.k === 'life' && typeof part.n === 'number' ? part.n : 0), 0) : 0;
  const short = life > 0 && life > playerOf(state, seat).life;
  if (short) add('Not enough life: it costs ' + life + ' life and you have ' + playerOf(state, seat).life + '.');
  else if (life > 0 && lifeBarred(state, lib)) add(costs.LIFE_BARRED);
  // Each other part likewise (a sacrifice, a discard, CR 601.2h): the one that cannot be paid is named.
  const unpayable = first ? first.parts.filter((part) => part.k !== 'life' && !costs.canPay(state, lib, seat, { parts: [part] }, id)) : [];
  for (const part of unpayable) add('You cannot pay its other cost: ' + costText({ parts: [part] }) + '.');
  // What is left is a question of mana: the parts already said are taken out of every way.
  const said = new Set(unpayable.map((part) => JSON.stringify(part)));
  const manaOnly = (cost: (typeof costsOf)[number]): (typeof costsOf)[number] => (short || said.size > 0 ? { ...cost, parts: cost.parts.filter((part) => !(short && part.k === 'life') && !said.has(JSON.stringify(part))) } : cost);
  if (first && !costsOf.some((cost) => costs.canPay(state, lib, seat, manaOnly(cost), id))) {
    const total = manaValueOf(first.mana);
    // The same amount of any mana at all: if that could be paid, only the colours are missing.
    if (costs.canPay(state, lib, seat, { mana: [{ kind: 'generic', n: total }], parts: manaOnly(first).parts }, id)) {
      add('Wrong colours: you can make enough mana, but not the colours it needs.');
    } else add('Not enough mana: it costs ' + total + ' and you cannot make that much now.');
    if (tax > 0) add('That includes ' + tax + ' commander tax.');
  }
  const asSpell: GameObject = { ...card, controller: seat, stack: makeStackData({ kind: 'spell', text: info.text, confidence: info.confidence, castFrom: card.zone }) };
  if (![asSpell, ...ways.map((w) => w.way).filter(rewords).map((way) => castFor(asSpell, way))].some((as) => targetsThere(state, lib, seat, as))) add('There is nothing legal for it to target.');
  // Targets there are, but each of them makes it cost more than can be paid (dearBefore). Said only when nothing else is in the way of paying.
  else if (reasons.length === 0 && !targetsThere(state, lib, seat, asSpell, dearBefore(state, lib, seat, card, 'front', info, d, tax, asSpell))) {
    add('You cannot pay what it costs more to target the only things it could target.');
  }
  return reasons;
}
