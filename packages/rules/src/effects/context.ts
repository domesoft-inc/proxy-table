// What every executor shares (effects.ts drives, effects/*.ts carry out): the instruction queue and
// the resolution in progress (Run, Memo), asking a question, and the lookups that work out what an
// instruction speaks of: objects, players, numbers, conditions.
import { counted } from '../playerRules.js';
import { withOthers } from '../merged.js';
import { ask } from '../agenda.js';
import { effectSteps, isLegalTarget, sourceDerivedOf, targetSlots } from '../casting.js';
import { ENLISTED } from '../enlist.js';
import type { Modal } from '../modes.js';
import { modeLists } from '../modes.js';
import { allChars, chars, controllerOf, countedChars } from '../characteristics.js';
import { chosenFor } from '../chosen.js';
import { goesTo } from '../castWays.js';
import { TIMES_PAID } from '../copyKeywords.js';
import { timesPaid } from '../kicker.js';
import { emit } from '../events.js';
import { showInHand } from '../hidden.js';
import { enchantedPlayer } from '../enchantPlayer.js';
import { monarchOf } from '../monarch.js';
import { EXILED_FOR_COST } from '../ir.js';
import type { DoneByEach, Duration, EffectIR, ObjectFilter, PlayerRef, Quantity, Ref, ResultOf, StepIR } from '../ir.js';
import { isLaterWords, laterDuration } from '../later.js';
import { matchBody, matchesObjectFilter } from '../layers.js';
import type { FilterEnv } from '../filterMore.js';
import { countersAmong, countersOf, mostOfOpponent, statFor } from '../filterMore.js';
import { forEach } from '../swarm.js';
import type { CardLibrary } from '../library.js';
import type { Answer, Prompt, PromptGroup } from '../prompts.js';
import { newId } from '../rng.js';
import type { Binding, ContinuousEffect, CopiableValues, Derived, EffectDuration, GameObject, GameState, Json, Modification, MoveRequest, ObjId, RuleEffect, Seat, StackData, Target, TaskOf, ZoneName } from '../state.js';
import { apnapOrder, partOf, phaseOf, findObject, getObject, isPlaying, lifeAmong, makeMoveRequest, nextSeat, opponentsOf, happened, differentNames, mostOfAName, stamp, tally, zoneList, readTurnLog } from '../state.js';
import { commanderColors } from '../commander.js';
import { castsOfThis, commanderCasts, devotion, greatestCommander } from '../statics.js';
import { castTypes, PERMANENT_TYPES } from '../kinds.js';
import { howManyDevoured, mostOfOneType } from '../creatureTypes.js';
import { attackedThisCombat, beganNumber } from '../turnFacts.js';
import { BALLOT, eventsThisTurn, quantity as amountAround, syncTurnLog, turnedCount } from '../triggers.js';
import * as zones from '../zones.js';
import { countFrom, manaSpent } from '../spent.js';
import { colorsAmong } from '../keywordEnters.js';
import type { Hit } from '../damage.js';
import type { Held } from './loop.js';
import type { ResultLog } from './results.js';
import { damagedObjects, resultAmount, resultObjects } from './results.js';
import { linkedObjects } from './linked.js';

/** An instruction in the queue: the IR's own, or the reflexive trigger a "when you do" leaves behind (CR 603.12). */
export type QStep = StepIR
  /** A list of modes chosen as the spell was cast or the ability put on the stack (CR 700.2, modes.ts), with what was chosen from it. */
  | { op: '_chosen'; steps: StepIR[] }
  /** One of the effect's own lists of modes that nobody was asked about yet: its place among them (modes.ts). */
  | { op: '_list'; list: number; modal: Modal }
  | { op: '_reflexive'; effect: EffectIR; text: string; /** Only when the instruction before really acted on something: what it left as "it". */ ifThem?: true; /** "That many" in it: how many of these were done (StepIR may), of this description only. */ tally?: ResultOf; tallyOf?: ObjectFilter }
  /** The controller picks one of what of names; it becomes "it" for the instruction that follows (Ref oneOf, effects/pick.ts). */
  | { op: '_pick'; of: Ref; only?: ObjectFilter }
  /** "That token", where the instruction before made several (effects/pick.ts splitToken): which one it is for the instruction that follows, which the words what are of. handed: of what a "when you do" was handed. */
  | { op: '_whichToken'; ids: ObjId[]; what: string; handed?: true }
  /** "That player" for the instructions that follow is this one, or nobody (a payment each player decides on, effects/counterspells.ts). */
  | { op: '_player'; binding: Binding | null }
  /** Around and inside the turns of StepIR eachDoes (effects/inTurn.ts). */
  | { op: '_inTurn'; at: 'start' | 'did' | 'done' | 'end'; retold?: true; act?: DoneByEach }
  /** "Each player may discard a card": those who said yes choose in private, then all the cards go at once (effects/cards.ts discardTogether). */
  | { op: '_discardTogether'; seats: Seat[]; step: Extract<StepIR, { op: 'draw' | 'discard' | 'mill' | 'scry' | 'surveil' }> }
  /** "Each opponent may sacrifice a creature": those who said yes choose in turn, then all of it is sacrificed at once (effects/zones.ts sacrificeTogether). */
  | { op: '_sacrificeTogether'; seats: Seat[]; step: Extract<StepIR, { op: 'playerSacrifices' }> }
  /** "Each player searches their library for ...": all of these players at the same time (effects/cards.ts searchTogether). */
  | { op: '_searchTogether'; seats: Seat[]; step: Extract<StepIR, { op: 'search' }> }
  /** Around a loop over several objects or players: what it moves and makes is of one moment (effects/loop.ts). */
  | { op: '_loop'; at: 'start' | 'end' }
  /** The instructions a loop held back are carried out now, each for all at once; moved: one that moves things just was (effects/loop.ts). */
  | { op: '_atOnce'; bindings: StackData['bindings']; moved?: true }
  /** What the words of the next instruction speak of (effects/loop.ts). */
  | { op: '_carry'; turn: string }
  | { op: '_as'; bindings: StackData['bindings']; them: ObjId[] }
  /** What a loop changes the life totals by, one amount for each player (effects/loop.ts). */
  | { op: '_lives'; up: boolean; of: { seat: Seat; n: number }[] }
  /** The damage of the instructions after it is dealt at once, when it is off again (effects/damage.ts). */
  | { op: '_gather'; on: boolean }
  /** Inside StepIR eachOne: what "it" is from here on. */
  | { op: '_it'; binding: Run['st']['bindings'][string] | null; /** What "it" is from here on, where that is not the binding. */ them?: ObjId[] }
  /** The end of the turn, or of the combat phase, put off until the effect's other instructions are done (effects/turns.ts). */
  | { op: '_endTurn'; combat: boolean }
  /** Myriad (effects/myriad.ts): one token attacking what was chosen, then the delayed trigger that exiles the tokens made. */
  | { op: '_encoreToken'; seat: Seat }
  /** Several cards are about to go on top or on the bottom of a library together: whose they are says in which order they will lie, and tells nobody (CR 401.4, effects/tuck.ts). */
  | { op: '_order'; ids: ObjId[]; pos: 'top' | 'bottom' }
  | { op: '_myriadToken'; attacks: Target } | { op: '_myriadExile' }
  /** One opponent's tokens of an eachOpponent token instruction, attacking them or their planeswalker. */
  | { op: '_tokenAt'; step: Extract<StepIR, { op: 'token' }>; attacks: Target }
  /** Tokens that are Auras, made with those beside them: what each enchants (effects/aside.ts). */
  | { op: '_auraTokens'; ids: ObjId[]; beside: ObjId[] }
  /** These creatures, put there attacking, may attack one of the others instead (CR 508.4, effects/attackWhat.ts). */
  | { op: '_attackWhat'; ids: ObjId[]; others: Target[] }
  /** These players shuffle their libraries: the shuffle of "shuffles it into their library", put off until a move that waits on a choice is done (effects/shuffleInto.ts). */
  | { op: '_shuffleLibraries'; seats: Seat[] }
  /** What was drawn by these players since that event, once what the draw waited for is settled, is "it" (StepIR draw note, effects/cards.ts). */
  | { op: '_drew'; seats: Seat[]; since: number }
  /** The players who have yet to scry n cards, once what took the place of another's scry has its answers (effects/cards.ts scry). */
  | { op: '_scryRest'; seats: Seat[]; n: number }
  /** What counters really came to lie on these permanents, which had so many, once the order of the effects on their number is settled (CR 616.1, effects/counters.ts). */
  | { op: '_gotCounters'; kind: string; had: { id: ObjId; n: number }[] };

export interface Memo {
  /** What was chosen among several targets, where the text goes on about the other (Ref target unpicked). */
  picked?: ObjId[];
  /** The last number worked out about "it", for a later instruction that means the same number (Quantity, again). */
  stat?: { of: 'power' | 'toughness' | 'manaValue'; n: number };
  obj: ObjId | null;
  /** The spell's own card or the ability's source, where an instruction of this resolution put it (null: nowhere, CR 400.7j); absent while it is where it was (effects.ts goesOn). */
  card?: ObjId | null;
  started: boolean;
  q: QStep[];
  /** The effect's own lists of modes are '_chosen' and '_list' in q, so that a 'modal' there is one inside another instruction. Absent in a resolution begun in a game saved before that. */
  listed?: true;
  /** Explore: whether the card revealed was a land card. */
  saw?: boolean;
  sub: number;
  scr: Json;
  /** What the card whose name this effect had chosen must be (StepIR chooseValue kind, CR 201.4a). */
  nameKind?: ObjectFilter;
  /** The game as it was when the first instruction began (fingerprint), to tell a resolution that changed nothing; null: no instructions. */
  mark: number | null;
  asked: number | null;
  them: ObjId[];
  /** The last instruction that finds, moves or takes something found nothing (effects.ts FINDS): a number asked of "it" is 0 (CR 107.2). */
  none?: boolean;
  /** The players who had no card to discard at the last discard: "each opponent who can't". */
  missed?: Seat[];
  /** While the next instruction asks "if you can't": the game as it was before this one (fingerprint). */
  pre?: number | null;
  /** Whether the instruction just carried out changed anything; null or absent when nobody watched. */
  did?: boolean | null;
  /** Whether the payment the last "counter ... unless" offered was made; null or absent when none was offered. */
  paid?: boolean | null;
  /** Of "counter ... unless its controller pays {1} for each ...": how many there were as it was asked. */
  price?: number;
  /** The shield the last "prevent the next N damage" made (PreventionShield.id), for "when damage is prevented this way". */
  shield?: string | null;
  /** The damage of the first half of an instruction, or of a loop so far, which is dealt with the rest of it (StepIR damage.withNext, effects/loop.ts); gathering: more is to come. */
  gathered?: Hit[];
  gathering?: true;
  /** What a loop over several objects or players held back until all of its questions are answered (effects/loop.ts). */
  held?: Held[];
  /** In such a loop: the batch number of its moves of each kind (events.ts), and the tokens made so far. */
  batches?: Record<string, number>;
  madeHere?: ObjId[];
  /** What the instructions so far really did, for "this way" (results.ts). */
  res?: ResultLog;
  /** Whom each source of the damage instruction now running hits, picked at random (StepIR damage.random), while a question about shields is open. */
  random?: Record<ObjId, ObjId> | null;
  /** An instruction of this very resolution exiled cards "you may play" (impulse): "those cards" are its own, not ones it was handed (effects/flow.ts delayed). */
  impulsed?: boolean;
  /** The cards the last look, reveal or exile from a library left for what follows (Ref aside), and those of them that were looked for (effects/aside.ts). */
  aside?: ObjId[];
  /** "Choose target ...": "it" is that one from here on, no longer what the event was about (effects/aside.ts aim). */
  aimed?: true;
  /** The copiable values of what was aimed at, as they were then (StepIR aim note); null: nothing the engine can copy. */
  copied?: CopiableValues | null;
  /** What was attached to it then. */
  worn?: ObjId[];
  /** The last "choose an opponent" found nobody to choose: "that player" is nobody (CR 609.3). */
  nobody?: true;
  hits?: ObjId[];
  /** The library was searched and the next instruction searches it again before it is shuffled: one search (CR 701.23h; effects/cards.ts). */
  searching?: boolean;
  /** The process "repeat this process" speaks of, and how often it was repeated (effects/clash.ts). */
  process?: { body: EffectIR; times: number; /** What "it" was as it began. */ them?: ObjId[]; /** How often it is still to be repeated, when that was said beforehand. */ left?: number };
  /** The order chosen for the cards the next instruction puts into a library, the one nearest the top first (effects/tuck.ts). */
  tuck?: ObjId[];
  /** What got the most votes (effects/vote.ts). */
  voted?: ObjId[];
  /** How many cards a reveal goes on until (effects/looks.ts). */
  want?: number;
  /** Who did what the last eachDoes said ("each player who discarded a card this way"), and the number of the last instruction before it (effects/inTurn.ts). */
  doers?: Seat[];
  /** Who said yes to what was last offered to each of several players (counterspells.ts payEach). */
  accepted?: Seat[];
  /** The same of each kind of thing they did, for "who discarded a card this way" after another offer. */
  doersOf?: Partial<Record<DoneByEach, Seat[]>>;
  /** The eachDoes running is itself about who did: whom it speaks of stays as it was for the next. */
  retold?: true;
  turnsFrom?: number;
  /** What the players of a running eachDoes acted on so far: "those creatures" afterwards. */
  turnsThem?: ObjId[];
  /** The cards a look or reveal of this resolution showed, and who could see each before (looks.ts): put back when it ends. */
  /** The hand as it was before a draw that is to be revealed (effects/dungeons.ts). */
  handBefore?: ObjId[];
  looked?: { id: ObjId; prev: Seat[] | 'all' }[];
}

/** Everything one instruction needs. */
export interface Run {
  state: GameState;
  lib: CardLibrary;
  /** Set by a lookup that could not tell who or what the instruction speaks of (not: found nobody): whom it could not tell. */
  blind?: string | null;
  t: TaskOf<'resolveTop'>;
  memo: Memo;
  obj: GameObject;
  st: StackData;
  you: Seat;
  /** Whose each of the answers is that the instruction was just given: a player may have left since they were asked (CR 800.4a). */
  answeredBy?: readonly Seat[];
  /** What "~" is: the spell itself, or the source of the ability if it still exists. */
  self: ObjId | null;
}

export type Out = 'next' | 'asked' | QStep[];

/** The instruction of an op (the IR member that has it; some members carry several ops), as a switch on op narrows it. */
type Having<S, K> = S extends { op: infer O } ? (Extract<O, K> extends never ? never : S) : never;
export type StepOf<K extends QStep['op']> = Having<QStep, K> & { op: K };

/** Carries out one instruction (effects.ts has the table of them): 'next', 'asked', or the instructions that replace it. */
export type Executor<K extends QStep['op']> = (run: Run, step: StepOf<K>, answers: Answer[] | null) => Out;

export const MANUAL = (text: string): QStep[] => [{ op: 'manual', text }];

/** What this player chose of the answers just given; null when they were asked nothing. */
export function chosenBy(run: Run, answers: Answer[] | null, seat: Seat): ObjId[] | null {
  const k = run.answeredBy?.indexOf(seat) ?? -1;
  return k < 0 ? null : chosenOf(answers, k);
}

/** Asks, and queues this task to come back with the answers. */
export function askFor(run: Run, prompts: Prompt | Prompt[], order: PromptGroup['order'] = 'sequential'): 'asked' {
  run.memo.asked = run.t.stage + 1;
  ask(run.state, prompts, { ...run.t, stage: run.t.stage + 1, memo: run.memo as unknown as Record<string, Json> }, order);
  return 'asked';
}

// ---------------------------------------------------------------------------------------------
// What an instruction speaks of
// ---------------------------------------------------------------------------------------------

/** The source of the resolving object as it is, or as it last was (CR 113.7a, 608.2h). */
export function sourceDerived(run: Run): Derived | null {
  const { state, st } = run;
  const now = sourceDerivedOf(state, run.lib, run.obj);
  // "When that creature dies this turn, ~ deals 3 damage" of a spell that has resolved, or a permanent that has left: as it last was (CR 608.2h, 113.7a).
  return now ?? (st.source === null ? null : leftAs(state, st.source, -1, 'stack') ?? leftAs(state, st.source));
}

export function bindingObj(b: Binding | undefined): ObjId | null {
  return b && 'obj' in b ? b.obj : null;
}

function slotsOf(run: Run): ReturnType<typeof targetSlots> {
  const steps = effectSteps(run.state, run.lib, run.obj);
  return targetSlots(steps, modeLists(steps, run.st));
}

/** The targets chosen for requirement i that are still legal (CR 608.2b: the others are left out). */
export function legalTargets(run: Run, i: number): Target[] {
  // The chosen targets are listed in the order of the requirements of the chosen modes (CR 700.2).
  return chosenAt(run, slotsOf(run).findIndex((slot) => slot.i === i));
}

/** The targets chosen for requirement i as the spell or ability was put on the stack, legal still or not. */
export function announcedTargets(run: Run, i: number): readonly Target[] {
  return run.st.targets[slotsOf(run).findIndex((slot) => slot.i === i)] ?? [];
}

/** The same by place in the list of chosen targets, for code that looks through all of them. */
export function chosenAt(run: Run, at: number): Target[] {
  const req = slotsOf(run)[at]?.req ?? null;
  // Whether a player is a legal target is asked once, as the resolution begins (CR 608.2b): "they gain protection from everything" does not stop the next instruction about them.
  return (run.st.targets[at] ?? []).filter((target) => ('player' in target ? isPlaying(run.state, target.player) && !run.st.lostPlayers?.includes(target.player)
    : !run.st.lostTargets?.includes(target.obj) && isLegalTarget(run.state, run.lib, run.obj, req, target)));
}

/** The objects a reference names right now, in a stable order. */
/** What an instruction moves; "~" also where the cost of this very ability put it (CR 400.7j). */
export function objectsAfterCost(run: Run, what: Ref): ObjId[] {
  const paid = paidSource(run);
  return what.t === 'self' && paid !== null ? [paid] : objectsOf(run, what);
}
/** What the source became as a cost moved it, still where that put it; null when it was not moved so. */
export function paidSource(run: Run): ObjId | null {
  const paid = run.st.paid.source;
  return run.self === null && paid !== undefined && findObject(run.state, paid) ? paid : null;
}

export function objectsOf(run: Run, ref: Ref): ObjId[] {
  // CR 702.26b: a phased-out permanent is treated as though it does not exist.
  const found = anyObjectsOf(run, ref).filter((id) => findObject(run.state, id)?.zone !== 'phased');
  if (ref.t !== 'self' && ref.t !== 'it' && ref.t !== 'bound') return found;
  // CR 731.3c: what finds one card of a merged permanent that left finds the others that left with it.
  return withOthers(run.state, found);
}

/** The other permanents of the description with the name of one of these; what has no name (face down, CR 708.2) shares none. */
function sameNamed(run: Run, ids: readonly ObjId[], filter: ObjectFilter): ObjId[] {
  const { state, lib } = run;
  const names = new Set(ids.map((id) => chars(state, lib, id).name).filter((n) => n !== ''));
  return allChars(state, lib, filter.zone === 'graveyard' ? 'graveyard' : 'battlefield').filter((d) => !ids.includes(d.id) && names.has(d.name) && matchBody(state, filter, d, run.you, run.self, filterEnv(run))).map((d) => d.id);
}

/** Every other permanent of that description with the mana value of one of these (CR 202.3). */
function sameValued(run: Run, ids: readonly ObjId[], filter: ObjectFilter): ObjId[] {
  const { state, lib } = run;
  const values = new Set(ids.map((id) => chars(state, lib, id).manaValue));
  return allChars(state, lib, 'battlefield').filter((d) => !ids.includes(d.id) && values.has(d.manaValue) && matchBody(state, filter, d, run.you, run.self, filterEnv(run))).map((d) => d.id);
}

/** What "and all other ..." after a target adds to it. */
function alikeTo(run: Run, aim: readonly ObjId[], ref: Extract<Ref, { t: 'target' }>, alike: ObjectFilter): ObjId[] {
  const more = (ref.share === 'color' ? sameColored : ref.share === 'manaValue' ? sameValued : sameNamed)(run, aim, alike);
  if (!ref.theirs) return more;
  const whose = new Set(aim.map((id) => chars(run.state, run.lib, id).controller));
  return more.filter((id) => whose.has(chars(run.state, run.lib, id).controller));
}

/** Every other permanent of that description that shares a color with one of these; what is colorless shares none (CR 105.2, 105.2c). */
function sameColored(run: Run, ids: readonly ObjId[], filter: ObjectFilter): ObjId[] {
  const { state, lib } = run;
  const colors = new Set(ids.flatMap((id) => chars(state, lib, id).colors));
  return allChars(state, lib, 'battlefield').filter((d) => !ids.includes(d.id) && d.colors.some((c) => colors.has(c)) && matchBody(state, filter, d, run.you, run.self, filterEnv(run))).map((d) => d.id);
}

/**
 * "When ~ dies, return ~ to its owner's hand": the card the source became as it moved, which is what set this ability
 * off, while it is in the public zone it went to (CR 400.7e). An Aura that followed its host is effects.ts auraInYard.
 */
function becameOf(run: Run): ObjId | null {
  const { it, itLki } = run.st.bindings;
  if (run.st.kind !== 'triggered' || run.st.source === null || !itLki || !('lki' in itLki) || itLki.lki.id !== run.st.source || !it || !('obj' in it)) return null;
  const now = findObject(run.state, it.obj);
  return now && (now.zone === 'graveyard' || now.zone === 'exile') ? now.id : null;
}

function anyObjectsOf(run: Run, ref: Ref): ObjId[] {
  const { state, lib } = run;
  switch (ref.t) {
    // CR 201.5a. Of a swarm that was divided since (swarm.ts): each part is "this creature".
    case 'giver': return ref.id !== undefined && findObject(state, ref.id)?.zone === 'battlefield' ? [ref.id] : [];
    case 'self': { const now = run.self ?? openly(state, run.memo.card) ?? becameOf(run); return [...(now !== null ? [now] : []), ...Object.entries(run.st.bindings).flatMap(([name, b]) => (PART.test(name) && 'obj' in b && b.obj !== now && findObject(state, b.obj) ? [b.obj] : []))]; }
    case 'target': {
      // Where none of them could be chosen ("sacrifices one of them", and nothing can be sacrificed), none is "the other".
      if (ref.unpicked && run.memo.picked?.length === 0) return [];
      const aim = legalTargets(run, ref.i).flatMap((t) => ('obj' in t && !(ref.unpicked && run.memo.picked?.includes(t.obj)) ? [t.obj] : [])); return ref.alike ? [...aim, ...alikeTo(run, aim, ref, ref.alike)] : aim; }
    case 'it': return run.memo.them.filter((id) => findObject(state, id) !== undefined);
    case 'bound': {
      // The card the cost exiled, while it is where the cost put it (CR 400.7j, 608.2h).
      if (ref.name === EXILED_FOR_COST) {
        const paid = run.st.paid.exiled[0];
        if (paid === undefined) { run.blind = 'which card was exiled'; return []; }
        const now = findObject(state, paid) ?? movedTo(run, paid);
        return now?.zone === 'exile' ? [now.id] : [];
      }
      // "The creature tapped to pay this spell's additional cost": that one, while it is still there (CR 400.7j).
      if (ref.name === TAPPED_FOR_COST) {
        const paid = run.st.paid.tapped.find((x) => x !== run.st.source);
        if (paid === undefined) run.blind = 'what was tapped';
        return paid !== undefined && findObject(state, paid)?.zone === 'battlefield' ? [paid] : [];
      }
      const b = run.st.bindings[ref.name];
      // "That player" of a spell is the player it targeted, bound to nothing: playersOfRef finds them, or says that it cannot.
      if (b === undefined && ref.name !== 'player') run.blind = 'which object the text means';
      const id = bindingObj(b);
      return id !== null && findObject(state, id) ? [id] : [];
    }
    case 'each': {
      const seen = spokenOf(run, ref.filter);
      if (seen === null) return [];
      const zone = seen.filter.zone ?? 'battlefield';
      const owners = ref.of ? playersOfRef(run, ref.of) : null;
      const hosts = ref.on ? objectsOf(run, ref.on) : null;
      // Wither and infect leave no marked damage: the log is brought up to date before it is asked (CR 702.80a).
      if (seen.filter.wasDealtDamage || seen.filter.hasDealtDamage) syncTurnLog(state, lib);
      return allChars(state, lib, zone).filter((d) => (hosts === null || (d.attachedTo !== null && 'obj' in d.attachedTo && hosts.includes(d.attachedTo.obj))) && (owners === null || owners.includes(zone === 'battlefield' && !ref.owned ? d.controller : d.owner)) && (seen.seat === undefined || d.controller === seen.seat) && matchesObjectFilter(state, seen.filter, d, run.you, run.self, filterEnv(run))).map((d) => d.id);
    }
    // The driver asks which one before the instruction runs (effects/pick.ts); reached any other way, nobody was asked.
    case 'several': return [...new Set(ref.of.flatMap((r) => objectsOf(run, r)))];
    case 'oneOf': run.blind = 'which one was meant'; return [];
    case 'enchanted': case 'equipped': {
      const src = run.self !== null ? findObject(state, run.self) : undefined;
      const to = src ? src.attachedTo : run.st.sourceLki?.attachedTo ?? null;
      return to && 'obj' in to && findObject(state, to.obj) ? [to.obj] : [];
    }
    case 'player': return [];
    case 'wasAttached': {
      if (ref.noted) return (run.memo.worn ?? []).filter((id) => findObject(state, id)?.zone === 'battlefield' && matchesObjectFilter(state, ref.filter, chars(state, lib, id), run.you, run.self, filterEnv(run)));
      const was = run.st.source ?? run.self;
      const left = was === null ? undefined : [...state.events].reverse().find((e) => e.e.k === 'zone' && e.e.from === 'battlefield' && (e.e.old === was || e.e.new === was));
      return left?.e.k !== 'zone' ? [] : (left.e.held ?? []).filter((id) => findObject(state, id)?.zone === 'battlefield' && matchesObjectFilter(state, ref.filter, chars(state, lib, id), run.you, run.self, filterEnv(run)));
    }
    case 'convoked': {
      // "When ~ enters, put a flying counter on each creature that convoked it": of the permanent, which keeps them (stack.ts).
      const of = run.obj.stack?.convoked ?? (run.self === null ? undefined : findObject(state, run.self)?.convokedBy ?? []);
      if (of === undefined) run.blind = 'which creatures convoked it';
      return (of ?? []).filter((id) => findObject(state, id)?.zone === 'battlefield');
    }
    case 'voted': return (ref.any ? votedFor(run) : run.memo.voted ?? []).filter((id) => findObject(state, id) !== undefined && (ref.only === undefined || matchesObjectFilter(state, ref.only, chars(state, lib, id), run.you, run.self, filterEnv(run))));
    case 'dealt': return damagedObjects(run, ref.creature);
    case 'result': return resultObjects(run, ref.of, ref.only, ref.yours, ref.card);
    case 'attackedBySelf': { const to = attackedBy(run); return to && 'obj' in to && findObject(state, to.obj) ? [to.obj] : []; }
    case 'linked': return linkedObjects(run, ref);
    case 'encoded': return findObject(run.state, ref.id)?.zone === 'exile' ? [ref.id] : [];
    case 'top': { const n = whole(quantity(run, ref.n)); if (n === null) { run.blind = 'how many cards'; return []; } return players(run, ref.who).flatMap((seat) => {
      if (ref.end === undefined && ref.zone === undefined) return topOf(state, seat, n);
      // The last of the list is on top, in a graveyard too (CR 401.1, 404.2).
      const list = zoneList(state, ref.zone ?? 'library', seat);
      return ref.end === 'bottom' ? list.slice(0, Math.max(n, 0)) : n <= 0 ? [] : list.slice(-n).reverse();
    }); }
    case 'aside': return (run.memo.aside ?? []).filter((id) => findObject(state, id) !== undefined);
  }
}

/**
 * A filter about "defending player" or "that player" with that player worked out: the filter
 * without the word and the seat it means, or null when nobody is meant right now.
 */
export function spokenOf(run: Run, f: ObjectFilter): { filter: ObjectFilter; seat?: Seat } | null {
  if (f.controller !== 'defendingPlayer' && f.controller !== 'thatPlayer' && f.controller !== 'controllerOfIt') return { filter: f };
  const seat = players(run, f.controller)[0];
  if (seat === undefined) return null;
  const { controller: _c, ...rest } = f;
  return { filter: rest, seat };
}

/**
 * What an instruction acted on is "it" and "they" for the next one (CR 608.2c). One that named objects
 * and found none ("up to one target creature" with none chosen, "each Elf you control" with no Elf)
 * leaves "it" nothing to be, never what was spoken of before; one about players leaves it alone. The
 * source of the ability that has gone is still "it", as it last was (CR 608.2h), and nothing more is done to it.
 */
export function speakOf(run: Run, ref: Ref, ids: readonly ObjId[]): void {
  const none = ref.t === 'each' || (ref.t === 'target' && ref.req.what !== 'player' && !(run.st.targets[ref.i] ?? []).some((t) => 'player' in t));
  if (ids.length > 0 || none) run.memo.them = [...ids];
  else if (ref.t === 'self' && run.st.source !== null) run.memo.them = [run.st.source];
}

/**
 * What the source of this ability was attached to, when an instruction is about that ("tap enchanted
 * creature") and it is no longer there: nothing is done to it, but "its controller" after that is who
 * last controlled it (CR 608.2h). Null in every other case.
 */
export function goneHost(run: Run, step: object): ObjId | null {
  const s = step as { what?: unknown; on?: unknown; to?: unknown };
  const ref = [s.what, s.on, s.to].find((r): r is Ref => typeof r === 'object' && r !== null && ((r as Ref).t === 'enchanted' || (r as Ref).t === 'equipped'));
  if (!ref || objectsOf(run, ref).length > 0) return null;
  return lastHost(run);
}

/** What the source of this ability was attached to and has left the battlefield: it fell off as that left ('attach' with nothing to be on), or both left together. Null for none. */
function lastHost(run: Run): ObjId | null {
  const was = run.st.source ?? run.self;
  const off = was === null ? undefined : [...run.state.events].reverse().find((e) => e.e.k === 'attach' && e.e.obj === was)?.e;
  const lki = run.st.sourceLki?.attachedTo ?? null;
  const host = off?.k === 'attach' && off.to === null ? off.from ?? null : lki && 'obj' in lki ? lki.obj : null;
  return host !== null && findObject(run.state, host) === undefined && leftAs(run.state, host) !== null ? host : null;
}

/** The players a reference names: a player target, a bound player, a PlayerRef. */
/** What the source of this ability is attacking; null when it attacks nothing. */
const attackedBy = (run: Run): Target | null => run.state.turn.combat?.attackers.find((x) => x.id === run.self)?.target ?? null;

export function playersOfRef(run: Run, ref: Ref): Seat[] {
  switch (ref.t) {
    case 'target': return legalTargets(run, ref.i).flatMap((t) => ('player' in t ? [t.player] : []));
    case 'bound': {
      const b = run.st.bindings[ref.name];
      // "... deals 3 damage to that player" with no event that named one: the player an earlier instruction targeted, as for "that player loses 2 life".
      if (!b && ref.name === 'player') return players(run, 'thatPlayer');
      return b && 'player' in b && isPlaying(run.state, b.player) ? [b.player] : [];
    }
    case 'player': {
      const of = ref.of ? announcedTargets(run, ref.of.i)[0] : undefined;
      if (!of || !('obj' in of)) return ref.of ? [] : players(run, ref.p);
      const there = findObject(run.state, of.obj);
      const seat = there?.zone === 'battlefield' ? controllerOf(run.state, run.lib, there) : leftAs(run.state, of.obj)?.controller;
      return seat === undefined ? [] : [seat];
    }
    // "For each creature its controller controls": the controller of what is spoken of, as it is or last was (CR 608.2h).
    case 'it': { const d = derivedOf(run, ref); return d && isPlaying(run.state, d.controller) ? [d.controller] : []; }
    case 'attackedBySelf': { const to = attackedBy(run); return to && 'player' in to ? [to.player] : []; }
    default: return [];
  }
}

/**
 * The players an instruction is about that is said of a permanent or a player alike (counters put on,
 * damage dealt to, damage prevented for): "it" is the object only, never whoever controls it.
 */
export const playersMeant = (run: Run, ref: Ref): Seat[] => (ref.t === 'it' ? [] : playersOfRef(run, ref));

/** The controller of each object spoken of, once for each object; of one that has left, who last controlled it (CR 608.2h). */
export function controllersOfEach(run: Run): Seat[] {
  const { state } = run;
  return run.memo.them.flatMap((id) => { const o = findObject(state, id); const was = leftAs(state, id)?.controller ?? o?.controller; return was === undefined || !isPlaying(state, was) ? [] : [was]; });
}

/** The players a who names, in APNAP order; only players still in the game (CR 800.4a). */
export function players(run: Run, who: PlayerRef, whoRef?: Ref): Seat[] {
  const { state } = run;
  if (whoRef) return playersOfRef(run, whoRef);
  const alive = (seats: Seat[]): Seat[] => seats.filter((s) => isPlaying(state, s));
  switch (who) {
    case 'you': return alive([run.you]);
    case 'sourceController': {
      // "~'s controller" (CR 109.4): who controls the source now, or last did; you, when nothing tells.
      const src = run.self !== null ? findObject(state, run.self) : undefined;
      return alive([src && src.zone === 'battlefield' ? controllerOf(state, run.lib, src) : run.st.sourceLki?.controller ?? run.you]);
    }
    case 'sourceOwner': return alive([(run.self !== null ? findObject(state, run.self)?.owner : undefined) ?? run.st.sourceLki?.owner ?? run.you]);
    case 'eachOpponent': return opponentsOf(state, run.you);
    case 'thosePlayers': {
      const named = Object.entries(run.st.bindings).flatMap(([k, b]) => ((k === 'player' || k.startsWith('alsoPlayer')) && 'player' in b ? [b.player] : []));
      return apnapOrder(state).filter((s) => named.includes(s));
    }
    case 'eachOtherOpponent': {
      // Every opponent but the player the event was about; when nobody was, nothing is guessed.
      const that = players(run, 'thatPlayer');
      return that.length === 0 ? [] : opponentsOf(state, run.you).filter((s) => !that.includes(s));
    }
    case 'eachPlayer': {
      const sides = run.st.sides;
      return sides?.now === undefined ? apnapOrder(state) : apnapOrder(state).filter((s) => sides.friends.includes(s) === (sides.now === 'friend'));
    }
    case 'playerToLeft': { const s = nextSeat(state, run.you); return s === run.you ? [] : [s]; }
    case 'playerToRight': { let s = run.you; for (let n = nextSeat(state, s); n !== run.you; n = nextSeat(state, n)) s = n; return s === run.you ? [] : [s]; }
    case 'eachButControllerOfIt': case 'eachButOwnerOfIt': case 'eachButThatPlayer': {
      const its = players(run, who === 'eachButControllerOfIt' ? 'controllerOfIt' : who === 'eachButOwnerOfIt' ? 'ownerOfIt' : 'thatPlayer');
      return its.length === 0 ? [] : apnapOrder(state).filter((s) => !its.includes(s));
    }
    case 'attackingOpponent': {
      // "Each opponent attacking that player": who controls a creature that attacks them as this resolves (CR 508.6, 608.2h).
      // The reader keeps it to the attack on the player an Aura enchants (settleMore.ts), and that is who "that player" is.
      const that = players(run, 'enchantedPlayer');
      const theirs = (state.turn.combat?.attackers ?? []).filter((a) => a.target !== null && 'player' in a.target && that.includes(a.target.player)).flatMap((a) => { const o = findObject(state, a.id); return o ? [controllerOf(state, run.lib, o)] : []; });
      return opponentsOf(state, run.you).filter((s) => theirs.includes(s));
    }
    case 'attackedBySource': { syncTurnLog(state, run.lib); const src = run.self ?? run.st.source; return src === null ? [] : alive(apnapOrder(state).filter((s) => readTurnLog(state)?.attackedWhom?.[src]?.includes(s))); }
    case 'votedWithYou': case 'votedApart': {
      // (Who voted more than once is in both when they voted for different things.)
      const choices = (s: Seat): string[] => Object.keys(run.st.bindings).flatMap((k) => (k.startsWith(BALLOT + s + ':') ? [k.slice((BALLOT + s + ':').length)] : []));
      const mine = choices(run.you);
      return opponentsOf(state, run.you).filter((s) => choices(s).some((v) => mine.includes(v) === (who === 'votedWithYou')));
    }
    case 'ownersOfExiled': {
      const owners = objectsOf(run, { t: 'linked', key: 'exiled' }).map((id) => getObject(state, id).owner);
      return alive(apnapOrder(state).filter((seat) => owners.includes(seat)));
    }
    case 'thatOrController': {
      const hit = run.st.targets.map((_t, i) => chosenAt(run, i)).find((ts) => ts.length > 0)?.[0];
      if (hit && 'player' in hit) return alive([hit.player]);
      // (Still there: also while the damage to it and to what its controller has is one event.)
      const one = hit && findObject(state, hit.obj);
      return one && one.zone === 'battlefield' ? alive([controllerOf(state, run.lib, one)]) : players(run, 'controllerOfIt');
    }
    case 'giftee': { const seat = run.st.giftTo; return seat === undefined || seat === null ? [] : alive([seat]); }
    case 'chosenPlayer': {
      // The player chosen for the source as it entered (chosen.ts), or the one it last had (CR 608.2h); nobody when none was.
      const seat = chosenFor(state, run.self, run.st.sourceLki).player;
      return seat === undefined ? [] : alive([seat]);
    }
    case 'otherChosen': {
      const { player, second } = chosenFor(state, run.self, run.st.sourceLki);
      const that = players(run, 'thatPlayer')[0];
      const other = that === undefined ? undefined : that === player ? second : that === second ? player : undefined;
      return other === undefined ? [] : alive([other]);
    }
    case 'targetPlayer': case 'targetOpponent': {
      // Without a whoRef (IR written by hand): the first player among the targets.
      for (let i = 0; i < run.st.targets.length; i++) {
        const seats = chosenAt(run, i).flatMap((t) => ('player' in t ? [t.player] : []));
        if (seats.length > 0) return seats;
      }
      return [];
    }
    case 'defendingPlayer': {
      const b = run.st.bindings.defender;
      if (b && 'player' in b) return alive([b.player]);
      const src = run.self ?? run.st.source;
      const a = state.turn.combat?.attackers.find((x) => x.id === src);
      if (!a) run.blind = 'who the defending player is';
      return a ? alive([a.defender]) : [];
    }
    case 'thatPlayer': {
      const b = run.st.bindings.player;
      if (b && 'player' in b) return alive([b.player]);
      // No event named a player: the player an earlier instruction targeted (the compiler lets nothing else through).
      for (let i = 0; i < run.st.targets.length; i++) {
        const seats = chosenAt(run, i).flatMap((t) => ('player' in t ? [t.player] : []));
        if (seats.length > 0) return seats;
      }
      // A player was targeted and is no longer a legal target: nobody, by the rules (CR 608.2b).
      if (!run.st.targets.some((ts) => ts.some((t) => 'player' in t))) run.blind = 'which player "that player" is';
      return [];
    }
    // CR 303.4m: the player the source is attached to; CR 726.1: the monarch. Nobody when there is none.
    case 'hostController': case 'hostOwner': {
      // What it is attached to now, or was as it left (CR 608.2h).
      const src = run.self === null || run.self === undefined ? undefined : findObject(state, run.self);
      const to = src && src.zone === 'battlefield' ? src.attachedTo : run.st.sourceLki?.attachedTo;
      const host = to && 'obj' in to ? findObject(state, to.obj) : undefined;
      if (!host) {
        // It has left as well, and is another object by now: who last controlled or owned it (CR 608.2h).
        const gone = lastHost(run);
        const was = gone === null ? null : leftAs(state, gone);
        return was ? alive([who === 'hostOwner' ? was.owner : was.controller]) : [];
      }
      return alive([who === 'hostOwner' ? host.owner : host.zone === 'battlefield' ? controllerOf(state, run.lib, host) : leftAs(state, host.id)?.controller ?? host.owner]);
    }
    case 'enchantedPlayer': { const seat = enchantedPlayer(state, run.self ?? run.st.source, run.st.sourceLki); return seat === null ? [] : [seat]; }
    case 'monarch': { const seat = monarchOf(state); return seat === null ? [] : [seat]; }
    case 'opponentsWhoCouldNot': return opponentsOf(state, run.you).filter((s) => run.memo.missed?.includes(s));
    case 'controllerOfSource': {
      // Recorded as the trigger happened: a spell that dealt the damage is gone by now (CR 608.2h).
      const b = run.st.bindings.sourcePlayer;
      return b && 'player' in b ? alive([b.player]) : [];
    }
    case 'controllerOfEach':
      return [...new Set(alive(controllersOfEach(run)))];
    case 'controllerOfIt': case 'ownerOfIt': {
      const id = run.memo.them.find((x) => findObject(state, x) !== undefined);
      if (id !== undefined) {
        const o = getObject(state, id);
        // What an earlier instruction took off the battlefield had the controller it last had there (CR 608.2h).
        const left = who === 'controllerOfIt' && o.zone !== 'battlefield' && o.zone !== 'stack' ? leftAs(state, id) : null;
        return alive([who === 'ownerOfIt' ? o.owner : left ? left.controller : controllerOf(state, run.lib, o)]);
      }
      // What this effect took off the battlefield and is no object any more (a token, CR 111.7): its controller is who last controlled it (CR 608.2h).
      const gone = goneOne(run);
      if (gone) return alive([who === 'ownerOfIt' ? gone.owner : gone.controller]);
      const lki = run.st.bindings.itLki;
      // The owner of what was just shuffled into a library, where it is a new object (effects/shuffleInto.ts).
      const owner = run.st.bindings[IT_OWNER];
      if (who === 'ownerOfIt' && owner && 'player' in owner) return alive([owner.player]);
      if (lki && 'lki' in lki) return alive([who === 'ownerOfIt' ? lki.lki.owner : lki.lki.controller]);
      // What the event was about has left since (CR 608.2h): "... counters are put on a creature, ... its controller loses 1 life".
      const was = derivedOf(run, { t: 'it' });
      return was ? alive([who === 'ownerOfIt' ? was.owner : was.controller]) : [];
    }
  }
}

/** "It", when an instruction took it off the battlefield and left no object that is "it": as it last was there (CR 111.7, 608.2h). */
function goneOne(run: Run): Derived | null {
  const id = run.memo.them.find((x) => findObject(run.state, x) === undefined);
  return id === undefined ? null : leftAs(run.state, id);
}

/**
 * Of the permanents an instruction was about to move, those that did not become a new object there and then, by
 * the ids they had: a token (CR 111.7), and a commander whose owner is asked about the command zone (CR 903.9b).
 * "Its controller" still speaks of them, as they last were (CR 608.2h). To be asked right after the move.
 */
export const withoutObject = (state: GameState, wereThere: readonly ObjId[]): ObjId[] => wereThere.filter((id) => {
  if (findObject(state, id)) return state.pending !== null;
  return state.events.some(({ e }) => e.k === 'zone' && e.old === id && e.new === null);
});
export const onBattlefield = (state: GameState, ids: readonly ObjId[]): ObjId[] => ids.filter((id) => findObject(state, id)?.zone === 'battlefield');

/** Whether a reference speaks of a target that is no longer legal, by its own words or as the "it" of an instruction before: nothing is done to it or by it (CR 608.2b). */
export function lostTarget(run: Run, ref: Ref): boolean {
  if (run.blind != null || objectsOf(run, ref).length > 0) return false;
  if (ref.t === 'target') return ref.req.what === 'object';
  return ref.t === 'it' && run.st.targets.some((chosen, at) => chosen.some((x) => 'obj' in x) && chosenAt(run, at).length === 0);
}

/** The object of that id, where every player can find it: not in a hand or a library (CR 400.7j). */
export const openly = (state: GameState, id: ObjId | null | undefined): ObjId | null => (id != null && !['hand', 'library'].includes(findObject(state, id)?.zone ?? 'hand') ? id : null);

/** The object something became when it last changed zones, if that is still there. */
export function movedTo(run: Run, old: ObjId): GameObject | undefined {
  for (let i = run.state.events.length - 1; i >= 0; i--) {
    const e = run.state.events[i]?.e;
    if (e && e.k === 'zone' && e.old === old) return e.new === null ? undefined : findObject(run.state, e.new);
  }
  return undefined;
}

/** The characteristics a reference speaks of, also for an object that is gone (CR 608.2h). */
export function derivedOf(run: Run, ref: Ref): Derived | null {
  // The permanent that gave the ability, which its cost may have sacrificed (CR 608.2h).
  if (ref.t === 'giver') return ref.id === undefined ? null : findObject(run.state, ref.id)?.zone === 'battlefield' ? chars(run.state, run.lib, ref.id) : leftAs(run.state, ref.id);
  // "the sacrificed creature": what was sacrificed to pay for the ability, as it last was (CR 608.2h).
  if (ref.t === 'bound' && ref.name === SACRIFICED) {
    const handed = run.st.bindings[SACRIFICED];
    if (handed && 'lki' in handed) return handed.lki;
    const paid = run.st.paid.sacrificed[0];
    const was = paid === undefined ? lastSacrificed(run.state, run.you) : leftAs(run.state, paid);
    if (!was) run.blind = 'what was sacrificed';
    return was;
  }
  // The creature tapped to pay for the ability (station, CR 702.184a): as it is, or as it last was on the battlefield (CR 608.2h).
  if (ref.t === 'bound' && ref.name === TAPPED_FOR_COST) {
    const paid = run.st.paid.tapped.find((x) => x !== run.st.source);
    const now = paid === undefined ? undefined : findObject(run.state, paid);
    const was = paid === undefined ? null : now && now.zone === 'battlefield' ? chars(run.state, run.lib, paid) : leftAs(run.state, paid);
    if (!was) run.blind = 'what was tapped';
    return was;
  }
  // What was spoken of before other things were done (effects/mostPlayed.ts hold).
  if (ref.t === 'bound' && ref.name === 'held') { const held = run.st.bindings.held; return held && 'lki' in held ? held.lki : null; }
  if (ref.t === 'bound' && ref.name === ENLISTED) {
    const was = run.st.bindings[ENLISTED];
    const id = was && 'obj' in was ? was.obj : null;
    if (id === null) return null;
    return findObject(run.state, id)?.zone === 'battlefield' ? chars(run.state, run.lib, id) : leftAs(run.state, id);
  }
  // (Of a source that left, its values are those it last had there, CR 603.10a, not those of the card it is now.)
  const id = ref.t === 'self' && run.self === null && becameOf(run) !== null ? undefined : objectsOf(run, ref)[0];
  const here = id === undefined ? undefined : findObject(run.state, id);
  // What an instruction just took off the battlefield is spoken of as it last was there (CR 608.2h).
  // Only what left since this spell or ability was put on the stack: a card that was already in a
  // graveyard is spoken of as the card it is.
  if (ref.t === 'it' && id !== undefined && here && here.zone !== 'battlefield') {
    const since = announced(run);
    // A spell returned to a hand or exiled is still the spell it was: its X counts (CR 202.3e).
    const was = since === null ? null : leftAs(run.state, id, since) ?? leftAs(run.state, id, since, 'stack');
    if (was) return was;
  }
  const gone = ref.t === 'it' && id === undefined ? goneOne(run) : null;
  if (gone) return gone;
  // What left the battlefield is spoken of as it last was there (CR 603.10a, 608.2h), not as the card it is now.
  const itLki = run.st.bindings.itLki;
  const past = ref.t === 'self' ? run.st.sourceLki : ((ref.t === 'it' && !run.memo.aimed) || (ref.t === 'bound' && ref.name === 'itLki')) && itLki && 'lki' in itLki ? itLki.lki : null;
  if (past && (!here || here.zone !== 'battlefield')) return past;
  if (id !== undefined) return chars(run.state, run.lib, id);
  // What the event was about has gone since ("that spell's mana value", of a spell countered meanwhile): as it last was (CR 608.2h).
  if (ref.t === 'bound' && ref.name === 'it') {
    const about = bindingObj(run.st.bindings.it);
    const was = about === null ? null : leftAs(run.state, about) ?? lastSeen(run.state, about);
    if (was) { run.blind = null; return was; }
  }
  // "It" entered and has left again before this resolved: it is spoken of as it last was on the battlefield (CR 113.7a, 608.2h).
  if (ref.t === 'it' && !past) {
    const gone = run.memo.them.find((x) => findObject(run.state, x) === undefined);
    const was = gone === undefined ? null : leftAs(run.state, gone) ?? lastSeen(run.state, gone);
    if (was) return was;
  }
  // "Enchanted creature deals damage equal to its power": the creature has died since, and is spoken of as it last was (CR 608.2h).
  if ((ref.t === 'enchanted' || ref.t === 'equipped') && id === undefined) {
    const host = goneHost(run, { what: ref });
    if (host !== null) return leftAs(run.state, host);
  }
  return past;
}

/** The binding name of what was sacrificed as a cost (the reader's "the sacrificed creature's power"). */
export const SACRIFICED = 'sacrificed';
/** The permanent tapped as a cost of the ability, besides its source. */
export const TAPPED_FOR_COST = 'tappedForCost';
/** The bindings of what "it" or "them" means beyond the first object: also1, also2, ... */
const ALSO = /^also\d+$/;
/** And of the source: self1, self2, ... */
const PART = /^self\d+$/;

/** Hands what "it" means now on to a later ability, all of it: "create two tokens. Sacrifice them at the beginning of the next end step" (CR 603.7c). */
export function handOn(bindings: StackData['bindings'], them: readonly ObjId[]): void {
  // Nothing is "it" now (no token was made): not what the ability was about before, either.
  for (const name of Object.keys(bindings)) if (name === 'it' || ALSO.test(name)) delete bindings[name];
  if (them[0] === undefined) return;
  bindings.it = { obj: them[0] };
  them.slice(1).forEach((id, i) => { bindings['also' + (i + 1)] = { obj: id }; });
}

/** What "it" means to an ability that was handed it (handOn), or that triggered on it. */
export function handedOn(bindings: StackData['bindings']): ObjId[] {
  return Object.entries(bindings).flatMap(([name, b]) => ((name === 'it' || ALSO.test(name)) && 'obj' in b ? [b.obj] : []));
}

/** The bindings that name "those cards" for a delayed trigger: those0, those1, ... */
export const THOSE = /^those\d+$/;

/** The binding that names the owner of a permanent an instruction shuffled into its owner's library. */
export const IT_OWNER = 'itOwner';

/**
 * A permanent as it last was on the battlefield, by the id it had there or the id of what it
 * became, from the event of its leaving (CR 608.2h). since: only if it left after the event with
 * that number. from: as it last was there instead. state.events is a ring: a leaving that fell off it is not known any more.
 */
export function leftAs(state: GameState, id: ObjId, since = -1, from: 'battlefield' | 'stack' = 'battlefield'): Derived | null {
  for (let i = state.events.length - 1; i >= 0; i--) {
    const ev = state.events[i];
    if (!ev || ev.seq <= since) break;
    const b = ev.e;
    if (b.k === 'zone' && b.from === from && (b.old === id || b.new === id)) return b.lki;
  }
  return null;
}

/** An object that changed zones, as it last was where it left (a spell that left the stack, CR 608.2h), from the event of its leaving. */
export function lastSeen(state: GameState, id: ObjId): Derived | null {
  for (let i = state.events.length - 1; i >= 0; i--) {
    const b = state.events[i]?.e;
    if (b && b.k === 'zone' && b.old === id) return b.lki;
  }
  return null;
}

/** The number of the event that put this spell or ability on the stack; null when the ring no longer has it. */
function announced(run: Run): number | null {
  for (let i = run.state.events.length - 1; i >= 0; i--) {
    const ev = run.state.events[i];
    if (ev && (ev.e.k === 'cast' || ev.e.k === 'activate' || ev.e.k === 'trigger') && ev.e.obj === run.obj.id) return ev.seq;
  }
  return null;
}

/** What the player last sacrificed, as it last was: the reader asks only right after "you may sacrifice ... If you do" (text/settleMore.ts). */
function lastSacrificed(state: GameState, seat: Seat): Derived | null {
  for (let i = state.events.length - 1; i >= 0; i--) {
    const b = state.events[i]?.e;
    if (b && b.k === 'zone' && b.from === 'battlefield' && b.cause === 'sacrifice' && b.lki.controller === seat) return b.lki;
  }
  return null;
}

/** What a filter may ask about the game around an object while an instruction runs (filterMore.ts). */
export function filterEnv(run: Run): FilterEnv {
  return { lib: run.lib, look: (ref) => derivedOf(run, ref), named: (ref) => (ref.t === 'it' ? run.memo.them ?? [] : ref.t === 'result' ? objectsOf(run, ref) : []), amount: (q) => quantity(run, q), that: () => players(run, 'thatPlayer')[0], ...(typeof run.st.x === 'number' ? { x: run.st.x } : {}) };
}

/** A number, worked out now (CR 608.2h); null when the engine cannot tell. */
/** The names of the bindings that say what each player chose in secret, or how many votes a player or a thing got (secretly.ts, vote.ts). */
export const SAID = 'said:';
const saidNumbers = (run: Run): number[] => Object.entries(run.st.bindings).flatMap(([k, b]) => (k.startsWith(SAID) && 'n' in b && typeof b.n === 'number' ? [b.n] : []));
/** The things that got one vote or more. */
const votedFor = (run: Run): ObjId[] => Object.entries(run.st.bindings).flatMap(([k, b]) => (k.startsWith(SAID) && 'n' in b && typeof b.n === 'number' && b.n > 0 && findObject(run.state, k.slice(SAID.length)) ? [k.slice(SAID.length)] : []));
function saidNumber(run: Run, q: Extract<Quantity, { said: unknown }>): number | null {
  if (q.said === 'most' || q.said === 'least') { const all = saidNumbers(run); return all.length === 0 ? null : q.said === 'most' ? Math.max(...all) : Math.min(...all); }
  const one = q.said === 'it' ? objectsOf(run, { t: 'it' })[0] : players(run, q.said)[0];
  if (one === undefined) return null;
  const b = run.st.bindings[SAID + one + (q.option === undefined ? '' : ':' + q.option)];
  return b && 'n' in b && typeof b.n === 'number' ? b.n : null;
}

export function quantity(run: Run, q: Quantity): number | null {
  if (typeof q === 'number') return q;
  if ('x' in q) return run.st.x ?? 0;
  // "The number of creature cards exiled with ~" (CR 607.2a): also for a source that has left (CR 113.7a). Nobody controls a card in exile (CR 109.4).
  if ('count' in q && q.count.linkedTo !== undefined) {
    const { linkedTo: key, zone: _z, ...only } = q.count;
    const ids = linkedObjects(run, { t: 'linked', key, ...(Object.keys(only).length > 0 ? { only } : {}) });
    return q.distinct || q.sameName || q.counters || q.of ? null : ids.length;
  }
  if ('count' in q) {
    const seen = spokenOf(run, q.count);
    if (seen === null) return null;
    const zone = seen.filter.zone ?? 'battlefield';
    // "Target creature gets -X/-X, where X is the number of cards in its controller's hand": whoever controls that target.
    const theirs = !q.of ? null : q.of.t === 'target' && q.of.req.what === 'object' ? ((d) => (d ? [d.controller] : []))(derivedOf(run, q.of)) : playersOfRef(run, q.of);
    const found = countedChars(run.state, run.lib, zone).filter((d) => (theirs === null || theirs.includes(d.controller)) && (seen.seat === undefined || d.controller === seen.seat) && matchesObjectFilter(run.state, seen.filter, d, run.you, run.self, filterEnv(run)));
    if (q.counters) return found.reduce((n, d) => n + forEach(statFor(d, 'counters'), d), 0);
    return q.distinct ? differentNames(found.map((d) => d.name)) : q.sameName ? mostOfAName(found) : tally(found);
  }
  if ('turned' in q) { syncTurnLog(run.state, run.lib); return turnedCount(run.state, run.lib, q, { controller: run.you, source: run.self, lki: run.st.sourceLki }, bindingObj(run.st.bindings.it) ?? run.st.source ?? undefined); }
  if ('half' in q) {
    const v = quantity(run, q.half);
    return v === null ? null : partOf(q, v);
  }
  if ('twoToX' in q) { const x = quantity(run, { x: true }); return x === null ? null : 2 ** x; }
  if ('xFrom' in q) return quantity(run, (run.st.x ?? 0) >= q.xFrom ? q.then : q.otherwise);
  if ('times' in q) {
    const n = quantity(run, q.of);
    return n === null ? null : n * q.times;
  }
  // What this very effect has done so far counts (CR 608.2h): the log is brought up to date first.
  if ('turnEvents' in q) { syncTurnLog(run.state, run.lib); return eventsThisTurn(run.state, run.lib, q.turnEvents, { controller: run.you, source: run.self, lki: run.st.sourceLki }); }
  if ('happened' in q && (q.who === 'thatPlayer' || q.who === 'enchantedPlayer')) {
    syncTurnLog(run.state, run.lib);
    const seat = players(run, q.who)[0];
    return seat === undefined ? null : happened(run.state, q.happened, 'you', seat);
  }
  if ('happened' in q) { syncTurnLog(run.state, run.lib); return happened(run.state, q.happened, q.who as 'you' | 'anyone', run.you); }
  if ('result' in q) return resultAmount(run, q);
  if ('total' in q && q.also) {
    const { also, ...one } = q;
    const [a, b] = [quantity(run, one), quantity(run, { ...one, of: also })];
    return a === null || b === null ? null : one.greatest ? Math.max(a, b) : a + b;
  }
  if ('total' in q) {
    const seen = spokenOf(run, q.of);
    if (seen === null) return null;
    const of = countedChars(run.state, run.lib, seen.filter.zone ?? 'battlefield').filter((d) => (seen.seat === undefined || d.controller === seen.seat) && matchesObjectFilter(run.state, seen.filter, d, run.you, run.self, filterEnv(run)));
    return q.greatest ? (of.length > 0 ? Math.max(...of.map((d) => statFor(d, q.total))) : 0) : of.reduce((n, d) => n + forEach(statFor(d, q.total), d), 0);
  }
  if ('cards' in q) {
    const seat = players(run, q.of)[0];
    return seat === undefined ? null : zoneList(run.state, q.cards, seat).length;
  }
  if ('wore' in q) return (derivedOf(run, { t: 'it' })?.wore ?? []).filter((x) => (q.by === undefined || x.controller === run.you) && x.subtypes.some((s) => s.toLowerCase() === q.wore.toLowerCase())).length;
  if ('rolledRow' in q) {
    const b = run.st.bindings.rolled;
    return b && 'n' in b ? q.rolledRow.filter(([least]) => b.n >= least).at(-1)?.[1] ?? 0 : null;
  }
  if ('basePowerOf' in q) return derivedOf(run, q.basePowerOf)?.basePower ?? 0;
  if ('stat' in q) {
    // What linked abilities exiled may be several cards, or none any more: the sum of what each says (CR 607.3).
    if (q.of.t === 'linked' && q.of.key !== 'chosen') {
      return objectsOf(run, q.of).map((id) => chars(run.state, run.lib, id)).reduce((sum, d) => sum + ((q.stat === 'manaValue' ? d.manaValue : q.stat === 'power' ? d.power : d.toughness) ?? 0), 0);
    }
    if (q.again && run.memo.stat?.of === q.stat) return run.memo.stat.n;
    const d = derivedOf(run, q.of);
    // "You lose life equal to its mana value" when no card was revealed, exiled or sacrificed: there is no number, so it is 0 (CR 107.2).
    // The Equipment is on nothing, the Aura never was on anything: there is no such creature, and no number either.
    if (!d && (q.of.t === 'enchanted' || q.of.t === 'equipped')) return 0;
    if (!d) return q.of.t === 'it' && run.memo.none === true && run.memo.them.length === 0 ? 0 : null;
    const n = q.stat === 'manaValue' ? d.manaValue : (q.stat === 'power' ? d.power : d.toughness) ?? 0;
    if (q.of.t === 'it') run.memo.stat = { of: q.stat, n };
    return n;
  }
  if ('damageOn' in q) {
    syncTurnLog(run.state, run.lib);
    const id = q.damageOn.t === 'self' ? run.st.source : derivedOf(run, q.damageOn)?.id;   // The id it had on the battlefield, also when it has left.
    return id === undefined || id === null ? 0 : readTurnLog(run.state)?.taken?.[id] ?? 0;
  }
  if ('damageTaken' in q) {
    syncTurnLog(run.state, run.lib);
    const seat = playersOfRef(run, q.damageTaken)[0];
    return seat === undefined ? 0 : (readTurnLog(run.state)?.damageToPlayers ?? []).reduce((sum, row) => sum + (row[seat] ?? 0), 0);
  }
  if ('stillExiled' in q) {
    // The cards the delayed trigger was told of (effects/flow.ts), by the ids they have had in exile all along (CR 400.7).
    return Object.entries(run.st.bindings).filter(([name, b]) => THOSE.test(name) && 'obj' in b && findObject(run.state, b.obj)?.zone === 'exile').length;
  }
  if ('colorsAmong' in q) {
    const seen = spokenOf(run, q.colorsAmong);
    if (seen === null) return null;
    if (q.cast) syncTurnLog(run.state, run.lib);
    const cast = q.cast ? (readTurnLog(run.state)?.asCast ?? []).filter((d) => d.controller === run.you) : [];
    return new Set([...cast, ...countedChars(run.state, run.lib, seen.filter.zone ?? 'battlefield')
      .filter((d) => (seen.seat === undefined || d.controller === seen.seat) && matchesObjectFilter(run.state, seen.filter, d, run.you, run.self, filterEnv(run)))].flatMap((d) => d.colors)).size;
  }
  if ('symbols' in q) {
    const color = q.symbols;
    // What was given up is gone: by what it last was (CR 608.2h).
    if (q.of.t === 'bound') return derivedOf(run, q.of)?.manaCost.filter((s) => ('c' in s && s.c === color) || ('options' in s && s.options?.includes(color))).length ?? null;
    return objectsOf(run, q.of).reduce((n, id) => n + (findObject(run.state, id) === undefined ? 0 : forEach(chars(run.state, run.lib, id).manaCost.filter((s) => ('c' in s && s.c === color) || ('options' in s && s.options?.includes(color))).length, findObject(run.state, id))), 0);
  }
  if ('colorsOf' in q) {
    // CR 105.2; a spell that has left the stack is counted as it last was there (CR 608.2h).
    const d = derivedOf(run, q.colorsOf);
    return d ? d.colors.length : null;
  }
  if ('said' in q) return saidNumber(run, q);
  if ('poison' in q) {
    const seat = players(run, q.poison)[0];
    return seat === undefined ? null : run.state.players[seat]?.poison ?? null;
  }
  if ('othersMost' in q) return null;   // Only a condition about one of several players asks (triggers.ts).
  if ('unspentMana' in q) return run.state.players[run.you]?.pool.length ?? null;
  if ('began' in q) return beganNumber(run.state, q, players(run, q.of)[0]);
  if ('lifeOf' in q) {
    const seat = players(run, q.lifeOf)[0];
    return seat === undefined ? null : run.state.players[seat]?.life ?? null;
  }
  if ('mostOfOneType' in q) return mostOfOneType(allChars(run.state, run.lib, 'battlefield').filter((d) => matchesObjectFilter(run.state, q.mostOfOneType, d, run.you, run.self, filterEnv(run))));
  if ('distinctNames' in q) return differentNames(allChars(run.state, run.lib, 'battlefield').filter((d) => matchesObjectFilter(run.state, q.distinctNames, d, run.you, run.self, filterEnv(run))).map((d) => d.name));
  if ('cardTypesIn' in q) return new Set(allChars(run.state, run.lib, 'graveyard').filter((d) => q.cardTypesIn === 'all' || (d.owner === run.you) === (q.cardTypesIn === 'you')).flatMap((d) => d.types).filter((k) => !q.permanent || PERMANENT_TYPES.includes(k))).size;
  if ('countersAmong' in q) return countersAmong(allChars(run.state, run.lib, 'battlefield').filter((d) => matchesObjectFilter(run.state, q.countersAmong, d, run.you, run.self, filterEnv(run))), q.kind);
  if ('countersOn' in q) {
    const d = derivedOf(run, q.countersOn);
    return d ? countersOf(d.counters, q.kind) : null;
  }
  if ('minus' in q) {
    const a = quantity(run, q.minus[0]);
    const b = quantity(run, q.minus[1]);
    return a === null || b === null ? null : q.greater ? Math.max(a, b) : q.abs ? Math.abs(a - b) : a - b;
  }
  if ('asCast' in q) return run.st.asCast?.[JSON.stringify(q.asCast)] ?? null;
  // Of the creatures that died together: worked out as the ability triggered (triggers.ts totalTogether).
  const together = 'totalOf' in q && q.totalOf.t === 'it' ? run.st.bindings['total:' + q.sum] : undefined;
  if (together && 'n' in together) return together.n;
  if ('totalOf' in q) {
    const { sum: what } = q;
    const all = objectsOf(run, q.totalOf);
    return what === 'number' ? tally(all.map((id) => getObject(run.state, id))) : all.map((id) => chars(run.state, run.lib, id)).reduce((sum, d) => sum + forEach(statFor(d, what) ?? 0, d), 0);
  }
  if ('commandersValue' in q && q.pick) { const chosen = run.st.bindings.chosenValue; if (chosen && 'n' in chosen) return chosen.n; }
  if ('commandersValue' in q && q.of) { const whose = players(run, q.of)[0]; return whose === undefined ? 0 : greatestCommander(run.state, run.lib, whose, q.here); }
  if ('playersWho' in q) syncTurnLog(run.state, run.lib);
  if ('startingLife' in q || 'playersWho' in q || 'playerCounters' in q || 'commandersValue' in q || 'yours' in q) return amountAround(run.state, run.lib, q, { controller: run.you, source: run.self, lki: run.st.sourceLki });
  // The fewest cards in any one hand (CR 402.1), as the fewest permanents any one player controls.
  if ('mostOfOpponent' in q && q.fewest && q.mostOfOpponent.zone === 'hand') return Math.min(...[run.you, ...opponentsOf(run.state, run.you)].map((seat) => run.state.zones.hand[seat]?.length ?? 0));
  if ('mostOfOpponent' in q) return mostOfOpponent(run.state, run.you, allChars(run.state, run.lib, 'battlefield').filter((d) => matchesObjectFilter(run.state, q.mostOfOpponent, d, run.you, run.self, filterEnv(run))), q.all, q.fewest);
  if ('mostHappened' in q) { syncTurnLog(run.state, run.lib); return Math.max(0, ...opponentsOf(run.state, run.you).map((seat) => happened(run.state, q.mostHappened, 'you', seat))); }
  if ('devotion' in q || 'kindsAmong' in q || 'party' in q) return amountAround(run.state, run.lib, q, { controller: run.you, source: run.self, lki: run.st.sourceLki });
  if ('commanderColors' in q) return commanderColors(run.state, run.lib, run.you);
  if ('commanderCasts' in q) return q.commanderCasts === 'it' ? castsOfThis(run.state, objectsOf(run, { t: 'it' })[0]) : q.commanderCasts === 'targetPlayer' ? players(run, 'targetPlayer').map((seat) => commanderCasts(run.state, seat))[0] ?? null : commanderCasts(run.state, run.you);
  if ('opponentsWhoCouldNot' in q) return players(run, 'opponentsWhoCouldNot').length;
  if ('poisonOf' in q) { const s = players(run, q.poisonOf)[0]; return s === undefined ? null : run.state.players[s]?.poison ?? 0; }
  if ('playersPoisoned' in q) return opponentsOf(run.state, run.you).filter((s) => (run.state.players[s]?.poison ?? 0) >= q.playersPoisoned).length;
  if ('poisonShortOf' in q) { const s = run.st.targets.flat().flatMap((t) => ('player' in t ? [t.player] : []))[0]; return s === undefined ? 0 : Math.max(0, q.poisonShortOf - (run.state.players[s]?.poison ?? 0)); }
  if ('lifeGap' in q) {
    const two = run.st.targets.map((_t, i) => chosenAt(run, i).flatMap((t) => ('player' in t ? [t.player] : []))).find((seats) => seats.length === 2);
    return two ? Math.abs((run.state.players[two[0] as Seat]?.life ?? 0) - (run.state.players[two[1] as Seat]?.life ?? 0)) : 0;
  }
  if ('poisonOnOpponents' in q) return opponentsOf(run.state, run.you).reduce((n, s) => n + (run.state.players[s]?.poison ?? 0), 0);
  if ('castTypes' in q) return castTypes(run.state, run.you);
  if ('players' in q) {
    if (q.players === 'opponents') return opponentsOf(run.state, run.you).length;
    if (q.players === 'votedApart') return players(run, 'votedApart').length;
    if (q.players === 'attackedThisCombat') return attackedThisCombat(run.state, run.you);
    // CR 506.2: the players being attacked now, each once; planeswalkers and battles are not players.
    const seats = new Set<Seat>();
    for (const a of run.state.turn.combat?.attackers ?? []) if (a.target && 'player' in a.target) seats.add(a.target.player);
    return seats.size;
  }
  if ('targets' in q) return Math.max(0, run.st.targets.reduce((n, ts) => n + ts.length, 0) - 1);
  if ('spent' in q) {
    // CR 106.4, 601.2h: the mana this spell or ability, or the spell its source was, was paid with.
    // "It enters with ... for each color of mana spent to cast it", of a spell just cast.
    const spell = q.of === 'spell' ? objectsOf(run, { t: 'it' })[0] : undefined;
    const units = q.of === 'spell' ? (spell === undefined ? null : findObject(run.state, spell)?.stack?.paid.mana ?? null) : manaSpent(run.state, run.obj, q.of);
    if (q.spent === 'colors') return units === null ? null : colorsAmong(units);
    if (q.from) return units === null ? null : countFrom(run.state, run.lib, units, q.from, run.you);
    return units === null ? null : units.filter((u) => q.spent === 'any' || (q.spent === 'snow' ? u.snow : u.type === q.spent)).length;
  }
  if ('convokers' in q) return run.st.convoked?.length ?? run.obj.stack?.convoked?.length ?? null;
  if ('allCounters' in q || 'landsMaking' in q) return counted(run.state, run.lib, q, run.you, run.self, 0);
  if ('artifactManaSpent' in q) return run.st.paid.mana.filter((u) => u.artifact).length;
  // Said of each permanent a static ability changes (layers.ts), never by an effect.
  if ('timesAttacked' in q || 'ofEach' in q || 'ofSpell' in q) return null;
  if ('opponentsLife' in q) return lifeAmong(run.state, run.you, q);
  if ('devoured' in q) return howManyDevoured((run.self !== null ? findObject(run.state, run.self)?.devoured : undefined) ?? run.st.sourceLki?.devoured, q.devoured);
  const b = run.st.bindings[q.bound];
  // How often its source has mutated, or had when it left (CR 608.2h).
  if (!b && q.bound === 'timesMutated') return (run.self !== null ? findObject(run.state, run.self)?.mutated : undefined) ?? run.st.sourceLki?.mutated ?? 0;
  // "The number of times it was kicked" (CR 702.33c): of this spell, or of the one its source was.
  if (!b && q.bound === TIMES_PAID) {
    if (run.st.kind === 'spell') return timesPaid(run.obj);
    const from = run.self === null ? undefined : findObject(run.state, run.self);
    return from ? timesPaid(from) : run.st.sourceLki?.kicks ?? null;
  }
  return b && 'n' in b ? b.n : null;
}

export const whole = (n: number | null): number | null => (n === null ? null : Math.max(0, Math.floor(n)));

/** The durations that end with the source of the effect, and what else ends them (CR 611.2b); null for any other. */
export function tiedDur(dur: unknown): Pick<ContinuousEffect, 'youControl' | 'sourceTapped'> | null {
  switch (dur) {
    case 'whileSource': return {};
    case 'whileYouControlSource': return { youControl: true };
    case 'whileSourceTapped': return { sourceTapped: true };
    case 'whileYouControlSourceTapped': return { youControl: true, sourceTapped: true };
    default: return null;
  }
}

/** The counter named by "for as long as it has a flood counter on it"; undefined for any other time. */
export const counterOf = (dur: unknown): string | undefined => (typeof dur === 'string' && dur.startsWith('whileCounter:') ? dur.slice('whileCounter:'.length) : undefined);

export function durationOf(run: Run, dur: Duration): EffectDuration {
  if (isLaterWords(dur)) return laterDuration(run.state, run.you, dur);
  // "For as long as you control ~" and "... remains tapped" are stored as whileSource with a mark (tiedDur, addEffect).
  if (dur === 'untilSelfCast' || counterOf(dur) !== undefined) return 'permanent';
  // CR 511.2, 511.3; said after combat, it can last no longer than the turn.
  if (dur === 'untilEndOfCombat') return !['main2', 'ending'].includes(phaseOf(run.state.turn.step)) ? { untilStep: 'endCombat', turn: run.state.turn.number } : 'untilEOT';
  const d = tiedDur(dur) ? 'whileSource' : dur as EffectDuration;
  return d === 'whileSource' && run.self === null ? 'untilEOT' : d;
}

/** Whether what "until ~ leaves the battlefield" or "for as long as you control ~" speaks of is over already (CR 611.2b). */
export function sourceOver(run: Run, dur: unknown): boolean {
  const source = run.self === null ? undefined : findObject(run.state, run.self);
  const tied = tiedDur(dur);
  return source === undefined || source.zone !== 'battlefield' || (tied?.youControl === true && controllerOf(run.state, run.lib, source) !== run.you) || (tied?.sourceTapped === true && !source.status.tapped);
}

export function addEffect(run: Run, layer: ContinuousEffect['layer'], objs: ObjId[], modify: Modification, dur: Duration): void {
  const { state } = run;
  if (objs.length === 0) return;
  const card = dur === 'untilSelfCast' ? objectsAfterCost(run, { t: 'self' }).find((id) => findObject(state, id)?.zone === 'exile') : undefined;
  state.effects.push({
    id: newId(state, 'e', (id) => state.effects.some((e) => e.id === id)),
    layer, timestamp: stamp(state), source: run.self, controller: run.you,
    // CR 611.2c: the set of objects is fixed when the effect begins.
    affected: { locked: [...objs] }, modify, cda: false, duration: durationOf(run, dur), createdTurn: state.turn.number, origin: 'resolved',
    ...(run.self !== null ? tiedDur(dur) ?? {} : {}), ...(card === undefined ? {} : { untilCast: card }), ...(counterOf(dur) === undefined ? {} : { whileCounter: counterOf(dur) as string }),
  });
}

export function addRule(state: GameState, rule: RuleEffect['rule'], objs: ObjId[], controller: Seat, duration: RuleEffect['duration'], goad?: true, tied?: Pick<RuleEffect, 'youControl' | 'sourceTapped' | 'source' | 'inTurnOf'>): void {
  if (objs.length === 0) return;
  state.ruleEffects.push({ id: newId(state, 'r', (id) => state.ruleEffects.some((e) => e.id === id)), rule, objs: [...objs], controller, duration, createdTurn: state.turn.number, ...(goad ? { goad } : {}), ...(tied ?? {}) });
}

/** Moves objects at the same time (CR 608.2c) and returns the new ids of those that arrived. */
/** The batch number of a move that is one of several a loop makes at the same time (events.ts, CR 608.2f); undefined: its own. */
export function momentOf(run: Run, kind: string): number | undefined {
  const { batches } = run.memo;
  return batches === undefined ? undefined : (batches[kind] ??= run.state.eventSeq);
}

/** What is done as a permanent enters is no event that permanent sees (CR 603.6d, 614.12; enterDeed.ts): also where a move waits for an answer. */
export const asItEnters = (run: Run): Partial<MoveRequest> => (run.st.asEnters === undefined ? {} : { asEnters: run.st.asEnters });

export function moveAll(run: Run, ids: readonly ObjId[], to: ZoneName, cause: MoveRequest['cause'], over: Partial<MoveRequest> = {}, own: (id: ObjId) => Partial<MoveRequest> = () => ({})): ObjId[] {
  if (cause === 'discard') over = { by: run.you, ...over };
  const reqs = ids.filter((id) => findObject(run.state, id) !== undefined).map((id) => { const goes = goesTo(run.state, run.lib, id, to); return makeMoveRequest(id, goes, cause, { ...(goes === to ? { ...over, ...own(id) } : {}), ...asItEnters(run) }); });
  if (reqs.length === 0) return [];
  return zones.moveObjects(run.state, run.lib, reqs, momentOf(run, cause + to)).flatMap((r) => (r.k === 'moved' && r.obj !== null ? [r.obj, ...(r.also ?? [])] : []));
}

/** The same for objects that go to different places at the same time, in one event (CR 608.2c): what became of each that arrived, by the id it had. */
export function moveEach(run: Run, moves: readonly { id: ObjId; to: ZoneName; over?: Partial<MoveRequest> }[], cause: MoveRequest['cause']): Map<ObjId, ObjId[]> {
  const there = moves.filter(({ id }) => findObject(run.state, id) !== undefined);
  const reqs = there.map(({ id, to, over }) => { const goes = goesTo(run.state, run.lib, id, to); return makeMoveRequest(id, goes, cause, { ...(goes === to ? over : {}), ...asItEnters(run) }); });
  const results = reqs.length === 0 ? [] : zones.moveObjects(run.state, run.lib, reqs, momentOf(run, cause + there.map((m) => m.to).join()));
  return new Map(results.flatMap((r, i): [ObjId, ObjId[]][] => (r.k === 'moved' && r.obj !== null ? [[there[i]?.id as ObjId, [r.obj, ...(r.also ?? [])]]] : [])));
}

export const topOf = (state: GameState, seat: Seat, n: number): ObjId[] => (n <= 0 ? [] : zoneList(state, 'library', seat).slice(-n).reverse());

/** Lets a seat see cards it is looking at (CR 701.20e), and says so, which also makes the action final. A card in a hand is seen only until the resolution is over (CR 701.20a, hidden.ts). */
export function showTo(state: GameState, ids: readonly ObjId[], to: Seat[] | 'all'): void {
  if (ids.length === 0) return;
  for (const id of ids) {
    const o = getObject(state, id);
    if (o.zone === 'hand') showInHand(state, id, to);
    else if (to === 'all') o.revealedTo = 'all';
    else if (o.revealedTo !== 'all') o.revealedTo = [...new Set([...o.revealedTo, ...to])];
  }
  emit(state, to === 'all' ? 'public' : to, { k: 'reveal', to, objs: [...ids] });
}

export const chosenOf = (answers: Answer[] | null, k: number): ObjId[] => {
  const a = answers?.[k];
  return a && a.k === 'chooseObjects' ? a.objs : [];
};

/** A few words for a prompt about a group of instructions. */
export function describe(e: EffectIR): string {
  const words: Record<string, string> = {
    timeTravel: 'time travel', gainSuspend: 'give it suspend', haunt: 'exile it haunting a creature', cipher: 'exile it encoded on a creature', turnFace: 'turn it face up or face down', peek: 'look at a face-down permanent',
    setLife: 'set the life total', draw: 'draw', discard: 'discard', mill: 'mill', scry: 'scry', surveil: 'surveil', gainLife: 'gain life', loseLife: 'lose life', keepOnly: 'choose what each player keeps and sacrifice the rest', lifeToCreatures: "make each life total the number of that player's creatures",
    damage: 'deal damage', destroy: 'destroy', regenerate: 'regenerate', exile: 'exile', sacrifice: 'sacrifice', playerSacrifices: 'sacrifice', returnToHand: 'return to hand',
    move: 'move a card', tap: 'tap', untap: 'untap', counters: 'put or remove counters', token: 'create a token', pump: 'change power and toughness',
    flipEach: 'flip the coins', randomCounter: 'put the counter', orWalker: 'deal the damage', backAfterwards: 'say what becomes of the spell', copyOfTargeted: 'create a token copy', asideToo: 'put the exiled spell with them', copyEvery: 'copy what is on the stack', exileUnlike: 'exile permanents', ownAndLesser: 'say which cards may be played', counterPerColor: 'put counters for each color', copySummed: 'create a token copy', mirror: 'say what the next ones enter as copies of', passAround: 'pass permanents to the left or right', rollOff: 'each player rolls a die',
    exileUpToTotal: 'exile cards one after another', doubleX: 'double the value of X', adaptsFresh: 'let it adapt once more', noteMana: 'note the mana spent', edgeCard: 'return the card', eachNames: 'each player chooses', friendOrFoe: 'choose friend or foe', side: 'say who is meant', redirect: 'damage is dealt to that creature instead', ownerTucks: 'put it on the top or bottom of its owner\'s library', grant: 'grant an ability', control: 'gain control', exchangeControl: 'exchange control', exchangeLife: 'exchange life totals', exchangeZones: 'exchange two zones', windUp: 'put counters', losesMana: 'lose unspent mana', behold: 'behold something', fight: 'fight', flip: 'flip a coin', roll: 'roll a die', chooseValue: 'make a choice', proliferate: 'proliferate', prevent: 'prevent damage', goad: 'goad', phaseOut: 'phase a permanent out', ownerMayCast: 'let its owner cast it', wheel: 'discard and draw', unattach: 'unattach', exiledToGrave: 'put an exiled card into a graveyard', collectTops: 'exile the top cards', colorShield: 'choose a color to guard with', grantRebound: 'give that spell rebound', searchTheirs: "search another player's cards", uncounterable: 'keep that spell from being countered', splitCopy: 'leave a smaller copy behind', blightToll: 'take a toll for each blight counter', transformIfAllBent: 'transform after all four bendings', returnPaidWith: 'return the cards exiled to make it when it leaves', warpExile: 'exile it until it is cast again', pair: 'pair creatures', animate: 'return the enchanted card', vault: 'look through the top of your library', hold: 'remember it', exileUntilAlike: 'exile cards from the top of a library', keptForLife: 'pay life or put cards back', tradeWithYard: 'trade a permanent for a card in a graveyard', takeFromExile: 'put cards from exile onto the battlefield', xOfExiled: 'fix X', search: 'search a library', shuffle: 'shuffle', shuffleInto: 'shuffle a permanent into a library', becomeCopy: 'become a copy', myriad: 'make the myriad tokens', addMana: 'add mana',
    outside: 'bring in a card from outside the game', modal: 'choose a mode', choosePlayer: 'choose a player', changeTarget: 'change a target', newTargets: 'choose new targets', revealCards: 'reveal cards', keepOnePerColor: 'keep a card of each color', opponentSplits: 'search for lands', temptingLands: 'search for lands', threeOffers: 'each opponent makes a choice', threeGifts: 'choose three players', spreadCounters: 'share out counters', tapByControl: 'tap or untap permanents', vote: 'have each player vote', enterWith: 'have it enter with counters', eachDoes: 'have each player do something', eachOne: 'do something for each of them', chooses: 'have a player choose', may: 'an optional part', delayed: 'something later', attach: 'attach', counter: 'counter a spell', pay: 'pay a cost',
    loseGame: 'a player loses the game', winGame: 'a player wins the game', playerRule: 'change what players may do',
    combatRule: 'change how a creature may attack or block', becomeBlocked: 'make an attacker blocked',
    dig: 'look at the top cards of a library', look: 'look at cards', revealUntil: 'reveal cards from the top of a library', impulse: 'exile the top cards of a library', mayCast: 'let a card be cast', castNow: 'cast a card', putRest: 'put the rest away', piles: 'separate cards into piles', hideaway: 'hide a card away', dealOut: 'look at the top cards of a library', handOut: 'give each opponent one of them', copySpell: 'copy a spell', cascade: 'cascade', rule: 'change what a permanent may do', designate: 'mark a permanent', flipOver: 'flip it', transform: 'transform', cloak: 'cloak a card', reselect: 'choose what a creature attacks', ringTempts: 'the Ring tempts you', meld: 'meld cards', if: 'check a condition',
  };
  const parts = e.steps.map((s) => (s.op === 'manual' ? s.text
    // Which token, so that a choice between two of them can be told apart ("a Food token or a Treasure token").
    : s.op === 'token' && s.spec.predefined !== undefined ? 'create ' + (/^[AEIOU]/.test(s.spec.predefined) ? 'an ' : 'a ') + s.spec.predefined + ' token'
    : words[s.op] ?? s.op));
  return parts.join(', then ') || 'do nothing';
}

/**
 * "Its controller may sacrifice it. If they don't, ~ deals 5 damage to that player": "that player" is the one who was
 * offered it, where the event or the instructions before have named nobody else.
 */
export function ofThem(run: Run, who: PlayerRef, seat: Seat, steps: readonly QStep[]): QStep[] {
  if ((who !== 'controllerOfIt' && who !== 'ownerOfIt') || run.st.bindings.player !== undefined || !/"thatPlayer"|"name":"player"/.test(JSON.stringify(steps))) return [...steps];
  return [{ op: '_player', binding: { player: seat } }, ...steps, { op: '_player', binding: null }];
}

/**
 * "Its controller may put a +1/+1 counter on ~, then draw a card": all of it is done by the one player who was offered it
 * (CR 608.2c, 608.2d). An instruction on the way may make something else "it", so they are "that player" while it is done.
 */
export function byWhoWasOffered(run: Run, who: PlayerRef, seat: Seat, steps: readonly StepIR[]): QStep[] {
  const words = JSON.stringify(steps);
  if (steps.length < 2 || (who !== 'controllerOfIt' && who !== 'ownerOfIt' && who !== 'thatOrController') || /"thatPlayer"|"name":"player"/.test(words)) return [...steps];
  const told = words.replace(new RegExp('"(who|under)":"' + who + '"', 'g'), '"$1":"thatPlayer"');
  if (told === words) return [...steps];
  return [{ op: '_player', binding: { player: seat } }, ...(JSON.parse(told) as StepIR[]), { op: '_player', binding: run.st.bindings.player ?? null }];
}

/** What f finds while "that player" is this one. */
export function speakingOf<T>(run: Run, seat: Seat, f: () => T): T {
  const { bindings } = run.st;
  const had = bindings.player;
  bindings.player = { player: seat };
  const out = f();
  if (had === undefined) delete bindings.player; else bindings.player = had;
  return out;
}
