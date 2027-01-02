// Ways to cast a card (CR 601.2a-b, 601.3, 118.8, 118.9, 305.1): where a card may be cast or played
// from besides the hand, and what may be paid for it instead of, or on top of, its mana cost.
//
// One mechanism for all of them. A PERMISSION lets a player cast (or play) a card from a zone:
// the hand and the command zone by the rules (CR 601.2a, 903.8); a graveyard by flashback (CR
// 702.34) or escape (CR 702.138) or the card's own "you may cast ~ from your graveyard"; a
// graveyard or the top of a library by a static ability on the battlefield (RuleModIR castFrom);
// any zone by a resolved effect that named the cards (RuleEffect 'mayPlay': "you may play them this
// turn", "you may cast that card this turn"). A WAY is a permission with what is paid: the mana
// cost, an alternative cost (only one for a spell, CR 118.9a), or nothing in its place ("without
// paying its mana cost", itself an alternative cost). Additional costs, cost changes and the
// commander tax apply to every way (CR 118.9d, 601.2f, 903.8).
//
// casting.ts asks here which ways a card has (castWays), offers the card when one of them can be
// paid, and, when there are several, asks which as the spell is cast (CR 601.2b) with the 'way'
// task, the same kind of question kicker.ts asks. The way chosen is kept on the spell
// (StackData.way): costs.ts takes the cost from it, the pay prompt names it (wayNotes), stack.ts
// reads flashback and escape from it, and triggers.ts reads who gave the permission ("a spell
// cast this way").
//
// Hidden information (CR 401.2, 401.5): the top card of a library is offered only to a player who
// may see it, by a reveal or by "you may look at the top card of your library any time"
// (seenTopCards, which view.ts uses for what that seat is shown, and nobody else).
import { giftsIn, giftsToCard, giftsToSpell, isYardWay, lentToCard } from './spellKeywords.js';
import type { CostSymbol } from '@proxytable/shared';
import { ask, makePrompt, takeAnswers } from './agenda.js';
import { couldMutate } from './casting.js';
import { allChars, chars } from './characteristics.js';
import { clone } from './clone.js';
import { everyCreatureType, shareCreatureType } from './creatureTypes.js';
import { SNEAK_TAG, UNBLOCKED_BACK } from './dash.js';
import { canPay, candidatesFor, keywordCost, secretlyShort, sorceryNow } from './costs.js';
import type { AbilityIR, AbilityOf, CostIR, CostPart, ObjectFilter, RuleModIR } from './ir.js';
import { GIVEN_WAYS, keywordAbility } from './ir.js';
import { foretoldBefore } from './foretell.js';
import { matchBody } from './layers.js';
import { leastOf } from './leastMana.js';
import type { Prompt } from './prompts.js';
import type { CardLibrary } from './library.js';
import { faceOf, getDef } from './library.js';
import { linkedIds } from './linked.js';
import { newId } from './rng.js';
import { castThisTurn, nextSpellGets } from './playerRules.js';
import { ruleBoard } from './rules.js';
import type { CardType, CastWay, Derived, GameObject, GameState, ObjId, PlayerRuleEffect, RuleEffect, Seat, Task, TurnLog, ZoneName } from './state.js';
import { cameThisTurn, cardOf, findObject, isCommander, isSummoningSick, livingSeats, objectsIn, opponentsOf, readTurnLog, turnLog, zoneList } from './state.js';
import { costText } from './text/explain.js';
import { condition, quantity as amountOf } from './triggers.js';
import { canSee } from './view.js';

/** One way a card can be cast now. way null: the ordinary way, its mana cost from where cards are cast. */
export interface WayOption { way: CastWay | null; text: string }

type CastFrom = Extract<RuleModIR, { k: 'castFrom' }>;
/** A permission for this card now; as: the permanent type it uses up (RuleModIR castFrom eachType). */
interface Allowed { rule: CastFrom; src: ObjId; key: string; as?: string }
const PERMANENT_TYPES: readonly CardType[] = ['artifact', 'battle', 'creature', 'enchantment', 'planeswalker'];

function playerMatches(who: string, controller: Seat, seat: Seat): boolean {
  if (who === 'you') return controller === seat;
  if (who === 'eachOpponent') return controller !== seat;
  return who === 'eachPlayer';
}

/** Whether a card fits the description of a permission, wherever the card is ("creature spells", "lands"). */
function fits(state: GameState, f: ObjectFilter, d: Derived, controller: Seat, source: ObjId, lib?: CardLibrary): boolean {
  const { zone: _zone, ...rest } = f;
  if (rest.nameIsSelf) return d.id === source;
  // "With mana value less than or equal to the number of Elves you control": counted as it is asked.
  return matchBody(state, rest, d, controller, source, lib && rest.manaValueVs ? { lib, amount: (n) => amountOf(state, lib, n, { controller, source, lki: null, lib }) } : undefined);
}

/** Nothing a rule in force could come from: no permanent, and no commander or emblem in the command zone (CR 113.6, 114.4). */
const nowhere = (state: GameState): boolean => state.zones.battlefield.length === 0 && state.zones.command.length === 0;

/** The top card of a seat's library, or null (CR 401.1). */
function topCard(state: GameState, seat: Seat): ObjId | null {
  const list = zoneList(state, 'library', seat);
  return list[list.length - 1] ?? null;
}

/**
 * The cards on top of libraries that seat may look at by "you may look at the top card of your
 * library any time" (CR 401.5): the top card of each player the ability's who names, for the
 * controller of the permanent that says so, and for nobody else.
 */
export function seenTopCards(state: GameState, lib: CardLibrary, seat: Seat | null): ObjId[] {
  if ((seat !== null && (seat < 0 || seat >= state.seats)) || nowhere(state)) return [];
  const out: ObjId[] = [];
  // While a spell is being cast or an ability activated, a card that came to the top on the way is not seen yet (CR 401.5):
  // the announcement can still be taken back (CR 601.2, 734.1).
  const before = state.casting?.checkpoint.zones.library;
  for (const m of ruleBoard(state, lib).mods) {
    // CR 402.3: "your opponents play with their hands revealed" shows every card of those hands to everybody.
    if (m.rule.k === 'revealHands') {
      for (let s = 0; s < state.seats; s++) if (playerMatches(m.rule.who, m.src.controller, s)) for (const id of state.zones.hand[s] ?? []) if (!out.includes(id)) out.push(id);
      continue;
    }
    if (m.rule.k === 'revealTop' && m.rule.who === 'eachPlayer') {
      for (let s = 0; s < state.seats; s++) {
        const top = topCard(state, s);
        if (top !== null && !(before && before[s]?.at(-1) !== top) && !out.includes(top)) out.push(top);
      }
      continue;
    }
    const shown = m.rule.k === 'revealTop';
    if (!shown && (m.rule.k !== 'lookAtTop' || m.src.controller !== seat || m.rule.who !== 'you')) continue;
    const whose = shown || seat === null ? m.src.controller : seat;
    const top = topCard(state, whose);
    if (before && before[whose]?.at(-1) !== top) continue;
    if (top !== null && !out.includes(top)) out.push(top);
  }
  return out;
}

/** The face-down creatures of others that a rule lets this seat look at ("you may look at face-down creatures you don't control any time", CR 708.5): for the controller of the permanent that says so, and for nobody else. */
export function seenFaceDown(state: GameState, lib: CardLibrary, seat: Seat | null): ObjId[] {
  if (seat === null || nowhere(state) || !objectsIn(state, 'battlefield').some((o) => o.status.faceDown)) return [];
  const board = ruleBoard(state, lib);
  // (Also for the turn, by an effect.)
  if (!board.mods.some((m) => m.rule.k === 'lookAtFaceDown' && m.src.controller === seat) && !(state.playerRules ?? []).some((e) => e.rule.k === 'lookAtFaceDown' && e.controller === seat)) return [];
  return board.all.filter((d) => d.faceDown && d.types.includes('creature') && d.controller !== seat).map((d) => d.id);
}

/** Whether seat may know which card this card of a hidden zone is (CR 401.2, 401.5, 701.20). */
function seesHidden(state: GameState, lib: CardLibrary, seat: Seat, obj: GameObject): boolean {
  return obj.revealedTo === 'all' || obj.revealedTo.includes(seat) || seenTopCards(state, lib, seat).includes(obj.id);
}

/** Whether seat attacked this turn with so many different creatures like that (CR 508.1): each as it was when it was declared, from what triggers.ts noted of the turn. */
function attackedWithSuch(state: GameState, seat: Seat, asked: { with: ObjectFilter; n: number }, source: ObjId | null): boolean {
  const seen = new Set<ObjId>();
  for (const f of (readTurnLog(state)?.timed ?? []) as { ev: string; subject: Derived | null }[]) {
    if (f.ev === 'attacks' && f.subject?.controller === seat && fits(state, asked.with, f.subject, seat, source ?? f.subject.id)) seen.add(f.subject.id);
  }
  return seen.size >= asked.n;
}

/** The effects in force that let seat play this very object (RuleEffect 'mayPlay'). */
function grants(state: GameState, lib: CardLibrary, seat: Seat, id: ObjId): RuleEffect[] {
  return state.ruleEffects.filter((e) => e.rule === 'mayPlay' && e.controller === seat && (e.objs.includes(id) || (e.cast?.linked === true && linkedIds(state, e.cast.source ?? null, 'exiled').includes(id)))
    && (!e.cast?.laterTurn || state.turn.number > e.createdTurn)
    && (!e.cast?.ownTurn || state.turn.active === seat)
    && (!e.cast?.asSorcery || sorceryNow(state, seat, id))
    && (!e.cast?.attackTurns || attackedWithSuch(state, seat, e.cast.attackTurns, e.cast.source ?? null))
    && (!e.cast?.whileYou || allChars(state, lib, 'battlefield').some((d) => d.controller === seat && matchBody(state, e.cast?.whileYou as ObjectFilter, d, seat, e.cast?.source ?? null)))
    && (!e.cast?.commanderTurns || (readTurnLog(state)?.commanderAttacked?.includes(seat) ?? false)));
}

/** Those of them that speak of this card as what it is about to be played as ("red spells from among them"). */
const grantsFor = (state: GameState, lib: CardLibrary, seat: Seat, obj: GameObject, d: Derived): RuleEffect[] =>
  grants(state, lib, seat, obj.id).filter((e) => (!e.cast?.eachType || typesLeft(e, d).length > 0) && (!e.cast?.only || fits(state, e.cast.only, d, seat, e.cast.source ?? obj.id)));

/** "A spell of each nonland card type": those of this card no spell was cast as yet (CR 205.2a). */
const typesLeft = (e: RuleEffect, d: Derived): string[] => (d.types.includes('land') ? [] : d.types.filter((t) => !e.cast?.eachType?.includes(t)));

/** Whether seat may have to do with casting this card at all: its own, or one an effect lets it cast that lies in exile or in any graveyard, for all to see (CR 601.2a, 611.2). */
export const mayBeCastBy = (state: GameState, seat: Seat, obj: GameObject, lib: CardLibrary): boolean => obj.owner === seat || (obj.zone === 'graveyard' && (grants(state, lib, seat, obj.id).length > 0 || anyYards(state, lib, seat))) || (obj.zone === 'exile' && (grants(state, lib, seat, obj.id).length > 0 || counterRules(state, lib, seat, obj).length > 0));

/** Whether something in force lets seat cast cards of some kind from any graveyard. */
const anyYards = (state: GameState, lib: CardLibrary, seat: Seat): boolean => leaves(state, seat).some((e) => e.rule.anyYard === true)
  || (!nowhere(state) && ruleBoard(state, lib).mods.some((m) => m.rule.k === 'castFrom' && m.rule.anyYard === true && playerMatches(m.rule.who, m.src.controller, seat)));

/** The static abilities that let seat play this exiled card for the counter on it, or as one their permanent exiled. */
function counterRules(state: GameState, lib: CardLibrary, seat: Seat, obj: GameObject): CastFrom[] {
  if (obj.zone !== 'exile' || nowhere(state)) return [];
  return ruleBoard(state, lib).mods.flatMap((m) => (m.rule.k === 'castFrom' && (m.rule.counter !== undefined || m.rule.cards.linkedTo === 'exiled') && playerMatches(m.rule.who, m.src.controller, seat) && poolFits(state, m.rule, m.src.id, seat, obj) && inForceNow(state, m.rule, m.src.controller, permissionKey(m.src, m.rule)) ? [m.rule] : []));
}

/** Whether a card is one of those a rule speaks of by whose they are, a counter on them, what exiled them and how they came there this turn. A rule that says nothing of the kind is about one's own cards. */
function poolFits(state: GameState, rule: CastFrom, src: ObjId, seat: Seat, obj: GameObject): boolean {
  if (rule.own && obj.owner !== seat) return false;
  if (rule.came !== undefined && !cameThisTurn(state, obj.id, rule.came)) return false;
  // CR 607.2a: whoever owns them; one exiled face down only for a player who may look at it (CR 406.3).
  if (rule.cards.linkedTo === 'exiled') return linkedIds(state, src, 'exiled').includes(obj.id) && (!obj.status.faceDown || canSee(state, obj, seat));
  if (rule.counter === undefined) return obj.owner === seat || (rule.anyYard === true && obj.zone === 'graveyard');
  return (obj.counters[rule.counter] ?? 0) > 0 && (!rule.mine || obj.exiledBy === seat) && (!rule.notOwned || obj.owner !== seat);
}

/** "Mana of any type can be spent to cast it" (CR 609.4b): the cost as mana of any type pays it, after everything that changes it (CR 601.2f). */
export function payableWith(way: CastWay | null | undefined, mana: readonly CostSymbol[]): CostSymbol[] {
  if (!way?.anyMana) return [...mana];
  let generic = 0;
  // How many of them are not generic: mana that pays for nothing generic still pays those.
  let typed = 0;
  const rest: CostSymbol[] = [];
  const least = leastOf(mana);
  for (const s of mana) {
    if (s.kind === 'generic') { generic += s.n; typed += s.typed ?? 0; }
    else if (s.kind === 'color' || (s.kind === 'colorless' && !way.anyColor)) { generic += 1; typed += 1; }
    else if (s.kind === 'hybrid') { generic += Math.min(...s.options.map((o) => (typeof o === 'number' ? o : 1))); if (s.options.some((o) => typeof o !== 'number')) typed += 1; }
    // One mana of any type, or still 2 life (CR 107.4f).
    else if (s.kind === 'phyrexian') {
      const amounts = (s.options ?? []).filter((o) => typeof o === 'number');
      const typed = s.options === undefined || amounts.length < s.options.length;
      rest.push({ kind: 'phyrexian', options: [...amounts, ...(typed ? ['W', 'U', 'B', 'R', 'G', 'C'] as const : [])], ...(s.byRule ? { byRule: true as const } : {}) });
    }
    else rest.push(s);
  }
  return [...(generic > 0 || least > 0 ? [{ kind: 'generic', n: generic, ...(typed > 0 ? { typed } : {}), ...(least > 0 ? { least } : {}) } as CostSymbol] : []), ...rest];
}

/** The key of one use a turn that is the same from either of two zones ("from your hand or the top of your library"). */
const SHARED = '#either';
/** "Once during each of your turns, you may cast ...": whether the permission can be used now. */
function inForceNow(state: GameState, rule: CastFrom, controller: Seat, key: string): boolean {
  if (rule.yourTurn && state.turn.active !== controller) return false;
  if ((rule.oncePerTurn || rule.eachType) && (readTurnLog(state)?.castPermissionsUsed ?? []).includes(key)) return false;
  return true;
}

/**
 * Which of a permanent's permissions this one is: the permanent and the place of the rule among
 * its own "you may cast ..." rules, so that two of them on one permanent ("once during each of your
 * turns" for Dragon spells, and again for Elf spells) are each used up by themselves.
 */
function permissionKey(src: Derived, rule: CastFrom): string {
  if (rule.shared) return src.id + SHARED;
  const mine = src.abilities.flatMap((a) => (a.ir.kind === 'static' ? a.ir.mods.flatMap((m) => ('rule' in m && m.rule.k === 'castFrom' ? [m.rule] : [])) : []));
  const same = JSON.stringify(rule);
  const at = mine.includes(rule) ? mine.indexOf(rule) : mine.findIndex((r) => JSON.stringify(r) === same);
  return at < 0 ? src.id : src.id + '#' + at;
}

/** The key of a leave a resolved effect gave that is good for so many cards: the effect itself keeps count. */
const usesOf = (id: string): string => 'effect:' + id;

/** A spell has been cast by a permission good for one spell a turn: it is used up for this turn (casting.ts calls this as the cast is finished). */
export function usePermission(state: GameState, way: CastWay | undefined): void {
  const key = way?.perm ?? way?.via;
  if (!way?.once || key === undefined) return;
  if (key.startsWith(usesOf(''))) {
    // One of each type: this type is used up.
    const typed = state.ruleEffects.find((e) => e.cast?.eachType && key.startsWith(usesOf(e.id) + ':'));
    if (typed?.cast?.eachType) { typed.cast.eachType.push(key.slice(usesOf(typed.id).length + 1)); return; }
    const left = state.ruleEffects.find((e) => usesOf(e.id) === key);
    if (left?.cast?.uses !== undefined && left.cast.uses > 1) left.cast.uses -= 1;
    else state.ruleEffects = state.ruleEffects.filter((e) => e !== left);
    if (state.playerRules) state.playerRules = state.playerRules.filter((e) => usesOf(e.id) !== key);
    return;
  }
  const used = (turnLog(state).castPermissionsUsed ??= []);
  if (!used.includes(key)) used.push(key);
}

/** The leave resolved effects gave seat, for a while, to cast or play cards of a kind from a zone (state.playerRules, CR 611.2). */
const leaves = (state: GameState, seat: Seat): (PlayerRuleEffect & { rule: CastFrom })[] =>
  (state.playerRules ?? []).filter((e): e is PlayerRuleEffect & { rule: CastFrom } => e.rule.k === 'castFrom' && e.seats.includes(seat));

/** The static abilities on the battlefield, and the effects in force, that let seat cast or play this card from where it is. */
function staticsFor(state: GameState, lib: CardLibrary, seat: Seat, obj: GameObject, d: Derived): Allowed[] {
  const zone = obj.zone;
  if (zone !== 'graveyard' && zone !== 'library' && zone !== 'exile' && zone !== 'hand') return [];
  if (obj.owner !== seat && zone !== 'exile' && zone !== 'graveyard') return [];
  // CR 401.5: of a library only its top card, and only for a player who may see it.
  if (zone === 'library' && (topCard(state, seat) !== obj.id || !seesHidden(state, lib, seat, obj))) return [];
  const out: Allowed[] = [];
  // "You may cast a creature spell from your graveyard this turn" (CR 611.2): one of them uses the effect up.
  for (const e of leaves(state, seat)) if (e.rule.zone === zone && poolFits(state, e.rule, e.source ?? obj.id, seat, obj) && fits(state, e.rule.cards, d, seat, e.source ?? obj.id, lib)) out.push({ rule: e.rule, src: e.source ?? obj.id, key: usesOf(e.id) });
  for (const m of nowhere(state) ? [] : ruleBoard(state, lib).mods) {
    if (m.rule.k !== 'castFrom' || m.rule.zone !== zone || !playerMatches(m.rule.who, m.src.controller, seat) || !poolFits(state, m.rule, m.src.id, seat, obj)) continue;
    const key = permissionKey(m.src, m.rule);
    if (!inForceNow(state, m.rule, m.src.controller, key)) continue;
    if (!(m.rule.orLand && d.types.includes('land')) && !fits(state, m.rule.cards, d, seat, m.src.id, lib)) continue;
    if (!m.rule.eachType) { out.push({ rule: m.rule, src: m.src.id, key }); continue; }
    // A land is played, whatever else it is; a spell uses up one of its permanent types (CR 110.4), its caster's choice.
    for (const type of d.types.includes('land') ? ['land'] : PERMANENT_TYPES.filter((x) => d.types.includes(x))) {
      const own = key + ':' + type;
      if (inForceNow(state, m.rule, m.src.controller, own)) out.push({ rule: m.rule, src: m.src.id, key: own, as: type });
    }
  }
  return out;
}

/** The card's own "You may cast ~ from your graveyard" (a static ability that works there, CR 113.6). */
function ownZoneRules(state: GameState, lib: CardLibrary, seat: Seat, obj: GameObject, abilities: readonly AbilityIR[]): CastFrom[] {
  return abilities.flatMap((a) => (a.kind === 'static' && a.zone === obj.zone && (!a.cond || condition(state, lib, a.cond, { controller: obj.owner, source: obj.id }) === true)
    ? a.mods.flatMap((m) => ('rule' in m && m.rule.k === 'castFrom' && m.rule.zone === obj.zone && m.rule.cards.nameIsSelf === true && playerMatches(m.rule.who, obj.owner, seat) ? [m.rule] : [])) : []));
}
const ownZoneRule = (state: GameState, lib: CardLibrary, seat: Seat, obj: GameObject, abilities: readonly AbilityIR[]): boolean => ownZoneRules(state, lib, seat, obj, abilities).length > 0;

/** plain: from the hand or the command zone, where the rules let a card be cast with nothing said (CR 601.2a, 903.8). */
/**
 * Flashback and escape given to this very card in a graveyard by a resolved effect ("each creature
 * card in your graveyard gains escape"; effects/permanents.ts grant): the continuous effect names
 * the cards it was given to (CR 611.2c), and layers.ts works out permanents only, so it is read here.
 */
function grantedYardKeywords(state: GameState, lib: CardLibrary, obj: GameObject): AbilityIR[] {
  if (obj.zone !== 'graveyard') return [];
  const out: AbilityIR[] = [];
  // "Each instant and sorcery card in your graveyard has flashback": of the cards in that player's own graveyard.
  if (obj.kind === 'card' && !nowhere(state)) {
    for (const m of ruleBoard(state, lib).mods) {
      if (m.rule.k !== 'yardFlashback' || !playerMatches(m.rule.who, m.src.controller, obj.owner)) continue;
      if (fits(state, m.rule.cards, chars(state, lib, obj.id), obj.owner, m.src.id)) { out.push(keywordAbility('flashback', { ownManaCost: true })); break; }
    }
  }
  out.push(...lentToCard(state, obj.id).filter(isYardWay));
  // The same said by a rule ("each enchantment card in your graveyard has escape", spellKeywords.ts).
  const gifts = giftsIn(state, lib);
  if (gifts().length > 0) out.push(...giftsToCard(state, lib, chars(state, lib, obj.id), gifts).filter(isYardWay));
  return out;
}

/** "Each creature spell you cast has emerge", "Dinosaur spells you cast have prowl {2}{R}" (CR 611.3a): the ways to cast that a rule gives, asked of the card about to be cast (spellKeywords.ts). */
function waysGiven(state: GameState, lib: CardLibrary, seat: Seat, d: Derived): AbilityIR[] {
  const gifts = nowhere(state) && !state.playerRules?.length ? null : giftsIn(state, lib);
  return gifts === null || gifts().length === 0 ? [] : giftsToSpell(state, lib, d, seat, gifts).filter((a) => a.kind === 'keyword' && (GIVEN_WAYS as readonly string[]).includes(a.kw));
}

/** "Elemental permanent spells you cast from your hand gain evoke {4} as you cast them" (CR 702.74a, 611.3a): evoke as each such rule gives it. */
export function evokeGiven(state: GameState, lib: CardLibrary, seat: Seat, d: Derived): AbilityIR[] {
  if (nowhere(state)) return [];
  return ruleBoard(state, lib).mods.flatMap((m) => (m.rule.k === 'spellsEvoke' && m.src.controller === seat && fits(state, m.rule.spells, d, seat, m.src.id) ? [keywordAbility('evoke', { cost: clone(m.rule.cost) })] : []));
}

/**
 * What a card's keyword lets it be cast from its owner's graveyard for, or null: flashback (CR
 * 702.34a) and escape (CR 702.138a) for their cost, mayhem (CR 702.187b) likewise but only on the
 * turn it was discarded, harmonize (CR 702.180a) likewise with a creature's power taken off it
 * (convoke.ts), retrace (CR 702.81a) for its mana cost and a land card discarded.
 */
function yardCost(state: GameState, obj: GameObject, a: AbilityIR, manaCost: readonly CostSymbol[] | null): CostIR | null {
  if (a.kind !== 'keyword') return null;
  const own: CostIR | null = a.ownManaCost ? (manaCost === null ? null : { mana: [...manaCost], parts: a.cost?.parts ?? [] }) : a.cost ?? null;
  if (a.kw === 'flashback' || a.kw === 'escape' || a.kw === 'harmonize') return own;
  if (a.kw === 'aftermath') return manaCost === null ? null : { mana: [...manaCost], parts: [] };   // CR 702.127a
  // CR 702.187c: with no cost of its own, as on a land, it is played for what it costs anyhow.
  if (a.kw === 'mayhem') return (readTurnLog(state)?.discardedCards ?? []).includes(obj.id) ? (a.cost ? own : manaCost === null ? null : { mana: [...manaCost], parts: [] }) : null;
  // CR 702.196a: a creature its caster controls goes back to its owner's hand as part of the cost.
  if (a.kw === 'beamMeUp') return own && { ...own, parts: [...own.parts, { k: 'returnToHand', what: { t: 'choose', filter: { types: ['creature'] } }, n: 1 }] };
  // CR 702.133a: its own costs, and a card discarded.
  if (a.kw === 'jumpStart') return manaCost === null ? null : { mana: [...manaCost], parts: [{ k: 'discard', what: { t: 'choose', filter: { zone: 'hand' } }, n: 1 }] };
  if (a.kw === 'retrace') return manaCost === null ? null : { mana: [...manaCost], parts: [{ k: 'discard', what: { t: 'choose', filter: { types: ['land'], zone: 'hand' } }, n: 1 }] };
  return null;
}
/** The disturb cost of a card (CR 702.146a), or null: read off its front face, whichever face is being looked at. */
export const disturbCost = (state: GameState, lib: CardLibrary, obj: GameObject): CostIR | null => frontCost(state, lib, obj, 'disturb');
/** What its back face may be cast for from where the card is: disturb from the graveyard, More Than Meets the Eye from anywhere it can be cast (CR 702.146a, 702.162a). */
export const turnedCost = (state: GameState, lib: CardLibrary, obj: GameObject): CostIR | null => (obj.zone === 'graveyard' ? disturbCost(state, lib, obj) : null) ?? frontCost(state, lib, obj, 'castConverted');
function frontCost(state: GameState, lib: CardLibrary, obj: GameObject, kw: 'disturb' | 'castConverted'): CostIR | null {
  const own = cardOf(state, obj);
  const def = own ? getDef(lib, own.def) : null;
  if (!def || obj.kind !== 'card' || def.faces.length < 2) return null;
  for (const a of faceOf(def, 'front').abilities) if (a.kind === 'keyword' && a.kw === kw && a.cost) return a.cost;
  return null;
}

/** A source this seat controlled dealt combat damage to a player this turn, and was then as fits says (CR 702.76a, 702.173a). */
const struckWith = (state: GameState, seat: Seat, fits: (x: NonNullable<TurnLog['asDealt']>[number]) => boolean): boolean =>
  (readTurnLog(state)?.asDealt ?? []).some((x) => x.combat && x.by.controller === seat && fits(x));

/** What must have happened this turn for a prowl, surge or freerunning cost to be paid (CR 702.76a, 702.117a, 702.173a). */
function earned(state: GameState, seat: Seat, kw: string, d: Derived): boolean {
  if (kw === 'surge') return (readTurnLog(state)?.spells[seat] ?? 0) > 0;
  if (kw === 'prowl') return struckWith(state, seat, (x) => shareCreatureType({ ...x.by, types: undefined }, { ...d, types: undefined }));
  return struckWith(state, seat, (x) => x.commander === true || (x.by.types.includes('creature') && (x.by.subtypes.includes('Assassin') || everyCreatureType(x.by))));
}

/** All there is to say of a token but which one it is and how many it stands for: two with the same are given up alike. */
const sameToken = (state: GameState, o: GameObject, d: Derived): string =>
  JSON.stringify([{ ...o, controlSinceTurn: isSummoningSick(state, o) }, d], (k, v: unknown) => (k === 'id' || k === 'timestamp' || k === 'many' ? undefined : v));
/** What could name one permanent among others like it, in one text to look its id up in: what is attached or paired, effects, fights, rules of combat, and what is on the stack or still to come. */
const namesSomewhere = (state: GameState, casting: ObjId): string =>
  JSON.stringify([state.zones.battlefield.map((id) => ({ ...findObject(state, id), id: '' })), state.zones.stack.filter((id) => id !== casting).map((id) => findObject(state, id)),
    state.effects, state.ruleEffects, state.replacements, state.shields ?? [], state.redirects ?? [], state.combatRules ?? [], state.delayed, state.pendingTriggers, state.turn.combat]);

/**
 * Emerge (CR 702.119): one way for each permanent that could be sacrificed, since the sacrifice is chosen with the cost
 * (702.119c) and its mana value comes off the total. The least first, so that the way suggested gives up no more than it must.
 */
function emergeWays(state: GameState, lib: CardLibrary, seat: Seat, a: AbilityOf<'keyword'>, source: ObjId, p: Permission): WayOption[] {
  const filter: ObjectFilter = a.filter ?? { types: ['creature'] };
  const part = (only: ObjId): Extract<CostPart, { k: 'sacrifice' }> => ({ k: 'sacrifice', what: { t: 'choose', filter, only }, n: 1 } as Extract<CostPart, { k: 'sacrifice' }>);
  const seen = new Set<string>();
  let names: string | undefined;
  return candidatesFor(state, lib, seat, { k: 'sacrifice', what: { t: 'choose', filter }, n: 1 }, source)
    .map((id) => ({ id, d: chars(state, lib, id) }))
    .sort((x, y) => x.d.manaValue - y.d.manaValue || (x.d.power ?? 0) - (y.d.power ?? 0))
    .flatMap(({ id, d }) => {
      const o = findObject(state, id);
      const name = d.name || 'a face-down creature';
      // Of tokens that are all the same one will do.
      const key = o?.kind === 'token' && !(names ??= namesSomewhere(state, source)).includes('"' + id + '"') ? sameToken(state, o, d) : id;
      if (seen.has(key)) return [];
      seen.add(key);
      const less: CostSymbol[] = [...(p.less ?? []), ...(d.manaValue > 0 ? [{ kind: 'generic', n: d.manaValue } as CostSymbol] : [])];
      const cost = a.cost as CostIR;
      const way = altWay('emerge', { ...cost, parts: [...cost.parts, part(id)] }, { ...p, ...(less.length > 0 ? { less } : {}) }).way as CastWay;
      way.label = 'for its emerge cost, ' + costText(cost) + ', sacrificing ' + name;
      return [{ way, text: 'Pay its emerge cost ' + inSentence(cost) + ', sacrificing ' + name + (d.manaValue > 0 ? ' for {' + d.manaValue + '} less' : '') + andPay(p) }];
    });
}

/**
 * Offering (CR 702.48a-c): one way for each permanent that could be sacrificed, whose whole mana cost comes off the total, its
 * colored mana off the same colors first (CR 118.7). The dearest first: that is the point of it.
 */
function offeringWays(state: GameState, lib: CardLibrary, seat: Seat, what: ObjectFilter, source: ObjId, p: Permission): WayOption[] {
  return candidatesFor(state, lib, seat, { k: 'sacrifice', what: { t: 'choose', filter: what }, n: 1 }, source)
    .map((id) => chars(state, lib, id)).sort((x, y) => y.manaValue - x.manaValue)
    .map((d) => {
      const off = d.manaCost.filter((s) => s.kind !== 'x');
      const sacrifice = { k: 'sacrifice', what: { t: 'choose', filter: what, only: d.id }, n: 1 } as CostPart;
      const name = d.name || 'a face-down permanent';
      const way: CastWay = { cost: 'normal', tag: 'offering', quick: true, label: 'offering ' + name, less: [...(p.less ?? []), ...clone(off)] };
      if (p.via !== undefined) way.via = p.via;
      if (p.anyMana) way.anyMana = true;
      if (p.anyColor) way.anyColor = true;
      if (p.once) way.once = true;
      if (p.once && p.key !== undefined) way.perm = p.key;
      carry(way, { ...p, extra: [...(p.extra ?? []), sacrifice] });
      return { way, text: 'Pay its mana cost, sacrificing ' + name + (off.length > 0 ? ' for ' + costText({ mana: off, parts: [] }) + ' less' : '') + andPay(p) };
    });
}

/** Whether a keyword of these lets the card be cast from the graveyard now. */
const yardKeyword = (state: GameState, obj: GameObject, abilities: readonly AbilityIR[]): boolean => abilities.some((a) => yardCost(state, obj, a, []) !== null || (a.kind === 'keyword' && a.kw === 'disturb'));

interface Permission { after?: 'exile' | 'bottom'; enterWith?: { kind: string; n: number; also?: string[] }; payLife?: true; instead?: CostIR; cost?: CostSymbol[]; extra?: CostPart[]; then?: 'tapped' | 'haste'; thenOf?: ObjectFilter; gains?: AbilityIR[]; as?: string; via?: ObjId; free?: true; anyMana?: true; anyColor?: true; less?: CostSymbol[]; more?: CostSymbol[]; plain?: true; once?: true; key?: string; using?: CastFrom['using'] }

/** CR 702.190a: during the declare blockers step of the seat's own turn. */
export const sneakTime = (state: GameState, seat: Seat): boolean => state.turn.active === seat && state.turn.step === 'declareBlockers';

/** The way of a spell cast for its overload cost (StackData.way). */
export const OVERLOAD_TAG = 'overload';

/** The tag of an alternative cost the card's own text gives ("You may pay {1}{B} rather than pay this spell's mana cost"), which the card may ask about (ConditionIR castHow). */
const OWN_COST = 'own';
const WORDS: Record<string, string> = { own: 'alternative', flashback: 'flashback', escape: 'escape', mayhem: 'mayhem', retrace: 'retrace', spectacle: 'spectacle', alternative: 'alternative', dash: 'dash', blitz: 'blitz', foretell: 'foretell', evoke: 'evoke', overload: 'overload', impending: 'impending', harmonize: 'harmonize', jumpStart: 'jump-start', life: 'life', warp: 'warp', cleave: 'cleave', awaken: 'awaken', airbend: 'airbend', disturb: 'disturb', castConverted: 'More Than Meets the Eye', prowl: 'prowl', surge: 'surge', freerunning: 'freerunning', sneak: 'sneak', emerge: 'emerge', mutate: 'mutate', beamMeUp: 'beam me up' };

/** What a rule says becomes of the spell and of the permanent it becomes. */
const onward = (r: CastFrom): Permission => ({ ...(r.after ? { after: r.after } : {}), ...(r.enterWith ? { enterWith: r.enterWith } : {}) });
/** What a static ability's permission carries over to the way: whose it is, whether it is good for one spell a turn, what it adds. */
const said = (s: Allowed): Permission => ({
  via: s.src, ...(s.rule.oncePerTurn || s.rule.eachType ? { once: true as const, key: s.key } : {}), ...(s.rule.extra ? { extra: s.rule.extra } : {}), ...(s.rule.then ? { then: s.rule.then } : {}), ...(s.rule.thenOf ? { thenOf: s.rule.thenOf } : {}), ...(s.rule.payLife ? { payLife: true as const } : {}), ...onward(s.rule),
  ...(s.rule.free ? { free: true as const } : {}), ...(s.rule.anyMana ? { anyMana: true as const, ...(s.rule.anyMana === 'color' ? { anyColor: true as const } : {}) } : {}), ...(s.rule.gains ? { gains: s.rule.gains } : {}), ...(s.as === undefined ? {} : { as: s.as }),
});
/** The same, onto the way. */
function carry(way: CastWay, p: Permission): void {
  if (p.more) way.more = clone(p.more);
  if (p.extra) way.extra = clone(p.extra);
  if (p.then) way.then = p.then;
  if (p.thenOf) way.thenOf = clone(p.thenOf);
  if (p.gains) way.gains = clone(p.gains);
  if (p.enterWith) way.enterWith = clone(p.enterWith);
  if (p.after === 'exile') way.exile = true;
  if (p.after === 'bottom') way.bottom = true;
}
const andPay = (p: Permission): string => (p.extra ? ' and ' + costText({ parts: p.extra }).replace(/^[A-Z]/, (ch) => ch.toLowerCase()) : '') + (p.as === undefined ? '' : ' (as your ' + p.as + ' spell of this turn)');

/** The cost of a way as it stands in a sentence: mana alone as it is, anything else in brackets ("(exile a red card in your hand)"). */
const inSentence = (cost: CostIR): string => (cost.parts.length === 0 ? costText(cost) : '(' + costText(cost).replace(/^[A-Z](?=[a-z])/, (ch) => ch.toLowerCase()) + ')');

/** Whether a way is "without paying its mana cost" (CR 118.9). */
export const freeWay = (way: CastWay | null): boolean => way !== null && (way.cost === 'free' || (way.cost === 'alt' && way.alt !== undefined && way.alt.mana === undefined && way.alt.parts.length === 0));

/** What a rule in force makes a keyword's cost (costs.ts keywordCost), as the way to cast it. */
function pricedWay(state: GameState, lib: CardLibrary, seat: Seat, kw: string, cost: CostIR, p: Permission): WayOption {
  const now = keywordCost(state, lib, seat, kw, cost);
  return altWay(kw, now.cost, now.less ? { ...p, less: [...(p.less ?? []), ...now.less] } : p);
}

/** "Have an opponent gain 3 life": which opponent is part of the choice of the way, one way for each. */
const forEachOpponent = (state: GameState, seat: Seat, cost: CostIR): CostIR[] => (!cost.parts.some((c) => c.k === 'givesLife' && c.who === 'anOpponent') ? [cost]
  : opponentsOf(state, seat).map((s) => ({ ...cost, parts: cost.parts.map((c) => (c.k === 'givesLife' && c.who === 'anOpponent' ? { ...c, who: { seat: s } } : c)) })));

function altWay(tag: string, cost: CostIR, p: Permission): WayOption {
  // ("If you control a commander, you may cast this spell without paying its mana cost": nothing is paid in its place.)
  const free = cost.mana === undefined && cost.parts.length === 0;
  const way: CastWay = { cost: 'alt', alt: clone(cost), tag, label: free ? 'without paying its mana cost' : 'for its ' + (WORDS[tag] ?? tag) + ' cost' + (cost.parts.length === 0 ? ', ' + costText(cost) + ', ' : ' ' + inSentence(cost) + ' ') + 'rather than its mana cost' };
  if (p.via !== undefined) way.via = p.via;
  if (p.less) way.less = clone(p.less);
  if (p.anyMana) way.anyMana = true;
  if (p.anyColor) way.anyColor = true;
  if (p.once) way.once = true;
  if (p.once && p.key !== undefined) way.perm = p.key;
  carry(way, p);
  return { way, text: (free ? 'Cast it without paying its mana cost' : 'Pay its ' + (WORDS[tag] ?? tag) + ' cost ' + inSentence(cost) + ' rather than its mana cost') + andPay(p) };
}

/**
 * Every way seat could cast this card now, as the face whose values d and abilities are: by
 * where it is and who allows that, and by what may be paid (CR 601.2a-b, 118.9). Timing, rules
 * that forbid and whether it can be paid are the caller's (casting.castProblem, playableActions).
 * noManaCost: the face has no mana cost (CR 202.1b), which nobody can pay (CR 118.6); only a way
 * with another cost is left then. bestowing: asked by bestow.ts, for whom a leave to use bestow is one to cast the card. The ordinary way, when there is one, comes first.
 */
export function castWays(state: GameState, lib: CardLibrary, seat: Seat, obj: GameObject, d: Derived, abilities: readonly AbilityIR[], manaCost: readonly CostSymbol[], noManaCost: boolean, bestowing = false): WayOption[] {
  const out: WayOption[] = [];
  // The copy of a prepare spell may be cast from exile by the controller of its permanent (CR 723.3c; casting.ts).
  const copy = obj.kind === 'spellCopy' && obj.zone === 'exile' && obj.controller === seat;
  if (!copy && (obj.kind !== 'card' || !mayBeCastBy(state, seat, obj, lib))) return out;
  const zone = obj.zone;
  const perms: Permission[] = [];
  // CR 702.146a: by disturb, and by nothing else, the back face of such a card is cast from its owner's graveyard.
  if (d.face === 'back' && zone === 'graveyard') {
    const turned = disturbCost(state, lib, obj);
    if (turned) return obj.owner === seat ? [altWay('disturb', turned, {})] : [];
  }
  // CR 702.162a: converted, for that cost only, wherever something lets the spell be cast.
  const converted = d.face === 'back' ? turnedCost(state, lib, obj) : null;
  if (copy) perms.push({});
  else if (zone === 'hand' || (zone === 'command' && isCommander(state, obj))) {
    perms.push({ plain: true });
    for (const s of staticsFor(state, lib, seat, obj, d)) if (s.rule.payLife) perms.push({ payLife: true, via: s.src, ...(s.rule.oncePerTurn ? { once: true as const, key: s.key } : {}) });
  } else {
    // (Each speaks of its owner's graveyard: another player needs a leave that names the card, and has it for what that says.)
    if (zone === 'graveyard' && obj.owner === seat) {
      // Flashback, escape, mayhem, retrace: each is its own permission and its own cost.
      for (const a of [...abilities, ...grantedYardKeywords(state, lib, obj)]) {
        // CR 702.127a: a leave to cast it from there, for what it costs anyhow.
        if (a.kind === 'keyword' && a.kw === 'aftermath') { perms.push({ plain: true }); continue; }
        const cost = yardCost(state, obj, a, noManaCost ? null : manaCost);
        if (cost !== null && a.kind === 'keyword') out.push(pricedWay(state, lib, seat, a.kw, cost, {}));
      }
    }
    // CR 702.143a: a foretold card, for its foretell cost.
    if (obj.foretoldFor && foretoldBefore(state, obj, seat)) out.push(altWay('foretell', obj.foretoldFor, {}));
    else if (foretoldBefore(state, obj, seat)) for (const a of abilities) if (a.kind === 'keyword' && a.kw === 'foretell' && a.cost) out.push(altWay('foretell', a.cost, {}));
    for (const r of ownZoneRules(state, lib, seat, obj, abilities)) perms.push({ via: obj.id, ...(r.instead ? { instead: r.instead } : {}), ...(r.extra ? { extra: r.extra } : {}), ...(r.using ? { using: r.using } : {}), ...onward(r) });
    for (const s of staticsFor(state, lib, seat, obj, d)) perms.push(said(s));
    for (const e of grantsFor(state, lib, seat, obj, d)) {
      if (e.cast?.frontOnly && d.face === 'back') continue;   // CR 716.3d
      if (e.cast?.backOnly && d.face !== 'back') continue;   // CR 716.3a
      const p: Permission = e.cast?.uses === undefined ? {} : { once: true, key: usesOf(e.id) };
      if (e.cast?.source !== undefined) p.via = e.cast.source;
      if (e.cast?.payLife) p.payLife = true;
      if (e.cast?.free) p.free = true;
      if (e.cast?.less) p.less = e.cast.less;
      if (e.cast?.more) p.more = e.cast.more;
      if (e.cast?.cost) p.cost = e.cast.cost;
      if (e.cast?.anyMana) p.anyMana = true;
      if (e.cast?.anyColor) p.anyColor = true;
      if (e.cast?.after) p.after = e.cast.after;
      if (e.cast?.eachType) for (const type of typesLeft(e, d)) perms.push({ ...p, once: true, key: usesOf(e.id) + ':' + type, as: type });
      else perms.push(p);
    }
  }
  // (A leave that has a cost of its own, or none, allows no other alternative cost with it: CR 118.9a.)
  if (converted) return perms.filter((p) => !p.payLife && !p.instead && !p.cost && !p.free && !p.using).map((p) => altWay('castConverted', converted, p));
  for (const p of perms) {
    if (p.payLife) {
      out.push(altWay('life', { parts: [{ k: 'life', n: d.manaValue }] }, p));
      continue;
    }
    if (p.instead) {
      out.push(altWay('alternative', p.instead, p));   // CR 118.9a: no other alternative cost with it
      continue;
    }
    if (p.cost) {
      // Its only cost by this permission (CR 118.9a); also for a card with no mana cost.
      out.push(altWay('airbend', { mana: clone(p.cost), parts: [] }, p));
      continue;
    }
    if (p.free) {
      // CR 118.9: "without paying its mana cost" is an alternative cost, so no other may be chosen with it (CR 118.9a).
      const way: CastWay = { cost: 'free', label: 'without paying its mana cost' };
      if (p.via !== undefined) way.via = p.via;
      if (p.once) way.once = true;
      if (p.once && p.key !== undefined) way.perm = p.key;
      carry(way, p);
      out.push({ way, text: 'Cast it without paying its mana cost' });
      continue;
    }
    if (p.using && !(bestowing && p.using === 'bestow')) {
      // "You may cast ~ from your graveyard using its blitz ability": for that cost and no other (CR 118.9a).
      if (p.using !== 'bestow') for (const a of abilities) if (a.kind === 'keyword' && a.kw === p.using && a.cost && (a.kw !== 'mutate' || couldMutate(state, lib, seat, obj))) out.push(pricedWay(state, lib, seat, a.kw, a.cost, p));
      continue;
    }
    if (!noManaCost) {
      const text = 'Pay its mana cost ' + costText({ mana: [...manaCost], parts: [] });
      if (p.plain) out.push({ way: null, text });
      else {
        // Said on the spell even with nothing more to say: a card with flashback cast from the graveyard by another permission is not exiled (CR 702.34a).
        const way: CastWay = { cost: 'normal', label: p.more ? 'cast this way: ' + costText({ mana: p.more, parts: [] }) + ' more' : p.less ? 'cast this way: ' + costText({ mana: p.less, parts: [] }) + ' less' : p.anyMana ? 'mana of any type can be spent' : p.as !== undefined ? 'as the ' + p.as + ' spell of this turn' : '' };
        if (p.via !== undefined) way.via = p.via;
        if (p.less) way.less = clone(p.less);
        if (p.anyMana) way.anyMana = true;
        if (p.anyColor) way.anyColor = true;
        if (p.once) way.once = true;
        if (p.once && p.key !== undefined) way.perm = p.key;
        carry(way, p);
        out.push({ way, text: text + andPay(p) });
      }
    }
    if (nextSpellGets(state, seat, d, 'free')) out.push(altWay('alternative', { parts: [] }, { ...p, plain: undefined }));
    // Those that a permanent offers for spells of a kind, wherever they are cast from (CR 118.9).
    // "Until end of turn, you may cast spells from your hand without paying their mana costs": said by an effect that is over, for those players.
    if ((state.playerRules ?? []).some(({ rule, seats, source }) => rule.k === 'altCostOf' && seats.includes(seat) && rule.cost.parts.length === 0 && rule.cost.mana === undefined && (!rule.from || rule.from.includes(zone)) && fits(state, rule.spells, d, seat, source ?? '', lib)))
      out.push(altWay('alternative', { parts: [] }, { ...p, plain: undefined }));
    for (const m of ruleBoard(state, lib).mods) {
      const r = m.rule;
      if (r.k !== 'altCostOf' || !playerMatches(r.who, m.src.controller, seat) || !fits(state, r.spells, d, seat, m.src.id, lib)) continue;
      if ((r.from && !r.from.includes(zone)) || (r.ownTurn && state.turn.active !== seat) || (r.firstOfTurn && castThisTurn(state, seat, undefined) !== 0)) continue;
      const key = r.shared ? m.src.id + SHARED : m.src.id + '#' + JSON.stringify(r.spells);
      // (A leave good for one spell a turn that is itself used up by the cast is not joined with another such.)
      if (r.once && (p.once || (readTurnLog(state)?.castPermissionsUsed ?? []).includes(key))) continue;
      out.push(altWay('alternative', r.value ? { mana: [{ kind: 'generic', n: d.manaValue }], parts: [] } : r.cost, { ...p, plain: undefined, via: p.via ?? m.src.id, ...(r.once ? { once: true as const, key } : {}) }));
    }
    // The card's own alternative costs, with their conditions (CR 118.9, 702.137a), and evoke that a permanent gives to spells cast from hand.
    for (const a of [...abilities, ...(zone === 'hand' ? evokeGiven(state, lib, seat, d) : []), ...waysGiven(state, lib, seat, d)]) {
      if (a.kind === 'keyword' && a.kw === 'spectacle' && a.cost) {
        // CR 702.137a: only if an opponent lost life this turn.
        if (condition(state, lib, { c: 'happened', what: 'lifeLost', who: 'opponent' }, { controller: seat, source: obj.id }) === true) out.push(altWay('spectacle', a.cost, p));
      } else if (a.kind === 'keyword' && (a.kw === 'prowl' || a.kw === 'surge' || a.kw === 'freerunning') && a.cost) {
        if (earned(state, seat, a.kw, d)) out.push(altWay(a.kw, a.cost, p));
      } else if (a.kind === 'keyword' && a.kw === 'sneak' && a.cost) {
        // CR 702.190a: an unblocked creature goes back to hand with it. This cost says when it may be paid; the other ways keep their own timing (casting.ts waysOf).
        if (sneakTime(state, seat)) out.push(altWay(SNEAK_TAG, { ...a.cost, parts: [...a.cost.parts, UNBLOCKED_BACK] }, p));
      } else if (a.kind === 'keyword' && a.kw === 'emerge' && a.cost) {
        out.push(...emergeWays(state, lib, seat, a, obj.id, p));
      } else if (a.kind === 'keyword' && (a.kw === 'dash' || a.kw === 'blitz' || a.kw === 'evoke' || a.kw === 'impending') && a.cost) {
        // CR 702.109a, 702.152a, 702.74a, 702.176a: whenever the card could be cast, for that cost instead (dash.ts and keywordAbilities.ts have what follows).
        out.push(pricedWay(state, lib, seat, a.kw, a.cost, p));
      } else if (a.kind === 'keyword' && a.kw === 'mutate' && a.cost) {
        // CR 702.140a: only with a non-Human creature of its owner to target (mutate.ts).
        if (d.face !== 'back' && couldMutate(state, lib, seat, obj)) out.push(altWay('mutate', a.cost, p));
      } else if (a.kind === 'keyword' && a.kw === 'overload' && a.cost) {
        // CR 702.96a: what the spell then does is read beside its own text; a text that was not read that way offers nothing.
        if (abilities.some((x) => x.kind === 'spell' && x.overload)) out.push(altWay(OVERLOAD_TAG, a.cost, p));
      } else if (a.kind === 'keyword' && (a.kw === 'cleave' || a.kw === 'awaken') && a.cost) {
        // CR 702.148a, 702.113a: an alternative cost that changes what the spell does.
        out.push(pricedWay(state, lib, seat, a.kw, a.cost, p));
      } else if (a.kind === 'keyword' && a.kw === 'warp' && a.cost && zone === 'hand') {
        // CR 702.185a: from hand, for its warp cost instead.
        out.push(altWay('warp', a.cost, p));
      } else if (a.kind === 'static') {
        for (const m of a.mods) {
          if ('rule' in m && m.rule.k === 'offering' && !p.free && p.instead === undefined) out.push(...offeringWays(state, lib, seat, m.rule.what, obj.id, p));
          if (!('rule' in m) || m.rule.k !== 'altCost') continue;
          if (m.rule.from !== undefined && m.rule.from !== zone) continue;
          // A condition the engine cannot judge offers nothing: the players pay by hand (a fix).
          if (m.rule.cond && condition(state, lib, m.rule.cond, { controller: seat, source: obj.id }) !== true) continue;
          if (a.cond && condition(state, lib, a.cond, { controller: seat, source: obj.id }) !== true) continue;
          for (const c of forEachOpponent(state, seat, m.rule.cost)) {
            const w = altWay(OWN_COST, c, p);
            out.push(m.rule.quick && w.way ? { ...w, way: { ...w.way, quick: true } } : w);
          }
        }
      }
    }
  }
  // The same way by two permissions is one way; the ordinary one first.
  const seen = new Set<string>();
  const unique = out.filter((o) => { const k = JSON.stringify(o.way); if (seen.has(k)) return false; seen.add(k); return true; });
  // Two permissions that ask the same (once a turn each, say) are told apart by whose they are: each is used up by itself.
  const named = unique.map((o) => {
    const by = o.way?.via !== undefined && unique.some((x) => x !== o && x.text === o.text) ? findObject(state, o.way.via) : undefined;
    return by && !by.status.faceDown ? { ...o, text: o.text + ' (allowed by ' + chars(state, lib, by.id).name + ')' } : o;
  });
  // Of two permanents with one name it makes no difference whose permission is used: that is one way, and the other is left for later.
  const told = new Set<string>();
  const apart = named.filter((o) => {
    if (o.way?.via === undefined) return true;
    const k = JSON.stringify([o.text, { ...o.way, via: null, perm: null }]);
    if (told.has(k)) return false;
    told.add(k);
    return true;
  });
  return [...apart.filter((o) => o.way === null), ...apart.filter((o) => o.way !== null)];
}

/** Whether anything at all could let seat cast or play this card from where it is: the quick question before the exact one. */
export function zonePermits(state: GameState, lib: CardLibrary, seat: Seat, obj: GameObject): boolean {
  if (obj.kind !== 'card' || !mayBeCastBy(state, seat, obj, lib)) return false;
  if (obj.zone === 'hand') return true;
  if (obj.zone === 'command') return isCommander(state, obj);
  if (obj.zone === 'stack' || obj.zone === 'battlefield') return false;
  // CR 401.2, 401.5: of a library only the top card, and only for a player who may see it: a card
  // this player may not see is refused the same way whatever it is, so the refusal says nothing of it.
  if (obj.zone === 'library' && (topCard(state, seat) !== obj.id || !seesHidden(state, lib, seat, obj))) return false;
  if (grants(state, lib, seat, obj.id).length > 0) return true;
  const d = chars(state, lib, obj.id);
  const abilities = d.abilities.map((a) => a.ir);
  if (obj.zone === 'graveyard' && obj.owner === seat && yardKeyword(state, obj, [...abilities, ...grantedYardKeywords(state, lib, obj)])) return true;
  if (ownZoneRule(state, lib, seat, obj, abilities) || foretoldBefore(state, obj, seat)) return true;
  if (leaves(state, seat).some((e) => e.rule.zone === obj.zone && poolFits(state, e.rule, e.source ?? obj.id, seat, obj))) return true;
  return ruleBoard(state, lib).mods.some((m) => m.rule.k === 'castFrom' && m.rule.zone === obj.zone && playerMatches(m.rule.who, m.src.controller, seat) && poolFits(state, m.rule, m.src.id, seat, obj) && inForceNow(state, m.rule, m.src.controller, permissionKey(m.src, m.rule)));
}

/**
 * Whether seat may play this land card from where it is (CR 305.1, 116.2a): from the hand, by an
 * effect that says "play" of this very card, or by a static ability that lets lands be played
 * from that zone ("you may play lands from your graveyard", "play cards from the top of your library").
 */
export function mayPlayLandFrom(state: GameState, lib: CardLibrary, seat: Seat, obj: GameObject, d: Derived): boolean {
  if (obj.kind !== 'card' || !mayBeCastBy(state, seat, obj, lib)) return false;
  // "You may play that card": an opponent's land exiled under it too (CR 305.1).
  if (obj.zone === 'hand') return true;
  const given = grantsFor(state, lib, seat, obj, d);
  if (given.some((e) => !e.cast?.spellsOnly)) return true;
  // CR 702.187c: a land with mayhem, on the turn it was discarded.
  if (obj.zone === 'graveyard' && obj.owner === seat && d.abilities.some(({ ir }) => ir.kind === 'keyword' && ir.kw === 'mayhem' && yardCost(state, obj, ir, []) !== null)) return true;
  // "You may cast that card" is no leave to play a land, whoever owns it: only a static ability can still allow it.
  return staticsFor(state, lib, seat, obj, d).some((s) => s.rule.play === true || (s.rule.cards.types ?? []).includes('land'));
}

/**
 * What playing this land from where it is uses up, and gives it: the permission of a static ability good
 * for one a turn, when nothing else allows it; null when something does. One that asks and gives nothing comes first.
 */
export function landPermission(state: GameState, lib: CardLibrary, seat: Seat, obj: GameObject, d: Derived): CastWay | null {
  const given = obj.zone === 'hand' ? [] : grantsFor(state, lib, seat, obj, d).filter((e) => !e.cast?.spellsOnly);
  if (obj.zone === 'hand' || given.some((e) => e.cast?.uses === undefined)) return null;
  const all = staticsFor(state, lib, seat, obj, d).filter((s) => s.rule.play === true || (s.rule.cards.types ?? []).includes('land'));
  if (all.some((s) => !s.rule.oncePerTurn && !s.rule.eachType)) return null;
  // "You may play one of those cards": the land is that one.
  if (given[0]) return { cost: 'normal', label: '', once: true, perm: usesOf(given[0].id) };
  if (all.length === 0) return null;
  const s = all.find((x) => x.rule.eachType) ?? all[0] as Allowed;
  const way: CastWay = { cost: 'normal', label: '', via: s.src, once: true, perm: s.key };
  if (s.rule.gains) way.gains = clone(s.rule.gains);
  return way;
}

/** CR 601.3b: a static ability lets seat cast this spell as though it had flash. */
export function flashPermitted(state: GameState, lib: CardLibrary, seat: Seat, d: Derived): boolean {
  // Its own "you may cast this spell as though it had flash if ...".
  if (d.abilities.some((a) => a.ir.kind === 'static' && a.ir.mods.some((m) => 'rule' in m && m.rule.k === 'flashIf' && (m.rule.cond === undefined || condition(state, lib, m.rule.cond, { controller: seat, source: d.id }) === true)))) return true;
  // Or a resolved effect does, for the time it said, whatever is left on the battlefield.
  if ((state.playerRules ?? []).some((e) => e.rule.k === 'flashFor' && e.seats.includes(seat) && fits(state, e.rule.spells, d, seat, e.source ?? d.id))) return true;
  if (nextSpellGets(state, seat, d, 'flash')) return true;
  if (nowhere(state)) return false;
  // ("You" in it is the one who controls what says it, whoever casts: "creature cards you own ... have flash".)
  return ruleBoard(state, lib).mods.some((m) => m.rule.k === 'flashFor' && (m.rule.from === undefined || (state.objects[d.id]?.stack?.castFrom ?? state.objects[d.id]?.zone) === m.rule.from) && (m.rule.nth === undefined || castThisTurn(state, seat, m.rule.spells) === m.rule.nth - 1) && playerMatches(m.rule.who, m.src.controller, seat) && fits(state, m.rule.spells, d, m.src.controller, m.src.id));
}

/**
 * Whether seat may cast this spell now without the leave its own text gives for more mana or a certain target
 * ("as though it had flash if ...", CR 601.3c-d): the moment suits it, it has flash or another effect
 * says so, or it is cast while something resolves, when timing does not matter (CR 608.2g).
 */
export const timelyAnyway = (state: GameState, lib: CardLibrary, seat: Seat, d: Derived): boolean =>
  sorceryNow(state, seat, d.id) || d.types.includes('instant') || d.keywords.includes('flash') || (state.casting?.obj === d.id && state.casting.nested === true) || flashPermitted(state, lib, seat, d);

/** The cards outside the hand and the command zone that seat might cast or play now (casting.playableActions asks each exactly). */
export function castableElsewhere(state: GameState, lib: CardLibrary, seat: Seat): GameObject[] {
  const out: GameObject[] = [];
  const mods = nowhere(state) ? [] : ruleBoard(state, lib).mods.filter((m): m is typeof m & { rule: CastFrom } => m.rule.k === 'castFrom' && playerMatches(m.rule.who, m.src.controller, seat) && inForceNow(state, m.rule, m.src.controller, permissionKey(m.src, m.rule)));
  const yard = mods.some((m) => m.rule.zone === 'graveyard') || leaves(state, seat).some((e) => e.rule.zone === 'graveyard');
  for (const o of objectsIn(state, 'graveyard', seat)) {
    if (yard || grants(state, lib, seat, o.id).length > 0 || grantedYardKeywords(state, lib, o).length > 0) { out.push(o); continue; }
    const abilities = chars(state, lib, o.id).abilities.map((a) => a.ir);
    if (yardKeyword(state, o, abilities) || ownZoneRule(state, lib, seat, o, abilities)) out.push(o);
  }
  const anyone = anyYards(state, lib, seat);
  // Another player's card in a graveyard, when an effect lets seat cast that very card (CR 601.2a).
  for (const other of livingSeats(state)) if (other !== seat) for (const o of objectsIn(state, 'graveyard', other)) if (grants(state, lib, seat, o.id).length > 0 || anyone) out.push(o);
  const exiled = mods.some((m) => m.rule.zone === 'exile');
  for (const o of objectsIn(state, 'exile')) if ((o.owner === seat && (exiled || ownZoneRule(state, lib, seat, o, chars(state, lib, o.id).abilities.map((a) => a.ir)))) || foretoldBefore(state, o, seat) || grants(state, lib, seat, o.id).length > 0 || counterRules(state, lib, seat, o).length > 0) out.push(o);
  const top = topCard(state, seat);
  const topObj = top === null ? undefined : findObject(state, top);
  // CR 401.2: never a card of the library that seat may not see, not even as an offer.
  if (topObj && (mods.some((m) => m.rule.zone === 'library') || grants(state, lib, seat, topObj.id).length > 0) && seesHidden(state, lib, seat, topObj)) out.push(topObj);
  return out;
}

/** What a way has its caster pay before additional costs, tax and cost changes: mana and other parts (CR 118.9, 601.2f). */
export function wayCost(way: CastWay | null | undefined, manaCost: readonly CostSymbol[]): CostIR {
  if (way?.more) {
    const { more, ...rest } = way;
    const base = wayCost(rest, manaCost);
    return { ...base, mana: [...(base.mana ?? []), ...clone(more)] };
  }
  if (way?.extra) {
    const { extra, ...rest } = way;
    const base = wayCost(rest, manaCost);
    return { ...base, parts: [...base.parts, ...clone(extra)] };
  }
  if (way && way.cost === 'alt' && way.alt) return clone(way.alt);
  // CR 118.9: nothing is paid in place of the mana cost; that is a cost of no mana, not an unpayable one.
  if (way && way.cost === 'free') return { mana: [], parts: [] };
  return { mana: clone([...manaCost]), parts: [] };
}

// ---------------------------------------------------------------------------------------------
// The question which way (CR 601.2b)
// ---------------------------------------------------------------------------------------------

/** The task that asks which way the spell is cast: only with two or more ways. options are kept in the task (the card has left its zone by then). */
export function wayTask(spell: ObjId, options: readonly WayOption[], best = 0, always = false): Task | null {
  if (options.length < 2 && !always) return null;
  return { k: 'custom', module: 'casting', name: 'way', stage: 0, memo: { obj: spell, options: clone(options) as unknown as import('./state.js').Json, best, ...(always ? { always } : {}) } };
}

/** The 'way' task: one choice among the ways, the first that can be paid (the ordinary way when it can) as the default. */
export function runWay(state: GameState, _lib: CardLibrary, t: Task): void {
  const id = typeof t.memo.obj === 'string' ? t.memo.obj : '';
  const obj = findObject(state, id);
  const st = obj?.stack;
  if (!obj || !st || state.casting?.obj !== id) {
    if (state.pending !== null && t.stage > 0) state.pending = null;
    return;
  }
  const options = (Array.isArray(t.memo.options) ? t.memo.options : []) as unknown as WayOption[];
  if (t.stage >= 1) {
    const answer = takeAnswers(state).answers[0];
    const picked = answer?.k === 'modes' ? options[answer.modes[0] ?? 0] : undefined;
    const way = (picked ?? options[0])?.way ?? null;
    if (way) st.way = clone(way); else delete st.way;
    // It went onto the stack face down while this was open; cast another way it is face up from here on (faceDown.ts).
    if (obj.status.faceDown && way?.tag !== 'faceDown') obj.status.faceDown = false;
    return;
  }
  if (options.length < 2 && t.memo.always !== true) return;
  const prompt = makePrompt(state, {
    seat: obj.controller, for: obj.id, title: 'choosing how to cast a spell',
    body: { k: 'modes', min: 1, max: 1, texts: options.map((o) => o.text) },
    default: { k: 'modes', modes: [typeof t.memo.best === 'number' ? t.memo.best : 0] },
  });
  ask(state, prompt, { ...t, stage: 1 });
}

// ---------------------------------------------------------------------------------------------
// Optional additional costs (CR 118.8, 601.2b): "As an additional cost to cast this spell, you may ..."
// ---------------------------------------------------------------------------------------------

/** The optional additional costs of a spell, in the order its abilities list them. */
export function optionalCosts(state: GameState, lib: CardLibrary, id: ObjId): CostIR[] {
  const out: CostIR[] = [];
  for (const a of chars(state, lib, id).abilities) {
    if (a.ir.kind !== 'static') continue;
    for (const m of a.ir.mods) if ('rule' in m && m.rule.k === 'additionalCost' && m.rule.optional) out.push(m.rule.cost);
  }
  return out;
}

/**
 * What is asked instead of "do you pay it?" when no card of the caster's hand fits an additional cost, which only they know
 * (costs.secretlyShort): to the others the same question; null when it is not so.
 */
export function cannotPayPrompt(state: GameState, lib: CardLibrary, obj: GameObject, cost: CostIR, title: string): Prompt | null {
  if (!secretlyShort(state, lib, obj.controller, cost, obj.id)) return null;
  return makePrompt(state, {
    seat: obj.controller, for: obj.id, title, private: true,
    body: { k: 'chooseObjects', from: [], min: 0, max: 0, text: 'You cannot pay the additional cost (' + costText(cost) + '): no card in your hand fits.' },
    default: { k: 'chooseObjects', objs: [] },
  });
}

/** "You may cast this spell as though it had flash if it's cast using teamwork" (CR 601.3c, 702.194b): cast at another time, the one additional cost it has is no longer up to its caster. */
export const extraForFlash = (abilities: readonly AbilityIR[]): boolean => {
  const rules = abilities.flatMap((a) => (a.kind === 'static' ? a.mods.flatMap((m) => ('rule' in m ? [m.rule] : [])) : []));
  return rules.some((r) => r.k === 'flashIf' && r.cond?.c === 'extraPaid') && rules.filter((r) => r.k === 'additionalCost' && r.optional).length === 1;
};
const owesExtra = (state: GameState, lib: CardLibrary, obj: GameObject): boolean => {
  const d = chars(state, lib, obj.id);
  return extraForFlash(d.abilities.map((a) => a.ir)) && !timelyAnyway(state, lib, obj.controller, d);
};

/** The task that asks whether the optional additional costs are paid, or null for a spell with none the engine can pay. */
export function extraTask(state: GameState, lib: CardLibrary, spell: ObjId): Task | null {
  const all = optionalCosts(state, lib, spell);
  if (all.length === 0 || !all.every((c) => c.parts.every((p) => p.k !== 'unread'))) return null;
  // Asked only when one of them could be paid at all: a cost that cannot be paid cannot be chosen (CR 601.2b, 118.3).
  const obj = findObject(state, spell);
  const caster = obj?.controller;
  if (obj && owesExtra(state, lib, obj)) return { k: 'custom', module: 'casting', name: 'extra', stage: 0, memo: { obj: spell } };
  if (caster === undefined || !all.some((c) => canPay(state, lib, caster, c, spell) || secretlyShort(state, lib, caster, c, spell))) return null;
  return { k: 'custom', module: 'casting', name: 'extra', stage: 0, memo: { obj: spell } };
}

/** The 'extra' task: yes or no for one optional additional cost, a choice among several. No is always possible, and is the default. */
export function runExtra(state: GameState, lib: CardLibrary, t: Task): void {
  const id = typeof t.memo.obj === 'string' ? t.memo.obj : '';
  const obj = findObject(state, id);
  const st = obj?.stack;
  if (!obj || !st || state.casting?.obj !== id) {
    if (state.pending !== null && t.stage > 0) state.pending = null;
    return;
  }
  const all = optionalCosts(state, lib, id);
  if (t.stage >= 1) {
    const answer = takeAnswers(state).answers[0];
    if (answer?.k === 'yesNo') st.extras = answer.yes ? [0] : [];
    else if (answer?.k === 'modes') st.extras = [...new Set(answer.modes)].filter((i) => i >= 0 && i < all.length).sort((a, b) => a - b);
    else st.extras = [];
    return;
  }
  if (all.length === 0) return;
  if (owesExtra(state, lib, obj)) { st.extras = [0]; return; }
  const name = chars(state, lib, id).name;
  const first = all[0] as CostIR;
  const prompt = all.length === 1
    ? cannotPayPrompt(state, lib, obj, first, 'deciding whether to pay an additional cost') ?? makePrompt(state, {
      seat: obj.controller, for: obj.id, title: 'deciding whether to pay an additional cost',
      body: { k: 'yesNo', text: 'Additional cost: ' + costText(first) + ' as you cast ' + name + '? It is added to what the spell costs.' },
      default: { k: 'yesNo', yes: false },
    })
    : makePrompt(state, {
      seat: obj.controller, for: obj.id, title: 'choosing which additional costs to pay',
      body: { k: 'modes', min: 0, max: all.length, texts: all.map((c) => 'Additional cost: ' + costText(c)) },
      default: { k: 'modes', modes: [] },
    });
  ask(state, prompt, { ...t, stage: 1 });
}

/** What the pay prompt says of how the spell is cast (PromptBody pay.changes), or nothing. */
export function wayNotes(state: GameState, lib: CardLibrary, obj: GameObject | undefined): string[] {
  const st = obj?.stack;
  if (!obj || !st || st.kind !== 'spell') return [];
  const out: string[] = [];
  if (st.way && st.way.label !== '') out.push(st.way.label);
  // CR 702.180a: what the creature tapped for the harmonize cost took off the total.
  if (st.harmonized) out.push('{' + st.harmonized.n + '} less (' + (findObject(state, st.harmonized.obj) ? chars(state, lib, st.harmonized.obj).name || 'a face-down creature' : 'a creature') + ' tapped)');
  const chosen = st.extras ?? [];
  if (chosen.length > 0) {
    const all = optionalCosts(state, lib, obj.id);
    for (const i of chosen) if (all[i]) out.push('additional cost: ' + costText(all[i] as CostIR));
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Permissions made by resolved effects
// ---------------------------------------------------------------------------------------------

/**
 * Lets seat play (cast, and unless spellsOnly play as lands) these very objects for a while: "you
 * may play them this turn", "you may cast that card this turn" (CR 611.2). The permission is the
 * objects': a card that changes zones is a new object without it (CR 400.7). tied: "for as long as you
 * control ~", with duration 'whileSource' (CR 611.2b; control.ts ends it).
 */
export function grantCast(state: GameState, objs: readonly ObjId[], seat: Seat, duration: RuleEffect['duration'], cast: NonNullable<RuleEffect['cast']> = {}, tied?: Pick<RuleEffect, 'youControl' | 'sourceTapped'> & { source: ObjId }): void {
  if (objs.length === 0 && !cast.linked) return;
  const e: RuleEffect = { id: newId(state, 'r', (id) => state.ruleEffects.some((x) => x.id === id)), rule: 'mayPlay', objs: [...objs], controller: seat, duration, createdTurn: state.turn.number, ...(tied ?? {}) };
  if (Object.keys(cast).length > 0) e.cast = clone(cast);
  state.ruleEffects.push(e);
}

/** Whether zone is one whose cards only some players may see (CR 400.2). */
export const hiddenZone = (zone: ZoneName): boolean => zone === 'hand' || zone === 'library';

/** CR 702.127a: the half of a split card that can't be cast from anywhere but a graveyard. */
export const yardOnly = (abilities: readonly AbilityIR[]): boolean => abilities.some((a) => a.kind === 'keyword' && a.kw === 'aftermath');

/** CR 702.34a, 702.133a: the spell was cast from a graveyard by its flashback ability, or by harmonize, jump-start or beam me up (CR 702.196a), which exile it too. */
export function flashedBack(state: GameState, lib: CardLibrary, obj: GameObject): boolean {
  if (obj.kind !== 'card' || obj.stack?.kind !== 'spell') return false;
  // The way it was cast says (castWays.ts): a card with flashback cast from a graveyard some other way is not exiled.
  // CR 702.127a: a half with aftermath is exiled however it came to be cast from there.
  if (obj.stack.castFrom === 'graveyard' && yardOnly(chars(state, lib, obj.id).abilities.map((a) => a.ir))) return true;
  if (obj.stack.way !== undefined) return obj.stack.way.tag === 'flashback' || obj.stack.way.tag === 'harmonize' || obj.stack.way.tag === 'jumpStart' || obj.stack.way.tag === 'beamMeUp';
  return obj.stack.castFrom === 'graveyard' && chars(state, lib, obj.id).keywords.includes('flashback');
}

/** Where an effect puts this object that says to: a spell cast with flashback is exiled instead of being put anywhere else as it leaves the stack (CR 702.34a). */
export function goesTo(state: GameState, lib: CardLibrary, id: ObjId, to: ZoneName): ZoneName {
  const obj = to === 'exile' ? undefined : findObject(state, id);
  return obj?.zone === 'stack' && flashedBack(state, lib, obj) ? 'exile' : to;
}
