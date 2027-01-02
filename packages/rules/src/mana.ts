// Mana pools and mana abilities (CR 106, 605).
//
// A mana ability is an activated ability marked mana: true in the IR. It never uses the stack
// (CR 605.3b): activating it pays its cost, adds ManaUnits to the pool and is done. This file
// also holds the small pieces the cost code shares: reading a mana ability's cost and result,
// the check of a spending restriction (CR 106.6) and a minimal ObjectFilter matcher.
//
// Supported mana abilities (Stage 1): the cost is {T}, {Q}, sacrificing the source, paying
// life and removing counters from the source; the effect is "add mana" steps with a fixed
// number, and whatever else the ability says (manaRider.ts). "Remove X counters from ~: Add X mana" is supported too: activated with priority, it
// asks for X and for the mana (the xMana task below). A cost of mana is taken from the pool: the
// player makes that mana first (poolFor). Anything else (another creature
// sacrificed, X tokens tapped) is activated step by step with priority and resolves at once (slowMana).
import { once } from './asking.js';
import { craftedWith } from './linked.js';
import { manaRules, tappedFor } from './tapMade.js';
import { counterEffects } from './replace.js';
import { ownWords } from './ownWords.js';
import { libraryFacts } from './library.js';
import { chosenOf, manaOfChosen, type Chosen } from './chosen.js';
import { askedTypes, isOfSubtype } from './creatureTypes.js';
import { amountNow, branchNow, colorsOf, isAmongMana, isLandsMana, landsCouldProduce } from './couldProduce.js';
import type { Color, CostSymbol } from '@proxytable/shared';
import { countersOf } from './filterMore.js';
import { allChars, chars, controllerOf } from './characteristics.js';
import { disturbCost } from './castWays.js';
import { devotion } from './statics.js';
import { clone } from './clone.js';
import { identityInGame } from './commander.js';
import type { ManaSource, Outcome, Refusal } from './contracts.js';
import { LIFE_BARRED, noteSource, reducedActivation } from './costs.js';
import { plainRider, riderLife, runRider } from './manaRider.js';
import { addsMana } from './text/grammar/addsMana.js';
import { exert } from './exert.js';
import { ENERGY, NO_ENERGY, energyOf, payEnergy } from './energy.js';
import { emit } from './events.js';
import type { AbilityOf, AbilitySort, AmongMana, EachColorMana, LandsMana, MadeOnly, ManaSpentIR, ObjectFilter, Quantity, SpendRestrictionIR, StepIR } from './ir.js';
import type { CardLibrary } from './library.js';
import type { Derived, GameObject, GameState, ManaType, ManaUnit, ObjId, Seat, Task, ZoneName, TaskOf } from './state.js';
import type { Json } from './state.js';

type TaskOfCustom = TaskOf<'custom'>;
import { ask, makePrompt, pushTask, takeAnswers } from './agenda.js';
import { tapsToAttack } from './keywords.js';
import { COLORS, findObject, hasKeyword, isSummoningSick, makeMoveRequest, MAX_POOL, playerOf, zoneList } from './state.js';
import { activateForbidden, cantBeSacrificed, counterStays, countersForbidden, keepsMana, lifeBarred, lifeLocked, manaTurnsColorless, rulesInForce, sacrificeBarred } from './playerRules.js';
import { countersPut, millForCost, putCounters } from './replaceTasks.js';
import { wasKicked } from './kicker.js';
import { activationLimitProblem, asksHowOften } from './restrictions.js';
import { asPaid, lifeColors } from './anyMana.js';
import { single } from './swarm.js';
import { assignUnits, requirementsOf } from './payment.js';
import { condition } from './triggers.js';
import { hasRuleOfOwn, ruleBoard } from './rules.js';
import { moveObject, moveObjects } from './zones.js';

export function refuse(reason: string): Refusal {
  return { ok: false, reason, fix: null };
}

// ---------------------------------------------------------------------------------------------
// Reading a mana ability
// ---------------------------------------------------------------------------------------------

/** What an activated mana ability costs and makes, in the terms this module can carry out. */
export interface ManaAbilityInfo {
  /** For each option, the places in it whose mana goes to a player the activator chooses: options can differ in length. */
  given: number[][];
  /** Index in the object's Derived.abilities. */
  index: number;
  tap: boolean;
  untap: boolean;
  sacrificeSelf: boolean;
  life: number;
  removeCounters: { kind: string; n: number }[];
  /** Mana its cost asks for, taken from the pool as it is activated (CR 602.2b, 605.3a). */
  mana?: readonly CostSymbol[];
  /** Cards milled to pay for it (CR 701.17b). */
  mill?: number;
  /** "Exert ~" (CR 701.43a). */
  exert?: true;
  /** Energy counters its controller pays (CR 107.14). */
  energy?: number;
  /** "Put a -0/-1 counter on ~" as part of the cost. */
  putCounters: { kind: string; n: number }[];
  /** Each entry is one possible result of one activation, in the order a choice indexes. */
  options: ManaType[][];
  restriction: SpendRestrictionIR | null;
  /** The mana stays in the pool as steps and phases end, until end of turn (CR 500.5). */
  keep?: true | 'combat';
  /** What the mana does when it is spent on a spell (spentRiders.ts). */
  whenSpent?: ManaSpentIR;
  oncePerTurn: boolean;
  /** For each option, the permanents that produce the units at its end that are not the ability's own ("is tapped for mana"), in order. */
  bonusFrom?: ({ source: ObjId | null; snow: boolean } & MadeBy)[][];
  /** What the ability does besides adding mana, carried out with it (CR 605.3b; manaRider.ts). */
  rider?: StepIR[];
  /** The life that takes from the ability's controller, as far as can be told before it happens. */
  riderLife?: number;
  /** null when this module can carry the ability out; otherwise why not (then it is activated as slowMana says). */
  unsupported: string | null;
  /**
   * The cost has X (CR 107.3, 605): "Remove X storage counters from ~: Add X mana ...". counters:
   * the kinds X of which are removed from the source. made: the one instruction that adds X mana,
   * when the amount is X (options then holds nothing: the mana is asked for once X is known).
   * Such an ability is activated with priority, not in the middle of a payment: it asks for X.
   */
  x?: { counters: string[]; made: { choices: ManaType[][]; combination: boolean } | null; /** An amount that is not X: what the ability itself adds, before other permanents make something else of it, which may ask what is left once X is paid. */ plain?: { made: ManaType[]; given: number[] } };
}

/** The most mana "in any combination" a mana ability's choices are listed for (35 ways of three among five colors). */
const MAX_COMBINATION = 3;

const isX = (q: Quantity): boolean => typeof q === 'object' && q !== null && 'x' in q && q.x === true;
const num = (q: Quantity): number | null => (typeof q === 'number' && Number.isInteger(q) && q >= 0 ? q : null);

/** The colors of the commander identity of a seat's commanders (the mana of "commander identity" abilities). */
export function identityColors(state: GameState, lib: CardLibrary, seat: Seat): Color[] {
  return identityInGame(state, lib, seat);
}

/** The most mana whose every mix of colors is listed. */
const MIXED = 20;

/** The ways one addMana step can come out. Any color means one color, n times (CR 106.8 aside). */
function stepOptions(state: GameState, lib: CardLibrary, seat: Seat, source: ObjId | null, said: readonly (readonly string[])[] | 'anyColor' | 'commanderIdentity' | 'devotionColor' | LandsMana | AmongMana | EachColorMana, n: number, combination = false, without?: ObjId): ManaType[][] {
  n = Math.min(n, MAX_POOL);
  if (typeof said === 'object' && 'eachColorAmong' in said) {
    const seen = new Set((said.eachColorAmong.linkedTo !== undefined ? craftedWith(state, lib, source, said.eachColorAmong) : allChars(state, lib, 'battlefield').filter((o) => o.id !== without && matchesFilter(said.eachColorAmong, o, { controller: seat }))).flatMap((o) => o.colors));
    return [Array.from({ length: n }, () => COLORS.filter((c) => seen.has(c))).flat()];
  }
  if (said === 'devotionColor') {
    const each = COLORS.map((c) => Array.from({ length: Math.min(devotion(state, lib, seat, c, without), MAX_POOL) }, (): ManaType => c)).filter((m) => m.length > 0);
    return each.length === 0 ? [[]] : each;
  }
  // What the lands could produce is a list of single mana like any other (CR 106.7); none is no mana (CR 106.5).
  const choices: readonly (readonly string[])[] | 'anyColor' | 'commanderIdentity' = isAmongMana(said) ? colorsOf(state, lib, seat, said, source).map((m) => [m]) : isLandsMana(said) ? landsCouldProduce(state, lib, seat, said).map((m) => [m]) : said;
  if (combination) {
    // "n mana in any combination": every multiset of n among the choices (CR 106.1).
    const each: ManaType[][] = choices === 'anyColor' ? COLORS.map((c) => [c]) : choices === 'commanderIdentity' ? identityColors(state, lib, seat).map((c) => [c]) : choices.map((c) => [...c] as ManaType[]);
    let out: { from: number; made: ManaType[] }[] = [{ from: 0, made: [] }];
    // (A swarm can be counted into the millions: past MIXED the ways are too many to list.)
    for (let k = 0; k < Math.min(n, MIXED); k++) out = out.flatMap((o) => each.slice(o.from).map((c, j) => ({ from: o.from + j, made: [...o.made, ...c] })));
    return each.length === 0 ? [[]] : out.map((o) => o.made);
  }
  const rep = (c: readonly string[]): ManaType[] => Array.from({ length: n }, () => c as readonly string[]).flat() as ManaType[];
  if (choices === 'anyColor') return COLORS.map((c) => rep([c]));
  if (choices === 'commanderIdentity') {
    const colors = identityColors(state, lib, seat);
    // No color in the identity: no mana at all (CR 106.5).
    return colors.length === 0 ? [[]] : colors.map((c) => rep([c]));
  }
  return choices.length === 0 ? [[]] : choices.map((c) => rep(c));
}

/** The permanent once the counters of the ability's cost are off it and on it: how many it has, and its size with them (CR 613.4c). */
function costPaid(d: Derived, info: ManaAbilityInfo): Derived {
  const counters = { ...d.counters };
  let size = 0;
  for (const [c, sign] of [...info.putCounters.map((x) => [x, 1] as const), ...info.removeCounters.map((x) => [x, -1] as const)]) {
    counters[c.kind] = Math.max(0, (counters[c.kind] ?? 0) + sign * c.n);
    if (c.kind === '+1/+1') size += sign * c.n;
    if (c.kind === '-1/-1') size -= sign * c.n;
  }
  return { ...d, counters, power: d.power === null ? null : d.power + size, toughness: d.toughness === null ? null : d.toughness + size };
}

/**
 * The reading of ability index of d, or null when it is not an activated mana ability. seat is
 * the controller (commander identity depends on it).
 */
export function readManaAbility(state: GameState, lib: CardLibrary, d: Derived, index: number, fieldNow?: readonly Derived[]): ManaAbilityInfo | null {
  const entry = d.abilities[index];
  if (!entry || entry.ir.kind !== 'activated' || !entry.ir.mana) return null;
  const ir: AbilityOf<'activated'> = entry.ir;
  const info: ManaAbilityInfo = {
    index, tap: ir.cost.tap === true, untap: ir.cost.untap === true, sacrificeSelf: false, life: 0, removeCounters: [], putCounters: [],
    options: [[]], given: [[]], restriction: null, oncePerTurn: ir.limit === 'oncePerTurn', unsupported: null,
  };
  const bad = (why: string): void => { info.unsupported ??= why; };
  if (ir.zone !== undefined && ir.zone !== 'battlefield') bad('it works from another zone');
  // "{1}, {T}: Add {U}{B}": paid with mana already in the pool, never planned by a payment (CR 605.3a, 118.3).
  if ((ir.cost.mana?.length ?? 0) > 0) {
    if (ir.cost.mana?.every((s) => s.kind === 'generic' || s.kind === 'color' || s.kind === 'hybrid')) {
      // CR 601.2f, 602.2b. One that came to nothing costs no mana, so a payment may plan it as any other.
      const mana = reducedActivation(state, lib, d.controller, d.id, ir).mana ?? [];
      if (mana.some((s) => s.kind !== 'generic' || s.n > 0)) info.mana = mana;
    } else bad('its cost has mana the engine does not pay here');
  }
  if (ir.asInstant) bad('it can be activated only as an instant');
  if (ir.who !== undefined) bad('other players may activate it');
  // CR 106.4: the player who adds it says which.
  if (ir.effect.steps.some((s) => s.op === 'addMana' && s.who === 'thatPlayer' && !Array.isArray(s.choices))) bad('another player says which mana it adds');
  for (const part of ir.cost.parts) {
    if (part.k === 'removeCounters' && (part.all || part.some)) bad('how many counters it takes is found out as it is paid');
    else if (part.k === 'mill' && part.exile) bad('it exiles cards from a library');
    else if (part.k === 'removeCounters' && part.among) bad('its counters come from among several permanents');
    else if (part.k === 'sacrifice' && part.what.t === 'self') info.sacrificeSelf = true;
    else if (part.k === 'life' && num(part.n) !== null) info.life += num(part.n) as number;
    else if (part.k === 'removeCounters' && num(part.n) !== null) info.removeCounters.push({ kind: part.kind, n: num(part.n) as number });
    else if (part.k === 'removeCounters' && isX(part.n) && part.kind !== '*') (info.x ??= { counters: [], made: null }).counters.push(part.kind);
    else if (part.k === 'energy' && num(part.n) !== null) info.energy = (info.energy ?? 0) + (num(part.n) as number);
    else if (part.k === 'exert') info.exert = true;
    else if (part.k === 'mill' && num(part.n) !== null) info.mill = (info.mill ?? 0) + (num(part.n) as number);
    else if (part.k === 'putCounters' && num(part.n) !== null) info.putCounters.push({ kind: part.kind, n: num(part.n) as number });
    else bad('its cost has a part the engine cannot pay by itself');
  }
  // A cost the permanent's own ability adds to each of its mana abilities (CR 601.2f).
  for (const other of d.abilities) {
    if (other.ir.kind !== 'static') continue;
    for (const m of other.ir.mods) if ('rule' in m && m.rule.k === 'manaLifeCost') info.life += m.rule.n;
  }
  let options: ManaType[][] = [[]];
  let steps = 0;
  // What each instruction's mana carries when it is spent: one ability's mana is kept as one lot here,
  // so an ability of which only part of the mana carries it is left to the players (CR 106.6a).
  const riders = new Set<string>();
  for (const said of ir.effect.steps) {
    // What adds no mana happens with it, in its turn (CR 605.3b): "~ deals 1 damage to you", "if ..., you gain 1 life".
    if (!addsMana(said)) { (info.rider ??= []).push(said); continue; }
    // "If ..., add {C}{C} instead" (CR 608.2c): asked as the ability is activated, which is when it resolves (CR 605.3b).
    if (said.op === 'if' && [said.then, said.otherwise].some((e) => e !== undefined && e.steps.length !== 1)) { bad('what it adds is found out as it resolves'); continue; }
    // What comes first may be what the condition asks about ("Put a charge counter on ~. If ~ has a charge counter on it, ..."; CR 608.2c).
    if (said.op === 'if' && info.rider) { bad('what it does first may change which mana it adds'); continue; }
    const step = said.op === 'if' ? branchNow(state, lib, d, said) : said;
    if (step === null) { bad('what it adds depends on what the engine cannot tell'); continue; }
    if (step.op !== 'addMana') { bad('whether it adds mana is found out as it resolves'); continue; }
    // "Put a charge counter on ~. Add {C} for each ...": what comes first may change how much.
    if (info.rider && num(step.n) === null) { bad('what it does first may change the mana it adds'); continue; }
    riders.add(JSON.stringify(step.whenSpent ?? null));
    // "Add {R} for each charge counter on ~": counted as it resolves, once its cost is paid (CR 605.3b, 608.2h).
    const own = typeof step.n === 'object' && (('countersOn' in step.n && step.n.countersOn.t === 'self') || ('stat' in step.n && step.n.of.t === 'self'));
    if (own && info.putCounters.some((c) => counterEffects(state, lib, d, c.kind, undefined, undefined, true).length > 0)) { bad('the counters its cost puts there change what it adds'); continue; }
    const paid = own ? costPaid(d, info) : d;
    const counted = typeof step.n === 'object' && 'countersOn' in step.n && step.n.countersOn.t === 'self' ? countersOf(paid.counters, step.n.kind) : null;
    // A count of permanents or a number of its own is worked out as it is activated (CR 605.3b, 608.2h).
    // What is sacrificed to pay is not there to be counted (CR 608.2h).
    const board = (): Derived[] => allChars(state, lib, 'battlefield').filter((o) => !(info.sacrificeSelf && o.id === d.id));
    const worked = counted === null && typeof step.n === 'object' && ('count' in step.n || 'stat' in step.n) ? amountNow(state, lib, paid, board(), step.n) : null;
    const n = num(step.n) ?? counted ?? (worked === null ? null : Math.max(0, worked));
    if (n === null && isX(step.n) && info.x && info.x.made === null && ir.effect.steps.length === 1) {
      // "Add X mana": X is the X of the cost (CR 107.3a). What it comes to is asked when X is known.
      if (step.restriction) info.restriction = restrictionWith(step.restriction, chosenOf(d));
      if (step.keep) info.keep = step.keep === 'untilEndOfCombat' ? 'combat' : true;
      if (step.whenSpent) info.whenSpent = step.whenSpent;
      info.x.made = { choices: stepOptions(state, lib, d.controller, d.id, step.choices === 'chosenColor' ? [...(step.or ?? []), ...manaOfChosen(d)] : step.choices, 1, false, info.sacrificeSelf ? d.id : undefined), combination: step.combination === true };
      steps++;
      continue;
    }
    if (n === null) { bad('the amount of mana depends on the game'); continue; }
    // More ways than a list of choices can show: the players add it with a fix.
    if (step.combination && n > MAX_COMBINATION) { bad('it adds ' + n + ' mana in any combination'); continue; }
    if (step.restriction) info.restriction = restrictionWith(step.restriction, chosenOf(d));
    if (step.keep) info.keep = step.keep === 'untilEndOfCombat' ? 'combat' : true;
    if (step.whenSpent) info.whenSpent = step.whenSpent;
    const here = stepOptions(state, lib, d.controller, d.id, step.choices === 'chosenColor' ? [...(step.or ?? []), ...manaOfChosen(d)] : step.choices, n, step.combination === true, info.sacrificeSelf ? d.id : undefined);
    const next = new Map<string, { made: ManaType[]; given: number[] }>();
    options.forEach((a, k) => {
      for (const b of here) {
        const given = [...(info.given[k] ?? []), ...(step.toChosen ? b.map((_, i) => a.length + i) : [])];
        next.set([...a, ...b].join(',') + '/' + given.join(','), { made: [...a, ...b], given });
      }
    });
    options = [...next.values()].map((x) => x.made);
    info.given = [...next.values()].map((x) => x.given);
    steps++;
  }
  if (steps === 0) bad('it adds no mana');
  if (info.rider) info.riderLife = riderLife(state, lib, d, info.rider);
  if (riders.size > 1) bad('only part of its mana does something when it is spent');
  info.options = options;
  if (info.x && !info.x.made) info.x.plain = { made: options[0] ?? [], given: info.given[0] ?? [] };
  const field = boardPaid(state, lib, d, info, fieldNow);
  const paid = stateOnceMade(state, lib, d, info);
  if (info.tap && libraryFacts(lib).tapMade) {
    // An effect may ask how much it is ("two or more mana"): applied once X is known (runTask), where it leaves no choice.
    if (info.x?.made && tappedFor(state, lib, d, Array.from({ length: 100 }, () => 'C' as const), [], field, paid).length > 1) bad('what it produces is something else, or more');
    const probe = info.x?.made ? tappedFor(state, lib, d, ['C'], [], field, paid) : [];
    if (probe.length > 1 || (probe[0] && probe[0].made.join() !== 'C')) bad('what it produces is something else, or more');   // effects/mana.ts does it
    const ways = new Map(options.flatMap((o, k) => tappedFor(state, lib, d, o, info.given[k], field, paid)).map((w) => [w.made.join(',') + '/' + w.given.join(','), w]));
    info.options = [...ways.values()].map((w) => w.made);
    info.given = [...ways.values()].map((w) => w.given);
  }
  if (hasTapBonus(lib)) addTapBonuses(state, lib, d, info, field, paid);
  return info;
}

/** The battlefield once the cost is paid, which is when the mana is made (CR 106.12b, 605.3b): without a source that is sacrificed for it. field as the caller has it, undefined for the battlefield as it is. */
const boardPaid = (state: GameState, lib: CardLibrary, d: Derived, info: ManaAbilityInfo, field?: readonly Derived[]): readonly Derived[] | undefined =>
  (info.sacrificeSelf && (libraryFacts(lib).tapMade || hasTapBonus(lib)) ? (field ?? allChars(state, lib, 'battlefield')).filter((o) => o.id !== d.id) : field);

/**
 * The game as it is once the cost is paid and the mana is made (CR 605.3b), for what the conditions of effects on that mana ask: the source
 * tapped or gone, its counters, its controller's life and energy. Made only when such a condition is there to be asked. x: the X of the cost.
 */
function stateOnceMade(state: GameState, lib: CardLibrary, d: Derived, info: ManaAbilityInfo, x = 0): () => GameState {
  let made: GameState | undefined;
  return () => {
    if (made) return made;
    const obj = findObject(state, d.id);
    if (!obj) return state;
    const counters = { ...obj.counters };
    const add = (kind: string, n: number): void => { const now = (counters[kind] ?? 0) + n; if (now > 0) counters[kind] = now; else delete counters[kind]; };
    for (const c of info.removeCounters) add(c.kind, -c.n);
    for (const kind of info.x?.counters ?? []) add(kind, -x);
    const players = state.players.map((p) => (p.seat !== d.controller ? p : { ...p, life: p.life - info.life, ...(info.energy ? { counters: { ...p.counters, [ENERGY]: (p.counters[ENERGY] ?? 0) - info.energy } } : {}) }));
    const status = { ...obj.status, tapped: info.tap || (obj.status.tapped && !info.untap) };
    const now = (): GameState => ({ ...state, objects: { ...state.objects, [d.id]: { ...obj, counters: { ...counters }, status } }, players });
    // As many as really come there, after what changes how many do (CR 614.1a, 122.6), each asked with the rest of the cost paid by then, as carryOut pays it.
    for (const c of info.putCounters) add(c.kind, countersPut(now(), lib, d.id, c.kind, c.n, d.controller, true));
    made = now();
    if (info.sacrificeSelf) {
      const { [d.id]: _gone, ...objects } = made.objects;
      made = { ...made, objects, zones: { ...state.zones, battlefield: state.zones.battlefield.filter((id) => id !== d.id) } };
    }
    return made;
  };
}

/**
 * Whether any card of the game has such an ability at all: the battlefield is only searched when
 * one does. A library is frozen when it is made (library.ts), so this is a constant of it, worked
 * out once and never from the state of a game.
 */
function hasTapBonus(lib: CardLibrary): boolean {
  return libraryFacts(lib).tapBonus;
}

/**
 * "Whenever enchanted land is tapped for mana, its controller adds an additional {G}" and its kind
 * (CR 605.1b, 605.4a): the mana comes with the land's, so it is part of each choice the ability
 * offers, and payment counts it. It is the other permanent's mana: not snow, and no rider of the land's.
 * field: the characteristics of the battlefield, when the caller reads many lands and has them already.
 */
function addTapBonuses(state: GameState, lib: CardLibrary, d: Derived, info: ManaAbilityInfo, field?: readonly Derived[], paid?: () => GameState): void {
  for (const { rule, src, controller, source } of manaRules(state, lib, 'tapBonus', field, paid)) {
    if (!info.tap && !rule.anyWay) continue;
    const host = src ? findObject(state, src.id)?.attachedTo : undefined;
    if (rule.on === 'enchanted' ? !(host && 'obj' in host && host.obj === d.id) : rule.on !== 'each' && controller !== d.controller) continue;
    if (rule.filter ? !matchesFilter(rule.filter, d, { controller, source }) : rule.on !== 'yoursForC' && !d.types.includes('land')) continue;
    const color = rule.chosenColor && src ? chosenOf(src).color : undefined;
    if (rule.chosenColor && color === undefined) continue;
    const only = rule.on === 'yoursForC' ? 'C' : rule.on === 'enchanted' ? undefined : color;
    if (only !== undefined) {
      const made = info.options.filter((o) => o.length > 0);
      const inX = info.x?.made ? !Array.isArray(info.x.made.choices) || JSON.stringify(info.x.made.choices).includes('"' + only + '"') : false;
      if (!inX && !made.some((o) => o.includes(only))) continue;
      // How much of X is that mana is known too late for this.
      if (inX) { info.unsupported ??= 'only some of its mana has more added to it'; continue; }
    }
    if (rule.of !== undefined && !d.subtypes.includes(rule.of)) continue;
    const often = rule.each === undefined ? 1 : amountNow(state, lib, d, field ?? allChars(state, lib, 'battlefield'), { count: rule.each }) ?? 0;
    if (often === 0) continue;
    const producer = { source, snow: src?.supertypes.includes('snow') === true, ...(src ? madeBy(src) : {}) };
    const next = new Map<string, { made: ManaType[]; given: number[]; from: NonNullable<ManaAbilityInfo['bonusFrom']>[number] }>();
    info.options.forEach((o, k) => {
      if (o.length === 0) return;
      const given = info.given[k] ?? [];
      const from = info.bonusFrom?.[k] ?? [];
      // A way that makes none of that mana has nothing added to it.
      if (only !== undefined && !o.slice(0, o.length - from.length).includes(only)) { next.set(o.join(',') + '/' + given.join(',') + '/' + from.length, { made: o, given, from }); return; }
      const extras = rule.add === 'produced' && color !== undefined ? [[color]] : rule.add === 'produced' ? [...new Set(o.slice(0, o.length - from.length))].map((t) => [t]) : rule.add === 'anyColor' ? COLORS.map((t) => [t]) : rule.add === 'anyTwo' ? COLORS.flatMap((a, i) => COLORS.slice(i).map((b) => [a, b]))
        : [Array.from({ length: often }, () => (color === undefined ? rule.add as ManaType[] : [color])).flat()];
      for (const x of extras) next.set([...o, ...x].join(',') + '/' + given.join(',') + '/' + (from.length + x.length), { made: [...o, ...x], given, from: [...from, ...x.map(() => producer)] });
    });
    if (next.size === 0) continue;
    info.bonusFrom = [...next.values()].map((x) => x.from);
    info.options = [...next.values()].map((x) => x.made);
    info.given = [...next.values()].map((x) => x.given);
  }
}

// ---------------------------------------------------------------------------------------------
// Filters and spending restrictions (CR 106.6)
// ---------------------------------------------------------------------------------------------

const compare = (cmp: string, a: number, b: number): boolean =>
  cmp === '<' ? a < b : cmp === '<=' ? a <= b : cmp === '=' ? a === b : cmp === '>=' ? a >= b : cmp === '>' ? a > b : a !== b;

/**
 * Whether d fits the description. A deliberately small matcher for Stage 1 (types, subtypes,
 * supertypes, colors, numbers, name, keyword, token, commander); the fields that need the
 * ability's source or controller (controller, other, nameIsSelf) are checked only when ctx
 * gives them. Unknown fields are ignored, never a reason to refuse.
 */
export function matchesFilter(f: ObjectFilter, d: Derived, ctx: { controller?: Seat; source?: ObjId | null; attached?: (f: ObjectFilter, d: Derived) => boolean } = {}): boolean {
  if (f.types && !f.types.some((t) => d.types.includes(t))) return false;
  if (f.subtypes && !f.subtypes.some((s) => isOfSubtype(d, s, askedTypes(f)))) return false;
  if (f.allTypes && !f.allTypes.every((t) => d.types.includes(t))) return false;
  if (f.allSubtypes && !f.allSubtypes.every((s) => isOfSubtype(d, s, askedTypes(f)))) return false;
  if (f.supertypes && !f.supertypes.some((s) => d.supertypes.includes(s))) return false;
  if (f.colors && !f.colors.some((c) => d.colors.includes(c))) return false;
  if (f.colorless && d.colors.length > 0) return false;
  // "multicolored spells", "spells with three or more colors" (CR 105.2).
  if (f.colorCount && !({ '<': d.colors.length < f.colorCount[1], '<=': d.colors.length <= f.colorCount[1], '=': d.colors.length === f.colorCount[1], '>=': d.colors.length >= f.colorCount[1], '>': d.colors.length > f.colorCount[1], '!=': d.colors.length !== f.colorCount[1] })[f.colorCount[0]]) return false;
  // "a creature with a +1/+1 counter on it", "a damaged creature" (CR 122.1, 120.3).
  if (f.counters && !((n: number) => (f.counters?.n ? ({ '<': n < f.counters.n[1], '<=': n <= f.counters.n[1], '=': n === f.counters.n[1], '>=': n >= f.counters.n[1], '>': n > f.counters.n[1], '!=': n !== f.counters.n[1] })[f.counters.n[0]] : n >= 1))(countersOf(d.counters, f.counters.kind))) return false;
  if (f.damaged && d.damage <= 0) return false;
  // "a modified creature" (CR 700.9): what is attached is asked of who has the battlefield at hand (costs.ts).
  if (f.attached && ctx.attached && !ctx.attached(f, d)) return false;
  if (f.not && matchesFilter(f.not, d, ctx)) return false;
  // "Zombies and/or artifacts": one of the descriptions fits.
  if (f.anyOf && !f.anyOf.some((g) => matchesFilter(g, d, ctx))) return false;
  if (f.controller && ctx.controller !== undefined && f.controller !== 'any') {
    if ((f.controller === 'you') !== (d.controller === ctx.controller)) return false;
  }
  if (f.tapped !== undefined && d.tapped !== f.tapped) return false;
  if (f.other && ctx.source !== undefined && ctx.source !== null && d.id === ctx.source) return false;
  if (f.token !== undefined && (d.kind === 'token') !== f.token) return false;
  if (f.commander !== undefined && d.commander !== f.commander) return false;
  // "your commander" (CR 903.3): owned by the player who casts it.
  if (f.owner === 'thatPlayer') return false;
  if (f.owner === 'you' && d.owner !== (ctx.controller ?? d.controller)) return false;
  if (f.xCost && !d.manaCost.some((s) => s.kind === 'x')) return false;
  if (f.keyword && !hasKeyword(d, f.keyword)) return false;
  if (f.plain && d.abilities.length > 0) return false;
  if (f.power && (d.power === null || !compare(f.power[0], d.power, f.power[1]))) return false;
  if (f.toughness && (d.toughness === null || !compare(f.toughness[0], d.toughness, f.toughness[1]))) return false;
  if (f.manaValue && !compare(f.manaValue[0], d.manaValue, f.manaValue[1])) return false;
  if (f.nameIsSelf && ctx.source !== undefined && ctx.source !== null && d.id !== ctx.source) return false;
  // A chosen name is the same name however it was typed (as chosen.chosenFits and the other name filters have it).
  if (f.name !== undefined && d.name.toLowerCase() !== f.name.toLowerCase()) return false;
  return true;
}

/**
 * The fields of a description that maySpend can tell of a spell, or of an ability's source, with
 * nothing but its values. Any other field (one that needs the source, the battlefield or the turn)
 * is not understood there.
 */
const SPEND_FIELDS: ReadonlySet<string> = new Set([
  'types', 'subtypes', 'allTypes', 'allSubtypes', 'supertypes', 'colors', 'colorless', 'colorCount', 'not', 'token', 'commander',
  'keyword', 'plain', 'power', 'toughness', 'manaValue', 'name', 'owner', 'xCost', 'anyOf',
]);

/** Whether every field of f (and of what it excludes) is one maySpend can tell. */
function spendUnderstood(f: ObjectFilter): boolean {
  for (const [key, value] of Object.entries(f)) {
    if (value === undefined) continue;
    if (!SPEND_FIELDS.has(key)) return false;
  }
  return (f.not === undefined || spendUnderstood(f.not)) && (f.anyOf ?? []).every(spendUnderstood);
}

/**
 * A spending restriction as the mana carries it (CR 106.6): "of the chosen type" (color, name) is
 * what was chosen for the source as the mana was made (CR 607.2d, chosen.ts), written into the
 * description, so that the mana keeps it when its source leaves or its choice is changed. With no
 * such choice the field stays, and maySpend then lets the mana pay for nothing it describes.
 */
export function restrictionWith(r: SpendRestrictionIR, c: Chosen): SpendRestrictionIR {
  if (r.k === 'oneOf') return { ...r, of: r.of.map((x) => restrictionWith(x, c)) };
  if (r.k === 'manual' || r.k === 'xCosts' || r.k === 'notGeneric' || r.filter === undefined) return r;
  const fill = (f: ObjectFilter): ObjectFilter => {
    const out: ObjectFilter = { ...f };
    if (out.chosenType && out.subtypes === undefined && c.types !== undefined && c.types.length > 0) { delete out.chosenType; out.subtypes = [...c.types]; }
    if (out.chosenColor && out.colors === undefined && c.color !== undefined) { delete out.chosenColor; out.colors = [c.color]; }
    if (out.chosenName && out.name === undefined && c.name !== undefined) { delete out.chosenName; out.name = c.name; }
    if (out.not) out.not = fill(out.not);
    return out;
  };
  return { ...r, filter: fill(r.filter) };
}

/** Whether an ability is of the sort a cost change, or a spending restriction, names. */
export function isOfSort(ir: AbilityOf<'activated'>, sort: AbilitySort | 'turnUp' | 'classLevel' | undefined): boolean {
  switch (sort) {
    // A special action is no ability, though it is written as one (CR 116.2): only a change that names it means it.
    case undefined: return ir.special === undefined;
    case 'unlock': case 'plot': case 'foretell': return ir.special?.k === sort;
    // Turning a permanent face up for any cost (CR 116.2b), and gaining a level of a Class (CR 717.2).
    case 'turnUp': return ir.special?.k === 'turnUp';
    case 'classLevel': { const first = ir.effect.steps[0]; return first?.op === 'designate' && /^level\d/.test(first.as); }
    // CR 702.37b: a megamorph cost is a morph cost; a disguise cost is not.
    case 'morph': return ir.special?.k === 'turnUp' && /\((?:mega)?morph\b/.test(ir.span.text);
    case 'cycling': return ir.cost.parts.some((p) => p.k === 'discard' && p.cycling === true);
    case 'equip': return isEquip(ir);
    case 'exhaust': return ir.exhaust === true;
    case 'boast': return ir.called === 'boast';
    case 'powerUp': return ir.powerUp === true;
    case 'loyalty': return ir.loyalty !== undefined;
    case 'ninjutsu': return (ir.shown === true || ir.zone === 'command') && /^(?:commander )?ninjutsu\b/i.test(ir.span.text);
  }
}

/** What a permanent was as it made mana, kept on the mana (CR 106.3): it may be gone, or another thing, by the time it is spent. */
export type MadeBy = Pick<ManaUnit, 'artifact' | 'treasure' | 'creature' | 'basicLand'>;
export const madeBy = (d: Derived): MadeBy => ({
  ...(d.types.includes('artifact') ? { artifact: true as const } : {}), ...(d.subtypes.includes('Treasure') ? { treasure: true as const } : {}),
  ...(d.types.includes('creature') ? { creature: true as const } : {}), ...(d.types.includes('land') && d.supertypes.includes('basic') ? { basicLand: true as const } : {}),
});

/** What a payment is for: the object on the stack and the thing it counts as for a restriction. */
export interface PayTarget { kind: 'spell' | 'ability'; d: Derived | null; /** "Spend only mana produced by creatures to cast ~." */ madeOnly?: (MadeOnly | 'nothing')[]; /** An ability with {X} in its activation cost. */ xCost?: boolean; /** The zone a spell is cast from. */ from?: ZoneName | null; /** The spell is kicked (CR 702.33d). */ kicked?: boolean; /** The ability, or the special action written as one. */ ir?: AbilityOf<'activated'>; /** Cast for its disturb cost (CR 702.146a). */ disturb?: boolean }

/** Whether it is an equip ability. */
export const isEquip = (ir: AbilityOf<'activated'>): boolean => /^equip\b/i.test(ir.span.text) && ir.effect.steps[0]?.op === 'attach';

/** Whether a spell was cast for its disturb cost: the back face of a card that has it, from a graveyard (CR 702.146a). */
const isDisturbed = (state: GameState, lib: CardLibrary, obj: GameObject): boolean => obj.face === 'back' && obj.stack?.castFrom === 'graveyard' && disturbCost(state, lib, obj) !== null;

/** The target for forObj: a spell is itself, an ability is its source as it was (CR 113.7a). null: not known. */
export function payTargetOf(state: GameState, lib: CardLibrary, forObj: ObjId | null): PayTarget | null {
  if (forObj === null) return null;
  const obj = findObject(state, forObj);
  if (!obj) return null;
  if (obj.stack && obj.stack.kind !== 'spell') {
    const ir = obj.stack.ability;
    return { kind: 'ability', d: obj.stack.sourceLki, xCost: ir?.kind === 'activated' && (ir.cost.mana ?? []).some((s) => s.kind === 'x'), ...(ir?.kind === 'activated' ? { ir } : {}) };
  }
  const d = obj.kind === 'ability' ? null : chars(state, lib, forObj);
  const madeOnly = (d?.abilities ?? []).flatMap((a) => (a.ir.kind === 'static' ? a.ir.mods.flatMap((m) => ('rule' in m && m.rule.k === 'paidWithManaOf' ? [m.rule.made] : [])) : []));
  if (obj.stack?.way?.alt?.madeOnly) madeOnly.push(obj.stack.way.alt.madeOnly);
  return { kind: 'spell', d, ...(madeOnly.length > 0 ? { madeOnly } : {}), from: obj.stack?.castFrom ?? null, kicked: wasKicked(obj), disturb: isDisturbed(state, lib, obj) };
}

/**
 * Whether this unit may be spent on target (CR 106.6). Unrestricted mana always may. A
 * restriction the engine cannot read ('manual') is shown to the player, not enforced. With no
 * target (a cost not tied to a stack object) only unrestricted and manual mana may be spent.
 */
export function maySpend(unit: ManaUnit, target: PayTarget | null): boolean {
  // (Mana a fix added came from nothing: the players answer for it.)
  if (target?.madeOnly?.some((k) => k === 'nothing' || (unit.source !== null && unit[k] !== true))) return false;
  const r = unit.restriction;
  if (r === null || r.k === 'manual' || r.k === 'notGeneric') return true;
  if (r.k === 'oneOf') return r.of.some((x) => maySpend({ ...unit, restriction: x }, target));
  if (target === null) return r.k === 'notSpells' || (r.k === 'spellsOrAbilities' && r.anyCost === true);
  // A description with a part that cannot be told here fits nothing: what the engine cannot check must
  // not let the mana pay for more than its text allows (CR 106.6). The players can add mana with a fix.
  const fits = (filter: ObjectFilter | undefined): boolean => filter === undefined || (target.d !== null && spendUnderstood(filter) && matchesFilter(filter, target.d));
  if (r.k === 'xCosts') return target.kind === 'ability' ? target.xCost === true : target.d !== null && target.d.manaCost.some((s) => s.kind === 'x');
  if (r.k === 'notSpells') return target.kind !== 'spell' || (r.from !== undefined && target.from !== r.from) || (target.d !== null && r.filter !== undefined && spendUnderstood(r.filter) && !matchesFilter(r.filter, target.d));
  if (r.k === 'spells') return target.kind === 'spell' && fits(r.filter) && (!r.disturb || target.disturb === true) && (!r.faceDown || target.d?.faceDown === true) && (!r.elsewhere || (target.from !== undefined && target.from !== null && target.from !== 'hand')) && (!r.kicked || target.kicked === true) && (r.from === undefined || target.from === r.from) && (!r.notOwned || (target.d !== null && target.d.owner !== target.d.controller));
  // A special action is no ability (CR 116.2): only a restriction that names it lets its mana pay for it.
  if (r.k === 'abilities') return target.kind === 'ability' && fits(r.filter) && (target.ir === undefined ? r.sort === undefined : isOfSort(target.ir, r.sort));
  if (target.ir?.special) return false;
  // "to cast artifact spells or activate abilities": the abilities may be anything's.
  if (r.anyAbility && target.kind === 'ability') return true;
  return fits(r.filter);
}

// ---------------------------------------------------------------------------------------------
// Activating
// ---------------------------------------------------------------------------------------------

/** Whether the creature may use {T} or {Q} (CR 302.6). */
export function sickForTap(state: GameState, obj: GameObject, d: Derived, lib: CardLibrary): boolean {
  return d.types.includes('creature') && !hasKeyword(d, 'haste') && isSummoningSick(state, obj)
    // "You may activate abilities of creatures you control as though those creatures had haste."
    && !(libraryFacts(lib).activatesHasty && hasRuleOfOwn(state, ruleBoard(state, lib), 'activatesHasty', d));
}

/**
 * Whether seat could activate this ability now, ignoring timing (priority): the source's
 * condition (CR 605.1, 302.6, 118.3). On success gives what the caller needs.
 */
export function checkActivation(state: GameState, lib: CardLibrary, seat: Seat, id: ObjId, index: number, field?: readonly Derived[]): { ok: true; obj: GameObject; d: Derived; info: ManaAbilityInfo } | Refusal {
  const obj = findObject(state, id);
  if (!obj || obj.zone !== 'battlefield') return refuse('That is not on the battlefield.');
  if (controllerOf(state, lib, obj) !== seat) return refuse('You do not control that.');
  const d = chars(state, lib, id);
  const info = readManaAbility(state, lib, d, index, field);
  if (!info) return refuse(d.name + ' has no mana ability with that number.');
  if (info.unsupported) return refuse('This mana ability asks more than a payment can (' + info.unsupported + '): activate it when you have priority, before you pay.');
  if (info.tap && obj.status.tapped) return refuse(d.name + ' is already tapped.');
  if (info.untap && !obj.status.tapped) return refuse(d.name + ' is not tapped.');
  if ((info.tap || info.untap) && sickForTap(state, obj, d, lib)) return refuse(d.name + ' came under your control this turn, so it cannot use {T} yet.');
  if (info.oncePerTurn && obj.usedAbilities.includes(index)) return refuse('That ability was already used this turn.');
  // CR 602.5b: "Activate only during combat", "only twice each turn", "only if ..." hold for mana abilities too (CR 605.1a).
  const ir = d.abilities[index]?.ir;
  if (ir && ir.kind === 'activated') {
    const limit = activationLimitProblem(state, ir, index, obj.usedAbilities);
    if (limit !== null) return refuse(limit);
    if (ir.cond && condition(state, lib, ir.cond, { controller: seat, source: id }) === false) return refuse('That ability cannot be activated now: its condition does not hold.');
  }
  if (info.life > 0 && info.life > playerOf(state, seat).life) return refuse('You do not have enough life.');
  // CR 602.5, 605.1a, 101.2: rules in force about activating, paying life (CR 119.8) and sacrificing (CR 614.17b).
  const banned = activateForbidden(state, lib, seat, d, true, false, ir?.kind === 'activated' ? ir : undefined);
  if (banned !== null) return refuse(banned);
  if (info.life > 0 && lifeLocked(state, lib, seat, 'lose', 'payment')) return refuse("Your life total can't change, so you can't pay life.");
  if (info.life > 0 && lifeBarred(state, lib, true)) return refuse(LIFE_BARRED);
  if (info.sacrificeSelf && sacrificeBarred(state, lib, id)) return refuse(d.name + " can't be sacrificed to activate an ability.");
  if (info.mana && poolFor(state, lib, seat, info.mana, d, info.life) === null) return refuse(d.name + ' costs mana to use: add that mana to your pool first.');
  if (info.energy !== undefined && info.energy > energyOf(state, seat)) return refuse(NO_ENERGY);
  if (info.mill !== undefined && zoneList(state, 'library', seat).length < info.mill) return refuse('There are not that many cards to mill.');
  if (info.sacrificeSelf && cantBeSacrificed(state, lib, id)) return refuse(d.name + " can't be sacrificed.");
  for (const c of info.removeCounters) if ((obj.counters[c.kind] ?? 0) < c.n) return refuse(d.name + ' does not have enough ' + c.kind + ' counters.');
  // CR 118.3, 101.2: counters that can't be removed can't pay for anything.
  for (const kind of [...info.removeCounters.map((c) => c.kind), ...(info.x?.counters ?? [])]) if (counterStays(state, lib, id, kind)) return refuse('The ' + kind + ' counters on ' + d.name + " can't be removed.");
  for (const c of info.putCounters) if (countersForbidden(state, lib, { obj: id }, c.kind)) return refuse('No ' + c.kind + ' counters can be put on ' + d.name + '.');
  if (info.x && xMax(obj, info) < 1) return refuse(d.name + ' has no ' + (info.x.counters[0] ?? '') + ' counters to remove.');
  return { ok: true, obj, d, info };
}

/** Which units of the pool pay this mana for an ability of d, those that may be spent on little else first, then colorless and then the most plentiful kind first; null when they cannot. Mana that may only be spent on something else is left alone (CR 106.6). */
function poolFor(state: GameState, lib: CardLibrary, seat: Seat, cost: readonly CostSymbol[], d: Derived, taken: number): { units: number[]; life: number } | null {
  const pool = playerOf(state, seat).pool;
  const many = (t: ManaType): number => (t === 'C' ? 99 : pool.filter((u) => u.type === t).length);
  const free = pool.map((u, i) => ({ u, i })).filter((x) => maySpend(x.u, { kind: 'ability', d })).sort((a, b) => Number(a.u.restriction === null) - Number(b.u.restriction === null) || many(b.u.type) - many(a.u.type) || a.i - b.i);
  // Life only where a rule lets a symbol be paid with it, and the mana is not there (CR 119.4).
  for (const req of requirementsOf(asPaid(state, lib, seat, { kind: 'ability', d }, cost), 0, free.some((x) => x.u.restriction?.k === 'notGeneric'))) {
    if (req.life > 0 && (req.life + taken > playerOf(state, seat).life || lifeLocked(state, lib, seat, 'lose', 'payment') || lifeBarred(state, lib, true))) continue;
    const used = assignUnits(req, free.map((x) => x.u));
    if (used !== null) return { units: used.map((k) => (free[k] as { i: number }).i), life: req.life };
  }
  return null;
}

/** The most X can be for an ability whose cost removes X counters: the counters there are, less those the rest of the cost takes (CR 107.3, 118.3). */
export function xMax(obj: GameObject, info: ManaAbilityInfo): number {
  if (!info.x) return 0;
  const fixed = (kind: string): number => info.removeCounters.filter((c) => c.kind === kind).reduce((a, c) => a + c.n, 0);
  const share = (kind: string): number => info.x?.counters.filter((k) => k === kind).length ?? 1;
  return Math.max(0, Math.min(...info.x.counters.map((kind) => Math.floor(((obj.counters[kind] ?? 0) - fixed(kind)) / share(kind)))));
}

/** The index in info.options a choice names; refuses when it is needed and missing or out of range. */
export function pickOption(info: ManaAbilityInfo, choice: number | null): number | Refusal {
  if (choice === null) return info.options.length === 1 ? 0 : refuse('Choose which mana this ability adds.');
  if (!Number.isInteger(choice) || choice < 0 || choice >= info.options.length) return refuse('That is not one of the choices this ability offers.');
  return choice;
}

/** The index of the option that adds exactly these types (in any order), or -1. */
export function optionFor(info: ManaAbilityInfo, produce: readonly ManaType[]): number {
  const key = [...produce].sort().join('');
  return info.options.findIndex((o) => [...o].sort().join('') === key);
}

/** The mana one activation adds, without adding it. */
export function unitsOf(d: Derived, info: ManaAbilityInfo, option: number): ManaUnit[] {
  const snow = d.supertypes.includes('snow');
  const made = info.options[option] as ManaType[];
  // The units another permanent adds (addTapBonuses) are last, and plain.
  const own = made.length - (info.bonusFrom?.[option]?.length ?? 0);
  const from = madeBy(d);
  const added = (type: ManaType, i: number): ManaUnit => {
    const by = info.bonusFrom?.[option]?.[i - own];
    return { type, snow: false, ...by, source: by?.source ?? d.id, restriction: null };
  };
  return made.map((type, i) => (i >= own ? added(type, i) : {
    type, snow, source: d.id, ...from, restriction: info.restriction === null ? null : clone(info.restriction), ...(info.keep ? { keep: info.keep } : {}),
    ...(info.whenSpent ? { whenSpent: clone(info.whenSpent) } : {}),
  }));
}

const CHANCE: readonly string[] = ['coin', 'roll', 'random'];

/**
 * Activates without the timing check: payment calls this while the 'pay' prompt is answered
 * (the prompt is already gone by then). CR 605.3b: resolves at once.
 */
export function activateNow(state: GameState, lib: CardLibrary, seat: Seat, id: ObjId, index: number, choice: number | null, paying = true): Outcome {
  const checked = checkActivation(state, lib, seat, id, index);
  if (!checked.ok) return checked;
  single(state, id);   // One out of a swarm (swarm.ts).
  const { obj, d, info } = checked;
  if (info.x) return refuse(d.name + ' asks for X: activate it yourself, before you pay.');
  const option = pickOption(info, choice);
  if (typeof option !== 'number') return option;
  if (paying && info.rider) {
    // The payment has the game to itself: a rider that would ask somebody something is found out on a copy.
    const trial = clone(state);
    const before = trial.agenda.length;
    const pending = trial.pending;
    const there = findObject(trial, id);
    if (there) carryOut(trial, lib, seat, there, d, info, index, unitsOf(d, info, option), info.given[option] ?? [], 0, paying);
    if (trial.agenda.length !== before || trial.pending !== pending) return refuse(d.name + ' asks a question as it adds its mana. Cancel, activate it first, then pay with the mana.');
    // What chance decides (a coin, a card discarded at random) must not be seen first and then taken back with the spell (CR 734.1).
    if (state.casting !== null && trial.events.some((ev) => ev.seq > (state.events.at(-1)?.seq ?? 0) && CHANCE.includes(ev.e.k))) return refuse(d.name + ' leaves something to chance as it adds its mana. Cancel, activate it first, then pay with the mana.');
  }
  carryOut(state, lib, seat, obj, d, info, index, unitsOf(d, info, option), info.given[option] ?? [], 0, paying);
  return { ok: true };
}

/** Pays the cost of a mana ability and adds its mana (CR 605.3b). given: the places among the units of what a chosen player gets. x: the X of its cost, 0 when it has none. */
function carryOut(state: GameState, lib: CardLibrary, seat: Seat, obj: GameObject, d: Derived, info: ManaAbilityInfo, index: number, units: ManaUnit[], given: readonly number[], x: number, paying = false): void {
  const id = obj.id;
  // Costs (CR 602.2b, 118.3), then the mana.
  const spending = info.mana ? poolFor(state, lib, seat, info.mana, d, info.life) : null;
  noteSource(state, seat, d);
  if (spending) { const p = playerOf(state, seat); p.pool = p.pool.filter((_u, i) => !spending.units.includes(i)); }
  if (info.tap) { obj.status.tapped = true; emit(state, 'public', { k: 'tap', obj: id }); }
  if (info.untap) { obj.status.tapped = false; emit(state, 'public', { k: 'untap', obj: id }); }
  const ir = d.abilities[index]?.ir;
  // Once a turn, or so many times a turn (restrictions.ts counts the entries).
  if (info.oncePerTurn || (ir?.kind === 'activated' && (ir.perTurn !== undefined || asksHowOften(ir)))) obj.usedAbilities.push(index);
  const life = info.life + (spending?.life ?? 0);
  if (life > 0) {
    playerOf(state, seat).life -= life;
    emit(state, 'public', { k: 'life', seat, delta: -life, cause: 'payment' });
  }
  payEnergy(state, seat, info.energy ?? 0);
  for (const c of [...info.removeCounters, ...(x > 0 ? (info.x?.counters ?? []).map((kind) => ({ kind, n: x })) : [])]) {
    const left = (obj.counters[c.kind] ?? 0) - c.n;
    if (left > 0) obj.counters[c.kind] = left; else delete obj.counters[c.kind];
    emit(state, 'public', { k: 'counters', on: { obj: id }, kind: c.kind, delta: -c.n, by: seat });
  }
  if (info.exert) exert(state, seat, id);
  const milled = millForCost(state, lib, seat, info.mill ?? 0);
  if (milled > 0) moveObjects(state, lib, zoneList(state, 'library', seat).slice(-milled).reverse().map((c) => makeMoveRequest(c, 'graveyard', 'mill')));
  for (const c of info.putCounters) putCounters(state, lib, id, c.kind, c.n, seat, 0, undefined, true);
  if (info.sacrificeSelf) moveObject(state, lib, makeMoveRequest(id, 'graveyard', 'sacrifice'));
  // "A player of your choice adds {C}": asked at once, except while paying, where only the payer's pool is any use.
  let mine = units;
  const handed = given.length > 0 && !paying && !payingNow(state, seat);
  if (handed) {
    const theirs = units.filter((_, i) => given.includes(i));
    mine = units.filter((_, i) => !given.includes(i));
    // The one activation is told with the mana of the player who activates it, or with this when they get none.
    pushTask(state, { k: 'custom', module: 'mana', name: TO_TASK, stage: 0, memo: { seat, obj: id, units: theirs as unknown as Json, ...(mine.length === 0 ? { act: true, tap: info.tap } : {}) } });
  }
  // Also when it adds nothing ("for each Elf you control"): the ability was activated (CR 602.2, 605.1a).
  if (mine.length > 0 || !handed) {
    addMana(state, seat, mine);
    emit(state, 'public', { k: 'mana', seat, source: id, added: mine.map((u) => u.type), activated: true, ...(info.tap ? { tapped: true as const } : {}) });
  }
  if (info.rider && ir?.kind === 'activated') runRider(state, lib, seat, d, index, ir, info.rider, x);
}

/**
 * Whether a mana ability is activated step by step, as any other ability is (casting.ts): its cost or
 * its mana needs questions this module does not ask, or it is worth activating for its rider alone and
 * its cost has mana to be made. It still resolves at once, without the stack (CR 605.3b; stack.ts),
 * but only with priority: the questions of a payment under way leave no room for its own.
 */
export function slowMana(state: GameState, lib: CardLibrary, d: Derived, index: number): boolean {
  const info = readManaAbility(state, lib, d, index);
  return info !== null && (info.unsupported !== null || (info.rider !== undefined && info.mana !== undefined));
}

const TO_TASK = 'manaTo';

/** Asks which player gets the mana an activation made, then gives it to them. */
function runTo(state: GameState, t: TaskOfCustom): void {
  const memo = t.memo as unknown as { seat: Seat; obj: ObjId; units: ManaUnit[]; act?: boolean; tap?: boolean };
  const seats = state.players.filter((p) => p.status === 'playing').map((p) => p.seat);
  if (t.stage === 0) {
    ask(state, makePrompt(state, { seat: memo.seat, for: memo.obj, title: 'choosing who gets the mana', body: { k: 'choosePlayer', options: seats, text: 'Which player adds the mana?' }, default: { k: 'choosePlayer', seat: memo.seat } }), { ...t, stage: 1 });
    return;
  }
  const a = takeAnswers(state).answers[0];
  const to = a?.k === 'choosePlayer' && seats.includes(a.seat) ? a.seat : memo.seat;
  addMana(state, to, memo.units);
  emit(state, 'public', { k: 'mana', seat: to, source: memo.obj, added: memo.units.map((u) => u.type), ...(to === memo.seat ? {} : { by: memo.seat }), ...(memo.act ? { activated: true as const } : {}), ...(memo.act && memo.tap ? { tapped: true as const } : {}) });
}

// ---------------------------------------------------------------------------------------------
// A mana ability with X in its cost (CR 107.3, 605.3)
// ---------------------------------------------------------------------------------------------

const X_TASK = 'xMana';
const sym = (o: readonly ManaType[]): string => o.map((t) => '{' + t + '}').join('');

/**
 * The task of an X mana ability: asks for X (from 0 to what the cost allows), then for what the
 * mana is (one of the choices, or for "any combination" how many of each, choice by choice; the
 * last takes the rest), then pays and adds it at once (CR 605.3b). memo: seat, obj, ability, x
 * (null until answered) and picked (how many of each choice so far). An odd stage has an answer
 * to take; run one stage back it asks the same question again (the stage rule, agenda.ts).
 */
export function runTask(state: GameState, lib: CardLibrary, t: Task): void {
  if (t.k === 'custom' && t.name === TO_TASK) { runTo(state, t); return; }
  if (t.k !== 'custom' || t.name !== X_TASK) throw new Error('mana: no such task');
  const memo = { ...t.memo } as { seat: Seat; obj: ObjId; ability: number; x: number | null; picked: number[]; added?: boolean };
  const answer = t.stage % 2 === 1 ? takeAnswers(state).answers[0] : undefined;
  const checked = checkActivation(state, lib, memo.seat, memo.obj, memo.ability);
  // The source left or changed while X was being chosen (a fix): nothing is paid, nothing is added.
  if (!checked.ok || !checked.info.x) return;
  const { obj, d, info } = checked;
  const max = xMax(obj, info);
  const made = info.x?.made ?? null;
  const picked = [...(memo.picked ?? [])];
  let x = memo.x;
  let way: number | null = null;
  const left = (): number => (x ?? 0) - picked.reduce((a, b) => a + b, 0);
  // Fewer counters than when X was chosen (a fix): X is what can still be paid, and what was allotted of the
  // larger X is asked again (CR 107.3a, 118.3), so that no more mana is added than counters are removed.
  const less = x !== null && x > max;
  if (less) { x = max; picked.length = 0; }
  if (answer !== undefined) {
    const n = answer.k === 'chooseNumber' ? Math.floor(answer.n) : answer.k === 'modes' ? answer.modes[0] ?? 0 : 0;
    if (x === null) x = Math.max(0, Math.min(max, n));
    // What other permanents add to it, chosen last (and again where X is less than it was).
    else if (memo.added) { if (!less) way = n; }
    // (An amount answered of the larger X is not kept: the question comes again.)
    else if (made?.combination) { if (!less) picked.push(Math.max(0, Math.min(left(), n))); }
    // "X mana of any one color": the choice named is all of it.
    else if (made) { for (let i = 0; i < made.choices.length; i++) picked[i] = i === Math.max(0, Math.min(made.choices.length - 1, n)) ? x : 0; }
  }
  const stage = t.stage % 2 === 1 ? t.stage + 1 : t.stage;
  const again = (added = false): Task => ({ ...t, stage: stage + 1, memo: { ...memo, x, picked, added } });
  if (x === null) {
    ask(state, makePrompt(state, {
      seat: memo.seat, for: obj.id, title: 'choosing a value for X',
      body: { k: 'chooseNumber', min: 0, max, text: d.name + ': how much is X? ' + ownWords(d.abilities[memo.ability]?.ir.span.text ?? '', d) },
      default: { k: 'chooseNumber', n: max },
    }), again());
    return;
  }
  x = Math.min(x, max);
  let ways: { made: ManaType[]; given: number[] }[] = [{ made: [], given: info.given[0] ?? [] }];
  /** What becomes of that mana where the source is tapped for it, asked with X paid (CR 106.12b, 605.3b). */
  const tapped = (made: ManaType[], given: number[]): typeof ways => { const all = info.tap ? tappedFor(state, lib, d, made, given, boardPaid(state, lib, d, info), stateOnceMade(state, lib, d, info, x ?? 0)) : []; return all.length > 0 ? all : [{ made, given }]; };
  if (made && made.choices.length > 0 && x > 0) {
    const options = made.choices;
    if (options.length === 1) picked[0] = x;
    else if (made.combination) {
      while (picked.length < options.length - 1 && left() === 0) picked.push(0);
      if (picked.length < options.length - 1) {
        const i = picked.length;
        const so = picked.flatMap((k, j) => (k > 0 ? [k + ' ' + sym(options[j] as ManaType[])] : []));
        ask(state, makePrompt(state, {
          seat: memo.seat, for: obj.id, title: 'choosing which mana to add',
          body: {
            k: 'chooseNumber', min: 0, max: left(),
            text: 'Adding ' + x + ' mana in any combination' + (so.length > 0 ? ' (so far ' + so.join(', ') + ')' : '') + ': how many of the ' + left() + ' left are ' + sym(options[i] as ManaType[]) + '? Next: ' + options.slice(i + 1).map(sym).join(', ') + '.',
          },
          default: { k: 'chooseNumber', n: left() },
        }), again());
        return;
      }
      if (picked.length < options.length) picked.push(left());
    } else if (picked.length === 0) {
      ask(state, makePrompt(state, {
        seat: memo.seat, for: obj.id, title: 'choosing which mana to add',
        body: { k: 'modes', min: 1, max: 1, texts: options.map((o) => 'Add ' + Array.from({ length: x ?? 0 }, () => sym(o)).join('')) },
        default: { k: 'modes', modes: [0] },
      }), again());
      return;
    }
    // (What the cost paid makes of it may leave a choice that could not be seen before: it is asked below.)
    ways = tapped(options.flatMap((o, j) => Array.from({ length: picked[j] ?? 0 }, () => o).flat()), info.given[0] ?? []);
  } else if (!made) {
    // The amount does not depend on X ("Remove X counters: Add {C}"): the one thing it adds.
    ways = tapped(info.x?.plain?.made ?? [], info.x?.plain?.given ?? []);
  }
  // Built as any other ability's mana is, with what other permanents add to it (CR 605.4a).
  const full: ManaAbilityInfo = { ...info, options: ways.map((w) => w.made), given: ways.map((w) => w.given), bonusFrom: [] };
  if (hasTapBonus(lib)) addTapBonuses(state, lib, d, full, boardPaid(state, lib, d, info), stateOnceMade(state, lib, d, info, x ?? 0));
  // "An additional two mana in any combination of colors": whoever adds it says which (CR 106.1a), as where the amount is known from the start.
  if (full.options.length > 1 && way === null) {
    ask(state, makePrompt(state, {
      seat: memo.seat, for: obj.id, title: 'choosing which mana to add',
      body: { k: 'modes', min: 1, max: 1, texts: full.options.map((o) => 'Add ' + sym(o)) },
      default: { k: 'modes', modes: [0] },
    }), again(true));
    return;
  }
  const at = Math.max(0, Math.min(full.options.length - 1, way ?? 0));
  const units = unitsOf(d, full, at);
  carryOut(state, lib, memo.seat, obj, d, info, memo.ability, units, full.given[at] ?? [], x);
}

/**
 * The creatures that the attack being paid for taps (CR 508.1f, 702.154a): they make no mana for its cost. As they are now, which is
 * how it is paid (combat.ts payToAttack): a fix may have given one vigilance, or taken it away, while the payment waits.
 */
export function tappedForAttack(state: GameState, lib: CardLibrary): readonly ObjId[] {
  const t = state.agenda.at(-1);
  if (t?.k !== 'declareAttackers' || !Array.isArray(t.memo.exclude) || !Array.isArray(t.memo.attacks)) return [];
  const attack = (t.memo.attacks as unknown as { id: ObjId }[]).map((a) => a.id);
  const others = (t.memo.exclude as ObjId[]).filter((id) => !attack.includes(id));   // tapped to enlist
  return [...attack.filter((id) => findObject(state, id)?.zone === 'battlefield' && tapsToAttack(chars(state, lib, id).keywords)), ...others];
}
/** The game as it is when that attack is paid for: its attackers have tapped (CR 508.1f comes before 508.1h-j). Only to look at; the game itself while no attack is. */
export function paidAttackView(state: GameState, lib: CardLibrary): GameState {
  const t = state.agenda.at(-1);
  if (t?.k !== 'declareAttackers' || !Array.isArray(t.memo.attacks)) return state;
  const attack = (t.memo.attacks as unknown as { id: ObjId }[]).map((a) => a.id);
  const objects = { ...state.objects };
  // (A creature that is tapped to enlist is so only once the attack is paid for.)
  for (const id of tappedForAttack(state, lib)) { const o = objects[id]; if (o && attack.includes(id)) objects[id] = { ...o, status: { ...o.status, tapped: true } }; }
  return { ...state, objects };
}
export const TAPPED_FOR_ATTACK = ' is being tapped for the attack: it makes no mana for its cost.';

/** Whether seat has a 'pay' prompt open (CR 605.3a). */
function payingNow(state: GameState, seat: Seat): boolean {
  const group = state.pending;
  return group !== null && group.prompts.some((p, i) => group.answers[i] === null && p.seat === seat && p.body.k === 'pay');
}

export function activateManaAbility(state: GameState, lib: CardLibrary, seat: Seat, obj: ObjId, ability: number, choice: number | null): Outcome {
  if (state.turn.priority !== seat && !payingNow(state, seat)) return refuse('You can activate a mana ability when you have priority or are paying a cost.');
  const checked = checkActivation(state, lib, seat, obj, ability);
  if (checked.ok && (checked.info.tap || checked.info.untap) && tappedForAttack(state, lib).includes(obj)) return refuse(checked.d.name + TAPPED_FOR_ATTACK);
  if (checked.ok && checked.info.x) {
    // CR 107.3a: X is announced as the ability is activated. The question needs the game to itself.
    if (payingNow(state, seat)) return refuse(checked.d.name + ' asks for X. Cancel, activate it first, then pay with the mana.');
    pushTask(state, { k: 'custom', module: 'mana', name: X_TASK, stage: 0, memo: { seat, obj, ability, x: null, picked: [] } });
    return { ok: true };
  }
  return activateNow(state, lib, seat, obj, ability, choice, payingNow(state, seat));
}

// ---------------------------------------------------------------------------------------------
// What could be activated
// ---------------------------------------------------------------------------------------------

/** A ManaSource with what the planner also needs. */
export interface ManaSourceDetail extends ManaSource {
  snow: boolean;
  creature: boolean;
  made: MadeBy;
  /** For each of produces: who made the last units of it, those other permanents add (ManaAbilityInfo bonusFrom). None of that is under restriction. */
  bonus: NonNullable<ManaAbilityInfo['bonusFrom']>;
  restriction: SpendRestrictionIR | null;
  tap: boolean;
  life: number;
  /** The life its rider takes (manaRider.ts), and whether it has one at all. */
  riderLife: number;
  rider: boolean;
  /** Whether a payment may set its rider off by itself. */
  plain: boolean;
  /** Whether paying the cost itself takes more than tapping. */
  dear: boolean;
  /** Whether one use sacrifices it, and how many cards it mills. */
  sacrifice: boolean;
  mill: number;
  /** The counters one use takes off it. */
  takes: { kind: string; n: number }[];
  /** How often it can be activated now, one after the other: more than once only when it takes nothing but counters, or nothing but life (which never plans the last of it). */
  times: number;
}

export function manaSourcesDetailed(state: GameState, lib: CardLibrary, seat: Seat): ManaSourceDetail[] {
  // Every card a player holds is tried against the same lands: read once for all of them (asking.ts).
  return once(state, lib, 'manaSources ' + seat, () => manaSourcesNow(state, lib, seat));
}

function manaSourcesNow(state: GameState, lib: CardLibrary, seat: Seat): ManaSourceDetail[] {
  const found: ManaSourceDetail[] = [];
  // One reading of the battlefield serves every land's "tapped for mana" additions (addTapBonuses).
  const field = allChars(state, lib, 'battlefield');
  for (const d of field) {
    if (d.controller !== seat) continue;
    d.abilities.forEach((a, index) => {
      const checked = checkActivation(state, lib, seat, d.id, index, field);
      if (!checked.ok) return;
      const { info } = checked;
      // An ability that asks for X or for mana is not something a payment can tap by itself (xManaSources, paidManaSources).
      // Energy is one store for all of them, and whether to spend it is the player's to say: never planned either.
      if (info.x || info.mana || info.energy) return;
      const produces = info.options.filter((o) => o.length > 0);
      if (produces.length === 0) return;
      const dear = info.sacrificeSelf || info.life > 0 || info.removeCounters.length > 0 || info.putCounters.length > 0 || info.mill !== undefined || info.exert === true;
      const { ir } = a;
      const again = (info.removeCounters.length > 0) !== (info.life > 0) && !(info.tap || info.untap || info.sacrificeSelf || info.oncePerTurn) && info.putCounters.length === 0 && info.mill === undefined
        && info.rider === undefined && !(ir.kind === 'activated' && ir.perTurn !== undefined);
      const held = findObject(state, d.id)?.counters ?? {};
      found.push({
        times: again && info.life > 0 ? Math.max(1, Math.floor((playerOf(state, seat).life - 1) / info.life)) : again ? Math.max(1, Math.min(...info.removeCounters.map((c) => Math.floor((held[c.kind] ?? 0) / Math.max(1, c.n))))) : 1,
        source: d.id, ability: index, produces, takes: info.removeCounters, sacrifice: info.sacrificeSelf, mill: info.mill ?? 0,
        costly: dear || info.rider !== undefined, dear, rider: info.rider !== undefined, riderLife: info.riderLife ?? 0, plain: plainRider(info.rider ?? []),
        isLand: d.types.includes('land'),
        snow: d.supertypes.includes('snow'), creature: d.types.includes('creature'), made: madeBy(d), bonus: info.options.flatMap((o, k) => (o.length > 0 ? [info.bonusFrom?.[k] ?? []] : [])),
        restriction: info.restriction, tap: info.tap || info.untap, life: info.life,
      });
    });
  }
  return found;
}

/** The mana abilities with X in their cost that seat could activate now (CR 107.3, 605): offered with priority only. */
export function xManaSources(state: GameState, lib: CardLibrary, seat: Seat): { source: ObjId; ability: number; text: string }[] {
  const found: { source: ObjId; ability: number; text: string }[] = [];
  for (const d of allChars(state, lib, 'battlefield')) {
    if (d.controller !== seat) continue;
    d.abilities.forEach((a, index) => {
      if (a.ir.kind !== 'activated' || !a.ir.mana) return;
      const checked = checkActivation(state, lib, seat, d.id, index);
      if (checked.ok && checked.info.x) found.push({ source: d.id, ability: index, text: ownWords(a.ir.span.text, d) });
    });
  }
  return found;
}

/** The mana abilities that cost mana which the seat's pool can pay now (CR 605.3a), or energy they have (CR 107.14). */
export function paidManaSources(state: GameState, lib: CardLibrary, seat: Seat): { source: ObjId; ability: number; produces: ManaType[][] }[] {
  if (playerOf(state, seat).pool.length === 0 && energyOf(state, seat) === 0 && lifeColors(state, lib, seat).length === 0) return [];
  const found: { source: ObjId; ability: number; produces: ManaType[][] }[] = [];
  for (const d of allChars(state, lib, 'battlefield')) {
    if (d.controller !== seat) continue;
    d.abilities.forEach((a, index) => {
      if (a.ir.kind !== 'activated' || !a.ir.mana || (!a.ir.cost.mana?.length && !a.ir.cost.parts.some((p) => p.k === 'energy'))) return;
      const checked = checkActivation(state, lib, seat, d.id, index);
      if (checked.ok && (checked.info.mana || checked.info.energy) && !checked.info.x && checked.info.options.some((o) => o.length > 0)) found.push({ source: d.id, ability: index, produces: checked.info.options });
    });
  }
  return found;
}

export function manaSources(state: GameState, lib: CardLibrary, seat: Seat): ManaSource[] {
  return manaSourcesDetailed(state, lib, seat);
}

// ---------------------------------------------------------------------------------------------
// The pool
// ---------------------------------------------------------------------------------------------

export function addMana(state: GameState, seat: Seat, units: readonly ManaUnit[]): void {
  const pool = playerOf(state, seat).pool;
  // (Each is a thing of its own, which every view carries.)
  if (pool.length < MAX_POOL && pool.length + units.length > MAX_POOL) emit(state, 'public', { k: 'note', text: 'The mana pool is full: it holds ' + MAX_POOL + ' mana, and no more is added.' });
  for (const u of units.slice(0, Math.max(0, MAX_POOL - pool.length))) pool.push({ type: u.type, snow: u.snow, source: u.source, ...(u.artifact ? { artifact: true as const } : {}), ...(u.treasure ? { treasure: true as const } : {}), ...(u.creature ? { creature: true as const } : {}), ...(u.basicLand ? { basicLand: true as const } : {}), restriction: u.restriction === null ? null : clone(u.restriction), ...(u.keep ? { keep: u.keep } : {}), ...(u.whenSpent ? { whenSpent: clone(u.whenSpent) } : {}) });
}

/** Mana empties as a step or phase ends (CR 500.5); all: also what an effect lets a player keep until the turn ends; combatOver: what it lets them keep until the combat ends. lib: with it, the rules that keep mana are asked. */
export function emptyPools(state: GameState, all = true, lib: CardLibrary | null = null, combatOver = false): void {
  const force = lib !== null && state.players.some((p) => p.pool.length > 0) ? rulesInForce(state, lib) : [];
  // What was kept for the combat alone is ordinary mana from its end on, also where another rule keeps it now.
  if (combatOver) for (const p of state.players) p.pool = p.pool.map((u) => { if (u.keep !== 'combat') return u; const { keep: _over, ...rest } = u; return rest; });
  for (const p of state.players) {
    const into = manaTurnsColorless(force, p.seat);
    p.pool = p.pool.flatMap((u) => ((!all && u.keep !== undefined) || keepsMana(force, p.seat, u.type) ? [u] : into !== null ? [{ ...u, type: into }] : []));
  }
}

