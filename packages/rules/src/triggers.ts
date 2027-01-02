// Triggered abilities (CR 603): finding what triggered, and putting it on the stack.
//
// Stage 1 item E. collect() reads the events since state.triggerCursor and matches each against
// the triggered abilities given as IR data (TriggerIR in ir.ts), the delayed triggers in
// state.delayed and the built-in rule triggers (none in Stage 1). putPendingTriggers() puts
// what triggered on the stack in APNAP order, asking a player with two or more to order them.
//
// Which objects see an event (CR 603.2, 603.6a, 603.10a): an ability triggers if its source was
// on the battlefield right after the event, or, for a leaves-the-battlefield event, right
// before it. collect() runs after a whole action, so it rebuilds that from the events: an
// object that entered later in the batch did not see earlier events, and an object that left
// later in the batch is read from the last known information its zone event carries. Objects
// that leave the battlefield with the same batch number on their zone events (one
// zones.moveObjects call) left at the same time and see each other leave.
import { expandKeywords } from './builtin.js';
import { extraTriggers, roomsAgain, triggerStopped } from './replace.js';
import { auraInYard } from './auraYard.js';
import { hasBlessing, hasStory } from './blessing.js';
import { TIMES_PAID, onlyIfPaid, paidKeyword } from './copyKeywords.js';
import { castBy, castFromZone, enteredFrom } from './castRecord.js';
import { emblemCandidates } from './emblems.js';
import { eventPlayerIs } from './enchantPlayer.js';
import { attackingPlayer, monarchOf, monarchTriggers, playerIs } from './monarch.js';
import { castHow } from './foretell.js';
import { ask, makePrompt, pushTask, takeAnswer, takeAnswers } from './agenda.js';
import { nextAim, opponentAims, takeAim } from './aims.js';
import type { FilterEnv } from './filterMore.js';
import { countersAmong, countersOf, hasMore, matchesMore, mostOfOpponent, statFor } from './filterMore.js';
import { announceTargets, effectSteps, enoughModes, markDeadModes, modalMax, modeTexts, namedReqs, spokenPlayer, suggestedModes, targetCandidates, targetReqs } from './casting.js';
import * as characteristics from './characteristics.js';
import { namedWords } from './ownWords.js';
import { ENLISTED } from './enlist.js';
import { clone } from './clone.js';
import { announcedReqs, applyDivision, divisionPrompt } from './division.js';
import type { Modal } from './modes.js';
import { modalsOf, modesFor, nextList, settleModes } from './modes.js';
import { randomModes } from './random.js';
import type { AnswerChecker, TriggersModule } from './contracts.js';
import type { GameEvent } from './events.js';
import { emit, eventsSince } from './events.js';
import type { AbilityIR, AbilityOf, CauseEv, Comparison, ConditionIR, Confidence, EffectIR, ObjectFilter, Quantity, TargetReq, TriggerIR, KeywordAbilityName } from './ir.js';
import { EXPLOITED_STAT, countsMoved, dataSpan, dealsAny, minConfidence, worksIn } from './ir.js';
import { CLASH_WON } from './text/grammar/chanceWords.js';
import type { CardLibrary } from './library.js';
import { libraryFacts } from './library.js';
import type { TriggerOption } from './prompts.js';
import { howManyDevoured, mostOfOneType } from './creatureTypes.js';
import type { Binding, Derived, GameObject, GameState, ManaUnit, ObjId, PendingTrigger, Seat, Target, TaskOf, ZoneName } from './state.js';
import { ANNOUNCED_X, countersOnPlayers, partOf, happened, happenedLastTurn, howMany, MAX_BATTLEFIELD, mostOfAName, opponentsOf, phaseOf, readTurnLog, sinceLastUpkeep, tally, whereIs, turnLog, yourNumber } from './state.js';
import { countFrom, spentFrom } from './spent.js';
import type { Share } from './swarm.js';
import { addShares, doing, doneForAll, forEach, loosenTargets, OF_SUBJECT, onlyThose, MAX_SWARM, MAX_SWARM_TRIGGERS, separate, setMany } from './swarm.js';
import { commanderColors } from './commander.js';
import { castsOfThis, commanderCasts, devotion, greatestCommander } from './statics.js';
import {
  apnapOrder, countersOn, findObject, hasKeyword, hasSubtype, hasSupertype, hasType, isPlaying, makeMoveRequest, playerOf,
} from './state.js';
import { ownedTogether } from './meld.js';
import { newId, nextInt } from './rng.js';
import { seatWord } from './turnOrder.js';
import { moreMatches } from './triggerMore.js';
import * as zones from './zones.js';
import { firstTargets } from './targetChoice.js';
import { paidForInstance, wasGifted, paidExtra, timesPaid, wasKicked } from './kicker.js';
import { attackedThisCombat, beganNumber, crimeAgainst, isPrime, factPlayers, firstIntoGraveyard, limitLeft, noModeLeft, noteEntered, noteModes, noteMore, noteTriggered, nthRange, plain, timesTargeted, turnFact, turnedObjects } from './turnFacts.js';
import { castTypes, kindsAmong, partySize, PERMANENT_TYPES } from './kinds.js';
import { dungeonTriggers, hasCompleted, initiativeOf } from './dungeons.js';
import { radTriggers } from './rads.js';
import { speedTriggers } from './speed.js';

/** Whether that ability of it is a ward ability (CR 702.21a). */
const isWard = (d: Derived | null, index: number | null): boolean => { const from = index === null ? undefined : d?.abilities[index]?.origin; return from?.k === 'rule' && from.rule === 'ward'; };

// ---------------------------------------------------------------------------------------------
// Matching
// ---------------------------------------------------------------------------------------------

/** Who and what an ability is evaluated for: its controller and its source (for "you", "another", "~"). */
/** lki: the source as it last was, for a source that is gone (CR 603.10a, 608.2h). */
interface Ctx {
  /** The X of the spell the event or the ability on the stack is about, when the caller knows (CR 107.3k, 107.3m). */
  x?: number;
  controller: Seat; source: ObjId | null; lki?: Derived | null;
  /** Lets a filter ask about other objects (filterMore.ts): what is attached, how "~" compares. */
  lib?: CardLibrary;
  /** Inside a 'forPlayer' condition: the player looked at, who "that player" is there. */
  that?: Seat;
  /** The defending player of the event or of the resolving ability, when the caller knows (CR 506.2). */
  defender?: Seat;
  /** What the event was about ("it" in an intervening "if": "if its mana value is ..."), when the caller knows. */
  it?: Derived | null;
  /** The player the event was about ("that player"), when the caller knows. */
  player?: Seat;
  /** How much mana the spell of a cast event was cast with. */
  mana?: number;
  /** How often what the event was about was kicked ("if it was kicked twice", CR 702.33c). */
  paid?: number;
}

/** The mana the spell of the event, or the spell the source was, was cast with (CR 601.2h); null when nobody can say any more. */
function paidFor(state: GameState, of: 'source' | 'spell', ctx: Ctx): readonly ManaUnit[] | null {
  if (of === 'spell') return (ctx.it ? findObject(state, ctx.it.id)?.stack?.paid.mana : undefined) ?? null;
  const src = ctx.source === null ? undefined : findObject(state, ctx.source);
  return src ? src.castMana ?? [] : null;
}

/**
 * What "it" is for an ability on the stack, for its intervening "if" as it resolves (CR 603.4): a
 * permanent that left as it last was on the battlefield (CR 603.10a, 608.2h); undefined when nothing
 * is bound or it is gone.
 */
export function itOf(state: GameState, lib: CardLibrary, bindings: Readonly<Record<string, Binding>>): Derived | undefined {
  const { it, itLki } = bindings;
  if (itLki && 'lki' in itLki && itLki.lki.zone === 'battlefield') return itLki.lki;
  if (!it || !('obj' in it)) return undefined;
  if (findObject(state, it.obj)) return characteristics.chars(state, lib, it.obj);
  // It entered, or was cast, and has gone since: as it last was where the ability found it.
  for (let i = state.events.length - 1; i >= 0; i--) {
    const b = state.events[i]?.e;
    if (b?.k === 'zone' && b.old === it.obj) return b.lki;
  }
  return undefined;
}

export function compare(a: number, cmp: Comparison, b: number): boolean {
  switch (cmp) {
    case '<': return a < b;
    case '<=': return a <= b;
    case '=': return a === b;
    case '>=': return a >= b;
    case '>': return a > b;
    case '!=': return a !== b;
  }
}

/** Whether an object, as d describes it, matches a filter (ir.ts ObjectFilter), relative to ctx. */
export function matchesFilter(state: GameState, f: ObjectFilter, d: Derived, ctx: Ctx, lib: CardLibrary | undefined = ctx.lib): boolean {
  if (f.zone && d.zone !== f.zone) return false;
  if (f.types && !f.types.some((t) => hasType(d, t))) return false;
  if (f.allTypes && !f.allTypes.every((t) => hasType(d, t))) return false;
  if (f.subtypes && !f.subtypes.some((s) => hasSubtype(d, s))) return false;
  if (f.allSubtypes && !f.allSubtypes.every((s) => hasSubtype(d, s))) return false;
  if (f.supertypes && !f.supertypes.some((s) => hasSupertype(d, s))) return false;
  if (f.colors && !f.colors.some((c) => d.colors.includes(c))) return false;
  if (f.colorless && d.colors.length > 0) return false;
  if (f.controller === 'you' && d.controller !== ctx.controller) return false;
  if (f.controller === 'opponent' && d.controller === ctx.controller) return false;
  // Only a spell or ability on the stack knows who "defending player" and "that player" are; a
  // 'forPlayer' condition says who "that player" is while it looks at each player.
  if (f.controller === 'defendingPlayer' || f.controller === 'controllerOfIt' || (f.controller === 'thatPlayer' && (ctx.that === undefined || d.controller !== ctx.that))) return false;
  if (f.tapped !== undefined && d.tapped !== f.tapped) return false;
  if (f.other && d.id === ctx.source) return false;
  if (f.nameIsSelf && d.id !== ctx.source) return false;
  if (f.token !== undefined && (d.kind === 'token') !== f.token) return false;
  if (f.commander !== undefined && d.commander !== f.commander) return false;
  if (f.owner === 'thatPlayer') return false;
  if (f.owner === 'you' && (state.objects[d.id]?.owner ?? d.owner) !== ctx.controller) return false;
  if (f.keyword && !hasKeyword(d, f.keyword)) return false;
  if (f.plain && d.abilities.length > 0) return false;   // CR 113.3
  if (f.name !== undefined && d.name !== f.name) return false;
  const combat = state.turn.combat;
  if (f.attacking !== undefined && ((combat?.attackers.some((a) => a.id === d.id) ?? false) || d.leftAttacking === true) !== f.attacking) return false;
  if (f.blocked !== undefined && combat?.attackers.find((a) => a.id === d.id)?.blocked !== f.blocked) return false;   // CR 509.1h
  if (f.blocking !== undefined && ((combat?.blockers.some((b) => b.id === d.id) ?? false) || d.leftBlocking === true) !== f.blocking) return false;
  if (f.power && (d.power === null || !compare(d.power, f.power[0], f.power[1]))) return false;
  if (f.toughness && (d.toughness === null || !compare(d.toughness, f.toughness[0], f.toughness[1]))) return false;
  if (f.manaValue && !compare(d.manaValue, f.manaValue[0], f.manaValue[1])) return false;
  if (f.not && matchesFilter(state, f.not, d, ctx, lib)) return false;
  // Counters, damage, attachments, combat and comparisons with another object (filterMore.ts).
  if (hasMore(f) && !matchesMore(state, f, d, ctx.source, moreEnv(state, lib, ctx), (g, o = d) => matchesFilter(state, g, o, ctx, lib), ctx.controller)) return false;
  return true;
}

/** What a filter of a trigger or a condition may ask about besides the object: "~" as it is or last was, and what it is attached to. */
function moreEnv(state: GameState, lib: CardLibrary | undefined, ctx: Ctx): FilterEnv {
  return {
    ...(lib ? { lib, amount: (q: Quantity) => quantity(state, lib, q, ctx) } : {}),
    look: (ref) => {
      // What the event was about ("at least five other Mountains": other than the one that entered), as it is or last was.
      if (ref.t === 'it') return ctx.it ?? null;
      if (ctx.source === null) return null;
      const src = findObject(state, ctx.source);
      if (ref.t === 'self') return src && lib ? characteristics.chars(state, lib, ctx.source) : ctx.lki ?? null;
      if ((ref.t === 'enchanted' || ref.t === 'equipped') && lib) {
        const to = src ? src.attachedTo : ctx.lki?.attachedTo ?? null;
        return to && 'obj' in to && findObject(state, to.obj) ? characteristics.chars(state, lib, to.obj) : null;
      }
      return null;
    },
  };
}

/**
 * The bindings a trigger takes from its event. An ability that asks which of its caster's spells
 * this turn the spell was ("if it's the third spell you've cast this turn") gets that number as
 * 'castNth', fixed as it triggers (CR 603.4 looks at the event, not at what was cast since).
 */
/** The binding of how much mana the spell of a cast trigger was cast with. */
export const CAST_MANA = 'castMana';

/** Whether an intervening "if" asks for X itself ("if X is 5 or more"). */
const condOfX = (c: ConditionIR | undefined): boolean => c?.c === 'compare' && typeof c.a === 'object' && 'x' in c.a;

function castBindings(fact: { ev: TriggerIR['ev']; subject?: Derived | null; aimedAt?: number; nth?: number; before?: number; words?: number; paid?: number; mana?: number; x?: number; attackedOf?: Seat | null; struck?: { player: Seat } | { obj: ObjId }; bindings: Record<string, Binding> }, ir: AbilityOf<'triggered'>): Record<string, Binding> {
  const out = clone(fact.bindings);
  const reads = bindingsRead(ir.effect);
  // "At the beginning of your upkeep, ... target opponent ... that player ...": no card calls you "that player", so it is the one targeted or chosen.
  // "Whenever you cast a spell, ~ deals 2 damage to target player. That player discards a card": neither is it you there (CR 608.2c).
  if (ir.when.whose === 'your' && (fact.ev === 'step' || (!ir.when.causedBy && ir.when.turn !== 'notYours' && JSON.stringify(ir.effect).includes('"what":"player"')))) delete out.player;
  // CR 701.37c, 702.37f, 702.168e: X of another ability of the card is the one chosen as its cost was paid; so of cycling (text/linkedX.ts).
  if ((fact.ev === 'discards' || fact.ev === 'becomesMonstrous' || fact.ev === 'turnedFaceUp') && reads.has(ANNOUNCED_X)) out[ANNOUNCED_X] = { n: fact.x ?? 0 };
  // "Deals 1 damage to the player or planeswalker it's attacking": as it was declared, also when it has left combat since (CR 608.2h). A battle is neither.
  if (fact.ev === 'attacks' && fact.struck && reads.has('attacked') && ('player' in fact.struck || typeof fact.attackedOf === 'number')) out.attacked = clone(fact.struck);
  if (fact.ev !== 'cast' && fact.ev !== 'enters') return out;
  // "with one or more targets, draw that many cards": how many it was cast with.
  if (ir.when.aimed) out.amount = { n: fact.aimedAt ?? 0 };
  // "With mana value equal to the number of ... , ~ deals that much damage": the number the two share.
  if (ir.when.filter?.manaValueVs?.cmp === '=' && reads.has('amount')) out.amount = { n: fact.subject?.manaValue ?? 0 };
  // "With one or more blue mana symbols in its mana cost, create that many": how many of them (CR 202.1).
  const symbol = fact.ev === 'cast' ? ir.when.filter?.trait?.symbol : undefined;
  if (symbol !== undefined && reads.has('amount')) out.amount = { n: (fact.subject?.manaCost ?? []).filter((s) => JSON.stringify(s).includes('"' + symbol + '"')).length };
  // Storm (CR 702.40a): the spells cast before it this turn, fixed as it triggers; copies are not cast and never counted.
  if (fact.ev === 'cast' && fact.before !== undefined && reads.has('castBefore')) out.castBefore = { n: fact.before };
  if (fact.ev === 'cast' && fact.nth !== undefined && reads.has('castNth')) out.castNth = { n: fact.nth };
  // The words of power a Shout was cast with, fixed as it triggers.
  if (fact.ev === 'cast' && reads.has('castWords')) out.castWords = { n: fact.words ?? 0 };
  // "The amount of mana spent to cast that spell" (CR 601.2h), fixed as it triggers.
  if (fact.ev === 'cast' && (reads.has(CAST_MANA) || JSON.stringify(ir.ifCond ?? null).includes('"' + CAST_MANA + '"'))) out[CAST_MANA] = { n: fact.mana ?? 0 };
  // CR 107.3k, 107.3m: X in "when you cast this spell" and "when ~ enters" is the X announced for that spell;
  // so it is in "whenever you cast a spell with {X} in its mana cost" (CR 107.3e).
  if (fact.x !== undefined && (ir.when.filter?.nameIsSelf || ofXSpell(fact, ir.when)) && (reads.has(ANNOUNCED_X) || condOfX(ir.ifCond))) out[ANNOUNCED_X] = { n: fact.x };
  // Squad and replicate (CR 702.157a, 702.56a): copies of copies, which paid nothing, are none.
  if (reads.has(TIMES_PAID) || JSON.stringify(ir.ifCond ?? null).includes('"' + TIMES_PAID + '"')) out[TIMES_PAID] = { n: fact.paid ?? 0 };
  return out;
}

/** Whether the event is the cast of a spell the ability describes as one with {X} in its mana cost: its X is then that spell's (CR 107.3e). */
const ofXSpell = (fact: { ev: TriggerIR['ev'] }, when: TriggerIR): boolean => fact.ev === 'cast' && when.filter?.xCost === true;

/** Who "that player" is for an ability on the stack: the player its event was about, else who controls (or last controlled) "it". */
export function playerOfEvent(bindings: Readonly<Record<string, Binding>>, it: Derived | undefined): Seat | undefined {
  const p = bindings.player;
  return p && 'player' in p ? p.player : it?.controller;
}

/** Remembered per effect of the library, which is frozen and shared: a constant of the card, never game state. */
const READS = new WeakMap<object, ReadonlySet<string>>();

/** The names of the bindings an effect reads anywhere in it ({ bound: 'castNth' } and the like). */
export function bindingsRead(effect: EffectIR): ReadonlySet<string> {
  const known = READS.get(effect);
  if (known) return known;
  const names = new Set<string>();
  const walk = (v: unknown): void => {
    if (typeof v !== 'object' || v === null) return;
    if (Array.isArray(v)) { for (const x of v) walk(x); return; }
    for (const [k, x] of Object.entries(v)) {
      if ((k === 'bound' && typeof x === 'string') || (k === 'name' && x === 'attacked')) names.add(x);
      else if ((k === 'x' && x === true) || k === 'manaValueX') names.add(ANNOUNCED_X);   // ("with mana value X or less", CR 107.3m)
     
      else walk(x);
    }
  };
  walk(effect);
  if (Object.isFrozen(effect)) READS.set(effect, names);
  return names;
}

/** "your", "opponent" or "each" (the default), for the player an event concerns. */
function whoseOk(whose: TriggerIR['whose'], player: Seat, ctx: Ctx): boolean {
  if (whose === 'your') return player === ctx.controller;
  if (whose === 'opponent') return player !== ctx.controller;
  return true;
}

/** A number, or null when it cannot be worked out at trigger time. */
export function quantity(state: GameState, lib: CardLibrary, q: Quantity, ctx: Ctx): number | null {
  if (typeof q === 'number') return q;
  if ('x' in q) return ctx.x ?? null;
  if ('xFrom' in q) return ctx.x === undefined ? null : quantity(state, lib, ctx.x >= q.xFrom ? q.then : q.otherwise, ctx);
  if ('count' in q && q.sameName) return mostOfAName(characteristics.countedChars(state, lib, q.count.zone ?? 'battlefield').filter((d) => matchesFilter(state, q.count, d, ctx, lib)));
  if ('count' in q) return zoneMatching(state, lib, q.count, ctx);
  if ('countersAmong' in q) return countersAmong(characteristics.allChars(state, lib, 'battlefield').filter((d) => matchesFilter(state, q.countersAmong, d, ctx, lib)), q.kind);
  if ('turned' in q) return turnedCount(state, lib, q, ctx, ctx.it?.id);
  if ('poison' in q) return q.poison === 'you' ? playerOf(state, ctx.controller).poison : q.poison === 'thatPlayer' && ctx.that !== undefined ? playerOf(state, ctx.that).poison : null;
  if ('unspentMana' in q) return playerOf(state, ctx.controller).pool.length;
  if ('playerCounters' in q && q.of === 'all') return countersOnPlayers(state, q.playerCounters);
  if ('playerCounters' in q) return q.of === 'thatPlayer' && ctx.that === undefined ? null : playerOf(state, q.of === 'you' ? ctx.controller : ctx.that as Seat).counters[q.playerCounters] ?? 0;
  if ('yours' in q) return yourNumber(state, ctx.controller, q.yours);
  if ('commandersValue' in q) return greatestCommander(state, lib, ctx.controller, q.here);
  if ('began' in q) return beganNumber(state, q, q.of === 'you' ? ctx.controller : ctx.that);
  if ('lifeOf' in q) return q.lifeOf === 'you' ? playerOf(state, ctx.controller).life : q.lifeOf === 'defendingPlayer' && ctx.defender !== undefined ? playerOf(state, ctx.defender).life : q.lifeOf === 'thatPlayer' && ctx.that !== undefined ? playerOf(state, ctx.that).life : null;
  // The mana the spell of the event was cast with; or, of "when ~ enters", the spell the source was (spent.ts).
  if ('devoured' in q) return howManyDevoured((ctx.source === null ? undefined : findObject(state, ctx.source)?.devoured) ?? ctx.lki?.devoured, q.devoured);
  if ('bound' in q && q.bound === 'timesMutated') return (ctx.source === null ? undefined : findObject(state, ctx.source)?.mutated) ?? ctx.lki?.mutated ?? 0;
  // "If it was kicked twice": as the event or the ability it triggered has it (castBindings), else of its source, or of that as it last was (CR 702.33c, 608.2h).
  if ('bound' in q && q.bound === TIMES_PAID) { const o = ctx.source === null ? undefined : findObject(state, ctx.source); return ctx.paid ?? (o ? timesPaid(o) : ctx.lki?.kicks ?? 0); }
  if ('bound' in q) return q.bound === CAST_MANA ? ctx.mana ?? null : null;
  if ('spent' in q && q.of !== 'this' && q.from) { const units = paidFor(state, q.of, ctx); return units && countFrom(state, lib, units, q.from, ctx.controller); }
  if ('spent' in q && q.of !== 'this' && q.spent !== 'colors') return paidFor(state, q.of, ctx)?.filter((u) => q.spent === 'any' || (q.spent === 'snow' ? u.snow : u.type === q.spent)).length ?? null;
  if ('half' in q) {
    const v = quantity(state, lib, q.half, ctx);
    return v === null ? null : partOf(q, v);
  }
  if ('times' in q) {
    const n = quantity(state, lib, q.of, ctx);
    return n === null ? null : n * q.times;
  }
  if ('minus' in q) {
    const [a, b] = q.minus.map((x) => quantity(state, lib, x, ctx));
    return a === null || b === null || a === undefined || b === undefined ? null : q.greater ? Math.max(a, b) : q.abs ? Math.abs(a - b) : a - b;
  }
  if ('damageOn' in q) return q.damageOn.t === 'self' && ctx.source !== null ? readTurnLog(state)?.taken?.[ctx.source] ?? 0 : q.damageOn.t === 'it' && ctx.it ? readTurnLog(state)?.taken?.[ctx.it.id] ?? 0 : null;
  if ('total' in q && q.also) {
    const { also, ...one } = q;
    const [a, b] = [quantity(state, lib, one, ctx), quantity(state, lib, { ...one, of: also }, ctx)];
    return a === null || b === null ? null : one.greatest ? Math.max(a, b) : a + b;
  }
  if ('total' in q) {
    if (q.of.controller === 'defendingPlayer' || q.of.controller === 'thatPlayer' || q.of.controller === 'controllerOfIt') return null;
    const each = characteristics.countedChars(state, lib, q.of.zone ?? 'battlefield').filter((d) => matchesFilter(state, q.of, d, ctx, lib));
    return q.greatest ? Math.max(...(each.length === 0 ? [0] : each.map((d) => statFor(d, q.total)))) : each.reduce((n, d) => n + forEach(statFor(d, q.total), d), 0);
  }
  if ('cards' in q) return q.of === 'you' ? state.zones[q.cards][ctx.controller]?.length ?? 0 : q.of === 'thatPlayer' && ctx.that !== undefined ? state.zones[q.cards][ctx.that]?.length ?? 0 : null;
  if ('turnEvents' in q) return eventsThisTurn(state, lib, q.turnEvents, ctx);
  if ('happened' in q) return q.who === 'thatPlayer' && ctx.that !== undefined ? happened(state, q.happened, 'you', ctx.that) : (q.who === 'thatPlayer' || q.who === 'enchantedPlayer') ? null : happened(state, q.happened, q.who, ctx.controller);
  if ('castTypes' in q) return castTypes(state, ctx.controller);
  if ('players' in q && q.players === 'opponents') return opponentsOf(state, ctx.controller).length;
  if ('players' in q && q.players === 'attackedThisCombat') return attackedThisCombat(state, ctx.controller);
  // CR 508.1b: the players being attacked, each once ("target creature card with mana value X or less", as the target is chosen).
  if ('players' in q && q.players === 'attacked') return new Set((state.turn.combat?.attackers ?? []).flatMap((a) => (a.target && 'player' in a.target ? [a.target.player] : []))).size;
  if ('mostOfOneType' in q) return mostOfOneType(characteristics.allChars(state, lib, 'battlefield').filter((d) => matchesFilter(state, q.mostOfOneType, d, ctx, lib)));
  if ('mostOfOpponent' in q) return mostOfOpponent(state, ctx.controller, characteristics.allChars(state, lib, 'battlefield').filter((d) => matchesFilter(state, q.mostOfOpponent, d, ctx, lib)), q.all, q.fewest);
  if ('mostHappened' in q) return Math.max(0, ...opponentsOf(state, ctx.controller).map((seat) => happened(state, q.mostHappened, 'you', seat)));
  if ('startingLife' in q) return state.settings.startingLife + q.startingLife;
  if ('playersWho' in q) {
    // "Who were dealt combat damage this turn", "who lost life this turn" is over and done: a player who has left the game
    // since is still one of them (CR 800.4i). What asks how a player is now, or what one did not do, is about those still in it.
    const w = q.playersWho;
    const past = (w.c === 'turnFact' && w.fact.k === 'wasDealtBy') || (w.c === 'happened' && !w.n?.[0].startsWith('<'));
    const vs = Array.from({ length: state.seats }, (_, s) => s as Seat).filter((s) => (past || isPlaying(state, s)) && (q.among === 'all' || s !== ctx.controller)).map((s) => condition(state, lib, q.playersWho, { ...ctx, that: s }));
    return vs.includes(null) ? null : vs.filter((v) => v === true).length;
  }
  if ('othersMost' in q) {
    const vs = ctx.that === undefined ? [null] : apnapOrder(state).filter((s) => isPlaying(state, s) && s !== ctx.that).map((s) => quantity(state, lib, q.othersMost, { ...ctx, that: s }));
    // With nobody else left there is nobody to have as much.
    return vs.includes(null) ? null : Math.max(-Infinity, ...(vs as number[]));
  }
  if ('poisonOnOpponents' in q) return opponentsOf(state, ctx.controller).reduce((n, s) => n + (state.players[s]?.poison ?? 0), 0);
  if ('devotion' in q) return devotion(state, lib, ctx.controller, q.devotion, undefined, q.also);
  if ('kindsAmong' in q) return kindsAmong(q.kind, characteristics.countedChars(state, lib, q.kindsAmong.zone ?? 'battlefield').filter((d) => matchesFilter(state, q.kindsAmong, d, ctx, lib)));
  if ('party' in q) return partySize(characteristics.allChars(state, lib, 'battlefield').filter((d) => d.controller === ctx.controller && d.types.includes('creature')));
  if ('cardTypesIn' in q) return new Set(characteristics.allChars(state, lib, 'graveyard').filter((d) => q.cardTypesIn === 'all' || (d.owner === ctx.controller) === (q.cardTypesIn === 'you')).flatMap((d) => d.types).filter((k) => !q.permanent || PERMANENT_TYPES.includes(k))).size;
  if ('commanderColors' in q) return commanderColors(state, lib, ctx.controller);
  if ('commanderCasts' in q) return q.commanderCasts === 'targetPlayer' ? null : q.commanderCasts === 'it' ? castsOfThis(state, ctx.it?.id) : commanderCasts(state, ctx.controller);
  if ('countersOn' in q) {
    if (q.countersOn.t === 'it') return ctx.it ? countersOf(ctx.it.counters, q.kind) : null;
    if (q.countersOn.t !== 'self' || ctx.source === null) return null;
    const src = findObject(state, ctx.source);
    return src ? countersOf(src.counters, q.kind) : ctx.lki ? countersOf(ctx.lki.counters, q.kind) : null;
  }
  if ('stat' in q) {
    // "its mana value" of what the event was about; "the toughness of equipped creature" (CR 301.5, 303.4).
    const other = q.of.t === 'it' ? ctx.it ?? null : q.of.t === 'enchanted' || q.of.t === 'equipped' ? attachedChars(state, lib, ctx) : undefined;
    if (other !== undefined) return other === null ? null : q.stat === 'manaValue' ? other.manaValue : (q.stat === 'power' ? other.power : other.toughness);
    if (q.of.t !== 'self' || ctx.source === null) return null;
    if (!findObject(state, ctx.source) && !ctx.lki) return null;
    const d = findObject(state, ctx.source) ? characteristics.chars(state, lib, ctx.source) : (ctx.lki as Derived);
    return q.stat === 'manaValue' ? d.manaValue : (q.stat === 'power' ? d.power : d.toughness);
  }
  return null;
}

/** How many objects of a kind died or entered this turn, as they were then (turnFacts.ts). */
export function turnedCount(state: GameState, lib: CardLibrary, q: Extract<Quantity, { turned: unknown }>, ctx: Ctx, it?: ObjId): number {
  const log = readTurnLog(state);
  const all = turnedObjects(state, q.turned).filter((d) => (q.who === 'thatPlayer' ? d.controller === ctx.that : whoseOk(q.who === 'you' ? 'your' : q.who === 'opponent' ? 'opponent' : 'each', d.controller, ctx)) && matchesFilter(state, q.filter, d, ctx, lib));
  // "Each other instant and sorcery spell you've cast before it": the log has them in the order they were cast.
  const total = (of: readonly Derived[]): number => (q.sum ? of.reduce((n, d) => n + forEach(d.manaValue, d), 0) : tally(of));
  if (q.butIt === 'self') {
    // Of a permanent as it enters: the spell it was is the last one of that card (CR 400.7d).
    const card = ctx.source === null ? null : findObject(state, ctx.source)?.card ?? null;
    const was = q.turned === 'cast' && card !== null && !all.some((d) => d.id === ctx.source) ? all.map((d) => d.card).lastIndexOf(card) : -1;
    return total(all.filter((d, i) => d.id !== ctx.source && i !== was));
  }
  if (q.butIt) {
    const at = (log?.asCast ?? []).findIndex((d) => d.id === it);
    // "The first Otter spell other than ~": the spell ~ itself was is not one of them (CR 400.7).
    const own = q.filter.other && ctx.source !== null ? findObject(state, ctx.source)?.card ?? null : null;
    if (own !== null) return tally(all.filter((d) => d.id !== it && d.card !== own && (q.butIt !== 'before' || (log?.asCast ?? []).indexOf(d) < at)));
    return tally(all.filter((d) => d.id !== it && (q.butIt !== 'before' || (log?.asCast ?? []).indexOf(d) < at)));
  }
  return q.greatest ? Math.max(0, ...all.map((d) => d.manaValue)) : total(all);
}

/** How many objects match, in the zone the filter names or on the battlefield. */
function zoneMatching(state: GameState, lib: CardLibrary, f: ObjectFilter, ctx: Ctx): number {
  return tally(characteristics.countedChars(state, lib, f.zone ?? 'battlefield').filter((d) => matchesFilter(state, f, d, ctx, lib)));
}

/** What the source is attached to ("equipped creature", "enchanted creature"), if it is on the battlefield; null when nothing. */
function attachedOf(state: GameState, ctx: Ctx): ObjId | null {
  if (ctx.source === null) return null;
  const src = findObject(state, ctx.source);
  const to = src ? src.attachedTo : ctx.lki?.attachedTo ?? null;
  return to && 'obj' in to && findObject(state, to.obj)?.zone === 'battlefield' ? to.obj : null;
}

/** What the source is attached to, with its characteristics; null when nothing, or when there is no library to work them out with. */
function attachedChars(state: GameState, lib: CardLibrary | undefined, ctx: Ctx): Derived | null {
  const to = ctx.source === null ? null : attachedOf(state, ctx);
  return to === null || !lib ? null : characteristics.chars(state, lib, to);
}

/** What a turn fact needs to know (turnFacts.ts): "~", what it is attached to, and how to ask a filter. */
function factEnv(state: GameState, lib: CardLibrary, ctx: Ctx): import('./turnFacts.js').FactEnv {
  return {
    controller: ctx.controller,
    idOf: (ref) => (ref.t === 'self' ? ctx.source : (ref.t === 'enchanted' || ref.t === 'equipped') && ctx.source !== null ? attachedOf(state, ctx) : ref.t === 'it' && ctx.it ? ctx.it.id : undefined),
    fits: (f, id) => matchesFilter(state, f, characteristics.chars(state, lib, id), ctx, lib),
    fitted: (f, d) => matchesFilter(state, f, d, ctx, lib),
    ...(ctx.that === undefined ? {} : { that: ctx.that }),
  };
}

/** Whose card it is, also when it has gone since (as it last was). */
function ownerOf(state: GameState, id: ObjId): Seat | null {
  const here = findObject(state, id);
  if (here) return here.owner;
  for (let i = state.events.length - 1; i >= 0; i--) { const b = state.events[i]?.e; if (b?.k === 'zone' && b.old === id) return b.lki.owner; }
  return null;
}

/** An intervening "if" (CR 603.4): true, false, or null when the engine cannot tell. */
export function condition(state: GameState, lib: CardLibrary, c: ConditionIR, ctx: Ctx): boolean | null {
  switch (c.c) {
    case 'controls': {
      if (c.powers) {
        const all = characteristics.allChars(state, lib, 'battlefield').filter((d) => matchesFilter(state, { ...c.filter, controller: c.filter.controller ?? 'you' }, d, ctx, lib));
        const n = new Set(all.map((d) => d.power ?? 0)).size;
        return c.n ? compare(n, c.n[0], c.n[1]) : n >= 1;
      }
      const n = zoneMatching(state, lib, { ...c.filter, controller: c.filter.controller ?? 'you' }, ctx);
      return c.n ? compare(n, c.n[0], c.n[1]) : n >= 1;
    }
    case 'compare': {
      const a = quantity(state, lib, c.a, ctx);
      const b = quantity(state, lib, c.b, ctx);
      return a === null || b === null ? null : compare(a, c.cmp, b);
    }
    case 'prime': {
      const n = quantity(state, lib, c.of, ctx);
      return n === null ? null : isPrime(n);
    }
    case 'commonColor': case 'topCard': return null;   // Only a static ability asks (text/settleMore.ts).
    case 'startingPlayer': return state.turn.startingPlayer === ctx.controller;
    case 'yourTurn': return state.turn.active === ctx.controller;
    case 'extraTurn': return state.turn.extra !== undefined;
    case 'beenAttacked': return (state.turn.combat?.declared ?? []).some((a) => a.seat === ctx.controller);
    case 'sparedYou': return sparedYou(state, ctx.controller);
    case 'attackedYou': return ctx.player === undefined ? null : (readTurnLog(state)?.playersAttacked?.[ctx.player] ?? []).includes(ctx.controller);
    case 'sameNamed': {
      const it = ctx.it;
      // An object without a name shares it with nothing (CR 201.2a).
      return !it ? null : it.name !== '' && c.among.some((f) => characteristics.countedChars(state, lib, f.zone ?? 'battlefield').some((d) => d.id !== it.id && d.name === it.name && matchesFilter(state, f, d, ctx, lib)));
    }
    case 'endStep': return state.turn.step === 'end' && (state.turn.active === ctx.controller) === (c.whose === 'your');
    case 'firstEndStep': return state.turn.step === 'end' && !state.turn.laterEnd;
    case 'combatPhase': return phaseOf(state.turn.step) === 'combat' && (!c.first || (state.turn.combats ?? 1) === 1) && (c.whose === undefined || state.turn.active === ctx.controller);
    case 'somePlayerHand': return state.players.some((p, s) => p.status === 'playing' && (state.zones.hand[s]?.length ?? 0) <= c.atMost);
    case 'opponentPoisoned': return opponentsOf(state, ctx.controller).some((s) => (state.players[s]?.poison ?? 0) >= c.poison);
    case 'mainPhase': return (state.turn.step === 'main1' || state.turn.step === 'main2') && (c.whose === undefined || state.turn.active === ctx.controller);
    case 'not': {
      const v = condition(state, lib, c.cond, ctx);
      return v === null ? null : !v;
    }
    case 'all': case 'any': {
      const vs = c.conds.map((x) => condition(state, lib, x, ctx));
      if (c.c === 'all') return vs.includes(false) ? false : vs.includes(null) ? null : true;
      return vs.includes(true) ? true : vs.includes(null) ? null : false;
    }
    case 'is': {
      if (c.what.t === 'it' && c.filter.notPutByMe) return ctx.it == null || ctx.source === null ? null : findObject(state, ctx.it.id)?.putBy !== ctx.source;
      // "if ~ is equipped to a creature", "as long as enchanted creature is a Warrior": what the source is attached to (CR 301.5, 303.4).
      if ((c.what.t === 'enchanted' || c.what.t === 'equipped') && ctx.source !== null) {
        const to = attachedOf(state, ctx);
        if (to === null) return false;
        const { zone: _zone, ...rest } = c.filter;
        return matchesFilter(state, rest, characteristics.chars(state, lib, to), ctx, lib);
      }
      // What the event was about.
      // ("If it was attacking": of what left, as it last was there, CR 603.10a.)
      if ((c.what.t === 'it' || (c.what.t === 'bound' && c.what.name === 'itLki' && ctx.it?.zone === 'battlefield')) && ctx.it) {
        const { zone: _zone, ...rest } = c.filter;
        return matchesFilter(state, rest, ctx.it, ctx, lib);
      }
      // Only the source itself can be judged without a resolving spell or ability (effects.ts does the rest).
      if (c.what.t !== 'self' || ctx.source === null) return null;
      const d = findObject(state, ctx.source) ? characteristics.chars(state, lib, ctx.source) : ctx.lki ?? null;
      if (!d) return false;
      const { zone: _z, ...f } = c.filter;
      return matchesFilter(state, f, d, ctx, lib);
    }
    case 'happened': {
      if (c.who === 'thatPlayer' && ctx.that === undefined) return null;
      const n = c.who === 'thatPlayer' ? happened(state, c.what, 'you', ctx.that as Seat, c.of) : happened(state, c.what, c.who, ctx.controller, c.of);
      return c.n ? compare(n, c.n[0], c.n[1]) : n >= 1;
    }
    case 'lastTurn': return happenedLastTurn(state, c.what, c.who, ctx.controller, ctx.source) >= (c.n ?? 1);
    case 'turnFact': return turnFact(state, c.fact, factEnv(state, lib, ctx));
    case 'attacked': {
      if ((c.what.t === 'enchanted' || c.what.t === 'equipped') && ctx.source !== null) {
        const to = attachedOf(state, ctx);
        return to === null ? false : readTurnLog(state)?.attacked.includes(to) ?? false;
      }
      if (c.what.t !== 'self' || ctx.source === null) return null;
      return readTurnLog(state)?.attacked.includes(ctx.source) ?? false;
    }
    case 'forPlayer': {
      let seats: Seat[];
      if (c.who === 'defendingPlayer') {
        // CR 506.2: the player the source attacks, unless the caller knows better (the event, the resolving ability).
        const seat = ctx.defender ?? state.turn.combat?.attackers.find((a) => a.id === ctx.source)?.defender;
        if (seat === undefined) return null;
        seats = [seat];
      } else if (c.who === 'attachedController') {
        const host = attachedChars(state, lib, ctx);
        if (!host) return null;
        seats = [host.controller];
      } else if (c.who === 'activePlayer') {
        seats = [state.turn.active];
      } else if (c.who === 'thatPlayer') {
        if (ctx.player === undefined) return null;
        seats = [ctx.player];
      } else {
        seats = apnapOrder(state).filter((s) => isPlaying(state, s) && (c.who === 'aPlayer' || c.who === 'eachPlayer' || s !== ctx.controller));
      }
      const vs = seats.map((seat) => condition(state, lib, c.cond, { ...ctx, that: seat }));
      if (c.who === 'anOpponent' || c.who === 'aPlayer') return vs.includes(true) ? true : vs.includes(null) ? null : false;
      return vs.includes(false) ? false : vs.includes(null) ? null : true;
    }
    // Only the resolving effect knows what its last instruction did (effects/flow.ts).
    case 'spellTargets': case 'couldNot': case 'someoneDid': case 'castThisWay': case 'stillThere': case 'activatedTimes': case 'nobodyChosen': case 'unpaid': return null;
    case 'result': case 'dealtThisWay': return null;
    case 'spentFrom': { const units = c.of === 'this' ? null : paidFor(state, c.of, ctx); return units && spentFrom(state, lib, units, c.filter, ctx.controller); }
    // CR 702.33d-e: the spell itself, or the permanent it became; of anything else it is not said.
    case 'halfLife': return apnapOrder(state).some((s) => (state.players[s]?.life ?? 0) * 2 <= state.settings.startingLife);
    // CR 702.174: likewise the promised gift; one that was declined is not promised.
    case 'castHow': return ctx.source === null ? null : castHow(state, findObject(state, ctx.source), c);
    case 'playerIs': return playerIs(state, ctx.that ?? ctx.controller, c.as, ctx.controller);
    case 'attackingPlayer': return attackingPlayer(state, ctx.it ? ctx.it.id : ctx.source, c.as);
    case 'playerChosen': return null;
    case 'extraPaid': return ctx.source === null ? null : paidExtra(findObject(state, ctx.source));
    case 'gifted': return ctx.source === null ? null : wasGifted(findObject(state, ctx.source));
    case 'kicked': return ctx.source === null ? null : wasKicked(findObject(state, ctx.source), c.by) || (c.by === undefined && findObject(state, ctx.source) === undefined && (ctx.lki?.kicks ?? 0) > 0);
    // CR 702.138c: the permanent was cast for its escape cost (stack.ts marks it as it enters).
    case 'where': return ctx.source === null ? null : whereIs(state, findObject(state, ctx.source), c, (id) => characteristics.chars(state, lib, id).types.includes('creature'));
    case 'sinceLastUpkeep': return ctx.source === null ? null : sinceLastUpkeep(state, findObject(state, ctx.source));
    case 'targeted': case 'controllerPoisoned': return null;
    case 'castFromZone': return ctx.source === null ? null : findObject(state, ctx.source)?.stack?.castFrom === c.zone;
    case 'escaped': return ctx.source === null ? null : (findObject(state, ctx.source)?.designations ?? []).includes('escaped');
    case 'youCast': {
      const of = c.ofIt ? ctx.it?.id ?? null : ctx.source;
      if (of === null) return null;
      const by = castBy(state, of);
      // Of the event's permanent, not having been cast is an answer; of the source it is not known here.
      if (by === null) return c.ofIt ? false : null;
      if (c.yours && ownerOf(state, of) !== ctx.controller) return false;
      return (c.anyone ? by !== false : by === ctx.controller) && (!c.fromHand || castFromZone(state, of) === 'hand') && (!c.from || castFromZone(state, of) === c.from);
    }
    case 'cameFrom': {
      const of = c.ofIt ? ctx.it?.id ?? null : ctx.source;
      if (of === null) return null;
      const from = enteredFrom(state, of);
      return from === null ? (c.ofIt ? false : null) : from === c.zone && (!c.yours || ownerOf(state, of) === ctx.controller);
    }
    // CR 726.1, 702.131c: designations of the controller.
    case 'ownAll': return ownedTogether(state, lib, c.names, ctx.controller, ctx.source, c.type) !== null;   // CR 712.4a
    case 'opponentOfYou': return ctx.that === undefined ? null : ctx.that !== ctx.controller;
    case 'theirTurn': return ctx.that === undefined ? null : state.turn.active === ctx.that;
    case 'dayNight': return (state.dayNight ?? 'neither') === c.is;
    case 'completedDungeon': return hasCompleted(state, ctx.controller, c.name);
    case 'haveLost': return state.players.filter((_p, s) => !isPlaying(state, s as Seat)).length >= c.n;
    case 'designated': return c.as === 'enduringStory' ? hasStory(state, ctx.controller) : c.as === 'initiative' ? initiativeOf(state) === ctx.controller : c.as === 'noMonarch' ? monarchOf(state) === null : c.as === 'monarch' ? monarchOf(state) === ctx.controller : hasBlessing(state, ctx.controller);
    case 'manual': return null;
  }
}

// ---------------------------------------------------------------------------------------------
// The event timeline
// ---------------------------------------------------------------------------------------------

/** One object that may have been a source during the batch of events, and when it was on the battlefield. */
interface Candidate {
  /** Its characteristics: live for an object still on the battlefield, else its last known information. */
  d: Derived;
  /** seq of the event that put it onto the battlefield in this batch; -1: it was there before. */
  entered: number;
  /** The batch number of the simultaneous move that put it there (zones.moveObjects), when a move did. */
  enteredRun?: number;
  /** For an object that left: the seq of its zone event and the batch number of the simultaneous move it belongs to. */
  left: { seq: number; run: number; asEnters?: ObjId; /** The batch in which that permanent entered. */ entry?: number } | null;
  /** A card in a graveyard: only its abilities that trigger from there are looked at (CR 113.6); entered is then when it arrived. */
  zone?: 'graveyard' | 'hand' | 'stack' | 'exile' | 'command';
  /** What entered at the same time as it did, itself too. */
  beside?: ReadonlySet<ObjId>;
}

/** What one event is about, for matching. */
interface Fact {
  /** dayNight: which of the two it became. */
  dayNight?: 'day' | 'night';
  ev: TriggerIR['ev'];
  /** The object concerned, if any, as it is (or last was). */
  subject: Derived | null;
  /** The number of the event, where the log is asked what came before it. */
  seq?: number;
  /** The player concerned: the one drawing, casting, gaining life, whose step it is, damaged. */
  player: Seat | null;
  /** For leaves-the-battlefield events, which look back (CR 603.10a). */
  looksBack: boolean;
  /** What was attached to a permanent that left, and stays on the battlefield. */
  held?: ObjId[];
  /** An enters fact of a permanent that was created there. */
  made?: true;
  combat: boolean;
  /** A discard that was the card's own cycling. */
  cycled?: true;
  /** Whose spell or ability caused a discard. */
  by?: Seat;
  /** For explores: what was revealed. */
  explored?: 'land' | 'nonland';
  /** For scries: which it was. For damage: dealt to a player. For a Class: the level it became. */
  looked?: 'scry' | 'surveil';
  toPlayer?: true;
  level?: number;
  /** For an ability activated: a mana ability, or what else is asked of it. */
  activated?: 'mana' | ({ exhaust: boolean; loyalty: boolean; powerUp?: boolean; withX?: boolean } & { [K in KeywordAbilityName]?: boolean });
  step: GameState['turn']['step'] | null;
  /** For a land that entered: it was played (CR 305.1). */
  played?: boolean;
  /** How many times it triggers (CR 603.2c): once per card drawn. */
  times: number;
  bindings: Record<string, Binding>;
  /** For damage: the object it was dealt to. */
  victim?: Derived | null;
  /** For a die: what it showed, and how many sides it has; for a clash: whether that player won. For damage: TriggerMore amount. */
  result?: number;
  sides?: number;
  /** Crewing: how many creatures were tapped for it. */
  crewers?: number;
  natural?: number;
  won?: boolean;
  total?: number;
  /** For a cast: which of that player's spells this turn it is (1 for the first). */
  nth?: number;
  /** For a spell cast: the modes chosen for it, and how many words their names have (StepIR modal.names). */
  modes?: number[];
  words?: number;
  /** Cast: how many targets it was cast with. */
  aimedAt?: number;
  /** For a cast or an entering: how often squad or replicate was paid. */
  paid?: number;
  /** The same for each instance of squad or replicate, where it had several. */
  paidEach?: readonly { kw: string; n: number }[];
  /** For a cast or an entering: the X announced for the spell (CR 107.3); for a cycling, a monstrosity or a turning up: that of its cost. */
  x?: number;
  /** cast: how much mana the spell was cast with. */
  mana?: number;
  /** For a cast: how many spells every player together had cast this turn before it (storm, CR 702.40a). */
  before?: number;
  /** For a draw and a loss of life: the event took that player's count for the turn from above the first number up to the second (turnFacts.ts). */
  nthRange?: [number, number];
  /** For becoming a target: what was targeted; and how often each player's spells and abilities had targeted it this turn, this time included. */
  target?: Target;
  targetedBy?: number[];
  /** For a death: the object's id on the battlefield, as the turn's log knows it. */
  was?: ObjId;
  /** For a mana ability activated: {T} was in its cost. For an exploit: the creature given up for it. */
  tapCost?: boolean;
  exploited?: Derived | null;
  /** For a death: it was sacrificed (CR 701.21a). */
  sacrificed?: true;
  /** For 'dies': it was destroyed (CR 701.8b). */
  destroyed?: true;
  /** For a chapter: the lore counters went from above the first number up to the second (CR 715.2b). */
  lore?: [number, number];
  /** Which door of a Room was unlocked. */
  door?: number;
  /** For an unlocking: with it both doors are unlocked (CR 709.5i). */
  full?: boolean;
  /** For a block: the creature on the other side, the attacker for "blocks" and the blocker for "becomes blocked". */
  opposing?: Derived | null;
  /** The zone the object came from: for a zone change, a spell cast and a land played. */
  from?: ZoneName;
  /** For leaves: the zone the permanent went to. */
  to?: ZoneName;
  /** With from: whose zone that was (the owner of the card). */
  zoneOwner?: Seat;
  /** For an entering: whether the permanent entered tapped, whatever became of it since (CR 110.5b). */
  enteredTapped?: boolean;
  /** For a cast: the object whose ability or effect let the card be cast (StackData.way.via). */
  via?: ObjId;
  /** For counters put or removed: their kind. */
  counter?: string;
  /** For counters removed: how many of that kind the object had left afterwards. */
  left?: number;
  /** For an attack: the player attacked; null when it is a planeswalker or a battle (CR 508.1b). */
  attacked?: Seat | null;
  /** For an attack on a planeswalker or a battle: who controls it; null or absent when a player was attacked. */
  attackedOf?: Seat | null;
  /** Whom or what this creature attacks (CR 508.1b). */
  struck?: { player: Seat } | { obj: ObjId };
}

/** "Whenever a creature deals combat damage to ~, destroy that creature": what was dealt the damage is named already, so that creature is the one that dealt it. */
const ofTheDealer = (w: TriggerIR): boolean => w.ev === 'dealsDamage' && ((w.victim?.trait?.isHost === true && w.victim.types?.includes('planeswalker') === true) || (w.victim?.nameIsSelf === true && w.filter?.nameIsSelf !== true));
/** What the event tells a delayed trigger: not who "it" is when that was said before (TriggerIR keepsIt), nor, of the next such step, whose turn it is where a player was spoken of before (CR 603.7c). */
const heardOf = (dt: GameState['delayed'][number], b: Fact['bindings']): Fact['bindings'] => { const all = clone(b); if (dt.when.keepsIt) delete all.it; if (dt.when.ev === 'step' && dt.once && dt.bindings.player) delete all.player; return all; };

/** What factsOf needs beyond the event itself. */
interface Around {
  state: GameState;
  /** Where an object that changed zones in this batch came from, by its new id. */
  cameFrom: Map<ObjId, ZoneName>;
  /** Who controlled each object that changed zones in this batch, by its old id: a spell is gone once it has resolved. */
  wasControlledBy: Map<ObjId, Seat>;
  /** What left the stack in this batch as it was there, by its old id: a spell that dealt damage is gone once it has resolved (CR 608.2h). */
  wasSpell: Map<ObjId, Derived>;
  /** The counters of a kind put on an object by events of this batch after seq: what it has now less this is what it had then. */
  laterCounters: (id: ObjId, kind: string, seq: number) => number;
  /** Whether a permanent was tapped after the event seq: what the next event of this batch that taps or untaps it changed, else as it is now. */
  tappedAfter: (d: Derived, seq: number) => boolean;
}

/** Counts an event into the log of the turn (state.ts TurnLog). */
/**
 * The postcombat main phases of the turn, for "your second main phase" (CR 505.1a). Counted only in a
 * game with a card that asks, whether or not it is on the battlefield yet.
 */
function noteMainPhase(state: GameState, lib: CardLibrary, e: GameEvent): void {
  if (e.e.k !== 'step' || e.e.step !== 'main2') return;
  if (!Object.values(lib.defs).some((def) => def.faces.some((f) => f.abilities.some((a) => a.kind === 'triggered' && a.when.firstPostcombat === true)))) return;
  const log = turnLog(state);
  log.postcombatMains = (log.postcombatMains ?? 0) + 1;
}

function noteForTurn(state: GameState, e: GameEvent, find: (id: ObjId) => Derived | null): void {
  const b = e.e;
  const bump = (list: number[], seat: Seat, by = 1): void => { if (seat >= 0 && seat < list.length) list[seat] = (list[seat] ?? 0) + by; };
  switch (b.k) {
    case 'cast': {
      const log = turnLog(state);
      bump(log.spells, b.controller);
      const d = find(b.obj);
      if (d && !d.types.includes('creature')) bump(log.noncreatureSpells, b.controller);
      if (d && (d.types.includes('instant') || d.types.includes('sorcery'))) bump((log.instantSorcerySpells ??= Array.from({ length: state.seats }, () => 0)), b.controller);
      return;
    }
    case 'life': {
      if (b.cause === 'fix' || b.delta === 0) return;
      const log = turnLog(state);
      if (b.delta < 0) bump(log.lifeLost, b.seat, -b.delta);
      else bump(log.lifeGained, b.seat, b.delta);
      return;
    }
    case 'zone': {
      if (b.from === 'battlefield' && b.to === 'graveyard' && b.lki.types.includes('creature')) {
        const log = turnLog(state);
        bump(log.creaturesDied, b.lki.controller, howMany(b.lki));
        bump(log.buried ??= log.creaturesDied.map(() => 0), b.lki.owner, howMany(b.lki));
        bump(log.toughnessDied ??= log.creaturesDied.map(() => 0), b.lki.controller, forEach(b.lki.toughness ?? 0, b.lki));   // As it was, also below zero (CR 107.1b); the total is held to zero where it is read.
      }
      return;
    }
    case 'attack': {
      const log = turnLog(state);
      const d = find(b.obj);
      if (d) { bump(log.attackedWith, d.controller, howMany(d)); (log.asAttacked ??= []).push(plain(d)); }
      if (d?.commander && !log.commanderAttacked?.includes(d.controller)) (log.commanderAttacked ??= []).push(d.controller);
      const defender = 'player' in b.target ? b.target.player : find(b.target.obj)?.controller;
      if (d && defender !== undefined) { const seats = (log.attackedSeats ??= {})[d.controller] ??= []; if (!seats.includes(defender)) seats.push(defender); }
      if (d && 'player' in b.target) {
        const all = (log.playersAttacked ??= Array.from({ length: state.seats }, (): Seat[] => []));
        const seats = all[d.controller] ??= [];
        if (!seats.includes(b.target.player)) seats.push(b.target.player);
        const whom = (log.attackedWhom ??= {})[b.obj] ??= [];
        if (!whom.includes(b.target.player)) whom.push(b.target.player);
      }
      if (!log.attacked.includes(b.obj)) log.attacked.push(b.obj);
      else { const again = (log.attackedAgain ??= {}); again[b.obj] = (again[b.obj] ?? 1) + 1; }
      return;
    }
    case 'damage': {
      if ('player' in b.to && b.combat) {
        // "whose controller was dealt combat damage by ~ this turn" (filterMore.ts).
        const seats = ((turnLog(state).combatDamagedPlayers ??= {})[b.src] ??= []);
        if (!seats.includes(b.to.player)) seats.push(b.to.player);
      }
      if (!('obj' in b.to)) return;
      const log = turnLog(state);
      const by = (log.damagedBy[b.to.obj] ??= []);
      if (!by.includes(b.src)) by.push(b.src);
      if (b.combat) {
        // Kept apart for "dealt combat damage by ~ this turn" (CR 510.2).
        const inCombat = ((log.combatDamagedBy ??= {})[b.to.obj] ??= []);
        if (!inCombat.includes(b.src)) inCombat.push(b.src);
      }
      return;
    }
    default:
  }
}


/**
 * Brings the turn's log up to date in the middle of a resolving effect, which asks about the turn
 * before collect has read what the effect itself just did ("draw a card, then ... if you've drawn
 * three or more cards this turn", CR 608.2h). collect skips what was counted here.
 */
export function syncTurnLog(state: GameState, lib: CardLibrary): void {
  const from = Math.max(state.triggerCursor, readTurnLog(state)?.noted ?? 0);
  const events = eventsSince(state, from);
  if (events.length === 0) return;
  const find = (id: ObjId): Derived | null => (findObject(state, id) ? characteristics.chars(state, lib, id) : null);
  for (const e of events) {
    noteForTurn(state, e, find);
    noteMore(state, e, find, libraryFacts(lib));
      noteMainPhase(state, lib, e);
  }
  turnLog(state).noted = state.eventSeq;
}

/** Whether a creature was tapped as it was declared as an attacker (CR 508.1f): that it attacks is said right after, before anything triggers. */
const declaredNow = (state: GameState, obj: ObjId, seq: number): boolean => state.events.some((x) => x.seq > seq && x.e.k === 'attack' && x.e.obj === obj);

/** The facts of one event (one event can be several: a zone change to the graveyard is both "dies" and "leaves"). */

function factsOf(e: GameEvent, find: (id: ObjId) => Derived | null, around: Around): Fact[] {
  const base = { player: null, looksBack: false, combat: false, step: null, times: 1 } as const;
  const objFact = (ev: TriggerIR['ev'], id: ObjId): Fact | null => {
    const subject = find(id);
    return subject ? { ...base, ev, subject, player: subject.controller, bindings: { it: { obj: id } } } : null;
  };
  /** The same of what has left the battlefield before this event, as it last was there: it can still explore or connive (CR 608.2h, 701.44c, 701.50b). */
  const leftFact = (ev: TriggerIR['ev'], id: ObjId): Fact | null => {
    for (let i = around.state.events.length - 1; i >= 0; i--) {
      const x = around.state.events[i];
      if (x && x.seq < e.seq && x.e.k === 'zone' && x.e.from === 'battlefield' && x.e.old === id) {
        return { ...base, ev, subject: x.e.lki, player: x.e.lki.controller, bindings: { itLki: { lki: clone(x.e.lki) }, it: { obj: id } } };
      }
    }
    return null;
  };
  const b = e.e;
  /** CR 700.17: modes were chosen for the spell or ability as it was cast or activated. */
  const dilemma = (modes: readonly number[]): Fact[] => (modes.length > 0 && 'controller' in b ? [{ ...base, ev: 'facesDilemma', subject: null, player: b.controller, bindings: { player: { player: b.controller } } }] : []);
  switch (b.k) {
    case 'chapterResolved': {
      const f = objFact('chapterResolved', b.saga);
      return f ? [f] : [];
    }
    case 'zone': {
      const out: Fact[] = [];
      if (b.to === 'battlefield' && b.new !== null) {
        const f = objFact('enters', b.new);
        if (f?.subject) f.enteredTapped = around.tappedAfter(f.subject, e.seq);
        if (f) { if (b.cause === 'play') f.played = true; f.from = b.from; f.zoneOwner = b.seat; const now = b.new === null ? undefined : findObject(around.state, b.new); if (now?.paidTimes !== undefined) f.paid = now.paidTimes; if (now?.paidEach) f.paidEach = now.paidEach; if (now?.announcedX !== undefined) f.x = now.announcedX; out.push(f); }
        if (f) out.push(...enteredWith(f, e.seq, around));
        // CR 715.3a: a Saga enters with a lore counter, which is its first chapter.
        const lore = f?.subject?.counters.lore ?? 0;
        // CR 702.155b: with read ahead the counters are put after it enters, and only that event triggers a chapter.
        if (f && lore > 0 && !f.subject?.keywords.includes('readAhead')) out.push({ ...f, ev: 'chapter', lore: [0, lore] }, ...lastChapter({ ...f, lore: [0, lore] }));
      }
      if (b.from === 'battlefield' && b.to !== 'battlefield') {
        const it: Record<string, Binding> = { itLki: { lki: clone(b.lki) } };
        if (b.new !== null) it.it = { obj: b.new };
        const leave = { ...base, subject: b.lki, player: b.lki.controller, looksBack: true, bindings: it, was: b.old, ...(b.held ? { held: b.held } : {}) };
        // Sacrificed or destroyed it was also where something else than a graveyard became of it (CR 614.6).
        const how = b.cause === 'sacrifice' ? { sacrificed: true as const } : b.cause === 'destroy' ? { destroyed: true as const } : {};
        out.push({ ...leave, ev: 'leaves', to: b.to, ...how });
        if (b.to === 'graveyard') out.push({ ...leave, ev: 'dies', ...how });
        // CR 701.3d: what was attached and leaves the battlefield becomes unattached too; "it" is what it was on.
        if (b.lki.attachedTo && 'obj' in b.lki.attachedTo) out.push({ ...leave, ev: 'unattached', bindings: { ...it, it: { obj: b.lki.attachedTo.obj } } });
        // CR 701.21a: a sacrifice; "that player" is who sacrificed it.
        if (b.cause === 'sacrifice') out.push({ ...leave, ev: 'sacrificed', bindings: { ...it, player: { player: b.lki.controller } } });
      }
      // Cards changing zones off the battlefield or leaving it for exile (CR 400.7, 404, 406, 701.9).
      // An ability that leaves the stack is no card and no token: nothing was put anywhere.
      if (b.lki.kind !== 'ability') {
        const moved: Record<string, Binding> = { itLki: { lki: clone(b.lki) }, ...(b.new === null ? {} : { it: { obj: b.new } }) };
        const whose = b.from === 'battlefield' ? b.lki.controller : b.seat;
        const from = b.part ? 'battlefield' as const : b.from;   // CR 731.3
        const zoned = { ...base, subject: b.lki, from, zoneOwner: b.seat, looksBack: b.from === 'battlefield', ...(b.held ? { held: b.held } : {}) };
        if (b.from === 'hand' && (b.cause === 'discard' || b.cause === 'cycle')) out.push({ ...zoned, ev: 'discards', player: b.seat, bindings: { ...moved, player: { player: b.seat } }, ...(b.cause === 'cycle' ? { cycled: true as const } : {}), ...(b.x === undefined ? {} : { x: b.x }), ...(b.by === undefined ? {} : { by: b.by }) });
        if (b.to === 'exile' && from !== 'exile') out.push({ ...zoned, ev: 'exiled', player: whose, bindings: moved });
        if (b.to === 'library' && b.from !== 'library') out.push({ ...zoned, ev: 'putIntoLibrary', player: b.seat, bindings: moved });
        if (b.from === 'graveyard' && b.to !== 'graveyard') out.push({ ...zoned, ev: 'leavesGraveyard', player: b.seat, bindings: moved });
        if (b.to === 'graveyard' && b.from !== 'graveyard') out.push({ ...zoned, ev: 'putIntoGraveyard', player: b.seat, bindings: { ...moved, player: { player: b.seat } } });
      }
      if (b.cause === 'countered' && b.from === 'stack' && b.lki.kind !== 'ability') out.push({ ...base, ev: 'spellCountered', subject: b.lki, player: b.lki.controller, bindings: { itLki: { lki: clone(b.lki) }, ...(b.new === null ? {} : { it: { obj: b.new } }), player: { player: b.lki.controller } }, ...(b.by === undefined ? {} : { by: b.by }) });
      if (b.cause === 'mill' && b.from === 'library' && b.to === 'graveyard') {
        out.push({ ...base, ev: 'mills', subject: b.lki, player: b.seat, bindings: { player: { player: b.seat }, ...(b.new === null ? {} : { it: { obj: b.new } }) } });
      }
      return out;
    }
    case 'created': {
      if (b.zone === 'stack') {
        const copy = objFact('copies', b.obj);
        return copy ? [{ ...copy, player: b.controller, bindings: { ...copy.bindings, player: { player: b.controller } } }] : [];
      }
      if (b.zone !== 'battlefield') return [];
      const f = objFact('enters', b.obj);
      // A copy of a permanent spell becomes a token, which is not "created" (CR 111.13, 608.3f).
      if (f && !b.copied) f.made = true;
      if (f?.subject) f.enteredTapped = around.tappedAfter(f.subject, e.seq);
      // A copy of a spell became this token: how often it was kicked, and its X (CR 707.10, 107.3m).
      const now = f ? findObject(around.state, b.obj) : undefined;
      if (f && now?.paidTimes !== undefined) f.paid = now.paidTimes;
      if (f && now?.paidEach) f.paidEach = now.paidEach;
      if (f && now?.announcedX !== undefined) f.x = now.announcedX;
      const made: Fact[] = f && !b.copied ? [{ ...f, ev: 'createsToken', player: b.controller, bindings: { ...f.bindings, player: { player: b.controller } } }] : [];
      return f ? [f, ...made, ...enteredWith(f, e.seq, around)] : [];
    }
    case 'unblocked':
    case 'attack': {
      const f = objFact(b.k === 'attack' ? 'attacks' : 'unblocked', b.obj);
      if (f && 'player' in b.target) f.bindings.defender = { player: b.target.player };
      if (f) f.attacked = 'player' in b.target ? b.target.player : null;
      if (f) f.struck = b.target;
      // CR 508.1b: a planeswalker attacked; whose it is, for "attacks you or a planeswalker you control".
      // A battle attacked (CR 310.5) is neither a player nor a planeswalker: nobody's.
      const hit = f && 'obj' in b.target ? find(b.target.obj) : null;
      if (f && 'obj' in b.target) f.attackedOf = hit && hasType(hit, 'planeswalker') ? hit.controller : null;
      // CR 508.5: the defending player is then the controller of that planeswalker, also once the creature has left combat.
      if (f && hit && hasType(hit, 'planeswalker')) f.bindings.defender = { player: hit.controller };
      return f ? [f] : [];
    }
    case 'block': {
      const out: Fact[] = [];
      // CR 509.3a: the blocker blocks; collect keeps it to once per blocker, or, for "blocks a
      // creature", lets it be once per attacker (CR 509.3b).
      const f = objFact('blocks', b.obj);
      if (f) out.push({ ...f, opposing: find(b.attacker) });
      // CR 509.3c: the attacker becomes blocked; collect keeps it to once per attacker, or, for
      // "becomes blocked by a creature", lets it be once per blocker (CR 509.3d).
      const blocked = objFact('becomesBlocked', b.attacker);
      // CR 508.5: whom the attacker attacks, for an ability of something else that speaks of it ("whenever equipped creature becomes blocked, ... defending player").
      const attacked = around.state.turn.combat?.attackers.find((x) => x.id === b.attacker)?.defender;
      if (blocked) out.push({ ...blocked, opposing: find(b.obj), ...(attacked === undefined ? {} : { bindings: { ...blocked.bindings, defender: { player: attacked } } }) });
      return out;
    }
    case 'counters': {
      if (b.delta === 0) return [];
      if (!('obj' in b.on)) return b.delta < 0 ? [] : [{ ...base, ev: 'getsCounters', subject: null, player: b.on.player, counter: b.kind, bindings: { amount: { n: b.delta }, player: { player: b.on.player } } }];
      const out: Fact[] = [];
      // CR 122.1: counters put on a permanent or removed from it, once for each counter; the
      // player is who did it, when a player did.
      const moved = objFact(b.delta > 0 ? 'countersPut' : 'counterRemoved', b.on.obj);
      if (moved) {
        const n = Math.abs(b.delta);
        // What is left of that kind once this event had happened (CR 702.63a "the last time counter").
        moved.left = (moved.subject?.counters[b.kind] ?? 0) - around.laterCounters(b.on.obj, b.kind, e.seq);
        out.push({ ...moved, player: b.by ?? null, counter: b.kind, times: n, bindings: { ...moved.bindings, amount: { n }, ...(b.by === undefined ? {} : { player: { player: b.by } }) } });
      }
      if (b.kind !== 'lore' || b.delta <= 0) return out;
      const f = objFact('chapter', b.on.obj);
      if (!f || !f.subject) return out;
      const now = f.subject.counters.lore ?? 0;
      out.push({ ...f, lore: [now - b.delta, now] }, ...lastChapter({ ...f, lore: [now - b.delta, now] }));
      return out;
    }
    case 'attach': {
      const out: Fact[] = [];
      const f = b.from === undefined ? null : objFact('unattached', b.obj);
      if (f && b.from !== undefined) out.push({ ...f, bindings: { ...f.bindings, it: { obj: b.from } } });
      const on = b.to !== null && 'obj' in b.to ? find(b.to.obj) : null;
      const now = on ? objFact('attachedTo', b.obj) : null;
      if (now && on) out.push({ ...now, opposing: on });
      return out;
    }
    case 'did': return [{ ...base, ev: b.act, subject: null, player: b.seat, bindings: { player: { player: b.seat }, ...(b.n === undefined ? {} : { amount: { n: b.n } }), ...(b.obj === undefined ? {} : { it: { obj: b.obj } }),
      ...Object.fromEntries((b.votes ?? []).map(([seat, v]) => [BALLOT + seat + ':' + v, { n: 1 }])) } }];
    case 'shuffle': return [{ ...base, ev: 'shuffles', subject: null, player: b.seat, bindings: { player: { player: b.seat } } }];
    case 'crew': return b.crew.flatMap((id) => { const f = objFact('crews', id); return f ? [{ ...f, opposing: find(b.obj) }] : []; });
    case 'phase': { const f = objFact(b.out ? 'phasesOut' : 'phasesIn', b.obj); return f ? [f] : []; }
    case 'lost': return [{ ...base, ev: 'losesGame', subject: null, player: b.seat, bindings: { player: { player: b.seat } } }];
    case 'clash': return b.seats.map((seat): Fact => ({ ...base, ev: 'clashes', subject: null, player: seat, won: b.won === seat, bindings: { player: { player: seat }, [CLASH_WON]: { n: b.won === seat ? 1 : 0 } } }));
    case 'ringTempts': return [{ ...base, ev: 'ringTempts', subject: null, player: b.seat, bindings: { player: { player: b.seat }, ...(b.bearer === null ? {} : { it: { obj: b.bearer } }) } }];
    case 'acted': {
      const f = objFact(b.act, b.obj) ?? leftFact(b.act, b.obj);
      if (f && b.act === 'dealtExcess') return [{ ...f, combat: b.combat === true, bindings: { ...f.bindings, amount: { n: b.x ?? 0 } } }];
      return f ? [b.act === 'explores' && b.land !== undefined ? { ...f, explored: b.land ? 'land' : 'nonland' } : b.act === 'exploits' && b.given !== undefined ? exploitOf(f, find(b.given)) : (b.act === 'mentors' || b.act === 'champions') && b.given !== undefined ? { ...f, exploited: find(b.given), bindings: { ...f.bindings, it: { obj: b.given } } } : b.act === 'turnedFaceUp' && b.by !== undefined ? { ...f, by: b.by, ...(b.x === undefined ? {} : { x: b.x }) } : b.act === 'enlists' ? { ...f, bindings: { ...f.bindings, [ENLISTED]: { obj: b.tapped } } } : b.x === undefined ? f : { ...f, x: b.x }] : [];
    }
    case 'tap': case 'untap': case 'transform': case 'monstrous': {
      if (b.k === 'transform' && b.flipped) return [];
      const f = objFact(b.k === 'monstrous' ? 'becomesMonstrous' : b.k === 'tap' ? 'tapped' : b.k === 'untap' ? 'untapped' : 'transforms', b.obj);
      return f ? [b.k === 'monstrous' && b.x !== undefined ? { ...f, x: b.x } : b.k === 'tap' ? { ...f, ...(b.by !== undefined ? { by: b.by } : {}), ...(declaredNow(around.state, b.obj, e.seq) ? { declared: true as const } : {}) } : f] : [];
    }
    case 'target': {
      // CR 603.2, 702.21a: each permanent that becomes a target, with what targets it.
      const out: Fact[] = [];
      // Named by two of the spell's targets, it still became the target of one spell.
      const same = new Set<string>();
      // CR 700.13: one crime however many of the targets make it one.
      if (crimeAgainst(around.state, b.targets, find, b.controller)) out.push({ ...base, ev: 'crime', subject: null, player: b.controller, bindings: { player: { player: b.controller } } });
      for (const t of b.targets) {
        const key = 'obj' in t ? 'o' + t.obj : 'p' + t.player;
        if (same.has(key)) continue;
        same.add(key);
        // A player who becomes a target has no object: only an ability that says "you" asks (TriggerIR.you).
        if (!('obj' in t)) {
          out.push({ ...base, ev: 'becomesTarget', subject: null, player: b.controller, target: t, bindings: { targeter: { obj: b.obj }, player: { player: b.controller } } });
          continue;
        }
        const subject = find(t.obj);
        // "that player" is who controls the spell or ability that targets.
        if (subject) out.push({ ...base, ev: 'becomesTarget', subject, player: b.controller, target: t, bindings: { it: { obj: t.obj }, targeter: { obj: b.obj }, player: { player: b.controller } } });
      }
      return out;
    }
    case 'cast': {
      const subject = find(b.obj);
      // Where it was cast from (CR 601.2a), for "cast a spell from exile".
      const cast = findObject(around.state, b.obj)?.stack;
      const from = cast?.castFrom ?? undefined;
      // Who let it be cast from there, for "a spell cast this way" (castWays.ts).
      const via = cast?.way?.via;
      // How often a spell with kicker was kicked: each of its costs counts (CR 702.33c-e).
      const kicks = (cast?.kicked ?? []).filter((i) => i !== cast?.buybackAt).length;
      const modes = cast?.modes ?? [];
      const words = !cast ? 0 : modalsOf((subject?.abilities ?? []).flatMap((a) => (a.ir.kind === 'spell' ? a.ir.effect.steps : [])))
        .reduce((n, s, list) => n + modesFor(cast, list).reduce((k, m) => k + (s.names?.[m] ?? '').split(/\s+/).filter((w) => w !== '').length, 0), 0);
      return [{ ...base, ev: 'cast', subject, player: b.controller, modes, words, aimedAt: cast?.targets.flat().length ?? 0, mana: cast?.paid.mana.length ?? 0, ...(cast?.times !== undefined ? { paid: cast.times } : kicks > 0 ? { paid: kicks } : {}), ...(cast?.timesEach === undefined ? {} : { paidEach: cast.timesEach }), ...(typeof cast?.x === 'number' ? { x: cast.x } : {}), bindings: { it: { obj: b.obj }, player: { player: b.controller } }, ...(from === undefined ? {} : { from, zoneOwner: subject?.owner ?? b.controller }), ...(via === undefined ? {} : { via }) }, { ...base, ev: 'spendsMana', subject: null, player: b.controller, bindings: { player: { player: b.controller } } }, ...dilemma(modes)];
    }
    case 'activate': {
      // CR 602.2b: the ability is activated; the event is about its source, as it is or last was.
      const st = findObject(around.state, b.obj)?.stack;
      const subject = st ? (st.source !== null ? find(st.source) : null) ?? st.sourceLki : null;
      return [{ ...base, ev: 'activates', ...(st?.ability?.kind === 'activated' ? { activated: { exhaust: st.ability.exhaust === true, powerUp: st.ability.powerUp === true, loyalty: st.ability.loyalty !== undefined, withX: (st.ability.cost.mana ?? []).some((m) => m.kind === 'x'), ...(st.ability.called ? { [st.ability.called]: true } : {}) } } : {}), subject, player: b.controller, bindings: { player: { player: b.controller }, setOff: { obj: b.obj }, ...(subject ? { it: { obj: subject.id } } : {}) } }, ...dilemma(st?.modes ?? [])];
    }
    case 'mana': {
      // CR 605.1a, 605.3b: activating a mana ability is activating an ability, though nothing goes on the stack.
      if (b.source === null) return [];
      const subject = find(b.source);
      // The player who activated it, which need not be who gets the mana (CR 602.2, 106.12).
      const who = b.by ?? b.seat;
      const by = { ...base, subject, player: who, bindings: { player: { player: who }, ...(subject ? { it: { obj: b.source } } : {}) } };
      return [...(b.activated ? [{ ...by, ev: 'activates' as const, activated: 'mana' as const, tapCost: b.tapped === true }, { ...by, ev: 'manaResolves' as const, bindings: { ...by.bindings, amount: { n: b.added.length } } }] : []), ...(b.tapped && b.added.length > 0 ? [{ ...by, ev: 'tapsForMana' as const }] : [])];   // CR 106.12a: it has to produce some.
    }
    case 'prevented':
      // A shield that is used up prevented damage (CR 615.13): only the delayed trigger made for that shield listens (when.objs).
      return [{ ...base, ev: 'prevented', subject: null, player: 'player' in b.to ? b.to.player : null, was: b.shield, bindings: { amount: { n: b.n } } }];
    case 'control': {
      const f = objFact('losesControl', b.obj);
      return f ? [{ ...f, player: b.from }] : [];
    }
    case 'regenerated':
      // Of the shield that was used up (CR 701.19a): only the delayed trigger made for it listens (when.objs).
      return [{ ...base, ev: 'regenerates', subject: find(b.obj), player: null, was: b.shield, bindings: { it: { obj: b.obj } } }];
    case 'landPlayed': {
      // CR 305.1.
      const subject = find(b.obj);
      const from = around.cameFrom.get(b.obj);
      return [{ ...base, ev: 'playsLand', subject, player: b.seat, bindings: { it: { obj: b.obj }, player: { player: b.seat } }, ...(from === undefined ? {} : { from, zoneOwner: subject?.owner ?? b.seat }) }];
    }
    case 'damage': {
      const out: Fact[] = [];
      const src = find(b.src) ?? around.wasSpell.get(b.src) ?? null;
      const toPlayer = 'player' in b.to ? b.to.player : null;
      const amount: Binding = { n: b.n };
      const sourceSeat = src?.controller ?? around.wasControlledBy.get(b.src);
      const victim: Record<string, Binding> = 'player' in b.to ? { player: { player: b.to.player } } : { it: { obj: b.to.obj } };
      const target = 'obj' in b.to ? find(b.to.obj) : null;
      // "that creature" after damage to a player is the one that dealt it; after damage to a creature, the one dealt it.
      const dealer: Record<string, Binding> = toPlayer !== null ? { it: { obj: b.src } } : {};
      if (src) out.push({ ...base, ev: 'dealsDamage', subject: src, player: toPlayer, combat: b.combat, bindings: { ...dealer, ...victim, source: { obj: b.src }, amount, ...(sourceSeat !== undefined ? { sourcePlayer: { player: sourceSeat } } : {}) }, victim: target });
      if (toPlayer !== null) out.push({ ...base, ev: 'dealtDamage', subject: null, player: toPlayer, combat: b.combat, toPlayer: true, bindings: { ...victim, source: { obj: b.src }, amount, ...(sourceSeat !== undefined ? { sourcePlayer: { player: sourceSeat } } : {}) } });
      else if (target) out.push({ ...base, ev: 'dealtDamage', subject: target, player: target.controller, combat: b.combat, bindings: { ...victim, source: { obj: b.src }, amount, ...(sourceSeat !== undefined ? { sourcePlayer: { player: sourceSeat } } : {}) } });
      return out;
    }
    case 'dayNight':
      // CR 732.1a: from one to the other; the first day or night of the game is no such change.
      return b.is !== null && b.was !== null ? [{ ...base, ev: 'dayNight', subject: null, player: null, dayNight: b.is, bindings: {} }] : [];
    case 'plotted': case 'madness': case 'miracle': case 'spellBuried': case 'shownDrawn': {
      const f = objFact(b.k === 'plotted' ? 'becomesPlotted' : b.k === 'shownDrawn' ? 'revealsDrawn' : b.k, b.obj);
      return f ? [f] : [];
    }
    case 'unlocked': {
      const f = objFact('unlocks', b.obj);
      if (f) { f.door = b.door; f.full = b.full === true; }
      return f ? [f] : [];
    }
    case 'attackTriggered': {
      const f = objFact(b.entering ? 'entryTriggers' : 'attackTriggers', b.source);
      if (f) f.bindings.setOff = { obj: b.obj };
      return f ? [f] : [];
    }
    case 'crewed': {
      const f = objFact('crewed', b.obj);
      return f ? [{ ...f, ...(b.n === undefined ? {} : { crewers: b.n }) }] : [];
    }
    case 'foretold':
      return [{ ...base, ev: 'foretells', subject: null, player: b.seat, bindings: { player: { player: b.seat } } }];
    case 'bent':
      return [{ ...base, ev: 'bends', subject: null, player: b.seat, bindings: { player: { player: b.seat } } }];
    case 'scried':
      return [{ ...base, ev: 'scries', looked: b.surveil ? 'surveil' : 'scry', subject: null, player: b.seat, bindings: { player: { player: b.seat }, lookedAt: { n: b.n ?? 0 } } }];
    case 'note': {
      const f = b.level ? objFact('becomesLevel', b.level.obj) : null;
      return f && b.level ? [{ ...f, level: b.level.n }] : [];
    }
    case 'evidence':
      return [{ ...base, ev: 'collectsEvidence', subject: null, player: b.seat, bindings: { player: { player: b.seat } } }];
    case 'proliferated':
      return [{ ...base, ev: 'proliferates', subject: null, player: b.seat, bindings: { player: { player: b.seat } } }];
    case 'draw':
      return b.n > 0 ? [{ ...base, ev: 'draws', subject: null, player: b.seat, times: b.n, bindings: { player: { player: b.seat } } }] : [];
    case 'life':
      // CR 119.3: damage and payments are losses of life too.
      if (b.delta < 0 && b.cause !== 'fix') return (b.cause === 'payment' ? ['losesLife', 'paysLife'] as const : ['losesLife'] as const).map((ev) => ({ ...base, ev, subject: null, player: b.seat, bindings: { player: { player: b.seat }, amount: { n: -b.delta } } }));
      return b.delta > 0 && b.cause !== 'fix'
        ? [{ ...base, ev: 'gainsLife', subject: null, player: b.seat, bindings: { player: { player: b.seat }, amount: { n: b.delta } } }]
        : [];
    case 'coin':
      return b.won ? [{ ...base, ev: 'winsFlip', subject: null, player: b.seat, bindings: { player: { player: b.seat } } }] : [];
    case 'roll':
      return [{ ...base, ev: 'rolls', subject: null, player: b.seat, result: b.result, sides: b.sides, natural: b.natural ?? b.result, bindings: { player: { player: b.seat }, amount: { n: b.result }, rolled: { n: b.result } } }];
    case 'dungeonDone':
      return [{ ...base, ev: 'completesDungeon', subject: null, player: b.seat, bindings: { player: { player: b.seat } } }];
    case 'designation':
      // CR 726.3: a player became the monarch.
      return b.as === 'monarch' && b.seat !== null ? [{ ...base, ev: 'becomesMonarch', subject: null, player: b.seat, bindings: { player: { player: b.seat } } }] : [];
    case 'step':
      return [{ ...base, ev: 'step', subject: null, player: b.active, step: b.step, bindings: { player: { player: b.active } } }];
    default:
      return [];
  }
}

/**
 * CR 122.6: a permanent that enters with counters had them put on it, by its controller (122.6a).
 * One fact for each kind it entered with.
 */
const exploitOf = (f: Fact, given: Derived | null): Fact => ({ ...f, exploited: given, bindings: { ...f.bindings, ...(given ? { [EXPLOITED_STAT.power]: { n: given.power ?? 0 }, [EXPLOITED_STAT.toughness]: { n: given.toughness ?? 0 } } : {}) } });

/** "The final chapter ability of a Saga triggers" (CR 714.2b, 714.2d): its lore counters reached the last of its chapters. */
function lastChapter(f: Fact): Fact[] {
  const last = Math.max(0, ...(f.subject?.abilities ?? []).flatMap((a) => (a.ir.kind === 'triggered' ? a.ir.when.chapters ?? [] : [])));
  const [from, to] = f.lore ?? [0, 0];
  return last > from && last <= to ? [{ ...f, ev: 'finalChapter' }] : [];
}

function enteredWith(f: Fact, seq: number, around: Around): Fact[] {
  const d = f.subject;
  if (!d) return [];
  const out: Fact[] = [];
  for (const [kind, now] of Object.entries(d.counters)) {
    const n = now - around.laterCounters(d.id, kind, seq);
    if (n > 0) out.push({ ...f, ev: 'countersPut', counter: kind, times: n, left: n, bindings: { ...f.bindings, amount: { n }, player: { player: d.controller } } });
  }
  return out;
}

/** The step an event happened in: what untaps in the untap step is looked at as the next one begins (CR 502.4). */
function stepAt(state: GameState, seq: number | undefined): GameState['turn']['step'] {
  for (let i = state.events.length - 1; i >= 0 && seq !== undefined; i--) {
    const e = state.events[i] as GameEvent;
    if (e.seq <= seq && e.e.k === 'step') return e.e.step;
  }
  return state.turn.step;
}

/** The events that trigger an ability: the first and those of its "or" list. */
function eventsOf(when: TriggerIR): TriggerIR[] {
  return when.or ? [when, ...when.or] : [when];
}

/** "None of those creatures attacked you" (CR 508.1b, 508.7a): what was declared this combat, wherever the creatures are or whatever they attack since. null: the events are no longer kept. */
function sparedYou(state: GameState, seat: Seat): boolean | null {
  for (let i = state.events.length - 1; i >= 0; i--) {
    const b = state.events[i]?.e;
    if (b?.k === 'attack' && 'player' in b.target && b.target.player === seat) return false;
    if (b?.k === 'step' && (b.step === 'beginCombat' || b.step === 'main1')) return true;
  }
  return null;
}
const theirWalker = (state: GameState, lib: CardLibrary, id: ObjId, seat: Seat): boolean => {
  const d = findObject(state, id) ? characteristics.chars(state, lib, id) : null;
  return d !== null && hasType(d, 'planeswalker') && d.controller === seat;
};

/** "If two or more of those creatures are attacking you", asked again as the ability resolves (CR 603.4): of the ones it triggered for, those still attacking (CR 506.4). */
export function stillAttacking(state: GameState, lib: CardLibrary, when: TriggerIR, bindings: Readonly<Record<string, Binding>>, you: Seat): boolean {
  if (!when.recheck || !when.attackers) return true;
  const those = Object.entries(bindings).flatMap(([name, b]) => ((name === 'it' || /^also\d+$/.test(name)) && 'obj' in b ? [b.obj] : []));
  const left = (state.turn.combat?.attackers ?? []).filter((a) => those.includes(a.id) && findObject(state, a.id) !== undefined && a.target !== null
    && ('player' in a.target ? a.target.player === you : theirWalker(state, lib, a.target.obj, you)));
  return compare(tally(left.map((a) => findObject(state, a.id) ?? {})), when.attackers[0], when.attackers[1]);
}

/** Done to the swarm itself, or to what the event is about: done once, it is done to all of them. */
const OF_ITSELF = /"t":"(self|bound)"|"bound":/;
/** Speaks of one of them at all, if only to read it: what it says as the ability resolves may have changed for one and not for another (CR 608.2h). */
const READS_ITSELF = /"t":"(self|bound)"|"op":"damage"|"other":true|"once":true|"k":"resolved"|"unchosen/;   // ("Each other creature": other than that one of them. And what the turn counts for each by itself: "do this only once", "the second time this ability has resolved".)
const READS_SUBJECT = /"t":"(it|bound)"/;
const THAT_MUCH = /"bound":"amount"/;
/** "Another creature" as "a creature": for one of a swarm every other one of it is another. */
const anyOfThem = (when: TriggerIR): TriggerIR => { const { other: _other, ...filter } = when.filter ?? {}; return { ...when, filter }; };

/**
 * How often an ability triggers because the permanent that has it (has), or the one the event is about (about), stands for
 * more than are told apart (swarm.ts): each of them is an event, and has the ability (CR 603.2c). "Whenever a creature
 * dies, each opponent loses 1 life" is wanted once for each; what is done to the swarm itself ("put a
 * counter on it") once does it for them all. times: how often it triggers with its whole effect; more: how
 * often besides, with the part of it (rest) that does nothing to either ("put a counter on it. You gain 1 life"
 * gives 1 life for each); many: how many times the rules would have it. events: how many there were for each.
 * own: each sees only what happens to itself. pooled: it reads an amount they made up together, which once says all of. left: how often each of them may still trigger this turn.
 */
function swarmTimes(effect: EffectIR, has: number, about: number, own: boolean, pooled: boolean, events: number, left: number): { times: number; more: number; rest: EffectIR | null; many: number } {
  const does = doing(effect);
  const once = pooled || OF_SUBJECT.test(does);
  const times = Math.min(events * (once ? 1 : about), left) * ((own && once) || OF_ITSELF.test(does) ? 1 : has);
  const many = Math.min(MAX_SWARM, Math.min(events * about, left) * has);
  const rest = times < many ? ofNeither(effect, pooled) : null;
  return { times, more: rest ? many - times : 0, rest, many };
}

/** The instructions of an effect that do nothing to the source or the subject, when they do not hang on one that does. */
function ofNeither(effect: EffectIR, pooled: boolean): EffectIR | null {
  const steps = effect.steps.filter((s) => { const text = doing(s); return !OF_ITSELF.test(text) && !OF_SUBJECT.test(text) && !(pooled && THAT_MUCH.test(JSON.stringify(s))); });
  if (steps.length === 0 || steps.length === effect.steps.length) return null;
  return /"t":"(result|aside)"|"c":"(result|couldNot|unpaid|nobodyChosen|castThisWay|stillThere|dealtThisWay)"|"result":|"samePut"/.test(JSON.stringify(steps)) ? null : { ...effect, steps };
}

/** The creatures a player attacks or blocks with, for "attacks with three or more" (CR 508.1, 509.1). */
function declaredWith(state: GameState, lib: CardLibrary, when: TriggerIR, fact: Fact, ctx: Ctx): number {
  const combat = state.turn.combat;
  const who = fact.subject?.controller;
  if (!combat || who === undefined) return 0;
  const fits = (id: ObjId): boolean => {
    if (!findObject(state, id)) return false;
    const d = characteristics.chars(state, lib, id);
    return d.controller === who && (!when.oneOrMore || !when.filter || matchesFilter(state, when.filter, d, ctx));
  };
  // A swarm attacks as many as it stands for (swarm.ts).
  const size = (all: readonly { id: ObjId }[]): number => tally(all.map((a) => findObject(state, a.id) ?? {}));
  if (when.ev === 'blocks') return size(combat.blockers.filter((b) => fits(b.id)));
  // "attacks you with three or more creatures": only those attacking that player count.
  const you = ctx.controller;
  if (when.defender === 'youOrYours') {
    return size(combat.attackers.filter((a) => fits(a.id) && a.target !== null && ('player' in a.target ? a.target.player === you : theirWalker(state, lib, a.target.obj, you))));
  }
  if (when.defender === 'yours') return size(combat.attackers.filter((a) => fits(a.id) && a.target !== null && 'obj' in a.target && theirWalker(state, lib, a.target.obj, you)));
  return size(combat.attackers.filter((a) => (!when.defender || (a.target !== null && 'player' in a.target && a.target.player === fact.attacked)) && fits(a.id)));
}

/**
 * Which of its caster's spells this turn that fit the filter this one is, each looked at as it is on
 * the stack or last was there (CR 608.2h). null when the events no longer tell of every spell of the turn.
 */
function nthThatFits(state: GameState, lib: CardLibrary, filter: ObjectFilter, fact: Fact, ctx: Ctx): number | null {
  const seat = fact.player;
  const own = fact.subject?.id;
  if (seat === null || own === undefined) return null;
  const left = new Map<ObjId, Derived>();
  let n = 0;
  let seen = 0;
  let from = false;
  for (let i = state.events.length - 1; i >= 0; i--) {
    const e = state.events[i]?.e;
    if (!e) continue;
    if (e.k === 'step' && e.step === 'untap') break;
    if (e.k === 'zone' && e.from === 'stack') left.set(e.old, e.lki);
    if (e.k !== 'cast' || e.controller !== seat) continue;
    if (e.obj === own) from = true;
    // Those cast after it are no part of its count.
    if (!from) { seen += 1; continue; }
    seen += 1;
    const d = findObject(state, e.obj) ? characteristics.chars(state, lib, e.obj) : left.get(e.obj);
    if (!d) return null;
    if (matchesFilter(state, filter, d, ctx, lib)) n += 1;
  }
  return seen < (readTurnLog(state)?.spells[seat] ?? 0) ? null : n;
}

/** Whether a TriggerIR matches a fact, for an ability with this controller and source. lib: needed to count attackers. */
export function triggerMatches(state: GameState, when: TriggerIR, fact: Fact, ctx: Ctx, lib?: CardLibrary): boolean {
  return plainMatches(state, when, fact, ctx, lib) && (!when.more || (lib !== undefined && moreMatches(state, when, fact, {
    chars: (id) => characteristics.chars(state, lib, id), matches: (f, d) => matchesFilter(state, f, d, ctx, lib), source: ctx.source, you: ctx.controller,
    earlier: () => earlierThisTurn(state, lib, when, fact, ctx),
  })));
}

/** The trigger events asked for a time of the turn by an ability of this card, written on it or given by it ("for the first time each turn"). */
const timedOf = new WeakMap<object, readonly string[]>();
function timedEvents(def: object): readonly string[] {
  const known = timedOf.get(def);
  if (known) return known;
  const out: string[] = [];
  const look = (v: unknown): void => {
    if (typeof v !== 'object' || v === null) return;
    const w = v as { ev?: unknown; turnEvents?: TriggerIR; attackTurns?: unknown; more?: { time?: unknown } | null };
    if (w.attackTurns !== undefined) out.push('attacks');
    if (w.turnEvents) out.push(w.turnEvents.ev);
    if (typeof w.ev === 'string' && typeof w.more === 'object' && w.more?.time) out.push(w.ev);
    for (const x of Object.values(v)) look(x);
  };
  look(def);
  timedOf.set(def, out);
  return out;
}

/**
 * Keeps what happened this turn, as it then was, where a card of the game asks which time it is, whether or not
 * that card is on the battlefield yet: the list of events (events.ts) forgets the oldest in a long turn.
 */
function noteTimed(state: GameState, e: GameEvent, facts: readonly Fact[], asked: ReadonlySet<string>): void {
  for (const f of facts) {
    if (!asked.has(f.ev)) continue;
    const { itLki: _was, ...bindings } = f.bindings;
    const slim: Fact = { ...f, bindings, seq: e.seq, subject: f.subject === null ? null : { ...f.subject, abilities: [] } };
    (turnLog(state).timed ??= []).push(clone(slim));
  }
}

/** The bindings of an ability that triggers as players finish voting: who voted for what (CR 701.38). */
export const BALLOT = 'ballot:';

/** How many events of this turn so far are of this kind, whether or not the one who asks was there (CR 608.2h). */
export function eventsThisTurn(state: GameState, lib: CardLibrary, when: TriggerIR, ctx: Ctx): number {
  const seen = new Set<number>();
  for (const f of (readTurnLog(state)?.timed ?? []) as Fact[]) if (f.seq !== undefined && triggerMatches(state, when, f, ctx, lib)) seen.add(f.seq);
  return seen.size;
}

/** How many events of this turn before the fact's own the ability would have triggered for, whether or not it was there yet (CR 603.2h). */
function earlierThisTurn(state: GameState, lib: CardLibrary, when: TriggerIR, fact: Fact, ctx: Ctx): number {
  if (fact.seq === undefined) return 0;
  // ("For the first time each turn, if it was crewed by exactly two": the first time whoever crewed it.)
  const { time: _time, crewers: _crewers, ...rest } = when.more ?? {};
  const bare: TriggerIR = { ...when, more: rest };
  const seen = new Set<number>();
  // (One event counts once, whichever of its facts fit.)
  for (const f of (readTurnLog(state)?.timed ?? []) as Fact[]) {
    if (f.seq === undefined || f.seq >= fact.seq || seen.has(f.seq)) continue;
    if (when.more?.timeOf === 'player' ? f.player !== fact.player : when.more?.timeOf === 'object' && f.subject?.id !== fact.subject?.id) continue;
    if (triggerMatches(state, bare, f, ctx, lib)) seen.add(f.seq);
  }
  return seen.size;
}

function plainMatches(state: GameState, when: TriggerIR, fact: Fact, ctx: Ctx, lib?: CardLibrary): boolean {
  if (when.ev !== fact.ev) return false;
  if (when.door !== undefined && when.door !== fact.door) return false;
  if (when.full && !fact.full) return false;
  if (when.toBack && (!fact.subject || findObject(state, fact.subject.id)?.face !== 'back')) return false;
  if (when.untapped && fact.enteredTapped !== false) return false;
  if (when.tapped && fact.enteredTapped !== true) return false;
  if (when.combat && !fact.combat) return false;
  if ((when.cycled || when.cycling) && !fact.cycled) return false;
  // The discard of the source itself: collect has looked at where the card came from.
  if (when.itself && fact.ev !== 'discards') return false;
  if (when.more?.byYou && fact.by !== ctx.controller) return false;
  if (when.causedBy && (fact.by === undefined || fact.by === fact.player || fact.by === ctx.controller)) return false;
  // "Is put into exile from the battlefield": only when it left for one of those zones (CR 603.6c).
  if (when.undying && (fact.to === undefined || fact.to === 'graveyard')) return false;
  if (when.looked && when.looked !== fact.looked) return false;
  if ((when.toPlayer === true) !== (fact.toPlayer === true)) return false;
  if (when.level !== undefined && when.level !== fact.level) return false;
  if (when.activated && (fact.activated === 'mana' || (when.activated !== 'notMana' && !fact.activated?.[when.activated]))) return false;
  if (when.to && (fact.to === undefined || !when.to.includes(fact.to))) return false;
  if (when.mode !== undefined && !(fact.modes ?? []).includes(when.mode)) return false;   // the mode that says it was chosen (CR 700.2)
  // "Attacks alone", "blocks alone" (CR 506.5): the only creature declared as an attacker, or as a
  // blocker. collect runs once every defending player has declared (priority.ts), so the count is whole.
  if (when.alone && tally((when.ev === 'blocks' ? state.turn.combat?.blockers ?? [] : state.turn.combat?.attackers ?? []).map((a) => findObject(state, a.id) ?? {})) !== 1) return false;
  // "blocks a creature", "becomes blocked by a creature" (CR 509.3b, 509.3d, 509.3f): the creature on the other side.
  if (when.opposing) {
    if (!fact.opposing || !matchesFilter(state, when.opposing, fact.opposing, ctx)) return false;
  }
  if (when.subject === 'attached') {
    // "Whenever equipped creature / enchanted creature ...": what the source is attached to.
    const src = ctx.source !== null ? findObject(state, ctx.source) : undefined;
    const to = src ? src.attachedTo : ctx.lki?.attachedTo ?? null;
    // What stays behind was attached to it until it left (CR 603.10a).
    const until = ctx.source !== null && fact.held?.includes(ctx.source) === true;
    if (!until && (!fact.subject || !to || !('obj' in to) || to.obj !== fact.subject.id)) return false;
  }
  // "The creature it haunts" (CR 702.55b), whether or not it is a creature still.
  if (when.subject === 'haunted' && (!fact.subject || ctx.source === null || findObject(state, ctx.source)?.haunting !== fact.subject.id)) return false;
  if (when.becomes && fact.dayNight !== when.becomes) return false;
  if (when.made && !fact.made) return false;
  if (when.ev === 'step' && when.step !== undefined && when.step !== fact.step) return false;
  if (when.firstPostcombat && readTurnLog(state)?.postcombatMains !== 1) return false;
  // "enchanted player", "the monarch" (CR 303.4m, 726.1): the player the event is about must be that one.
  if (when.player && !eventPlayerIs(state, when.player, fact.player, ctx.source, ctx.lki, lib)) return false;
  if (when.notOwned) {
    const owner = fact.subject ? state.objects[fact.subject.id]?.owner ?? fact.subject.owner : undefined;
    if (owner === undefined || owner === (when.ev === 'cast' ? fact.player : ctx.controller)) return false;
  }
  // "Enters from anywhere other than your hand": another player's hand is somewhere else (CR 109.5). A spell is cast from its caster's.
  if (when.notFromHand && (fact.from === undefined || (fact.from === 'hand' && (when.ev !== 'enters' || fact.zoneOwner === undefined || fact.zoneOwner === ctx.controller)))) return false;
  if (when.whose !== undefined) {
    if (fact.player === null || !whoseOk(when.whose, fact.player, ctx)) return false;
  }
  // "You or a creature you control becomes the target ...": the ability's controller fits by "you", a permanent by the filter.
  const onPlayer = fact.target && 'player' in fact.target ? fact.target.player : null;
  if (when.ev === 'becomesTarget' && (onPlayer !== null ? !when.more?.anyPlayer && (!when.you || onPlayer !== ctx.controller) : when.you === 'only')) return false;
  if (when.filter && onPlayer === null) {
    if (!fact.subject || !matchesFilter(state, when.filter, fact.subject, ctx, lib)) return false;
    // "An ability of an artifact" is one of a permanent, not of a card that is cycled or unearthed (CR 109.2).
    if (when.ev === 'activates' && when.filter.zone === undefined && fact.subject.zone !== 'battlefield') return false;
  }
  if (when.victim) {
    if (!fact.victim || !matchesFilter(state, when.victim, fact.victim, ctx)) return false;
  }
  if (when.ev === 'chapter') {
    const [from, to] = fact.lore ?? [0, 0];
    if (!fact.subject || fact.subject.id !== ctx.source || !(when.chapters ?? []).some((n) => n > from && n <= to)) return false;
  }
  // CR 603.2h: the nth spell; the nth card drawn or loss of life, which one event may pass (three cards drawn at once).
  if (when.aimed && !(fact.aimedAt ?? 0)) return false;
  if (when.targets) {
    const at = fact.subject ? findObject(state, fact.subject.id)?.stack?.targets.flat() ?? [] : [];
    const wanted = when.targets;
    const all = ctx.lib;
    if (all === undefined || !at.some((t) => 'obj' in t && findObject(state, t.obj)?.zone === 'battlefield' && matchesFilter(state, wanted, characteristics.chars(state, all, t.obj), ctx, all))) return false;
  }
  if (when.bySpell) {
    const by = fact.bindings.targeter;
    if (!by || !('obj' in by) || findObject(state, by.obj)?.stack?.kind !== 'spell') return false;
  }
  if (when.result !== undefined && (fact.result === undefined || !compare(when.more?.natural ? fact.natural ?? fact.result : fact.result, when.result[0], when.result[1]))) return false;
  if (when.byActivated) {
    const by = fact.bindings.targeter;
    if (!by || !('obj' in by) || findObject(state, by.obj)?.stack?.kind !== 'activated') return false;
  }
  if (when.ev === 'becomesTarget' && when.nth !== undefined) {
    const n = (fact.targetedBy ?? []).reduce((sum, k, seat) => sum + (when.whose === undefined || whoseOk(when.whose, seat, ctx) ? k : 0), 0);
    if (n !== when.nth) return false;
  } else if (when.nth !== undefined && when.ev === 'cast' && when.filter) {
    // "Your first noncreature spell each turn": only the spells that fit are counted (CR 603.2h).
    if (!lib || nthThatFits(state, lib, when.filter, fact, ctx) !== when.nth) return false;
  } else if (when.nth !== undefined && when.ev === 'putIntoGraveyard') {
    // "Whenever one or more land cards are put into your graveyard ... for the first time each turn": earlier ones of that kind count, also from before the ability was there.
    if (when.nth !== 1 || fact.player === null || fact.seq === undefined || !firstIntoGraveyard(state, fact.player, when.filter?.types ?? [], fact.seq)) return false;
  } else if (when.nth !== undefined && !(fact.nthRange ? when.nth > fact.nthRange[0] && when.nth <= fact.nthRange[1] : fact.nth === when.nth)) return false;
  // A delayed trigger about particular permanents ("if that creature dies this way", CR 603.7c).
  // What only happens to a permanent that stays ("becomes tapped") has no "was": its own id.
  if (when.objs) {
    const id = fact.was ?? fact.subject?.id;
    if (id === undefined || !when.objs.includes(id)) return false;
  }
  // A delayed trigger for one player's step ("at the beginning of its controller's next end step", CR 603.7).
  if (when.seat !== undefined && fact.player !== when.seat) return false;
  if (when.unsacrificed && fact.sacrificed) return false;
  if (when.damagedBy) {
    // "a creature dealt damage by ~ this turn dies": the turn's log knows who damaged what.
    let by: ObjId | null = ctx.source;
    if (when.damagedBy === 'attached') {
      const src = ctx.source !== null ? findObject(state, ctx.source) : undefined;
      const to = src ? src.attachedTo : ctx.lki?.attachedTo ?? null;
      by = to && 'obj' in to ? to.obj : null;
    }
    const log = readTurnLog(state);
    const dealt = when.damagedInCombat ? log?.combatDamagedBy : log?.damagedBy;
    if (by === null || fact.was === undefined || !(dealt?.[fact.was] ?? []).includes(by)) return false;
  }
  if (when.from && (fact.from === undefined || !when.from.includes(fact.from))) {
    const cast = when.orCast && fact.from === 'stack' && fact.subject ? castFromZone(state, fact.subject.id) : null;
    if (cast === null || !when.from?.includes(cast)) return false;
  }
  if (when.fromWhose === 'your' && fact.zoneOwner !== ctx.controller) return false;
  // "Whenever you cast a spell this way": only by a permission this ability's source gave.
  if (when.thisWay && (ctx.source === null || fact.via !== ctx.source)) return false;
  if (when.noncombat && fact.combat) return false;
  if (when.during && !when.during.includes(when.during.length === 1 && when.during[0] === 'untap' ? stepAt(state, fact.seq) : state.turn.step)) return false;
  if (when.counter !== undefined && fact.counter !== when.counter) return false;
  if (when.last && fact.left !== 0) return false;
  // "When the tenth counter is put on ~": there were fewer before this event, and now there are that many (CR 122.1).
  if (when.reaches !== undefined && (fact.left === undefined || fact.left < when.reaches || fact.left - fact.times >= when.reaches)) return false;
  if (when.turn === 'notTheirs') { if (fact.player === state.turn.active) return false; } else if (when.turn === 'theirs' ? fact.player !== state.turn.active : when.turn && (state.turn.active === ctx.controller) !== (when.turn === 'your')) return false;
  // CR 506.2: "attacks you", "attacks a player other than you": a player, not a planeswalker.
  // "attacks you or a planeswalker you control", "attacks a player", "attacks one of your opponents or a planeswalker they control" (CR 508.1b).
  if (when.defender) {
    if (fact.attacked === undefined) return false;
    const player = fact.attacked;
    const walker = fact.attackedOf ?? null;
    const you = ctx.controller;
    const fits = when.defender === 'you' ? player === you
      : when.defender === 'notYou' ? player !== null && player !== you
      : when.defender === 'player' ? player !== null
      : when.defender === 'enchanted' ? eventPlayerIs(state, 'enchanted', player, ctx.source, ctx.lki)
      : when.defender === 'yours' ? walker === you
      : when.defender === 'youOrYours' ? player === you || walker === you
      : when.defender === 'enchantedOrTheirs' ? [player, walker].some((seat) => seat !== null && eventPlayerIs(state, 'enchanted', seat, ctx.source, ctx.lki))
      : (player !== null && player !== you) || (walker !== null && walker !== you);
    if (!fits) return false;
    const { defenderHas } = when;
    if (defenderHas && (player === null || !lib || !compare(characteristics.allChars(state, lib, 'battlefield').filter((d) => d.controller === player && matchesFilter(state, { ...defenderHas.filter, controller: 'any' }, d, { controller: you, source: ctx.source })).length, ...defenderHas.n))) return false;
    if (when.defenderIs && (player === null || !(when.defenderIs === 'moreLife' ? (state.players[player]?.life ?? 0) > (state.players[you]?.life ?? 0) : playerIs(state, player, when.defenderIs)))) return false;
  }
  if (when.hurtHas !== undefined) {
    const lands = (seat: Seat): number => (lib ? characteristics.allChars(state, lib, 'battlefield').filter((d) => d.controller === seat && hasType(d, 'land')).length : 0);
    if (fact.player === null || lands(fact.player) <= lands(ctx.controller)) return false;
  }
  if (when.attackers && (!lib || !compare(declaredWith(state, lib, when, fact, ctx), when.attackers[0], when.attackers[1]))) return false;
  if (when.alongside) {
    // "~ and at least two other creatures attack" (CR 508.1): the other creatures declared with it.
    const others = tally((state.turn.combat?.attackers ?? []).map((a) => findObject(state, a.id) ?? {})) - 1;
    if (!compare(others, when.alongside[0], when.alongside[1])) return false;
  }
  if (when.withBigger) {
    const own = fact.subject?.power ?? null;
    if (!lib || own === null || !(state.turn.combat?.attackers ?? []).some((a) => a.id !== fact.subject?.id && findObject(state, a.id) !== undefined && (characteristics.chars(state, lib, a.id).power ?? 0) > own)) return false;
  }
  return true;
}

// ---------------------------------------------------------------------------------------------
// collect
// ---------------------------------------------------------------------------------------------

/** What is done by each player: "whenever an opponent discards one or more cards" is one event for each of them (CR 603.2c). */
const DONE_BY: ReadonlySet<string> = new Set<TriggerIR['ev']>(['discards', 'mills', 'sacrificed', 'createsToken', 'putIntoGraveyard', 'leavesGraveyard']);
/** Whose event of several a "one or more" ability is told of; empty when it is one for all of them. */
const doneBy = (when: TriggerIR, fact: Fact): string => (when.oneOrMore && when.whose !== undefined && !when.more?.asOne && DONE_BY.has(when.ev) ? 'p' + String(fact.player) : '');
/** Which tokens were created at the same time: the seq of the event of the first of them (events.ts with). */
const madeWith = (e: GameEvent): number | null => (e.e.k === 'created' ? e.e.with ?? e.seq : null);
/** The sources that may have seen the batch, with their time on the battlefield. */
function candidates(state: GameState, lib: CardLibrary, events: readonly GameEvent[]): { pool: Candidate[]; runs: Map<number, number> } {
  const entered = new Map<ObjId, number>();
  /** Permanents that enter together (one zones.moveObjects call) share the event's batch number. */
  const enteredRun = new Map<ObjId, number>();
  const left = new Map<ObjId, { seq: number; run: number; lki: Derived; asEnters?: ObjId }>();
  // Objects that leave together (one zones.moveObjects call) share the event's batch number.
  const runs = new Map<number, number>();
  for (const e of events) {
    const b = e.e;
    if (b.k === 'zone' && b.from === 'battlefield' && b.to !== 'battlefield') {
      runs.set(e.seq, b.batch);
      left.set(b.old, { seq: e.seq, run: b.batch, lki: b.lki, ...(b.asEnters === undefined ? {} : { asEnters: b.asEnters }) });
    }
    if (b.k === 'zone' && b.to === 'battlefield' && b.new !== null) { entered.set(b.new, e.seq); enteredRun.set(b.new, b.batch); }
    if (b.k === 'created' && b.zone === 'battlefield') { entered.set(b.obj, e.seq); enteredRun.set(b.obj, b.with ?? e.seq); }
  }
  // Only asked of what is done as something enters, and that is rare.
  const groups = new Map<number, Set<ObjId>>();
  if (events.some((e) => e.asEnters !== undefined || ((e.e.k === 'zone' || e.e.k === 'life') && e.e.asEnters !== undefined))) {
    for (const [id, run] of enteredRun) groups.set(run, (groups.get(run) ?? new Set()).add(id));
  }
  const beside = (run: number | undefined): { beside?: ReadonlySet<ObjId> } => { const all = run === undefined ? undefined : groups.get(run); return all ? { beside: all } : {}; };
  const out: Candidate[] = [];
  for (const d of characteristics.allChars(state, lib, 'battlefield')) {
    const run = enteredRun.get(d.id);
    out.push({ d, entered: entered.get(d.id) ?? -1, left: null, ...(run !== undefined ? { enteredRun: run, ...beside(run) } : {}) });
  }
  for (const [id, l] of left) {
    const run = enteredRun.get(id);
    out.push({ d: l.lki, entered: entered.get(id) ?? -1, left: { seq: l.seq, run: l.run, ...(l.asEnters === undefined ? {} : { asEnters: l.asEnters, entry: enteredRun.get(l.asEnters) }) }, ...(run !== undefined ? { enteredRun: run, ...beside(run) } : {}) });
  }
  // Cards in graveyards with an ability that triggers from there ("return ~ from your graveyard", CR 113.6).
  const arrived = new Map<ObjId, number>();
  const arrivedRun = new Map<ObjId, number>();
  for (const e of events) if (e.e.k === 'zone' && e.e.to === 'graveyard' && e.e.new !== null) { arrived.set(e.e.new, e.seq); arrivedRun.set(e.e.new, e.e.batch); }
  for (const d of characteristics.allChars(state, lib, 'graveyard')) {
    if (d.abilities.some((a) => a.ir.kind === 'triggered' && (a.ir.zone === 'graveyard' || ofItself(a.ir.when) || ownBurial(a.ir.when)))) { const run = arrivedRun.get(d.id); out.push({ d, entered: arrived.get(d.id) ?? -1, left: null, zone: 'graveyard', ...(run !== undefined ? { enteredRun: run } : {}) }); }
  }
  // A spell just cast, for its own "when you cast this spell" (storm, cascade; CR 113.6d, 601.2i): it sees its own casting and nothing else.
  for (const e of events) {
    if (e.e.k !== 'cast' || !findObject(state, e.e.obj)) continue;
    const d = withOwnKeywords(state, lib, characteristics.chars(state, lib, e.e.obj));
    if (d.abilities.some((a) => a.ir.kind === 'triggered' && ownCasting(a.ir.when))) out.push({ d, entered: -1, left: null, zone: 'stack' });
  }
  // A card just revealed for its miracle, for that ability alone (CR 702.94a).
  for (const e of events) {
    if (e.e.k === 'miracle' && findObject(state, e.e.obj)?.zone === 'hand') out.push({ d: characteristics.chars(state, lib, e.e.obj), entered: -1, left: null, zone: 'hand' });
  }
  // Emblems: their abilities work from the command zone (CR 114.4).
  out.push(...emblemCandidates(state, lib, events));
  // A card in the command zone with an ability that triggers from there (CR 113.6, 903): only what happened after it got there.
  if (state.zones.command.length > 0) {
    const came = new Map<ObjId, number>();
    for (const e of events) if (e.e.k === 'zone' && e.e.to === 'command' && e.e.new !== null) came.set(e.e.new, e.seq);
    for (const id of state.zones.command) {
      if (findObject(state, id)?.kind !== 'card') continue;
      const d = characteristics.chars(state, lib, id);
      if (d.abilities.some((a) => a.ir.kind === 'triggered' && worksIn(a.ir, 'command'))) out.push({ d, entered: came.get(id) ?? -1, left: null, zone: 'command' });
    }
  }
  // The same for exiled cards: the abilities of a suspended card (CR 702.62a; suspend.ts).
  if (state.zones.exile.length > 0) {
    const exiled = new Map<ObjId, number>();
    for (const e of events) if (e.e.k === 'zone' && e.e.to === 'exile' && e.e.new !== null) exiled.set(e.e.new, e.seq);
    for (const d of characteristics.allChars(state, lib, 'exile')) {
      if (d.abilities.some((a) => a.ir.kind === 'triggered' && (a.ir.zone === 'exile' || ofItself(a.ir.when)))) out.push({ d, entered: exiled.get(d.id) ?? -1, left: null, zone: 'exile' });
    }
  }
  // A card discarded to anywhere else, or that has moved on since: its own ability triggers from wherever it wound up
  // (CR 702.29c, 701.9), told by what it last was in the hand. In a hidden zone nothing finds the card any more (CR 400.7e).
  for (const e of events) {
    const b = e.e;
    if (b.k !== 'zone' || b.from !== 'hand' || (b.cause !== 'discard' && b.cause !== 'cycle')) continue;
    if (!b.lki.abilities.some((a) => a.ir.kind === 'triggered' && ofItself(a.ir.when))) continue;
    const now = b.new === null ? undefined : findObject(state, b.new);
    if (now && (now.zone === 'graveyard' || now.zone === 'exile' || now.zone === 'battlefield')) continue;
    out.push({ d: { ...clone(b.lki), id: now?.zone === 'command' ? now.id : b.old }, entered: e.seq, left: null, zone: 'graveyard' });
  }
  return { pool: out, runs };
}

/** "When you cycle ~", "when ... causes you to discard ~": of the discard of the card that says it. */
const ofItself = (w: TriggerIR): boolean => w.cycled === true || w.itself === true;

/** "When ~ is put into a graveyard from anywhere", "... into your graveyard from your library": the arrival of the card that says it. */
const ownBurial = (w: TriggerIR): boolean => w.ev === 'putIntoGraveyard' && w.filter?.nameIsSelf === true && !w.oneOrMore;
/** The card in the graveyard this very event put there, from anywhere but the battlefield: that one is told by what left (CR 603.10a). */
const buriedNow = (c: Candidate, e: GameEvent, fact: Fact): boolean => c.zone === 'graveyard' && fact.ev === 'putIntoGraveyard' && c.entered === e.seq && fact.from !== 'battlefield';

/** "When you cast this spell": the one trigger event an ability of a spell on the stack answers to. */
/** "This spell has cascade as long as there are four or more card types among cards in your graveyard": the spell as it has just been cast (CR 113.6, 702.85a). */
function withOwnKeywords(state: GameState, lib: CardLibrary, d: Derived): Derived {
  const given = d.abilities.flatMap(({ ir, origin }) => (ir.kind === 'static' && ir.zone === 'stack' && (!ir.cond || condition(state, lib, ir.cond, { controller: d.controller, source: d.id }) === true)
    ? ir.mods.flatMap((m) => ('modify' in m && m.modify.k === 'addAbilities' ? m.modify.abilities.map((a) => ({ ir: a, origin })) : [])) : []));
  if (given.length === 0) return d;
  const more: Derived = { ...d, abilities: given, keywords: given.flatMap((a) => (a.ir.kind === 'keyword' ? [a.ir.kw] : [])) };
  expandKeywords(more);
  return { ...d, abilities: [...d.abilities, ...more.abilities] };
}
const ownCasting = (w: TriggerIR): boolean => w.ev === 'cast' && w.filter?.nameIsSelf === true && !w.or;

/** Whether this draw has in it the first card that player draws in their own draw step (CR 504.1). */
function drewFirst(events: readonly GameEvent[], e: GameEvent, state: GameState): boolean {
  if (e.e.k !== 'draw') return false;
  const seat = e.e.seat;
  const all = state.events.some((x) => x.seq === e.seq) ? state.events : events;
  for (let i = all.findIndex((x) => x.seq === e.seq) - 1; i >= 0; i--) {
    const b = all[i]?.e;
    if (b?.k === 'step') return b.step === 'draw' && b.active === seat;
    if (b?.k === 'draw' && b.seat === seat && b.n > 0) return false;
  }
  return false;
}

/** Whether a candidate saw an event: there right after it, or for a look-back event right before it. */
function saw(c: Candidate, e: GameEvent, fact: Fact, runOf: (seq: number) => number): boolean {
  // From a graveyard: only what happened after the card got there (it sees no leaving it was part of, CR 603.10a).
  if (c.zone === 'stack') return e.e.k === 'cast' && e.e.obj === c.d.id;
  // "Whenever you reveal a land card this way": by what this permanent says itself.
  if (e.e.k === 'shownDrawn') return e.e.by.includes(c.d.id);
  if (c.zone === 'hand') return e.e.k === 'miracle' && e.e.obj === c.d.id;
  // What died at the same time as it did was gone before it got there (CR 603.10a), whichever of them the move took first.
  if (c.zone === 'graveyard' && c.enteredRun !== undefined && e.e.k === 'zone' && e.e.from === 'battlefield' && e.e.batch === c.enteredRun && !buriedNow(c, e, fact)) return false;
  // Cycled or discarded: the card sees the discard that put it where it is (CR 702.29c); collect keeps that to its own.
  if (c.zone !== undefined) return c.entered < e.seq || (fact.ev === 'discards' && c.entered === e.seq) || buriedNow(c, e, fact);
  // Devoured as something enters (CR 702.82a): what enters was not there yet when it left (CR 603.10a), and what left is not there any more to see it enter (CR 603.6a).
  // The same of life paid as it enters.
  if ((e.e.k === 'zone' || e.e.k === 'life') && e.e.asEnters === c.d.id) return false;
  // And of whatever else is done as it enters, but for the counters it enters with (CR 122.6).
  if (e.asEnters?.includes(c.d.id) && !(e.e.k === 'counters' && 'obj' in e.e.on && e.e.on.obj === c.d.id)) return false;
  if (c.left?.asEnters !== undefined && ((e.e.k === 'zone' && e.e.to === 'battlefield' && (e.e.new === c.left.asEnters || e.e.batch === c.left.entry)) || (e.e.k === 'created' && e.e.obj === c.left.asEnters))) return false;
  // What is done as one permanent enters is done before any of those that enter with it is there (CR 603.6a, 614.12), whichever the move took first.
  if ((e.e.k === 'zone' || e.e.k === 'life') && e.e.asEnters !== undefined && c.beside?.has(e.e.asEnters)) return false;
  if (e.asEnters?.some((id) => c.beside?.has(id)) && !(e.e.k === 'counters' && 'obj' in e.e.on && c.beside?.has(e.e.on.obj))) return false;
  if (fact.looksBack) {
    if (c.entered >= e.seq) return false;
    return c.left === null || c.left.run >= runOf(e.seq);
  }
  // What entered at the same time as it did, it saw enter, whichever of them the move took first (CR 603.6a).
  const together = c.enteredRun !== undefined && (e.e.k === 'zone' ? e.e.to === 'battlefield' && e.e.from !== 'battlefield' && e.e.batch === c.enteredRun : e.e.k === 'created' && e.e.zone === 'battlefield' && (e.e.with ?? e.seq) === c.enteredRun);
  if (c.entered > e.seq && !together) return false;
  return c.left === null || c.left.seq > e.seq;
}

/** CR 603.2-603.4, 603.7, 603.10; see TriggersModule in contracts.ts. */
export const collect: TriggersModule['collect'] = (state, lib) => {
  const events = eventsSince(state, state.triggerCursor);
  state.triggerCursor = state.eventSeq;
  if (events.length === 0) return 0;
  noteEntered(state, events);

  const { pool, runs } = candidates(state, lib, events);
  const live = new Map<ObjId, Derived>();
  for (const c of pool) if (c.left === null) live.set(c.d.id, c.d);
  const lkiOf = new Map<ObjId, Derived>();
  for (const c of pool) if (c.left !== null) lkiOf.set(c.d.id, c.d);
  const find = (id: ObjId): Derived | null => {
    const d = live.get(id) ?? lkiOf.get(id);
    if (d) return d;
    return findObject(state, id) ? characteristics.chars(state, lib, id) : null;
  };
  // The batch number of each leave event.
  const runOf = (seq: number): number => runs.get(seq) ?? seq;

  // What factsOf asks about the batch: where things came from, and counters put on later.
  const cameFrom = new Map<ObjId, ZoneName>();
  for (const e of events) if (e.e.k === 'zone' && e.e.new !== null) cameFrom.set(e.e.new, e.e.from);
  const laterCounters = (id: ObjId, kind: string, seq: number): number => {
    let n = 0;
    for (const e of events) if (e.seq > seq && e.e.k === 'counters' && 'obj' in e.e.on && e.e.on.obj === id && e.e.kind === kind) n += e.e.delta;
    return n;
  };
  const wasControlledBy = new Map<ObjId, Seat>(events.flatMap((x) => (x.e.k === 'zone' ? [[x.e.old, x.e.lki.controller] as [ObjId, Seat]] : [])));
  const wasSpell = new Map<ObjId, Derived>(events.flatMap((x) => (x.e.k === 'zone' && x.e.from === 'stack' ? [[x.e.old, x.e.lki] as [ObjId, Derived]] : [])));
  const tappedAfter = (d: Derived, seq: number): boolean => {
    const next = events.find((e) => e.seq > seq && (e.e.k === 'tap' || e.e.k === 'untap') && e.e.obj === d.id);
    return next ? next.e.k === 'untap' : d.tapped;
  };
  const around: Around = { state, cameFrom, wasControlledBy, wasSpell, laterCounters, tappedAfter };
  // Counters of several kinds put on one permanent one after the other are one putting of
  // "one or more counters" (proliferate, CR 701.34); the same kind again is another.
  const counterRun = new Map<number, number>();
  /** The place of the event before this one, past a choice made within one instruction ("two +1/+1 counters and a flying or lifelink counter"). */
  const before = (k: number): number => { let at = k - 1; for (let x = events[at]?.e; x?.k === 'choice' && x.within; x = events[at]?.e) at--; return at; };
  events.forEach((e, k) => {
    const prev = events[before(k)];
    const same = prev !== undefined && e.e.k === 'counters' && prev.e.k === 'counters' && 'obj' in e.e.on && 'obj' in prev.e.on && e.e.on.obj === prev.e.on.obj
      && e.e.kind !== prev.e.kind && Math.sign(e.e.delta) === Math.sign(prev.e.delta);
    counterRun.set(e.seq, same ? counterRun.get(prev.seq) ?? prev.seq : e.seq);
  });
  /** Counters put on one permanent after another, with nothing in between: one instruction's, for "on one or more creatures". */
  const counterStart = (e: GameEvent): number => { let k = events.indexOf(e); while (events[before(k)]?.e.k === 'counters') k = before(k); return events[k]?.seq ?? e.seq; };
  let added = 0;
  const once = new Set<string>();
  // For an ability with several events: which of them an event fitted first (CR 603.2c: one event, one trigger).
  const fitted = new Map<string, number>();
  // Only permanents and emblems lend a "triggers an additional time": a card that is listening from the command zone or a graveyard does not (CR 113.6).
  const board = [...live.values()].filter((d) => d.zone === 'battlefield' || d.kind === 'emblem');
  // causes: the permanents whose entering, attacking or dying made the ability trigger (CR 603.2d).
  // there: the permanents that lend theirs, those of now unless told otherwise.
  const add = (t: Omit<PendingTrigger, 'id'>, causes?: (ev: CauseEv, you: Seat) => readonly Derived[], there: () => readonly Derived[] = () => board): void => {
    // "If a triggered ability of a creature you control triggers, that ability triggers an
    // additional time" (CR 603.2d): once more for each such effect, for an ability of a permanent.
    const src = t.delayed === null && t.source !== null ? t.sourceLki ?? find(t.source) : null;
    if (causes && triggerStopped(state, lib, src, there(), causes, isWard(src, t.abilityIndex))) return;
    const times = 1 + (src && (src.zone === 'battlefield' || src.zone === 'stack' || src.kind === 'emblem') ? extraTriggers(state, lib, src, there(), t.ability?.kind === 'triggered' && t.ability.when.ev === 'draws', causes) : 0);
    const ownEntry = src !== null && src !== undefined && causes !== undefined && causes('enters', t.controller).some((d) => d.id === src.id);
    for (let k = 0; k < times; k++) state.pendingTriggers.push({ id: newTriggerId(state), ...(k === 0 ? t : clone(t)), ...(ownEntry ? { ownEntry: true as const } : {}) });
    added += times;
  };

  /** Swarms of which tokens were told apart, each for a trigger of its own: those, what is left of it, and how many it stood for. */
  const parts = new Map<ObjId, { ids: ObjId[]; rest: ObjId | null; of: number }>();
  const sizeOf = (d: Derived): number => Math.max(howMany(d), parts.get(d.id)?.of ?? 1);
  const allOf = (id: ObjId): ObjId[] => { const p = parts.get(id); return p ? [...p.ids, ...(p.rest === null ? [] : [p.rest])] : [id]; };
  /** n single tokens of a swarm on the battlefield; null when it has left: nothing can be done to those any more. */
  const apart = (id: ObjId, n: number): ObjId[] | null => {
    if (findObject(state, id)?.zone !== 'battlefield') return null;
    const p = parts.get(id) ?? { ids: [id], of: howMany(findObject(state, id)), rest: separate(state, id, 1) };
    parts.set(id, p);
    while (p.ids.length < n && p.rest !== null) {
      const next = p.rest;
      p.rest = separate(state, next, 1);
      p.ids.push(next);
    }
    return p.ids;
  };
  const oneOf = (d: Derived, id: ObjId): Derived => { const { many: _many, ...one } = clone(d); return { ...one, id }; };
  /** What a trigger was told, with the one token it is about in place of its swarm, and what that one dealt. */
  const meaning = (from: ObjId | undefined, it: ObjId | null, dealt: number | undefined, told: Record<string, Binding>): Record<string, Binding> => {
    if (from !== undefined && it !== null && it !== from) for (const [name, b] of Object.entries(told)) if ('obj' in b && b.obj === from) told[name] = { ...b, obj: it };
    if (dealt !== undefined && told.amount) told.amount = { n: dealt };
    return told;
  };
  /** Triggers that do something to whole swarms: they are told of every part once all are divided. */
  const collective: PendingTrigger[] = [];
  const tellOfParts = (told: Record<string, Binding>): void => {
    const them = Object.entries(told).flatMap(([name, b]) => ((name === 'it' || /^also\d+$/.test(name)) && 'obj' in b ? [b.obj] : []));
    let k = 1;
    for (const id of new Set(them.flatMap(allOf))) {
      if (them.includes(id)) continue;
      while ('also' + k in told) k += 1;
      told['also' + k] = { obj: id };
    }
  };
  /** What each of a swarm dealt with this event; run: with all that it dealt at the same time. */
  const sharesDealt = (e: GameEvent, run: boolean): Share[] | null => {
    if (e.e.k === 'life') return e.e.shares ? addShares([], 0, e.e.shares) : null;
    let out: Share[] | null = null;
    for (const x of run ? events : [e]) {
      if (x.e.k !== 'damage' || !x.e.shares || damageRun(x) !== damageRun(e)) continue;
      // As many as were dealt it, whatever has become of them since. Each that dealt it to itself did so once.
      const many = { many: x.e.many ?? 1 };
      const itself = 'obj' in x.e.to && x.e.to.obj === x.e.src;
      out = addShares(out ?? [], 0, x.e.shares.map(([n, k]): Share => (itself ? [n, forEach(k, many)] : [run ? forEach(n, many) : n, k])));
    }
    return out;
  };

  /** How many of this declaration's attackers fit a "one or more ... attack" trigger (per attacked player when it triggers for each). */
  const declaredTogether = (when: TriggerIR, fact: Fact, ctx: Ctx): number => {
    const perPlayer = when.defender !== undefined && when.defender !== 'you' && when.defender !== 'youOrYours' && when.defender !== 'enchantedOrTheirs';
    let n = 0;
    for (const x of events) {
      if (x.e.k !== 'attack') continue;
      for (const f of factsOf(x, find, around)) if (f.ev === 'attacks' && (!perPlayer || (f.attacked === fact.attacked && f.attackedOf === fact.attackedOf && (when.defender !== 'yours' || JSON.stringify(f.struck) === JSON.stringify(fact.struck)))) && triggerMatches(state, when, f, ctx, lib)) n += howMany(f.subject);
    }
    return n;
  };

  /** What one "one or more ..." event is, so that the events that make it up trigger it once (CR 603.2c). */
  const oneMoment = (when: TriggerIR, fact: Fact, e: GameEvent): string => {
    if (e.e.k === 'zone') return 'z' + e.e.batch + doneBy(when, fact);
    if (e.e.k === 'created') return 'n' + madeWith(e) + doneBy(when, fact);
    if (e.e.k === 'target') return 't' + e.e.obj;
    // Counters: once for each permanent they are put on. "Attacks a player other than you": once for each such player.
    return when.more?.players ? e.e.k : when.more?.together ? 'cc' + counterStart(e) : e.e.k === 'counters' ? 'c' + (fact.subject?.id ?? '') + '/' + (counterRun.get(e.seq) ?? e.seq) : when.defender !== undefined && when.defender !== 'you' && when.defender !== 'youOrYours' && when.defender !== 'enchantedOrTheirs' ? 'a' + String(fact.attacked ?? 'w' + String(when.defender === 'yours' && fact.struck && 'obj' in fact.struck ? fact.struck.obj : fact.attackedOf)) 
      // Damage to a player: once for each player dealt damage, however many of them dealt it.
      : e.e.k === 'damage' && when.ev === 'dealsDamage' && when.whose !== undefined ? 'damage' + String(fact.player) : e.e.k;
  };

  /** "Whenever you discard one or more cards, ... that many ...": how many of them moved at that one time (CR 603.2c); the same moment as the ability's one trigger is counted by. */
  const movedTogether = (when: TriggerIR, fact: Fact, e: GameEvent, ctx: Ctx): number => {
    const moment = (x: GameEvent): string => (x.e.k === 'zone' ? 'z' + x.e.batch : x.e.k === 'created' ? 'n' + madeWith(x) : x.e.k);
    let n = 0;
    for (const x of events) if (moment(x) === moment(e)) for (const f of factsOf(x, find, around)) if (f.ev === fact.ev && doneBy(when, f) === doneBy(when, fact) && triggerMatches(state, when, when.during ? { ...f, seq: x.seq } : f, ctx, lib)) n += howMany(f.subject);
    return n;
  };

  /** "The total power of those creatures" after "whenever one or more creatures ... die": each as it last was on the battlefield (CR 603.10a, 608.2h). */
  const totalTogether = (when: TriggerIR, fact: Fact, e: GameEvent, ctx: Ctx, stat: 'power' | 'toughness' | 'manaValue'): number => {
    let n = 0;
    for (const x of events) if (x.e.k === 'zone' && e.e.k === 'zone' && x.e.batch === e.e.batch) for (const f of factsOf(x, find, around)) if (f.ev === fact.ev && triggerMatches(state, when, f, ctx, lib)) n += f.subject ? forEach(statFor(f.subject, stat), f.subject) : 0;
    return n;
  };

  /** How much the ones a "one or more ... deal damage to a player" trigger speaks of dealt this player in this event (CR 603.2c). */
  const dealtTogether = (when: TriggerIR, fact: Fact, ctx: Ctx): number => {
    let n = 0;
    for (const x of events) {
      if (x.e.k !== 'damage' || !('player' in x.e.to) || x.e.to.player !== fact.player) continue;
      for (const f of factsOf(x, find, around)) if (f.ev === 'dealsDamage' && triggerMatches(state, when, f, ctx, lib)) n += x.e.n;
    }
    return n;
  };

  /** The players one event of several was about (TriggerMore.players), and all that they were dealt (CR 603.2c). */
  const playersOf = (when: TriggerIR, fact: Fact, e: GameEvent, ctx: Ctx): Record<string, Binding> => {
    if (e.e.k === 'attack') {
      const at = new Set<Seat>();
      for (const x of events) if (x.e.k === 'attack') for (const f of factsOf(x, find, around)) if (f.ev === fact.ev && typeof f.attacked === 'number' && triggerMatches(state, when, f, ctx, lib)) at.add(f.attacked);
      return when.whose !== undefined ? {} : Object.fromEntries([...at].map((player, i) => [i === 0 ? 'player' : 'alsoPlayer' + i, { player }]));
    }
    if (e.e.k !== 'damage') return {};
    const seats = new Set<Seat>();
    let n = 0;
    for (const x of events) {
      if (x.e.k !== 'damage' || !('player' in x.e.to) || (!when.oneOrMore && damageRun(x) !== damageRun(e))) continue;
      for (const f of factsOf(x, find, around)) if (f.ev === fact.ev && triggerMatches(state, when, f, ctx, lib)) { seats.add(x.e.to.player); n += x.e.n; }
    }
    return { ...Object.fromEntries([...seats].map((player, i) => [i === 0 ? 'player' : 'alsoPlayer' + i, { player }])), players: { n: seats.size }, amount: { n } };
  };

  /**
   * "Whenever ~ deals damage" speaks of all that one source deals at the same time, and triggers once for it (CR 603.2c,
   * 510.2): the first event of it, and what the ability is told. "That much" is the total; "it" is what dealt the
   * damage, or with "that creature" said of ~ every permanent it damaged (TriggerIR.damagedIt).
   */
  const damageRun = (e: GameEvent): number => (e.e.k === 'damage' ? e.e.with ?? e.seq : e.seq);
  const dealtAtOnce = (e: GameEvent, damagedIt: boolean): Record<string, Binding> => {
    const out: Record<string, Binding> = {};
    const hit: ObjId[] = [];
    let n = 0;
    for (const x of events) {
      if (x.e.k !== 'damage' || damageRun(x) !== damageRun(e)) continue;
      // (Each of a swarm that is hit is dealt it.)
      n += forEach(x.e.n, { many: x.e.many ?? 1 });
      out.source = { obj: x.e.src };
      if ('obj' in x.e.to) hit.push(x.e.to.obj);
      else if (!damagedIt) out.player ??= { player: x.e.to.player };
    }
    (damagedIt ? [...new Set(hit)] : e.e.k === 'damage' ? [e.e.src] : []).forEach((id, i) => { out[i === 0 ? 'it' : 'also' + i] = { obj: id }; });
    return { ...out, amount: { n } };
  };

  /** The facts that are about a permanent leaving the battlefield (CR 603.6c); a sacrifice is a thing its player does. */
  const LEAVING: readonly TriggerIR['ev'][] = ['leaves', 'dies', 'exiled', 'putIntoGraveyard'];
  /** What entered, attacked or died to make this ability trigger: the fact's own subject, and for "one or more ..." every one of the same event (CR 603.2c, 603.2d). */
  const causedBy = (when: TriggerIR, fact: Fact, e: GameEvent, ctx: Ctx) => (ev: CauseEv, you: Seat): readonly Derived[] => {
    // "If you gaining life causes ...": of a player, not of an object; the one who gained it is who the effect speaks of.
    if (ev === 'youGainLife') { const own = ctx.source === null ? null : ctx.lki ?? find(ctx.source); return fact.ev === 'gainsLife' && fact.player === you && own ? [own] : []; }
    // Combat damage to a player, told of what dealt it or of the player (CR 510.2).
    if (ev === 'combatDamage') {
      const dealers = [e, ...(when.oneOrMore ? events : [])].flatMap((x) => (x.e.k === 'damage' && x.e.combat && 'player' in x.e.to && (x === e || factsOf(x, find, around).some((f) => f.ev === fact.ev && triggerMatches(state, when, f, ctx, lib))) ? [x.e.src] : []));
      return fact.ev === 'dealsDamage' || fact.ev === 'dealtDamage' ? [...new Set(dealers)].flatMap((id) => find(id) ?? []) : [];
    }
    const same = (f: Fact, of: GameEvent): boolean => f.subject !== null && (f.ev === ev || (ev === 'leaves' && of.e.k === 'zone' && of.e.from === 'battlefield' && of.e.to !== 'battlefield' && LEAVING.includes(f.ev)) || (ev === 'cast' && f.ev === 'copies') || (ev === 'dies' && of.e.k === 'zone' && of.e.to === 'graveyard' && (f.ev === 'leaves' || (f.ev === 'putIntoGraveyard' && of.e.from === 'battlefield'))));
    if (!same(fact, e)) return [];
    const out = [fact.subject as Derived];
    if (when.oneOrMore) for (const x of events) for (const f of factsOf(x, find, around)) if (same(f, x) && triggerMatches(state, when, f, ctx, lib)) out.push(f.subject as Derived);
    return out;
  };

  /** "Whenever you cast a spell that targets a creature, ... that creature ...": what the spell targets that fits. */
  const aimedAtBy = (when: TriggerIR, fact: Fact, ctx: Ctx): Record<string, Binding> => {
    const wanted = when.targets ?? when.more?.targetsOnly ?? {};
    const all = fact.subject ? findObject(state, fact.subject.id)?.stack?.targets.flat() ?? [] : [];
    const fit = [...new Set(all.flatMap((t) => ('obj' in t && findObject(state, t.obj)?.zone === 'battlefield' && matchesFilter(state, wanted, characteristics.chars(state, lib, t.obj), ctx, lib) ? [t.obj] : [])))];
    return Object.fromEntries(fit.map((obj, i) => [i === 0 ? 'it' : 'also' + i, { obj }]));
  };

  const timed = new Set(Object.values(lib.defs).flatMap(timedEvents));
  for (const [at, e] of events.entries()) {
    // (A resolving effect that asked about the turn has counted some of them already: syncTurnLog.)
    const counted = readTurnLog(state)?.noted ?? 0;
    if (e.seq >= counted) {
      noteForTurn(state, e, find);
      noteMore(state, e, find, libraryFacts(lib));
      noteMainPhase(state, lib, e);
    }
    // Of those counted already, the ones after this event are not part of its count (CR 603.2h).
    const later = e.seq < counted ? events.slice(at + 1).filter((x) => x.seq < counted) : [];
    const range = nthRange(state, e, later);
    const facts = factsOf(e, find, around);
    if (timed.size > 0) noteTimed(state, e, facts, timed);
    for (const fact of facts) {
      if (fact.ev === 'cast' && e.e.k === 'cast') fact.nth = readTurnLog(state)?.spells[e.e.controller] ?? 1;
      if (fact.ev === 'attacks' && e.e.k === 'attack') fact.nth = readTurnLog(state)?.attackedAgain?.[e.e.obj] ?? 1;
      if (fact.ev === 'tapped' && e.e.k === 'tap') fact.nth = readTurnLog(state)?.tappedTimes?.[e.e.obj] ?? 1;
      if (fact.ev === 'cast' && e.e.k === 'cast') fact.before = Math.max(0, (readTurnLog(state)?.spells ?? []).reduce((a, b) => a + b, 0) - 1);
      fact.seq = e.seq;
      if (e.e.k === 'damage') fact.total = fact.ev === 'dealsDamage' ? (dealtAtOnce(e, false).amount as { n: number }).n : events.reduce((n, x) => n + (x.e.k === 'damage' && e.e.k === 'damage' && (x === e || (x.e.combat && e.e.combat)) && JSON.stringify(x.e.to) === JSON.stringify(e.e.to) ? x.e.n : 0), 0);
      if (fact.target) fact.targetedBy = timesTargeted(state, fact.target, later);
      if (range && (fact.ev === 'spendsMana' || fact.ev === 'draws' || fact.ev === 'losesLife' || fact.ev === 'gainsLife')) fact.nthRange = range;
      // "Triggers an additional time" (CR 603.2d) is lent by what saw the event: what has left since included, and for
      // an ability that looks back what left in the event itself (CR 603.10a).
      const lent = (): Derived[] => pool.filter((c) => (c.d.zone === 'battlefield' || c.d.kind === 'emblem') && saw(c, e, fact, runOf)).map((c) => c.d);
      // Triggered abilities of objects (CR 603.2, 603.6, 603.10).
      for (const c of pool) {
        if (!saw(c, e, fact, runOf)) continue;
        c.d.abilities.forEach((a, index) => {
          if (a.ir.kind !== 'triggered') return;
          const ir = a.ir;
          // CR 113.6: an ability works from the battlefield unless it says where else.
          if (c.zone === 'graveyard' || c.zone === 'exile' || c.zone === 'command') { if (!worksIn(ir, c.zone) && !(ofItself(ir.when) && c.zone !== 'command') && !(ownBurial(ir.when) && buriedNow(c, e, fact))) return; }
          else if ((ir.zone === 'hand') !== (c.zone === 'hand')) return;
          else if (ir.zone === 'graveyard' || ir.zone === 'exile' || ir.zone === 'command') { if (!ir.alsoIn?.includes('battlefield')) return; }
          if (c.zone === 'stack' && !ownCasting(ir.when)) return;
          if (ofItself(ir.when) ? c.entered !== e.seq : c.zone !== undefined && c.zone !== 'stack' && fact.ev === 'discards' && c.entered === e.seq) return;
          // Any other ability that works from the graveyard sees only what comes after the card (CR 603.6).
          const burial = buriedNow(c, e, fact);
          if (burial && (!ownBurial(ir.when) || fact.subject?.id !== (e.e.k === 'zone' && e.e.new === c.d.id ? e.e.old : null))) return;
          // "When you lose control of ~": who had it as it changed hands (CR 603.10a), not who has it now.
          const had = fact.ev === 'losesControl' && ir.when.ev === 'losesControl' && fact.subject?.id === c.d.id && fact.player !== null ? fact.player : c.d.controller;
          const ctx: Ctx = { controller: had, source: c.d.id, lki: c.left !== null ? c.d : null, lib };
          if (!isPlaying(state, ctx.controller)) return;
          const all = eventsOf(ir.when);
          // (The card that arrived is a new object, CR 400.7; "~" is the one it was.)
          const seenBy: Ctx = burial && fact.subject ? { ...ctx, source: fact.subject.id } : ctx;
          const fit = all.findIndex((w) => triggerMatches(state, w, fact, seenBy, lib));
          // "Another creature", and it happened to the swarm that has the ability (swarm.ts): to each of them it did to all the others.
          // "This creature or another creature": both, so each of them has one for every one of them, as with "a creature".
          const toItself = fact.subject?.id === c.d.id && sizeOf(c.d) > 1;
          const other = toItself && (fit < 0 || (!all[fit]?.filter?.other && (!all[fit]?.filter || all[fit].filter.nameIsSelf === true))) ? all.findIndex((w) => w.filter?.other === true && triggerMatches(state, anyOfThem(w), fact, seenBy, lib)) : -1;
          const among = fit < 0 && other >= 0;
          const which = other >= 0 ? other : fit;
          const when = other >= 0 && all[which] ? anyOfThem(all[which]) : all[which];
          if (!when) return;
          if (all.length > 1) {
            const key = c.d.id + '/' + index + '/' + e.seq;
            const first = fitted.get(key);
            if (first !== undefined && first !== which) return;
            fitted.set(key, which);
          }
          // CR 603.2c: "one or more", "blocks" and "becomes blocked" trigger once for the whole
          // event: once for a creature however many it blocks or is blocked by (CR 509.3a, 509.3c),
          // unless the ability speaks of the creature on the other side (CR 509.3b, 509.3d). One
          // spell or ability that targets is one event whatever it targets.
          const blockOnce = (fact.ev === 'becomesBlocked' || fact.ev === 'blocks') && !when.opposing && !when.oneOrMore;
          if (when.more?.allAre) {
            const all = when.more.allAre;
            const batch = e.e.k === 'zone' ? e.e.batch : null;
            const made = madeWith(e);
            const fits = { ...when, more: undefined };
            if (events.some((x) => (x.e.k === 'zone' ? x.e.batch === batch : x.e.k === 'created' && batch === null && madeWith(x) === made) && factsOf(x, find, around).some((f) => f.ev === fact.ev && f.subject && triggerMatches(state, fits as TriggerIR, f, ctx, lib) && !matchesFilter(state, all, f.subject, ctx, lib)))) return;
          }
          if (when.oneOrMore || blockOnce) {
            const key = c.d.id + '/' + index + '/' + (which > 0 ? 'or' + which + '/' : '') + (blockOnce ? fact.ev + (fact.subject?.id ?? '') : oneMoment(when, fact, e));
            if (once.has(key)) return;
            once.add(key);
          }
          // A source that damages several opponents at one time: once (TriggerMore.players).
          if (when.more?.players && !when.oneOrMore && e.e.k === 'damage') {
            const key = c.d.id + '/' + index + '/players' + damageRun(e);
            if (once.has(key)) return;
            once.add(key);
          }
          const atOnce = dealsAny(when) && e.e.k === 'damage' ? dealtAtOnce(e, ir.when.damagedIt === true) : null;
          if (atOnce) {
            const key = c.d.id + '/' + index + '/dealt' + damageRun(e);
            if (once.has(key)) return;
            once.add(key);
          }
          // "Is dealt 3 or more damage": all it is dealt at one time is one event (CR 510.2).
          if (when.more?.amount && fact.ev === 'dealtDamage' && e.e.k === 'damage' && e.e.combat) {
            const key = c.d.id + '/' + index + '/sum' + JSON.stringify(e.e.to);
            if (once.has(key)) return;
            once.add(key);
          }
          // CR 702.56b, 702.157b: each instance of replicate and squad counts the payments made for it.
          const costOf = paidKeyword(ir);
          const paid = costOf !== null && fact.paidEach ? paidForInstance(c.d.abilities, index, costOf, fact.paidEach) : fact.paid;
          if (onlyIfPaid(ir) && !paid) return;
          // A trigger that is stopped spends no "once each turn" (CR 603.2g).
          if (triggerStopped(state, lib, c.d, lent(), causedBy(when, fact, e, ctx), isWard(c.d, index))) return;
          const limited = ir.limit === 'oncePerTurn' ? findObject(state, c.d.id) : undefined;
          // Of a swarm told apart each has its own limit: what follows is for those that still may.
          const isUsed = (id: ObjId): boolean => findObject(state, id)?.usedAbilities.includes(index) === true;
          if (limited && allOf(c.d.id).every(isUsed)) return;
          // "triggers only twice each turn", "For each opponent, ... only once each turn" (CR 603.2h; turnFacts.ts).
          const several = typeof ir.limit === 'object' ? ir.limit : null;
          const leftOf = (id: ObjId): number => (several ? limitLeft(state, id, index, several, fact.player) : limited && isUsed(id) ? 0 : Infinity);
          const lefts = allOf(c.d.id).map(leftOf);
          const left = Math.min(...lefts.filter((n) => n > 0));
          if (lefts.every((n) => n <= 0)) return;
          // "Do this only once each turn": done already this turn, it does not trigger (CR 603.2h; effects/choices.ts and counterspells.ts note it).
          const offer = ir.effect.steps.length === 1 ? ir.effect.steps[0] : undefined;
          if ((offer?.op === 'may' || offer?.op === 'pay') && offer.once && doneForAll(state, c.d.id + ':' + index + ':done', c.d.id)) return;
          // "while ...": part of the event, so asked now and not again (CR 603.2).
          if (when.while && condition(state, lib, when.while, { ...ctx, ...(fact.player === null ? {} : { player: fact.player }), it: fact.subject }) !== true) return;
          // CR 603.4: an intervening "if" is checked now; one the engine cannot read triggers and is confirmed later.
          let confidence: Confidence = ir.conf;
          let thatPlayer: Record<string, Binding> = {};
          // The effect as a whole is left to the players: no target is asked for words the engine cannot place.
          let wholeByHand = false;
          if (ir.ifCond) {
            const def = fact.bindings.defender;
            const about = fact.player ?? playerOfEvent(fact.bindings, fact.subject ?? undefined);
            const seen: Ctx = { ...ctx, paid: paid ?? 0, /* A permanent that was not cast has X = 0 (CR 107.3m). */ ...(fact.x === undefined && fact.ev !== 'enters' ? {} : { x: fact.x ?? 0 }), /* "Whenever ~ deals damage to a creature, if that creature ...": what was dealt it, as the effect's "it" is. */ it: fact.ev === 'dealsDamage' && when.victim && fact.victim ? fact.victim : fact.subject, ...(about === undefined ? {} : { player: about, that: about }), ...(def && 'player' in def ? { defender: def.player } : {}), ...(fact.ev === 'cast' ? { mana: fact.mana ?? 0 } : {}) };
            const holds = condition(state, lib, ir.ifCond, seen);
            if (holds === false) {
              if (limited && ir.spentByEvent) for (const id of allOf(c.d.id)) if (!isUsed(id)) findObject(state, id)?.usedAbilities.push(index);
              return;
            }
            if (holds === null) confidence = minConfidence(confidence, 'partial');
            // "if a creature you control dealt combat damage to a player this turn, ... that player ...":
            // the one player it was; with several, or none known, who is meant is the controller's to say.
            if (ir.ifCond.c === 'turnFact' && ir.ifCond.fact.k === 'dealtDamage' && ir.ifCond.fact.to !== undefined && JSON.stringify(ir.effect).includes('thatPlayer')) {
              const seats = factPlayers(state, ir.ifCond.fact, factEnv(state, lib, seen));
              if (seats && seats.length === 1) thatPlayer = { player: { player: seats[0] as Seat } };
              else wholeByHand = true;
            }
          }
          // "For each creature dealt combat damage this way": one more instruction for each, on the one ability.
          const struck: Record<string, Binding> = {};
          let effect = ir.effect;
          if (when.eachVictim) {
            const hit = [...new Set(events.flatMap((x) => (x.e.k === 'damage' && x.e.src === c.d.id && x.e.combat && 'obj' in x.e.to ? [x.e.to.obj] : [])))]
              .filter((id) => { const d = find(id); return d !== null && hasType(d, 'creature'); });
            const counter = when.eachVictim.counter;
            hit.forEach((id, i) => { struck['struck' + i] = { obj: id }; });
            effect = { ...ir.effect, steps: [...ir.effect.steps, ...hit.map((_, i) => ({ op: 'counters' as const, kind: counter, n: 1, on: { t: 'bound' as const, name: 'struck' + i } }))] };
          }
          // "One or more creatures ... deal combat damage": "them" is every one that did (CR 603.2c).
          const together: Record<string, Binding> = {};
          if (when.oneOrMore && e.e.k === 'damage' && e.e.combat && when.filter) {
            const filter = when.filter;
            const dealt = [...new Set(events.flatMap((x) => (x.e.k === 'damage' && x.e.combat && 'player' in x.e.to && (when.whose === undefined || when.more?.players || x.e.to.player === fact.player) ? [x.e.src] : [])))]
              .filter((id) => id !== fact.subject?.id && (() => { const d = find(id); return d !== null && matchesFilter(state, filter, d, ctx); })());
            dealt.forEach((id, i) => { together['also' + (i + 1)] = { obj: id }; });
          }
          // "Whenever you attack with eight or more creatures, those creatures ...": every one of them declared (CR 508.1, 603.2c).
          // So of "one or more creatures become tapped, ... them".
          if (when.oneOrMore && (fact.ev === 'attacks' || fact.ev === 'unblocked' || fact.ev === 'tapped' || fact.ev === 'untapped') && fact.subject && (when.recheck || /"t":"it"/.test(JSON.stringify(ir.effect)))) {
            const perPlayer = when.defender !== undefined && when.defender !== 'you' && when.defender !== 'youOrYours' && when.defender !== 'enchantedOrTheirs';
            const with_ = new Set<ObjId>();
            for (const x of events) if (x.e.k === e.e.k) for (const f of factsOf(x, find, around)) {
              if (f.ev === fact.ev && f.subject && f.subject.id !== fact.subject.id && (!perPlayer || (f.attacked === fact.attacked && f.attackedOf === fact.attackedOf && (when.defender !== 'yours' || JSON.stringify(f.struck) === JSON.stringify(fact.struck)))) && triggerMatches(state, when, f, ctx, lib)) with_.add(f.subject.id);
            }
            [...with_].forEach((id, i) => { together['also' + (i + 1)] = { obj: id }; });
          }
          // "Whenever one or more tokens enter, for each of them ...", "... leave your graveyard, exile them": every one that moved with it (CR 603.2c).
          if (when.oneOrMore && (e.e.k === 'zone' || e.e.k === 'created') && /"t":"it"/.test(JSON.stringify(ir.effect))) {
            const batch = e.e.k === 'zone' ? e.e.batch : null;
            const made = madeWith(e);
            const own = fact.bindings.it;
            const with_ = new Set<ObjId>();
            for (const x of events) if (x.e.k === 'zone' ? x.e.batch === batch : x.e.k === 'created' && batch === null && madeWith(x) === made) for (const f of factsOf(x, find, around)) {
              const it = f.bindings.it;
              if (f.ev === fact.ev && doneBy(when, f) === doneBy(when, fact) && f.subject && it && 'obj' in it && !(own && 'obj' in own && own.obj === it.obj) && triggerMatches(state, when, f, ctx, lib)) with_.add(it.obj);
            }
            [...with_].forEach((id, i) => { together['also' + (i + 1)] = { obj: id }; });
          }
          // "The same number and kind of counters": all that this one event put on that permanent (CR 122.6).
          if (when.oneOrMore && fact.ev === 'countersPut' && e.e.k !== 'counters' && fact.subject && JSON.stringify(ir.effect).includes('"samePut"')) {
            // Entering with them is having them put on it, all kinds at once (CR 122.6, 122.6a).
            const entered = fact.subject.id;
            for (const f of factsOf(e, find, around)) if (f.ev === 'countersPut' && f.subject?.id === entered && typeof f.counter === 'string') together['put:' + f.counter] = { n: f.times };
          }
          if (when.oneOrMore && e.e.k === 'counters' && fact.subject && JSON.stringify(ir.effect).includes('"samePut"')) {
            const run = counterRun.get(e.seq) ?? e.seq;
            for (const x of events) {
              if (x.e.k !== 'counters' || !('obj' in x.e.on) || x.e.on.obj !== fact.subject.id || x.e.delta <= 0 || (counterRun.get(x.seq) ?? x.seq) !== run) continue;
              const had = together['put:' + x.e.kind];
              together['put:' + x.e.kind] = { n: x.e.delta + (had && 'n' in had ? had.n : 0) };
            }
          }
          // "Whenever you're dealt combat damage": once for all of one combat damage step, and "that much" is all of it (CR 510.2, 603.2c).
          const hurt: Record<string, Binding> = {};
          if (when.toPlayer && e.e.k === 'damage' && e.e.combat) {
            const key = c.d.id + '/' + index + '/hurt' + String(fact.player);
            if (once.has(key)) return;
            once.add(key);
            hurt.amount = { n: events.reduce((n, x) => n + (x.e.k === 'damage' && x.e.combat && 'player' in x.e.to && x.e.to.player === fact.player ? x.e.n : 0), 0) };
          }
          if (when.more?.drawStepFirst && !drewFirst(events, e, state)) return;
          const most = fact.times - (when.pastDrawStep && drewFirst(events, e, state) ? 1 : 0);
          if (most <= 0) return;
          // ("One or more counters" are put on one permanent: each of a swarm has its own.)
          const each1 = when.oneOrMore === true && e.e.k === 'counters';
          const whole = (when.oneOrMore === true && !each1) || when.last !== undefined || when.reaches !== undefined || when.nth !== undefined || hurt.amount !== undefined;
          const source = c.d.id;
          const subject = fact.subject;
          // Each of a swarm (swarm.ts) has the ability, and is an event: each has triggers of its own (CR 603.2c).
          const own = !among && subject?.id === source && (!when.filter || when.filter.nameIsSelf === true);
          // Of a swarm that dealt damage only those that dealt some are events, each with what it dealt itself.
          const dealt = e.e.k === 'damage' && fact.ev === 'dealsDamage' && !whole && subject && sizeOf(subject) > 1 ? sharesDealt(e, atOnce !== null)
            // Life lost to the damage of a swarm: each that dealt some made its player lose life.
            : (fact.ev === 'losesLife' || fact.ev === 'gainsLife') && !whole ? sharesDealt(e, false) : null;
          // Those that have used up their limit are out.
          const some = lefts.some((n) => n <= 0);
          const acting = own && some ? onlyThose(dealt ?? [[1, sizeOf(c.d)]], lefts.map((n, i) => [n > 0, i < (parts.get(source)?.ids.length ?? 1) ? 1 : Infinity] as const)) : dealt;
          const dealers = acting?.reduce((sum, [x, k]) => sum + (x > 0 ? k : 0), 0) ?? null;
          const has = own ? dealers ?? sizeOf(c.d) : sizeOf(c.d);
          // (An ability that triggered is one ability of one of them: each has its own event.)
          const about = own || whole || limited || (!subject && dealers === null) || fact.ev === 'attackTriggers' ? 1 : (dealers ?? (subject ? sizeOf(subject) : 1)) - (among && (dealers === null || dealers === sizeOf(c.d)) ? 1 : 0);
          const perEvent = whole || each1 || limited || when.more?.drawStepFirst ? 1 : most;
          const each = Math.min(perEvent * about, left);
          if (dealers === 0) return;
          const does = doing(effect);
          const toSubject = OF_SUBJECT.test(does);
          const toSource = OF_ITSELF.test(does) || (own && toSubject);
          const swarms = sizeOf(c.d) > 1 || (subject !== null && sizeOf(subject) > 1) || (dealers ?? 1) > 1;
          // Few enough: one trigger for each, and where something is done to one of them, one token for each to do it to.
          const tokens = acting && (dealers ?? 0) <= MAX_BATTLEFIELD ? acting.flatMap(([x, k], i) => (x > 0 ? Array.from({ length: k }, (_, j) => ({ at: acting.slice(0, i).reduce((sum, [, n]) => sum + n, 0) + j, n: x })) : [])) : null;
          const farthest = tokens?.at(-1)?.at ?? 0;
          const few = swarms && has * each <= MAX_BATTLEFIELD && state.zones.battlefield.length + has + each + farthest < MAX_BATTLEFIELD;
          const reads = JSON.stringify([effect, ir.ifCond ?? null]);
          const ofSource = toSource || READS_ITSELF.test(reads) || (own && (READS_SUBJECT.test(reads) || (dealers !== null && dealers < sizeOf(c.d) && (limited !== undefined || several !== null))));
          const ofSubject = toSubject || READS_SUBJECT.test(reads);
          const sources = few && sizeOf(c.d) > 1 && ofSource ? apart(source, own && tokens ? farthest + 1 : has) : null;
          const subjects = few && !own && !whole && subject && ofSubject && sizeOf(subject) > 1 ? apart(subject.id, tokens ? farthest + 1 : Math.ceil(each / perEvent) + (among ? 1 : 0)) : null;
          // Among themselves: which of them has the ability, and which other one it happened to.
          const pairs = few && among && !whole ? Array.from({ length: has }, (_, i) => (tokens ?? Array.from({ length: sizeOf(c.d) }, (_x, at) => ({ at, n: undefined }))).filter((x) => x.at !== i).flatMap((x) => Array.from({ length: perEvent }, () => ({ by: i, ...x }))).slice(0, each)).flat() : null;
          // Allowed for only some of a great many: what it does to "it" is done to those, and the others go on by themselves.
          if (swarms && !few && !own && !whole && subject && toSubject && !parts.has(subject.id)) {
            const allowed = limited ? 1 : Math.ceil(left / Math.max(1, perEvent));
            if (allowed < howMany(subject)) separate(state, subject.id, allowed);
          }
          const swarm = pairs ? { times: pairs.length, more: 0, rest: null, many: pairs.length } : swarms && !few ? swarmTimes(effect, has, about, own, dealt !== null && THAT_MUCH.test(JSON.stringify(effect)), perEvent, left) : { times: has * each, more: 0, rest: null, many: has * each };
          const times = swarm.times + (wholeByHand ? 0 : swarm.more);
          // Each of a great many that dealt damage speaks of what it dealt itself ("that much"): a pile for those that dealt the same.
          const lots = !few && !pairs && dealt && acting && does !== '' && THAT_MUCH.test(JSON.stringify(effect)) && !toSubject && !toSource ? acting.filter(([x]) => x > 0) : null;
          /** How many each object on the stack stands for (piles.ts), with which effect, and how much "that much" is. */
          const turns: { part: EffectIR; many: number; amount?: number }[] = [];
          const turn = (part: EffectIR, n: number, amount?: number, most = MAX_BATTLEFIELD): void => {
            const one = { part, ...(amount === undefined ? {} : { amount }) };
            if (n > most) turns.push({ ...one, many: n }); else for (let i = 0; i < n; i++) turns.push({ ...one, many: 1 });
          };
          // (Its own: each of those that dealt so much has one.)
          if (lots) for (const [x, k] of lots) turn(effect, Math.min(MAX_SWARM, forEach(own ? perEvent : perEvent * has, { many: k })), x, MAX_SWARM_TRIGGERS);
          else {
            turn(effect, swarm.times);
            if (times > swarm.times && swarm.rest) turn(swarm.rest, times - swarm.times);
          }
          // What each of them has used up, also of those told apart before.
          for (const id of own && tokens && sources ? tokens.map((x) => sources[x.at] ?? source) : allOf(source)) {
            if (own && leftOf(id) <= 0) continue;
            if (several) noteTriggered(state, id, index, several, fact.player, each);
            const used = limited && findObject(state, id)?.usedAbilities;
            if (used && !used.includes(index)) used.push(index);
          }
          for (const [i, { part, many, amount }] of turns.entries()) {
            const event = Math.floor(i / has / perEvent);
            const pair = pairs?.[i];
            const token = pair ?? (few ? tokens?.[own ? i % has : event] : undefined);
            const by = sources?.[pair ? pair.by : own && token ? token.at : i % has] ?? source;
            const it = own ? by : subjects?.[token?.at ?? event] ?? null;
            const queued = state.pendingTriggers.length;
            add({
              controller: ctx.controller, ...(many > 1 ? { many } : {}), source: by, sourceLki: sources ? oneOf(c.d, by) : clone(c.d), abilityIndex: index,
              ability: wholeByHand ? { ...clone(ir), effect: { steps: [{ op: 'manual', text: ir.span.text }] } } : clone({ ...ir, effect: part }),
              delayed: null, builtin: null, event: e.seq, confidence: wholeByHand ? 'none' : confidence, text: ir.span.text,
              // "that creature" after "blocks a creature" / "becomes blocked by a creature" is the other one.
              bindings: meaning(subject?.id, it, amount ?? (dealt ? token?.n : undefined), {
                // "Whenever an opponent attacks ..., they ...": that player is the one attacking.
                ...((when.ev === 'attacks' || when.ev === 'unblocked') && when.whose !== undefined && fact.player !== null ? { player: { player: fact.player } } : {}),
                // "Whenever equipped creature attacks a player, ... that player ...": the one it attacks.
                ...(when.ev === 'attacks' && when.whose === undefined && when.defender !== undefined && typeof fact.attacked === 'number' ? { player: { player: fact.attacked } } : {}),
                // "Whenever one or more Dragons you control attack, draw that many cards": how many of them were
                // declared, fixed as it triggers whatever becomes of them (CR 508.1, 603.2c).
                ...(when.oneOrMore && fact.ev === 'attacks' ? { amount: { n: declaredTogether(when, fact, ctx) } } : {}),
                ...castBindings({ ...fact, ...(atOnce ? { bindings: atOnce } : {}), ...(paid === undefined ? {} : { paid }), ...(when.causedBy && fact.by !== undefined ? { bindings: { ...fact.bindings, player: { player: fact.by } } } : {}), ...(when.opposing && fact.opposing && !when.oneOrMore ? { bindings: { ...fact.bindings, it: { obj: fact.opposing.id } } } : {}), /* "Whenever a creature deals damage to enchanted planeswalker, destroy that creature": the one that dealt it. */ ...(ofTheDealer(when) && fact.subject ? { bindings: { ...fact.bindings, it: { obj: fact.subject.id } } } : {}) }, ir),
                // "That much", "the damage dealt" by one or more: what they dealt that player together.
                ...(when.oneOrMore && when.ev === 'dealsDamage' && when.whose !== undefined ? { amount: { n: dealtTogether(when, fact, ctx) } } : {}),
                // "That permanent or player": what the damage was dealt to, whichever it is (CR 120.1).
                ...(e.e.k === 'damage' && JSON.stringify(ir.effect).includes('"name":"dealtTo"') ? { dealtTo: e.e.to } : {}),
                // "Whenever you roll one or more dice, ... equal to the result": of all of them together.
                ...(when.oneOrMore && fact.ev === 'rolls' ? { rolled: { n: events.reduce((n, x) => n + (x.e.k === 'roll' && x.e.seat === fact.player ? x.e.result : 0), 0) } } : {}),
                ...(when.more?.players ? playersOf(when, fact, e, ctx) : {}),
                ...(countsMoved(when) ? { amount: { n: movedTogether(when, fact, e, ctx) } } : {}),
                ...(when.oneOrMore && when.ev === 'dies' ? Object.fromEntries((['power', 'toughness', 'manaValue'] as const).filter((s) => JSON.stringify(ir.effect.steps[0]).includes('{"totalOf":{"t":"it"},"sum":"' + s + '"}')).map((s) => ['total:' + s, { n: totalTogether(when, fact, e, ctx, s) }])) : {}),
                ...(when.more?.aboutTarget ? aimedAtBy(when, fact, ctx) : {}),
                // The player the intervening "if" spoke of, not the one whose step it is.
                ...thatPlayer,
                ...struck,
                ...together,
                ...hurt,
                // "Whenever you cast ... during an opponent's turn, ... that player ...": the one whose turn it is (CR 102.1).
                ...(when.ev === 'cast' && when.whose === 'your' && when.turn === 'notYours' ? { player: { player: state.turn.active } } : {}),
              }),
            }, causedBy(when, fact, e, ctx), lent);
            // What is done to a swarm at once is done to each, also to what a later trigger takes out of it.
            if (whole && toSubject) collective.push(...state.pendingTriggers.slice(queued));
          }
        });
      }
      // Delayed triggered abilities (CR 603.7); one without a duration triggers once (603.7b).
      for (const dt of [...state.delayed]) {
        const ctx: Ctx = { controller: dt.controller, source: dt.source, lib };
        // CR 603.7a: a delayed trigger does not see what happened before it was created.
        if (e.seq < dt.created) continue;
        if (!isPlaying(state, ctx.controller)) continue;
        const fits = eventsOf(dt.when).find((w) => triggerMatches(state, w, fact, ctx, lib));
        if (!fits) continue;
        // "When it dies this turn, if you control your commander, ...": asked as it would trigger too, not only as it resolves (CR 603.4).
        const meanwhile = fits.while;
        if (meanwhile && condition(state, lib, meanwhile, { ...ctx, it: fact.subject }) === false) continue;
        const atOnce = e.e.k === 'damage' && eventsOf(dt.when).some((w) => dealsAny(w) && triggerMatches(state, w, fact, ctx, lib)) ? dealtAtOnce(e, false) : null;
        if (atOnce) {
          const key = 'delayed/' + dt.id + '/dealt' + damageRun(e);
          if (once.has(key)) continue;
          once.add(key);
        }
        // "Whenever one or more creatures attack this turn": once for all that are declared together (CR 603.2c). One that does something to "them" still does it to each.
        if (fits.oneOrMore && !atOnce && !JSON.stringify(dt.effect).includes('"t":"it"')) {
          const key = 'delayed/' + dt.id + '/' + fits.ev + '/' + oneMoment(fits, fact, e);
          if (once.has(key)) continue;
          once.add(key);
        }
        const ability: AbilityOf<'triggered'> = {
          kind: 'triggered', conf: dt.confidence, span: dataSpan(dt.text), when: clone(dt.when), optional: false, effect: clone(dt.effect),
        };
        const src = (dt.source === null ? null : find(dt.source)) ?? dt.spell ?? null;
        add({
          controller: dt.controller, source: dt.source, sourceLki: src ? clone(src) : null, ability, abilityIndex: null,
          delayed: dt.id, builtin: null, event: e.seq, bindings: { ...clone(dt.bindings), ...(atOnce ?? heardOf(dt, fact.bindings)), ...(ofTheDealer(fits) && fact.subject ? { it: { obj: fact.subject.id } } : {}), ...(fits.opposing && fact.opposing && !dt.when.keepsIt ? { it: { obj: fact.opposing.id } } : {}), ...(fits.causedBy && fact.by !== undefined ? { player: { player: fact.by } } : {}), ...(fits.oneOrMore && fact.ev === 'attacks' ? { amount: { n: declaredTogether(fits, fact, ctx) } } : {}), ...(fact.x !== undefined && ofXSpell(fact, dt.when) ? { [ANNOUNCED_X]: { n: fact.x } } : {}) },
          confidence: dt.confidence, text: dt.text,
        }, causedBy(fits, fact, e, ctx), lent);
        if (dt.once) state.delayed = state.delayed.filter((x) => x.id !== dt.id);
      }
    }
    // The monarch's own two abilities (CR 726.2): once for the event, whatever it says of the permanents and players in it.
    for (const t of monarchTriggers(state, e, find)) add(t);
    // The active player's rad counters (CR 729.1).
    for (const t of radTriggers(state, e)) add(t);
    // The active player's speed (CR 702.179d).
    for (const t of speedTriggers(state, e)) add(t);
    // The rooms of dungeons and the initiative (CR 309.4c, 727.2); a room's once more for each "triggers an additional time" (CR 603.2d).
    for (const t of dungeonTriggers(state, e, find, once)) for (let k = t.builtin === 'room' ? roomsAgain(state, lib, t.controller) : 0; k >= 0; k--) add(k === 0 ? t : clone(t));
  }
  if (parts.size > 0) for (const t of collective) tellOfParts(t.bindings);
  return added;
};

/** A pending trigger id that no other pending trigger has, from the state's generator. */
function newTriggerId(state: GameState): string {
  return newId(state, 't', (id) => state.pendingTriggers.some((t) => t.id === id));
}

// ---------------------------------------------------------------------------------------------
// Putting triggers on the stack
// ---------------------------------------------------------------------------------------------

/** One pending trigger becomes a triggered ability on the stack (CR 603.3), and is announced. */
function putOne(state: GameState, lib: CardLibrary, t: PendingTrigger): void {
  state.pendingTriggers = state.pendingTriggers.filter((x) => x.id !== t.id);
  // CR 800.4d: a trigger of a player who left is not put on the stack.
  if (!isPlaying(state, t.controller)) return;
  const id = zones.createStackAbility(state, lib, {
    kind: 'triggered',
    controller: t.controller,
    source: t.source,
    ability: t.ability === null ? null : clone(t.ability),
    abilityIndex: t.abilityIndex,
    text: t.text,
    confidence: t.confidence,
    bindings: clone(t.bindings),
    sourceLki: t.sourceLki,
  });
  const made = findObject(state, id);
  if (made && t.many !== undefined) setMany(made, t.many);
  const placed = made?.stack;
  const aura = placed ? auraInYard(state, placed) : null;
  if (placed && aura !== null) placed.auraCard = aura;
  emit(state, 'public', { k: 'trigger', obj: id, controller: t.controller, ...(t.many === undefined ? {} : { many: t.many }) });
  // "Attacking causes a triggered ability of that creature to trigger": said of the ability once it is on the stack.
  if (t.source !== null && t.ability?.kind === 'triggered' && t.ability.when.ev?.startsWith('attack') && t.ability.when.ev !== 'attackTriggers' && state.turn.combat?.attackers.some((a) => a.id === t.source)) {
    emit(state, 'public', { k: 'attackTriggered', obj: id, source: t.source });
  }
  if (t.ownEntry && t.source !== null) emit(state, 'public', { k: 'attackTriggered', obj: id, source: t.source, entering: true });
  chooseTargets(state, lib, { k: 'custom', module: 'triggers', name: 'targets', stage: 0, memo: { obj: id, inline: true } });
}

/**
 * The choices a triggered ability needs as it is put on the stack (CR 603.3c-d): its modes,
 * then its targets. Runs at once when nothing has to be asked; otherwise it comes back as a
 * custom task. An ability that needs a target and has none to choose is removed (CR 603.3d).
 * memo.phase: absent at the start, then 'modes' or 'targets' while that answer is awaited.
 */
export function chooseTargets(state: GameState, lib: CardLibrary, t: TaskOf<'custom'>): void {
  const id = typeof t.memo.obj === 'string' ? t.memo.obj : null;
  const obj = id === null ? undefined : findObject(state, id);
  const phase = t.memo.phase === 'modes' || t.memo.phase === 'targets' || t.memo.phase === 'divide' ? t.memo.phase : null;
  const answers = phase !== null && t.stage > 0 && state.pending ? takeAnswers(state).answers : null;
  const st = obj?.stack;
  if (!obj || !st || obj.zone !== 'stack') return;
  if (state.pending) {
    // Somebody else is being asked (several triggers at once): wait beneath that question.
    state.agenda.splice(Math.max(0, state.agenda.length - 1), 0, { ...t, stage: 0, memo: { obj: obj.id } });
    return;
  }
  const steps = effectSteps(state, lib, obj);
  const again = (next: 'modes' | 'targets' | 'divide'): TaskOf<'custom'> => ({ ...t, stage: 1, memo: { obj: obj.id, phase: next } });
  // Called while triggers are still being put on the stack: a question waits for its own task.
  const later = (): boolean => {
    if (t.memo.inline !== true) return false;
    pushTask(state, { ...t, stage: 0, memo: { obj: obj.id } });
    return true;
  };
  // CR 601.2d, 603.3d: a divided amount is split right after the targets are chosen (division.ts).
  const divide = (): void => {
    const dividing = divisionPrompt(state, lib, obj);
    if (dividing && !later()) ask(state, dividing, again('divide'));
  };
  if (phase === 'divide') {
    const a = answers?.[0];
    if (a?.k === 'divide') applyDivision(state, lib, obj, a.amounts);
    return;
  }
  if (phase === 'modes' && answers) {
    const a = answers[0];
    const list = nextList(steps, st);
    if (a?.k === 'modes' && list >= 0) {
      if (a.modes.length === 0 && (modalsOf(steps)[list] as Modal).orNone) {
        // CR 603.3c: no mode is chosen, so the ability is removed from the stack.
        zones.moveObject(state, lib, makeMoveRequest(obj.id, 'graveyard', 'effect'));
        return;
      }
      settleModes(steps, st, list, a.modes);
      if (a.modes.length > 0 && list === 0) emit(state, 'public', { k: 'did', act: 'facesDilemma', seat: obj.controller });   // CR 700.17
      if (list === 0) noteModes(state, st);   // the list that says "that hasn't been chosen this turn"
    }
  }
  if (phase === null || phase === 'modes') {
    // Each list of modes is asked about in turn (CR 700.2, modes.ts).
    for (let list = nextList(steps, st); list >= 0; list = nextList(steps, st)) {
      const modal = modalsOf(steps)[list] as Modal;
      // CR 603.3c: a mode with a target there is not cannot be chosen, and an ability for which no mode is chosen is removed. Nobody is asked.
      if (modal.modes.length > 0 && modalsOf(steps).length === 1 && !enoughModes(state, lib, obj, steps, modal)) {
        zones.moveObject(state, lib, makeMoveRequest(obj.id, 'graveyard', 'effect'));
        return;
      }
      // "Choose one at random": the game's generator picks as the ability is put on the stack (random.ts).
      if (modal.random && modal.modes.length > 0 && !(modal.choosesIf && condition(state, lib, modal.choosesIf, { controller: obj.controller, source: st.source, lib }) === true)) {
        settleModes(steps, st, list, randomModes(state, lib, obj, steps, modal));
        continue;
      }
      if (modal.modes.length === 0) {
        settleModes(steps, st, list, []);
        continue;
      }
      // "That hasn't been chosen this turn" with every mode chosen: no legal choice, so the ability is removed (CR 700.2, 603.3c).
      if (list === 0 && noModeLeft(state, st.source ?? '', st.abilityIndex ?? -1, st.ability as AbilityIR)) {
        zones.moveObject(state, lib, makeMoveRequest(obj.id, 'graveyard', 'effect'));
        return;
      }
      const min = Math.min(modal.min, modal.modes.length);
      const texts = markDeadModes(state, lib, obj, steps, modal, min, modeTexts(state, lib, obj, modal));
      if (later()) return;
      ask(state, makePrompt(state, {
        seat: obj.controller, for: obj.id, title: 'choosing modes',
        body: { k: 'modes', min, max: modalMax(state, lib, obj, modal), texts, ...(modal.orNone ? { orNone: true as const } : {}) },
        default: { k: 'modes', modes: suggestedModes(state, lib, obj, steps, modal) },
      }), again('modes'));
      return;
    }
  }
  let reqs = announcedReqs(state, lib, obj);
  const shared = opponentAims(reqs);
  const splits = howMany(obj) > 1 && !shared && reqs.length === 1 && reqs[0]?.min === 1 && reqs[0].max === 1 && !reqs[0].byChance;
  if (phase === 'targets' && answers && !shared) {
    const a = answers[0];
    const each = a?.k === 'targets' ? a.chosen[0] ?? [] : [];
    if (splits && each.length > 1) {
      // The pile divided evenly among them, the first ones one more where it does not come out even (piles.ts).
      const all = howMany(obj);
      let id: ObjId | null = obj.id;
      for (const [i, target] of each.entries()) {
        const at: GameObject | undefined = id === null ? undefined : findObject(state, id);
        if (!at?.stack) break;
        id = separate(state, at.id, Math.floor(all / each.length) + (i < all % each.length ? 1 : 0));
        at.stack.targets = [[target]];
        announceTargets(state, at);
      }
      return;
    }
    if (a?.k === 'targets') st.targets = a.chosen;
    announceTargets(state, obj);
    divide();
    return;
  }
  if (phase === 'targets' && answers) takeAim(obj, reqs, answers[0]);
  if (reqs.length === 0) return;
  if (loosenTargets(state, reqs, reqs.map((req) => (req.max === 0 ? [] : targetCandidates(state, lib, obj, req))))) reqs = announcedReqs(state, lib, obj);
  const legal = reqs.map((req) => {
    const all = req.max === 0 ? [] : targetCandidates(state, lib, obj, req);
    if (!req.byChance || all.length < 2) return all;
    emit(state, 'public', { k: 'note', text: 'The target is chosen at random.', chance: true });
    // (One token of a swarm is as likely as any other permanent, swarm.ts.)
    const sizes = all.map((t) => ('obj' in t ? howMany(findObject(state, t.obj)) : 1));
    let at = nextInt(state, sizes.reduce((a, n) => a + n, 0));
    return [all[sizes.findIndex((n) => (at -= n) < 0)] as Target];
  });
  const first = firstTargets(reqs, legal);
  if (first === null) {
    // CR 603.3d (and CR 115.3 for "another target"): no legal choice for a target it requires: the ability is removed from the stack.
    zones.moveObject(state, lib, makeMoveRequest(obj.id, 'graveyard', 'effect'));
    return;
  }
  if (shared) {
    // "... of an opponent's choice": one question after the other (aims.ts).
    if (later()) return;
    const asked = nextAim(state, lib, obj, namedReqs(state, lib, obj, reqs), legal, first);
    if (asked === 'none') zones.moveObject(state, lib, makeMoveRequest(obj.id, 'graveyard', 'effect'));
    else if (asked !== null) ask(state, asked, again('targets'));
    else {
      announceTargets(state, obj);
      divide();
    }
    return;
  }
  if (reqs.every((req, i) => (legal[i] as Target[]).length === req.min)) {
    // No choice to make.
    st.targets = legal.map((l) => l.map((x) => ({ ...x })));
    const dividing = divisionPrompt(state, lib, obj);
    // A question that has to wait for its own task starts this over: the targets are said then.
    if (dividing !== null && later()) return;
    announceTargets(state, obj);
    if (dividing !== null) ask(state, dividing, again('divide'));
    return;
  }
  if (later()) return;
  ask(state, makePrompt(state, {
    seat: whoChooses(state, lib, obj, reqs), for: obj.id, title: 'choosing targets',
    body: { k: 'targets', reqs: namedReqs(state, lib, obj, reqs).map((req) => (splits ? { ...req, max: Math.min((legal[0] as Target[]).length, howMany(obj), MAX_SWARM_TRIGGERS), text: req.text + ' (for all ' + howMany(obj) + ' of these triggers; choose several to divide them evenly)' } : req)), legal },
    default: { k: 'targets', chosen: first },
  }), again('targets'));
}

/** Who chooses the targets of a triggered ability: its controller, or the player it says does ("of their choice", CR 601.2c, 603.3d). */
function whoChooses(state: GameState, lib: CardLibrary, obj: GameObject, reqs: readonly TargetReq[]): Seat {
  const by = reqs.find((r) => r.chosenBy)?.chosenBy;
  const named = by === 'thatPlayer' || by === 'defendingPlayer' ? spokenPlayer(state, obj, by)
    : by === 'controllerOfIt' || reqs.some((r) => r.ofItsController) ? itOf(state, lib, obj.stack?.bindings ?? {})?.controller : undefined;
  return named !== undefined && named !== null && isPlaying(state, named) ? named : obj.controller;
}

/** What the event of a trigger was about, to tell several with the same words apart: a permanent or card everybody can see, or a player. */
function aboutWhich(state: GameState, lib: CardLibrary, t: PendingTrigger): string {
  const { it, player } = t.bindings;
  const o = it && 'obj' in it ? findObject(state, it.obj) : undefined;
  if (o && !o.status.faceDown && ['battlefield', 'graveyard', 'exile', 'stack'].includes(o.zone)) return ' (' + characteristics.chars(state, lib, o.id).name + ')';
  return !o && player && 'player' in player ? ' (' + seatWord(player.player) + ')' : '';
}

/** Of triggers of different objects that still read alike: which object it is, by its name, else by its size, else by its place among them. */
function whoseItIs(state: GameState, lib: CardLibrary, mine: readonly PendingTrigger[], labels: readonly string[], i: number): string {
  const same = mine.filter((_t, k) => labels[k] === labels[i]);
  const sources = [...new Set(same.map((t) => t.source))];
  const at = sources.indexOf((mine[i] as PendingTrigger).source);
  if (sources.length < 2 || sources[at] === null) return '';
  const looks = sources.map((id) => {
    const o = id === null ? undefined : findObject(state, id);
    // Nothing is told of a card in a hidden zone.
    if (o && (o.zone === 'hand' || o.zone === 'library')) return null;
    return o ? characteristics.chars(state, lib, o.id) : same.find((t) => t.source === id)?.sourceLki ?? null;
  });
  const names = looks.map((d) => (d === null ? '' : d.name || 'a face-down permanent'));
  const name = names[at] as string;
  if (name === '') return '';
  if (names.filter((n) => n === name).length === 1) return ' (' + name + ')';
  const sizes = looks.map((d) => (d && d.power !== null && d.toughness !== null ? d.power + '/' + d.toughness : ''));
  const peers = names.flatMap((n, k) => (n === name ? [k] : []));
  if (sizes[at] !== '' && peers.filter((k) => sizes[k] === sizes[at]).length === 1) return ' (' + name + ', ' + sizes[at] + ')';
  return ' (' + name + ', number ' + (peers.indexOf(at) + 1) + ' of ' + peers.length + ')';
}

/** The ordering prompt for one seat's triggers, default: the order they triggered. */
function orderPrompt(state: GameState, lib: CardLibrary, seat: Seat, mine: readonly PendingTrigger[]) {
  // A quoted ability says "~" for what has it: here its name, as the player reads it.
  const said = (t: PendingTrigger): string => (t.sourceLki ? namedWords(t.text, t.sourceLki.name) : t.text);
  const items: TriggerOption[] = mine.map((t) => ({ id: t.id, source: t.source, text: said(t) + (t.many === undefined ? '' : ' (' + t.many + ' times)') + (mine.some((x) => x !== t && x.text === t.text) ? aboutWhich(state, lib, t) : '') }));
  const labels = items.map((x) => x.text);
  items.forEach((x, i) => { x.text += whoseItIs(state, lib, mine, labels, i); });
  return makePrompt(state, {
    seat,
    title: 'ordering triggered abilities',
    body: { k: 'orderTriggers', items },
    default: { k: 'orderTriggers', order: mine.map((t) => t.id) },
  });
}

/** Words of an ability that speak of what triggered it, or of what one of its instructions found: two of one ability differ by them. */
const OF_THE_EVENT = /"(?:it|bound|aside|attackedBySelf|linked|result|that\w+|controllerOfIt|ownerOfIt|defendingPlayer|manual)"/;

/** Words of an ability that speak of the object that has it: the same words of two objects differ by them. Damage has a source (CR 120.7). */
const OF_ITS_SOURCE = /"(?:self|linked|enchanted|equipped|wasAttached|attackedBySelf|convoked|damage|fight|manual|once|other|another|notSelf\w*|notAttacked|source\w*|limit)"|~/;

/**
 * The same instructions of different objects (two tokens with one ability, two delayed triggers one
 * card made): when they say nothing of their source, and mean the same things, any order is the same order (CR 603.3b).
 */
function alikeApart(mine: readonly PendingTrigger[]): boolean {
  const same = (t: PendingTrigger): string => JSON.stringify([t.ability, t.controller]);
  const [first] = mine as [PendingTrigger];
  if (!mine.every((t) => t.ability?.kind === 'triggered' && t.builtin === null && t.confidence === 'understood' && same(t) === same(first))) return false;
  const ir = first.ability as AbilityOf<'triggered'>;
  const does = JSON.stringify([ir.effect, ir.ifCond ?? null]);
  if (OF_ITS_SOURCE.test(does)) return false;
  return !OF_THE_EVENT.test(does) || (!/"manual"/.test(does) && mine.every((t) => JSON.stringify(t.bindings) === JSON.stringify(first.bindings)));
}

/**
 * One ability of one permanent, triggered several times ("whenever you draw a card" for two cards), that
 * says nothing of what triggered it: in any order the stack is the same, and there is nothing to ask (CR 603.3b).
 * So too the same words of one permanent that triggered twice for one event: an additional time (CR 603.2d), or
 * had twice ("gains '...' until end of turn" two times over).
 */
function allAlike(mine: readonly PendingTrigger[]): boolean {
  const [first] = mine;
  const ir = first?.ability;
  if (!first || !ir || ir.kind !== 'triggered' || first.source === null || first.confidence !== 'understood') return false;
  const said = JSON.stringify(ir);
  const what = JSON.stringify(first.bindings);
  if (mine.every((t) => t.source === first.source && t.event === first.event && t.delayed === null && t.builtin === null && t.confidence === 'understood' && JSON.stringify(t.ability) === said && JSON.stringify(t.bindings) === what)) return true;
  if (OF_THE_EVENT.test(JSON.stringify([ir.effect, ir.ifCond ?? null]))) return false;
  return mine.every((t) => t.source === first.source && t.abilityIndex === first.abilityIndex && t.delayed === null && t.builtin === null && t.controller === first.controller && JSON.stringify(t.ability) === said);
}

/**
 * Puts each seat's triggers on the stack in APNAP order (CR 603.3b, 101.4), stopping to ask a
 * seat that has two or more; the 'putTriggers' task carries on from there with the answer.
 */
function putFrom(state: GameState, lib: CardLibrary, seats: readonly Seat[]): void {
  for (let i = 0; i < seats.length; i++) {
    const seat = seats[i] as Seat;
    if (!isPlaying(state, seat)) continue;
    const mine = state.pendingTriggers.filter((t) => t.controller === seat);
    if (mine.length >= 2 && !allAlike(mine) && !alikeApart(mine)) {
      ask(state, orderPrompt(state, lib, seat, mine), { k: 'putTriggers', seats: seats.slice(i), stage: 1, memo: {} });
      return;
    }
    // More of one ability than a table of single tokens would have are one pile, wherever they came from (piles.ts).
    const [first] = mine;
    const many = mine.reduce((n, t) => n + (t.many ?? 1), 0);
    if (first && mine.length > 1 && many > MAX_BATTLEFIELD && allAlike(mine)) {
      state.pendingTriggers = state.pendingTriggers.filter((t) => t === first || !mine.includes(t));
      putOne(state, lib, { ...first, many: Math.min(many, MAX_SWARM) });
      continue;
    }
    for (const t of mine) putOne(state, lib, t);
  }
}

/** CR 603.3b; see TriggersModule in contracts.ts. */
export const putPendingTriggers: TriggersModule['putPendingTriggers'] = (state, lib) => {
  if (state.result !== null || state.pending !== null) return false;
  // A legend-rule or commander choice still to be made is part of the same check of
  // state-based actions (CR 117.5): triggers wait until it is done.
  if (state.agenda.some((t) => t.k === 'sbaChoice' || t.k === 'putTriggers')) return false;
  state.pendingTriggers = state.pendingTriggers.filter((t) => isPlaying(state, t.controller));
  if (state.pendingTriggers.length === 0) return false;
  const seats = apnapOrder(state).filter((s) => state.pendingTriggers.some((t) => t.controller === s));
  putFrom(state, lib, seats);
  return true;
};

/** Runs 'putTriggers': stage 0 starts with its seats; later stages take the first seat's order first. */
export const runTask: TriggersModule['runTask'] = (state, lib, t) => {
  if (t.stage === 0) {
    putFrom(state, lib, t.seats);
    return;
  }
  const answer = takeAnswer(state, 'orderTriggers');
  const [seat, ...rest] = t.seats;
  if (seat === undefined) return;
  const mine = state.pendingTriggers.filter((p) => p.controller === seat);
  const ordered = [
    ...answer.order.flatMap((id) => mine.filter((p) => p.id === id)),
    ...mine.filter((p) => !answer.order.includes(p.id)),
  ];
  for (const p of ordered) putOne(state, lib, p);
  putFrom(state, lib, rest);
};

/**
 * The game-rule check of 'orderTriggers' answers: every offered trigger exactly once.
 * contracts.PROMPT_OWNER does not route this kind here; answers.validateAnswer's own
 * permutation check says the same.
 */
export const checkAnswer: AnswerChecker = (_state, _lib, prompt, answer) => {
  if (prompt.body.k !== 'orderTriggers' || answer.k !== 'orderTriggers') return null;
  const ids = prompt.body.items.map((i) => i.id);
  const order = answer.order;
  const ok = order.length === ids.length && new Set(order).size === order.length && order.every((id) => ids.includes(id));
  return ok ? null : 'Put every one of these triggered abilities in order, each once.';
};
