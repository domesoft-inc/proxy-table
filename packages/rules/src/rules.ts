// Rule-changing effects and keyword rules that are questions about the board (CR 613.11, 702):
// "can't block", "can't be blocked", "attacks each combat if able", "doesn't untap", extra land
// drops, hand size, protection, hexproof and shroud, and the evasion keywords beyond flying.
//
// Static rule changes are read from the permanents on the battlefield each time (CR 604), with
// their computed abilities, so one that an Aura or an Equipment grants counts; rule changes made
// by resolved effects are in GameState.ruleEffects.
import { readingGifts } from './spellKeywords.js';
import { allChars, chars } from './characteristics.js';
import { clone } from './clone.js';
import type { Comparison, ConditionIR, CostIR, KeywordId, ObjectFilter, Quantity, RuleModIR } from './ir.js';
import { worksIn } from './ir.js';
import { evasionAllows, minBlockers } from './keywords.js';
import { matchBody, matchesObjectFilter } from './layers.js';
import type { CardLibrary } from './library.js';
import type { CombatRuleEffect, Derived, GameState, ObjId, RuleEffect, Seat, Target, ZoneName } from './state.js';
import { findObject, hasType, objectsIn, opponentsOf, readTurnLog } from './state.js';
import { condition, quantity } from './triggers.js';
import { chosenFor } from './chosen.js';
import { blockersAllowed } from './playerRules.js';
import { emblemChars } from './emblems.js';

type ObjectRule = RuleEffect['rule'];

type AffectingRule = Extract<RuleModIR, { affected: unknown }>;

/** How much more than its power an object counts for when it crews (CR 702.122a), or when it saddles (CR 702.171a), which only some of these rules speak of. */
export function crewBonus(state: GameState, rb: RuleBoard, d: Derived, saddling = false): number {
  const rules = rb.mods.flatMap((m) => (m.rule.k === 'crewBonus' && (!saddling || m.rule.saddles) && affects(state, m.rule as AffectingRule, m.src, d, rb.all) ? [m.rule] : []));
  // Its toughness stands for its power however many say so; what is added to it is added each time.
  return (rules.some((r) => r.toughness) ? (d.toughness ?? 0) - (d.power ?? 0) : 0) + rules.reduce((n, r) => n + (r.toughness ? 0 : r.n), 0);
}

/** The rule changes in force, gathered once for a decision. */
export interface RuleBoard {
  all: Derived[];
  byId: Map<ObjId, Derived>;
  /** Static rule changes whose condition holds, with the permanent they come from. */
  mods: { rule: RuleModIR; src: Derived }[];
  lib?: CardLibrary;
  /** "~ can't attack unless defending player controls an Island": asked of each player it could attack, for before it attacks nobody is that player (CR 508.1c, 508.5). */
  byDefender: { rule: AffectingRule; src: Derived; cond: ConditionIR; /** Of a rule about others that attack: those of whose defending player it holds now. */ shielded?: ObjId[] }[];
}

/** A question being answered that asks for the board again and again while nothing changes, and the board once it was read. */
let asking: { state: GameState; lib: CardLibrary; board: RuleBoard | null; zones: Map<ZoneName, Map<ObjId, Derived>> } | null = null;

/**
 * Answers a question that only looks at the state (which actions to offer) with the board read
 * once: ruleBoard gives the same one until answer returns. answer must not change the state.
 */
export function withOneBoard<T>(state: GameState, lib: CardLibrary, answer: () => T): T {
  const before = asking;
  if (before?.state !== state || before.lib !== lib) asking = { state, lib, board: null, zones: new Map() };
  try {
    return answer();
  } finally {
    asking = before;
  }
}

const SHARED: readonly ZoneName[] = ['battlefield', 'graveyard', 'exile', 'command', 'hand'];

/**
 * The characteristics of an object, for a question asked of many objects of one unchanging state
 * (withOneBoard): each zone is worked out once, however many of its objects, and players, ask. The
 * result is shared, so it must not be changed. Outside withOneBoard it is chars().
 */
export function charsOnBoard(state: GameState, lib: CardLibrary, id: ObjId): Derived {
  const zone = findObject(state, id)?.zone;
  // Of a library at most the top card is ever asked for, and of the stack each object once: nothing to share.
  if (zone === undefined || !SHARED.includes(zone) || asking?.state !== state || asking.lib !== lib || readingGifts()) return chars(state, lib, id);
  if (zone === 'battlefield') return ruleBoard(state, lib).byId.get(id) ?? chars(state, lib, id);
  let known = asking.zones.get(zone);
  if (!known) asking.zones.set(zone, known = new Map(allChars(state, lib, zone).map((d) => [d.id, d])));
  return known.get(id) ?? chars(state, lib, id);
}

export function ruleBoard(state: GameState, lib: CardLibrary, given?: Derived[]): RuleBoard {
  if (given === undefined && asking?.state === state && asking.lib === lib) return (asking.board ??= readBoard(state, lib, allChars(state, lib, 'battlefield')));
  return readBoard(state, lib, given ?? allChars(state, lib, 'battlefield'));
}

/** "Creatures you control can't be blocked as long as defending player controls ...": of each attacking creature, by whom that one attacks (CR 508.5a). */
const ofEach = (r: AffectingRule): boolean => r.k === 'cantBeBlocked' && !('t' in r.affected && r.affected.t === 'self');

/** The attacking creatures whose own defending player the condition holds of. */
function shieldedAgainst(state: GameState, lib: CardLibrary, m: RuleBoard['byDefender'][number]): ObjId[] {
  return (state.turn.combat?.attackers ?? []).filter((a) => condition(state, lib, m.cond, { controller: m.src.controller, source: m.src.id, defender: a.defender }) === true).map((a) => a.id);
}

/** "Pays {X} for each of those creatures, where X is the number of enchantments you control": {X} as it is now (CR 107.3, 508.1g); a number nobody can tell leaves the rule out. */
function pricedNow(state: GameState, lib: CardLibrary, rule: RuleModIR, src: Derived): RuleModIR {
  if ((rule.k !== 'attackCost' && rule.k !== 'blockCost') || rule.x === undefined) return rule;
  const n = quantity(state, lib, rule.x, { controller: src.controller, source: src.id });
  return n === null ? rule : { ...rule, cost: { ...rule.cost, mana: (rule.cost.mana ?? []).map((s) => (s.kind === 'x' ? { kind: 'generic' as const, n: Math.max(0, n) } : s)) } };
}

/** The board read from a list of permanents, for a rule that asks who is goaded, which other rules say (CR 701.15b). */
const boards = new WeakMap<Derived[], RuleBoard>();

function readBoard(state: GameState, lib: CardLibrary, all: Derived[]): RuleBoard {
  const mods: RuleBoard['mods'] = [];
  const byDefender: RuleBoard['byDefender'] = [];
  // (Emblems too: their abilities work from the command zone, CR 114.4.)
  const there: [Derived, 'battlefield' | 'command'][] = [...all, ...emblemChars(state, lib)].map((d) => [d, 'battlefield']);
  // CR 113.6, 903: a card in the command zone, for its abilities that say they work from there.
  const commanders: [Derived, 'battlefield' | 'command'][] = state.zones.command.length === 0 ? [] : objectsIn(state, 'command').filter((o) => o.kind === 'card').map((o) => [chars(state, lib, o.id), 'command']);
  for (const [src, where] of [...there, ...commanders]) {
    for (const entry of src.abilities) {
      const ir = entry.ir;
      if (ir.kind !== 'static' || !worksIn(ir, where)) continue;
      if (!ir.mods.some((m) => 'rule' in m)) continue;
      // CR 611.3a: a condition the engine cannot tell is left to the players, not guessed.
      if (ir.cond && condition(state, lib, ir.cond, { controller: src.controller, source: src.id }) !== true) {
        if (JSON.stringify(ir.cond).includes('"defendingPlayer"')) for (const m of ir.mods) if ('rule' in m && 'affected' in m.rule && (ofEach(m.rule) || (m.rule.k === 'cantAttack' && !m.rule.defender))) byDefender.push({ rule: m.rule, src, cond: ir.cond });
        continue;
      }
      for (const m of ir.mods) if ('rule' in m) {
        if (ir.cond && 'affected' in m.rule && ofEach(m.rule) && JSON.stringify(ir.cond).includes('"defendingPlayer"')) byDefender.push({ rule: m.rule, src, cond: ir.cond });
        else mods.push({ rule: pricedNow(state, lib, m.rule, src), src });
      }
    }
  }
  // What is said of other attacking creatures is asked of the player each of them attacks (CR 508.5a).
  for (const m of byDefender) if (m.rule.k === 'cantBeBlocked') m.shielded = shieldedAgainst(state, lib, m);
  const board = { all, byId: new Map(all.map((d) => [d.id, d])), mods, byDefender, lib };
  boards.set(all, board);
  return board;
}

/** The amounts a rule may compare with that need nothing but the board and the hands: "power greater than the number of cards in your hand" (settleMore.ts lets no other through). */
const onBoard = (state: GameState, all: Derived[], you: Seat, source: ObjId) => (q: Quantity): number | null => {
  if (typeof q === 'number') return q;
  if ('cards' in q) return q.of === 'you' ? state.zones[q.cards][you]?.length ?? 0 : null;
  return 'count' in q && !q.distinct && !q.sameName && (q.count.zone ?? 'battlefield') === 'battlefield' ? all.filter((d) => matchesObjectFilter(state, q.count, d, you, source, { all })).length : null;
};

export function affects(state: GameState, rule: AffectingRule, src: Derived, d: Derived, all: Derived[]): boolean {
  const a = rule.affected;
  // (all: the battlefield, so that "enchanted by an Aura you control" can be judged.)
  if ('filter' in a) return matchesObjectFilter(state, a.filter, d, src.controller, src.id, { all, amount: onBoard(state, all, src.controller, src.id), ...(a.filter.goaded ? { goaded: (x: Derived) => { const rb = boards.get(all); return rb !== undefined && goadedBy(state, rb, x).size > 0; } } : {}) });
  if (a.t === 'self') return d.id === src.id;
  if (a.t === 'enchanted' || a.t === 'equipped') return src.attachedTo !== null && 'obj' in src.attachedTo && src.attachedTo.obj === d.id;
  return false;
}

/** Whether a rule about objects applies to d right now: from a static ability or from a resolved effect. */
export function hasRule(state: GameState, rb: RuleBoard, k: Exclude<ObjectRule, 'mayPlay'>, d: Derived): boolean {
  return state.ruleEffects.some(effectSays(state, rb, k, d)) || rb.mods.some(staticSays(state, rb, k, d))
    || rb.byDefender.some((m) => m.rule.k === k && m.shielded?.includes(d.id) === true && affects(state, m.rule, m.src, d, rb.all));
}

/** The players whose effects say that it attacks a player other than them if able (CR 508.1d), goaded or not. */
export const sentElsewhere = (state: GameState, rb: RuleBoard, d: Derived): Seat[] =>
  state.ruleEffects.filter((e) => e.elsewhere && effectSays(state, rb, 'mustAttack', d)(e)).map((e) => e.controller);

/** How many effects say so: each is a requirement of its own (CR 508.1d). */
export const timesRuled = (state: GameState, rb: RuleBoard, k: Exclude<ObjectRule, 'mayPlay'>, d: Derived): number =>
  state.ruleEffects.filter(effectSays(state, rb, k, d)).length + rb.mods.filter(staticSays(state, rb, k, d)).length;

const effectSays = (state: GameState, rb: RuleBoard, k: ObjectRule, d: Derived) => (e: RuleEffect): boolean => ( e.rule === k && (e.untapOf === undefined || e.untapOf === state.turn.active) && (e.inTurnOf === undefined || (e.inTurnOf === state.turn.active && state.turn.number > e.createdTurn)) && (e.objs.includes(d.id)
    || (e.match !== undefined && (e.matchSeat === undefined || e.matchSeat === d.controller) && matchesObjectFilter(state, e.match, d, e.controller, null, { all: rb.all }))));
const staticSays = (state: GameState, rb: RuleBoard, k: ObjectRule, d: Derived) => (m: RuleBoard['mods'][number]): boolean => ( m.rule.k === k && !('defender' in m.rule && m.rule.defender) && !('unlessMonarch' in m.rule && m.rule.unlessMonarch && state.monarch === d.controller) && 'affected' in m.rule && affects(state, m.rule as AffectingRule, m.src, d, rb.all));

/** Whether a static ability under the same control as d says this of it ("... you control"). */
export function hasRuleOfOwn(state: GameState, rb: RuleBoard, k: 'blocksTapped' | 'untapsWithOthers' | 'activatesHasty' | 'noLegendRule' | 'noLoyaltyRule' | 'lethalByPower' | 'cantBlockAlone' | 'asUnblocked', d: Derived): boolean {
  return rb.mods.some((m) => m.rule.k === k && affects(state, m.rule as AffectingRule, m.src, d, rb.all));
}

/** What damage is measured against to be lethal to a creature (CR 120.6): its toughness, or its power when a rule says so, and then any damage at all is enough where that is 0 or less. */
export const lethalSize = (state: GameState, rb: RuleBoard, d: Derived): number =>
  (hasRuleOfOwn(state, rb, 'lethalByPower', d) ? Math.max(1, d.power ?? 0) : d.toughness ?? 0);

/** The players d may not attack, and those whose planeswalkers it may not attack either (CR 508.1c). */
export function protectedDefenders(state: GameState, rb: RuleBoard, d: Derived): { players: Set<Seat>; planeswalkers: Set<Seat>; objs: Set<ObjId> } {
  const out = { players: new Set<Seat>(), planeswalkers: new Set<Seat>(), objs: new Set<ObjId>() };
  for (const m of rb.mods) {
    const r = m.rule;
    if (r.k === 'cantAttack' && r.defender === 'attackedThisTurn' && affects(state, r, m.src, d, rb.all)) for (const seat of readTurnLog(state)?.attackedWhom?.[d.id] ?? []) out.players.add(seat);
    if (r.k !== 'cantAttack' || (r.defender !== 'you' && r.defender !== 'owner') || !affects(state, r, m.src, d, rb.all)) continue;
    const spared = r.defender === 'owner' ? d.owner : m.src.controller;
    out.players.add(spared);
    if (r.planeswalkers) out.planeswalkers.add(spared);
  }
  // The same from resolved effects, for the player who made them ("... can't attack you this turn").
  for (const e of combatRulesFor(state, rb, 'cantAttackYou', d)) {
    const { only } = e.rule;
    if (only) { for (const p of rb.all) if (p.controller === e.controller && matchBody(state, only, p, e.controller, null)) out.objs.add(p.id); continue; }
    out.players.add(e.controller);
    if (e.rule.walkers) out.planeswalkers.add(e.controller);
  }
  return out;
}

/** "No more than N creatures can attack (block) each combat": the lowest such number there is (CR 508.1c, 509.1b). */
/** How many more creatures a player may block with this combat (CR 509.1b): of all players together, and of this one. */
export function blockRoom(state: GameState, lib: CardLibrary, rb: RuleBoard, seat: Seat, now = 0): number {
  return Math.min(combatLimit(rb, 'block') - (state.turn.combat?.blockers.length ?? 0), blockersAllowed(state, lib, seat)) - now;
}
export const combatLimit = (rb: RuleBoard, of: 'attack' | 'block'): number => Math.min(Infinity, ...rb.mods.flatMap((m) => (m.rule.k === 'combatLimit' && m.rule.of === of ? [m.rule.n] : [])));

/** The players who have goaded d, by a resolved effect or by a static ability (CR 701.15a-b). */
export function goadedBy(state: GameState, rb: RuleBoard, d: Derived): Set<Seat> {
  const out = new Set<Seat>(state.ruleEffects.filter((e) => e.goad && e.objs.includes(d.id)).map((e) => e.controller));
  for (const m of rb.mods) {
    if (m.rule.k === 'mustAttack' && m.rule.goad && affects(state, m.rule, m.src, d, rb.all)) out.add(m.src.controller);
  }
  return out;
}

/** Extra lands a seat may play each turn (CR 305.2) from static abilities. */
export function extraLandDrops(state: GameState, lib: CardLibrary, seat: Seat): number {
  let n = 0;
  for (const m of ruleBoard(state, lib).mods) {
    if (m.rule.k !== 'extraLandDrops') continue;
    if (playerMatches(m.rule.who, m.src.controller, seat)) n += m.rule.n;
  }
  return n;
}

/** Whether drawing from an empty library wins this player the game instead of losing it. */
export function winsOnEmptyDraw(state: GameState, lib: CardLibrary, seat: Seat): boolean {
  return ruleBoard(state, lib).mods.some((m) => m.rule.k === 'winOnEmptyDraw' && playerMatches(m.rule.who, m.src.controller, seat));
}

/** A seat's maximum hand size (CR 402.2); null is no maximum. What static abilities and resolved effects say of it is applied in the order of their timestamps (CR 613.11, 613.7). */
export function maxHandSize(state: GameState, lib: CardLibrary, seat: Seat): number | null {
  const said: { at: number; rule: Extract<RuleModIR, { k: 'maxHandSize' }>; src: Derived | null; you: Seat }[] = [];
  for (const { rule, src } of ruleBoard(state, lib).mods) {
    if (rule.k !== 'maxHandSize' || !(rule.who === 'chosenPlayer' ? chosenOne(state, src.id, seat) : playerMatches(rule.who, src.controller, seat))) continue;
    said.push({ at: findObject(state, src.id)?.timestamp ?? 0, rule, src, you: src.controller });
  }
  // "Until your next turn", "for the rest of the game": what a resolved spell or ability said.
  for (const e of state.playerRules ?? []) if (e.rule.k === 'maxHandSize' && e.seats.includes(seat)) said.push({ at: e.at ?? 0, rule: e.rule, src: null, you: e.controller });
  let size = state.players[seat]?.maxHandSize ?? null;
  for (const { rule, src, you } of said.sort((a, b) => a.at - b.at)) {
    if (rule.by !== undefined) size = size === null ? null : Math.max(0, size + rule.by);
    else size = rule.n === null ? null : Math.max(0, quantity(state, lib, rule.n, { controller: you, source: src?.id ?? null }) ?? 0);
  }
  return size;
}

function playerMatches(who: string, controller: Seat, seat: Seat): boolean {
  if (who === 'you') return controller === seat;
  if (who === 'eachOpponent') return controller !== seat;
  return who === 'eachPlayer';
}
/** Of "the chosen player's maximum hand size": chosen as the source entered (CR 607.2d). */
const chosenOne = (state: GameState, source: ObjId, seat: Seat): boolean => chosenFor(state, source).player === seat;

/** Whether a seat may play the card from exile by a resolved effect ("you may play it this turn"). */
export function mayPlayFromExile(state: GameState, seat: Seat, id: ObjId): boolean {
  return state.ruleEffects.some((e) => e.rule === 'mayPlay' && e.controller === seat && e.objs.includes(id));
}

// ---------------------------------------------------------------------------------------------
// Protection, hexproof, shroud (CR 702.16, 702.11, 702.18)
// ---------------------------------------------------------------------------------------------

/**
 * CR 702.16: whether d has protection from the object from (a source of damage, a spell or the
 * source of an ability that would target it, a would-be blocker, an Aura or Equipment). A
 * protection ability without a quality is "from everything" (CR 702.16j). attached: asked of an Aura
 * that is on d: "this effect doesn't remove this Aura" keeps the one that gives the protection.
 */
export function protectedFrom(state: GameState, d: Derived, from: Derived, attached = false): boolean {
  if (!d.keywords.includes('protection')) return false;
  for (const a of d.abilities) {
    if (a.ir.kind !== 'keyword' || a.ir.kw !== 'protection') continue;
    if (attached && (a.ir.spares === from.id || (a.ir.sparesAll === 'auras' && from.subtypes.includes('Aura')) || (a.ir.sparesAll === 'yours' && from.controller === a.ir.sparesOf))) continue;
    const f: ObjectFilter | undefined = a.ir.filter;
    if (!f || matchBody(state, f, from, d.controller, d.id)) return true;
  }
  return false;
}

/**
 * Why a permanent cannot be the target of something controlled by seat whose source is from,
 * or null (CR 702.11b hexproof, 702.18a shroud, 702.16b protection).
 */
export function untargetable(state: GameState, d: Derived, by: Seat, from: Derived | null): string | null {
  if (d.zone !== 'battlefield') return null;
  if (d.keywords.includes('shroud')) return 'shroud';
  // CR 702.11d: "hexproof from [quality]" is hexproof against that much only.
  if (d.keywords.includes('hexproof') && d.controller !== by) {
    const partial = d.abilities.flatMap((a) => (a.ir.kind === 'keyword' && a.ir.kw === 'hexproof' ? [a.ir.filter] : []));
    if (partial.length === 0 || partial.some((f) => f === undefined || (from !== null && matchBody(state, f, from, d.controller, d.id)))) return 'hexproof';
  }
  if (from && protectedFrom(state, d, from)) return 'protection';
  return null;
}

// ---------------------------------------------------------------------------------------------
// Blocking (CR 509.1b)
// ---------------------------------------------------------------------------------------------

const LANDWALK: Partial<Record<string, string>> = { forestwalk: 'Forest', islandwalk: 'Island', swampwalk: 'Swamp', mountainwalk: 'Mountain', plainswalk: 'Plains' };

/** CR 702.14a: landwalk of lands that are also something else, or of a supertype. */
const LANDWALK_OF: readonly (readonly [KeywordId, (d: Derived) => boolean])[] = [
  ['artifactLandwalk', (d) => hasType(d, 'artifact')], ['legendaryLandwalk', (d) => d.supertypes.includes('legendary')], ['snowLandwalk', (d) => d.supertypes.includes('snow')],
];

/** The keywords of both as this block is judged: "can be blocked as though they didn't have islandwalk", "can block Dragons as though it had reach" (CR 609.4). */
function asThough(state: GameState, rb: RuleBoard, attacker: Derived, blocker: Derived): { ak: readonly KeywordId[]; bk: readonly KeywordId[] } {
  let ak: readonly KeywordId[] = attacker.keywords;
  let bk: readonly KeywordId[] = blocker.keywords;
  for (const { rule, src } of rb.mods) {
    if (rule.k === 'blockedAsWithout' && affects(state, rule, src, attacker, rb.all)) ak = ak.filter((k) => !rule.kws.includes(k));
    if (rule.k === 'blocksAs' && affects(state, rule, src, blocker, rb.all) && matchesObjectFilter(state, rule.attackers, attacker, src.controller, src.id, { all: rb.all })) bk = [...bk, rule.kw];
  }
  return { ak, bk };
}

/** Whether blocker may block attacker, as far as keywords and rule changes say (CR 509.1b, 702). */
export function mayBlock(state: GameState, rb: RuleBoard, attacker: Derived, blocker: Derived): boolean {
  const { ak, bk } = asThough(state, rb, attacker, blocker);
  if (!evasionAllows(ak, bk)) return false;                                                    // CR 702.9b, 702.17b
  if (hasRule(state, rb, 'cantBlock', blocker) || hasRule(state, rb, 'cantBeBlocked', attacker)) return false;
  const artifact = hasType(blocker, 'artifact');
  // CR 702.36b: fear; CR 702.13b: intimidate.
  if (ak.includes('fear') && !artifact && !blocker.colors.includes('B')) return false;
  if (ak.includes('intimidate') && !artifact && !blocker.colors.some((c) => attacker.colors.includes(c))) return false;
  // CR 702.14c: landwalk, by what the defending player controls.
  if (ak.some((k) => LANDWALK[k] !== undefined && rb.all.some((d) => d.controller === blocker.controller && hasType(d, 'land') && d.subtypes.includes(LANDWALK[k] as string)))) return false;
  for (const [k, fits] of LANDWALK_OF) if (ak.includes(k) && rb.all.some((d) => d.controller === blocker.controller && hasType(d, 'land') && fits(d))) return false;
  if (ak.includes('nonbasicLandwalk') && rb.all.some((d) => d.controller === blocker.controller && hasType(d, 'land') && !d.supertypes.includes('basic'))) return false;
  // "Landwalk of the chosen type" (CR 702.14a): the lands are named by the ability.
  if (ak.includes('landwalkOf') && attacker.abilities.some(({ ir }) => ir.kind === 'keyword' && ir.kw === 'landwalkOf' && ir.filter
    && rb.all.some((d) => d.controller === blocker.controller && hasType(d, 'land') && matchesObjectFilter(state, ir.filter as ObjectFilter, d, attacker.controller, attacker.id, { all: rb.all })))) return false;
  // CR 702.118b: skulk.
  if (ak.includes('skulk') && (blocker.power ?? 0) > (attacker.power ?? 0)) return false;
  // CR 702.28b: shadow, both ways. CR 702.31b: horsemanship.
  if (ak.includes('shadow') !== bk.includes('shadow')) return false;
  if (ak.includes('horsemanship') && !bk.includes('horsemanship')) return false;
  // CR 702.16f: protection from the would-be blocker.
  if (protectedFrom(state, attacker, blocker)) return false;
  for (const m of rb.mods) {
    if (m.rule.k === 'cantBlockThose' && affects(state, m.rule, m.src, blocker, rb.all) && matchesObjectFilter(state, m.rule.attackers, attacker, m.src.controller, m.src.id, { all: rb.all })) return false;
    if (m.rule.k === 'cantBeBlockedBy' && affects(state, m.rule, m.src, attacker, rb.all) && keptOut(state, m.rule, attacker, blocker, m.src.controller, m.src.id, rb.all, () => rb.all.find((d) => d.id === m.src.id)?.power ?? 0)) return false;
  }
  // The same from resolved effects ("can't be blocked by creatures with power 3 or greater this turn").
  for (const e of combatRulesOn(state, 'cantBeBlockedBy', attacker.id)) {
    if ((e.bySeat === undefined || e.bySeat === blocker.controller) && keptOut(state, e.rule, attacker, blocker, e.controller, null, rb.all)) return false;
  }
  // "Target creature can't block ~ this turn": only that attacker is kept from it.
  if (combatRulesOn(state, 'cantBlockIt', blocker.id).some((e) => e.rule.whom === attacker.id)) return false;
  return true;
}

const cmp = (a: number, c: Comparison, b: number): boolean =>
  c === '<' ? a < b : c === '<=' ? a <= b : c === '=' ? a === b : c === '>=' ? a >= b : c === '>' ? a > b : a !== b;

/** Whether one "can't be blocked by" rule keeps this blocker from this attacker (CR 509.1b); you and source are the rule's. */
function keptOut(
  state: GameState, rule: { by: ObjectFilter; unlessBy?: ObjectFilter[]; byPower?: Comparison; ofSource?: true }, attacker: Derived, blocker: Derived, you: Seat, source: ObjId | null, all: Derived[], sourcePower: () => number = () => 0,
): boolean {
  if (!matchesObjectFilter(state, rule.by, blocker, you, source, { all, ...(source === null ? {} : { amount: onBoard(state, all, you, source) }) })) return false;
  if (rule.byPower && !cmp(blocker.power ?? 0, rule.byPower, rule.ofSource ? sourcePower() : attacker.power ?? 0)) return false;
  return !(rule.unlessBy ?? []).some((f) => matchesObjectFilter(state, f, blocker, you, source));
}

// ---------------------------------------------------------------------------------------------
// Combat rules beyond "who may block whom": requirements, costs, damage (CR 508.1c-h, 509.1c-e, 510.1a)
// ---------------------------------------------------------------------------------------------

/** The members of a union whose k can be K (a member may stand for two kinds). */
type WithK<T, K> = T extends { k: infer TK } ? (K extends TK ? T : never) : never;
type CombatRuleOf<K extends CombatRuleEffect['rule']['k']> = CombatRuleEffect & { rule: WithK<CombatRuleEffect['rule'], K> };

/** Whether a combat rule tied to its source still has it (CR 611.2b). */
function hasSource(state: GameState, e: CombatRuleEffect): boolean {
  if (e.source === undefined) return true;
  const src = findObject(state, e.source);
  // (Who controls it is control.ts' to watch: losing it ends the rule for good.)
  return src !== undefined && src.zone === 'battlefield';
}

/** "For as long as it has a vow counter on it" (CR 611.2b): whether it still has one. */
const counterStays = (state: GameState, e: CombatRuleEffect, id: ObjId): boolean => e.whileCounter === undefined || (findObject(state, id)?.counters[e.whileCounter] ?? 0) > 0;

/** The same, with those that hold for whatever fits when it is asked (CR 611.2c). */
export function combatRulesFor<K extends CombatRuleEffect['rule']['k']>(state: GameState, rb: RuleBoard, k: K, d: Derived): CombatRuleOf<K>[] {
  return (state.combatRules ?? []).filter((e): e is CombatRuleOf<K> => e.rule.k === k && hasSource(state, e)
    && (e.inTurnOf === undefined || (state.turn.active === e.inTurnOf && state.turn.number > e.createdTurn))
    && ((e.objs.includes(d.id) && counterStays(state, e, d.id)) || (e.match !== undefined && (e.matchSeat === undefined || e.matchSeat === d.controller) && matchesObjectFilter(state, e.match, d, e.controller, null, { all: rb.all }))));
}

/** The combat rules of one kind that resolved effects made about an object and that still hold. */
export function combatRulesOn<K extends CombatRuleEffect['rule']['k']>(state: GameState, k: K, id: ObjId): CombatRuleOf<K>[] {
  return (state.combatRules ?? []).filter((e): e is CombatRuleOf<K> => e.rule.k === k && hasSource(state, e) && e.objs.includes(id) && counterStays(state, e, id));
}

type StaticOf<K extends RuleModIR['k']> = { rule: WithK<RuleModIR, K>; src: Derived };

/** The static rules of one kind that apply to d right now, each with the permanent it comes from. */
export function staticRulesOn<K extends AffectingRule['k']>(state: GameState, rb: RuleBoard, k: K, d: Derived): StaticOf<K>[] {
  return rb.mods.filter((m): m is StaticOf<K> => m.rule.k === k && 'affected' in m.rule && affects(state, m.rule as AffectingRule, m.src, d, rb.all));
}

/** Whether a creature blocks each combat if able, whatever it blocks (CR 509.1c): a static ability or a resolved effect. */
export function mustBlockSomething(state: GameState, rb: RuleBoard, d: Derived): boolean {
  return staticRulesOn(state, rb, 'mustBlock', d).length > 0 || combatRulesOn(state, 'mustBlock', d.id).some((e) => e.rule.whom === null);
}

/** Whether some creature must block this attacker if able (CR 509.1c). */
export function mustBeBlocked(state: GameState, rb: RuleBoard, attacker: Derived): boolean {
  return staticRulesOn(state, rb, 'mustBeBlocked', attacker).length > 0 || combatRulesFor(state, rb, 'mustBeBlocked', attacker).length > 0;
}

/** "Must be blocked by an Eldrazi if able", "by two or more creatures": for each such rule how many, and whether this blocker is one of those (CR 509.1c). */
export function blockedByThose(state: GameState, rb: RuleBoard, attacker: Derived, blocker: Derived): { key: string; n: number; fits: boolean }[] {
  return staticRulesOn(state, rb, 'mustBeBlockedBy', attacker).map((m, i) => ({
    key: attacker.id + '/' + i, n: m.rule.n ?? 1,
    fits: m.rule.by === undefined || matchesObjectFilter(state, m.rule.by, blocker, m.src.controller, m.src.id, { all: rb.all }),
  }));
}

/** Whether this blocker, if it is able to block the attacker, must do so (CR 509.1c). */
export function isLure(state: GameState, rb: RuleBoard, attacker: Derived, blocker: Derived): boolean {
  return staticRulesOn(state, rb, 'lure', attacker).some((m) => m.rule.by === undefined || matchesObjectFilter(state, m.rule.by, blocker, m.src.controller, m.src.id, { all: rb.all })) || combatRulesOn(state, 'lure', attacker.id).length > 0;
}

/** How many creatures d may block at once (CR 509.1a): one, more by "an additional creature", null for any number. */
export function blockLimit(state: GameState, rb: RuleBoard, d: Derived): number | null {
  let n = 1;
  for (const m of staticRulesOn(state, rb, 'extraBlocks', d)) {
    if (m.rule.n === null) return null;
    n += m.rule.n * (m.rule.per === undefined || rb.lib === undefined ? 1 : quantity(state, rb.lib, m.rule.per, { controller: m.src.controller, source: m.src.id }) ?? 0);
  }
  for (const e of combatRulesFor(state, rb, 'extraBlocks', d)) {
    if (e.rule.n === null) return null;
    n += e.rule.n;
  }
  return n;
}

/** CR 509.1b: how many creatures may block d at most ("can't be blocked by more than one creature"); no limit is Infinity. */
export function mostBlockers(state: GameState, rb: RuleBoard, d: Derived): number {
  return Math.min(Infinity, ...staticRulesOn(state, rb, 'maxBlockers', d).map((m) => m.rule.n), ...combatRulesFor(state, rb, 'maxBlockers', d).map((e) => e.rule.n));
}

/** How many creatures the player d attacks controls, tapped ones too. */
function creaturesOfDefender(state: GameState, rb: RuleBoard, d: Derived): number {
  const defender = state.turn.combat?.attackers.find((a) => a.id === d.id)?.defender;
  return [...rb.byId.values()].filter((c) => c.controller === defender && c.zone === 'battlefield' && c.types.includes('creature')).length;
}

/** CR 509.1b, 702.111b: how few creatures may block d ("can't be blocked except by three or more creatures", menace); every such restriction holds, so the highest counts. */
export function fewestBlockers(state: GameState, rb: RuleBoard, d: Derived): number {
  return Math.max(minBlockers(d.keywords), ...staticRulesOn(state, rb, 'minBlockers', d).map((m) => (m.rule.all ? creaturesOfDefender(state, rb, d) : m.rule.n)), ...combatRulesFor(state, rb, 'minBlockers', d).map((e) => e.rule.n));
}

/** The players d must attack if able, by "attack you this turn if able" (or "that player"), and how many effects ask it for each: every one is a requirement of its own (CR 508.1d). */
export function mustAttackPlayers(state: GameState, rb: RuleBoard, d: Derived): Map<Seat | ObjId, number> {
  const out = new Map<Seat | ObjId, number>();
  for (const e of combatRulesFor(state, rb, 'mustAttackYou', d)) {
    if (e.rule.what === 'any') continue;
    // "Attack ~ if able": a planeswalker of another player's.
    if (e.rule.what === 'source') { if (e.attacked !== undefined) out.set(e.attacked, (out.get(e.attacked) ?? 0) + 1); continue; }
    const seat = e.whom ?? e.controller;
    if (seat !== d.controller) out.set(seat, (out.get(seat) ?? 0) + 1);
  }
  for (const m of staticRulesOn(state, rb, 'mustAttackMost', d)) {
    if (m.rule.who) {
      const on = m.src.attachedTo;
      const s = on && 'obj' in on ? rb.all.find((x) => x.id === on.obj)?.controller : undefined;
      if (s !== undefined && s !== d.controller) out.set(s, (out.get(s) ?? 0) + 1);
      continue;
    }
    const foes = opponentsOf(state, m.src.controller);
    const most = Math.max(...foes.map((s) => state.players[s]?.life ?? 0));
    for (const s of foes) if (state.players[s]?.life === most && s !== d.controller) out.set(s, (out.get(s) ?? 0) + 1);
  }
  return out;
}

/** How many effects say that d attacks if able, whoever it attacks (CR 508.1d). */
export const toldToAttack = (state: GameState, rb: RuleBoard, d: Derived): number =>
  timesRuled(state, rb, 'mustAttack', d) + combatRulesFor(state, rb, 'mustAttackYou', d).filter((e) => e.rule.what === 'any').length;

/** CR 510.1a: whether d assigns combat damage equal to its toughness rather than its power. */
export function damageByToughness(state: GameState, rb: RuleBoard, d: Derived): boolean {
  return staticRulesOn(state, rb, 'damageByToughness', d).length > 0 || combatRulesOn(state, 'damageByToughness', d.id).length > 0;
}

/**
 * A combat cost the engine pays itself (CR 508.1g, 509.1d): mana without {X}, a stated amount of life,
 * and a stated number of permanents sacrificed, returned to hand or tapped.
 */
export const payableByEngine = (cost: CostIR): boolean => cost.parts.every((p) => (p.k === 'life' && typeof p.n === 'number')
  || ((p.k === 'sacrifice' || p.k === 'returnToHand' || p.k === 'tapOther') && p.what.t === 'choose' && typeof p.n === 'number' && p.totalPower === undefined))
  && !cost.tap && !cost.untap && !(cost.mana ?? []).some((s) => s.kind === 'x');

/** Several costs as one (CR 508.1g, 509.1d): generic mana added up, every other symbol kept; life added up, and so are permanents of one description. null: nothing to pay. */
export function totalOf(costs: readonly CostIR[]): CostIR | null {
  let generic = 0;
  const rest: NonNullable<CostIR['mana']> = [];
  for (const c of costs) for (const s of c.mana ?? []) { if (s.kind === 'generic') generic += s.n; else rest.push({ ...s }); }
  const parts: CostIR['parts'] = [];
  const sort = (p: CostIR['parts'][number]): string => JSON.stringify({ ...p, n: 0 });
  for (const p of costs.flatMap((c) => c.parts)) {
    const same = parts.find((o) => sort(o) === sort(p));
    if (same && 'n' in same && 'n' in p && typeof same.n === 'number' && typeof p.n === 'number') same.n += p.n; else parts.push(clone(p));
  }
  if (generic === 0 && rest.length === 0 && parts.length === 0) return null;
  if (generic === 0 && rest.length === 0) return { parts };
  return { mana: [...(generic > 0 ? [{ kind: 'generic' as const, n: generic }] : []), ...rest], parts };
}

/** Whether a cost for attacking "you", or "you or planeswalkers you control", is one for attacking this target. */
function aimedAt(rb: RuleBoard, defender: 'you' | 'yours' | 'walkers' | undefined, target: Target, you: Seat): boolean {
  if (defender === undefined) return true;
  if ('player' in target) return defender !== 'walkers' && target.player === you;
  const at = rb.byId.get(target.obj);
  return defender !== 'you' && at !== undefined && at.controller === you && at.types.includes('planeswalker');
}

/** What its controller must pay for d to attack target (CR 508.1g); null when nothing. */
export function attackCost(state: GameState, rb: RuleBoard, d: Derived, target: Target): CostIR | null {
  const costs: CostIR[] = [];
  for (const m of staticRulesOn(state, rb, 'attackCost', d)) {
    // "can't attack you": the player, not their planeswalkers.
    if (!aimedAt(rb, m.rule.defender, target, m.src.controller)) continue;
    const cost = ofCounters(state, m.rule, d);
    if (payableByEngine(cost)) costs.push(cost);
  }
  for (const e of combatRulesFor(state, rb, 'attackCost', d)) if (aimedAt(rb, e.rule.defender, target, e.controller) && payableByEngine(e.rule.cost)) costs.push(e.rule.cost);
  return totalOf(costs);
}

/** "{X}, where X is the number of counters on that creature", "{1} for each +1/+1 counter on it" (CR 107.3): known as the attack or block is declared. */
function ofCounters(state: GameState, rule: { cost: CostIR; perCounters?: true | string }, d: Derived): CostIR {
  if (!rule.perCounters) return rule.cost;
  const all = findObject(state, d.id)?.counters ?? {};
  const n = rule.perCounters === true ? Object.values(all).reduce((a, b) => a + b, 0) : all[rule.perCounters] ?? 0;
  return { ...rule.cost, mana: (rule.cost.mana ?? []).map((s) => (s.kind === 'x' ? { kind: 'generic' as const, n } : s)) };
}

/** What its controller must pay for d to block these attackers (CR 509.1d); null when nothing. */
export function blockCost(state: GameState, rb: RuleBoard, d: Derived, attackers: readonly ObjId[]): CostIR | null {
  const costs: CostIR[] = [];
  for (const m of staticRulesOn(state, rb, 'blockCost', d)) {
    const whom = m.rule.k === 'blockCost' ? m.rule.whom : undefined;
    // "can't block creatures with power 3 or greater unless ...": only when one of those is blocked.
    if (whom !== undefined && !attackers.some((id) => { const at = rb.byId.get(id); return at !== undefined && affects(state, { ...m.rule, affected: whom }, m.src, at, rb.all); })) continue;
    const cost = ofCounters(state, m.rule, d);
    if (payableByEngine(cost)) costs.push(cost);
  }
  for (const e of combatRulesFor(state, rb, 'blockCost', d)) if (payableByEngine(e.rule.cost)) costs.push(e.rule.cost);
  return totalOf(costs);
}
