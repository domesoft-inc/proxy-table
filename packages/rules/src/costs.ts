// Costs and paying them (CR 118, 601.2f-h, 107.3).
//
// totalCost works out what a spell or ability on the stack costs (CR 601.2f). payCost pays a cost
// in full or not at all (CR 601.2h, 118.3): everything is checked first, so a refusal leaves the
// state untouched, and only then is anything done. The 'pay' task asks the player to accept the
// planner's proposal (payment.ts) or to pay from the pool after tapping by hand (CR 605.3a).
import type { Color, CostSymbol } from '@proxytable/shared';
import { ask, makePrompt, openPrompts, takeAnswer, takeAnswers, pushTask } from './agenda.js';
import { allChars, chars, controllerOf } from './characteristics.js';
import { clone } from './clone.js';
import { commanderColors, tax } from './commander.js';
import { waterbendReduce, waterbenders } from './convoke.js';
import type { AnswerChecker, CostsModule, Refusal, TaskRunner } from './contracts.js';
import { exert } from './exert.js';
import { NO_ENERGY, energyOf, payEnergy } from './energy.js';
import { emit } from './events.js';
import { noteActed } from './effects/acted.js';
import type { AbilityOf, AbilitySort, CostIR, CostPart, ObjectFilter, Quantity, RuleModIR } from './ir.js';
import { namesObjects } from './ir.js';
import { canUnattach, unattach } from './unattach.js';
import { alikeOnes, goTogether, TOGETHER, UNLIKE } from './landTypes.js';
import type { CardLibrary } from './library.js';
import { halfCosts } from './library.js';
import {
  type PayTarget, activateNow, checkActivation, isEquip, isOfSort, matchesFilter, maySpend, optionFor, payTargetOf, pickOption, refuse, sickForTap, tappedForAttack, TAPPED_FOR_ATTACK, unitsOf,
  manaSources,
} from './mana.js';
import { PHYREXIAN_LIFE, exactlyPays, planPaymentWith, type PlanExtra } from './payment.js';
import { ruleBoard } from './rules.js';
import type { CostChanges } from './playerRules.js';
import { cantBeSacrificed, counted, counterStays, countersForbidden, lifeBarred, lifeLocked, objectCant, sacrificeBarred, spellCostChanges } from './playerRules.js';
import { gainLife, millForCost, putCounters } from './replaceTasks.js';
import { condition, syncTurnLog } from './triggers.js';
import { matchBody, matchesObjectFilter } from './layers.js';
import type { Answer, PaymentPlan, Prompt, PromptBody } from './prompts.js';
import type { Derived, GameState, Json, ManaUnit, ObjId, PaidRecord, Seat, Target, TaskOf, ZoneName } from './state.js';
import { emptyPaid, partOf, findObject, getObject, makeMoveRequest, opponentsOf, playerOf, readTurnLog, turnLog, zoneList } from './state.js';
import { moveObjects } from './zones.js';
import { givenForLess, kickerNotes } from './kicker.js';
import { costText } from './text/explain.js';
import { asPaid, phyrexianPaid } from './anyMana.js';
import { payableWith, timelyAnyway, wayCost, wayNotes } from './castWays.js';
import { hasAttached } from './filterMore.js';
import { nextInt } from './rng.js';
import { holdsSecret, showInHand } from './hidden.js';
import type { PowerFor } from './crew.js';
import { crewText, suggestCrew, totalPower } from './crew.js';
import { chosenOf as chosenAsEntered } from './chosen.js';

// ---------------------------------------------------------------------------------------------
// The total cost (CR 601.2f)
// ---------------------------------------------------------------------------------------------

/** CR 119.8: a player whose life total can't change can't pay life. */
export const LIFE_BARRED = "Players can't pay life to cast spells or activate abilities.";
const LIFE_LOCKED = "Your life total can't change, so you can't pay life.";

/** Mana symbols as a generic amount and everything else, to add and take away from. */
function split(symbols: readonly CostSymbol[], x: number): { generic: number; rest: CostSymbol[] } {
  let generic = 0;
  const rest: CostSymbol[] = [];
  for (const s of symbols) {
    if (s.kind === 'generic') generic += s.n;
    else if (s.kind === 'x') generic += x;
    else rest.push(clone(s));
  }
  return { generic, rest };
}

/**
 * The generic mana of a total cost as symbols, once all that changes it has been counted: what "Spend only black mana on X"
 * speaks of is then paid with black mana alone. A color that was never chosen pays for nothing.
 */
function genericOf(state: GameState, generic: number, x: number, only: CostIR['only'], source: ObjId | null): CostSymbol[] {
  const pips = only === undefined ? 0 : only.part === 'all' ? generic : Math.min(generic, x);
  const from = source === null ? undefined : findObject(state, source);
  const chosen = only?.chosenColor && from ? chosenAsEntered(from).color : undefined;
  const colors = only?.chosenColor ? (chosen === undefined ? [] : [chosen]) : only?.colors ?? [];
  const one: CostSymbol = colors.length === 1 && colors[0] !== undefined ? { kind: 'color', c: colors[0] } : { kind: 'hybrid', options: [...colors] };
  return [...(generic > pips ? [{ kind: 'generic', n: generic - pips } as CostSymbol] : []), ...Array.from({ length: pips }, () => clone(one))];
}

/** Takes one colored or colorless mana off the cost; when the cost has none of that type, generic mana instead (CR 118.7a-d). */
function reduceBy(cost: { generic: number; rest: CostSymbol[] }, delta: CostSymbol): void {
  const less = (n: number): void => { cost.generic = Math.max(0, cost.generic - n); };
  const dropOne = (match: (s: CostSymbol) => boolean): void => {
    const at = cost.rest.findIndex(match);
    if (at >= 0) cost.rest.splice(at, 1); else less(1);
  };
  switch (delta.kind) {
    case 'generic': less(delta.n); break;
    case 'color': dropOne((s) => s.kind === 'color' && s.c === delta.c); break;
    case 'colorless': dropOne((s) => s.kind === 'colorless'); break;
    case 'snow': less(1); break;
    case 'x': break;
    case 'hybrid': {
      // The payer chooses a half (CR 118.7e): the first one the cost can use, else the first.
      const pick = delta.options.find((o) => (typeof o === 'string' ? cost.rest.some((s) => (s.kind === 'color' && s.c === o) || (o === 'C' && s.kind === 'colorless')) : false)) ?? delta.options[0];
      if (typeof pick === 'number') less(pick);
      else if (pick === 'C') reduceBy(cost, { kind: 'colorless' });
      else if (pick) reduceBy(cost, { kind: 'color', c: pick });
      break;
    }
    case 'phyrexian': if (delta.c) reduceBy(cost, { kind: 'color', c: delta.c }); else less(1); break;
  }
}

/** The most ways of taking a colored-only reduction off hybrid symbols that are told apart (reduceColored). */
const MAX_REDUCED_WAYS = 16;

/**
 * Takes colored mana off the cost and nothing else (CR 118.7c): each color first from a symbol of
 * just that color, then from a symbol the payer could pay with that color (a hybrid or Phyrexian
 * symbol, whose half is chosen before the total cost is worked out, CR 601.2b, 601.2f). A color
 * the cost does not have takes nothing off.
 *
 * Which half of a hybrid symbol is paid is the payer's choice, so which symbols a color comes off
 * can be theirs too: {W} less on {W/U}{W/B} leaves {W/B} or {W/U}, as they like. Every outcome
 * that takes the most off is returned, as the symbols left besides generic mana, with no outcome
 * twice; there is always at least one. The cost itself is left as the first of them.
 */
function reduceColored(cost: { generic: number; rest: CostSymbol[] }, deltas: readonly CostSymbol[]): CostSymbol[][] {
  const left: Color[] = [];
  for (const d of deltas) {
    if (d.kind !== 'color') continue;
    const at = cost.rest.findIndex((s) => s.kind === 'color' && s.c === d.c);
    if (at >= 0) cost.rest.splice(at, 1); else left.push(d.c);
  }
  // Each color left takes a symbol the payer could pay with it, no symbol twice. The colors are
  // matched to the symbols in every way that takes the most off: {W}{U} less takes both of
  // {W/U}{W/B}, in either order. (Taking fewer off is never better: a matching that can grow
  // keeps every symbol it had, so the outcomes with the most symbols gone cover the others.)
  const takes = (s: CostSymbol | undefined, c: Color | undefined): boolean => s !== undefined && ((s.kind === 'hybrid' && c !== undefined && s.options.includes(c)) || (s.kind === 'phyrexian' && s.c === c));
  const rest = cost.rest;
  // How many symbols go is worked out first and on its own, by augmenting paths: a maximum
  // matching, whatever the search for the other outcomes below gets to see.
  const takenBy: number[] = rest.map(() => -1);
  const augment = (k: number, tried: Set<number>): boolean => {
    for (let at = 0; at < rest.length; at++) {
      if (tried.has(at) || !takes(rest[at], left[k])) continue;
      tried.add(at);
      const other = takenBy[at] as number;
      if (other < 0 || augment(other, tried)) { takenBy[at] = k; return true; }
    }
    return false;
  };
  let most = 0;
  for (let k = 0; k < left.length; k++) if (augment(k, new Set())) most += 1;
  const sure = new Set<number>(takenBy.flatMap((k, at) => (k >= 0 ? [at] : [])));
  // Then the outcomes that take as many off, for the payer to have the choice. The search is
  // bounded; what it does not reach is a choice not offered, never a symbol less taken off.
  // Colors that are the same are kept together and take symbols in their printed order, so that
  // the same outcome is not walked once for each order of the same colors.
  const order = [...new Set(left)];
  left.sort((a, b) => order.indexOf(a) - order.indexOf(b));
  const found: Set<number>[] = [];
  const seenSets = new Set<string>();
  let budget = 4096;
  const walk = (k: number, gone: Set<number>, last: number): void => {
    if (budget-- <= 0 || gone.size + (left.length - k) < most) return;
    if (k === left.length) {
      const key = [...gone].sort((a, b) => a - b).join(',');
      if (!seenSets.has(key)) { seenSets.add(key); found.push(new Set(gone)); }
      return;
    }
    // last: the symbol the color before took, when it is this color again (rest.length: it took none).
    const same = k > 0 && left[k] === left[k - 1];
    for (let at = same ? last + 1 : 0; at < rest.length; at++) {
      if (gone.has(at) || !takes(rest[at], left[k])) continue;
      gone.add(at);
      walk(k + 1, gone, at);
      gone.delete(at);
    }
    walk(k + 1, gone, rest.length);
  };
  walk(0, new Set(), -1);
  if (!seenSets.has([...sure].join(','))) found.push(sure);
  const ways: CostSymbol[][] = [];
  const told = new Set<string>();
  for (const gone of found) {
    const after = rest.filter((_s, at) => !gone.has(at));
    const key = JSON.stringify(after);
    if (told.has(key) || ways.length >= MAX_REDUCED_WAYS) continue;
    told.add(key);
    ways.push(after);
  }
  if (ways.length === 0) ways.push([...rest]);
  cost.rest = clone(ways[0] as CostSymbol[]);
  return ways;
}

/** Cost changes of static abilities on the battlefield that apply to this spell (CR 601.2f, 613.11). */
function costChanges(state: GameState, lib: CardLibrary, spell: ObjId): CostChanges {
  // Conditions, amounts that count, "the first spell each turn", the spell's own and those made for a turn: playerRules.ts.
  const obj = getObject(state, spell);
  const d = chars(state, lib, spell);
  const changes = spellCostChanges(state, lib, d, obj.controller, (obj.stack?.targets ?? []).reduce((n, ts) => n + ts.length, 0));
  // CR 601.2f: {1} less, or as much as the card says, for each permanent the caster said they will sacrifice.
  const times = sacrificesForLess(d) * givenForLess(obj.stack);
  return times > 0 ? { ...changes, reduce: [...changes.reduce, { kind: 'generic', n: times }] } : changes;
}

/** How much less each permanent sacrificed for it makes a spell cost; 0 for a spell that offers no such thing. */
const sacrificesForLess = (d: Derived): number => d.abilities.flatMap((a) => (a.ir.kind === 'static' ? a.ir.mods : [])).reduce((n, m) => ('rule' in m && m.rule.k === 'sacrificeForLess' ? m.rule.n ?? 1 : n), 0);

/** "Costs three mana to cast" of what would cost less: the generic part grows by what is missing (CR 601.2f). */
const atLeast = (generic: number, rest: readonly CostSymbol[], changes: CostChanges): number => Math.max(generic, (changes.least ?? 0) - rest.length);

/** Applies cost changes to mana symbols: increases, then reductions (CR 601.2f). One result for each way a colored-only reduction may come off (reduceColored). */
function applyChanges(symbols: readonly CostSymbol[], x: number, changes: CostChanges): CostSymbol[][] {
  const sum = split(symbols, x);
  for (const s of changes.add) {
    if (s.kind === 'generic') sum.generic += s.n; else if (s.kind === 'x') sum.generic += x; else sum.rest.push(clone(s));
  }
  for (const s of changes.reduce) reduceBy(sum, s);
  return reduceColored(sum, changes.colored ?? []).map((rest) => { const n = atLeast(sum.generic, rest, changes); return [...(n > 0 ? [{ kind: 'generic', n } as CostSymbol] : []), ...rest]; });
}

/**
 * The mana a card would cost its caster with the cost changes in force, for the question whether
 * it could be paid before it is cast (casting.playableActions). d: the card as the face to cast,
 * or null when that face is not the one that is up (then nothing is changed).
 *
 * More than one cost comes back when a colored-only reduction may come off one hybrid symbol or
 * another (CR 601.2b, 118.7c): the caster may pay any one of them, so the card can be paid for
 * when any of them can (totalCost settles on one as it is cast).
 */
export function changedMana(state: GameState, lib: CardLibrary, seat: Seat, d: Derived | null, mana: CostSymbol[], less: readonly CostSymbol[] = []): CostSymbol[][] {
  if (mana.some((s) => s.kind === 'x')) return [mana];
  // less: what the way it is cast takes off ("spells you cast this way cost {2} less", castWays.ts).
  const changes = d === null ? { add: [], reduce: [], notes: [] } : spellCostChanges(state, lib, d, seat, 0);
  const reduce = [...changes.reduce, ...less];
  // What could be sacrificed to make it cheaper counts toward whether it can be paid.
  if (d && sacrificesForLess(d)) {
    const spare = state.zones.battlefield.filter((id) => chars(state, lib, id).controller === seat && !chars(state, lib, id).types.includes('land')).length;
    if (spare > 0) reduce.push({ kind: 'generic', n: spare * sacrificesForLess(d) });
  }
  return changes.add.length + reduce.length + (changes.colored?.length ?? 0) === 0 && changes.least === undefined ? [mana] : applyChanges(mana, 0, { ...changes, reduce });
}

/**
 * The costs that are not mana which the cost changes in force add for that card ("spells you cast
 * cost an additional 3 life to cast"), for the same question. Those that depend on what the spell
 * targets are not known before it is cast, and are left to the payment (CR 601.2f).
 */
export function changedParts(state: GameState, lib: CardLibrary, seat: Seat, d: Derived | null): CostPart[] {
  return d === null ? [] : clone(spellCostChanges(state, lib, d, seat, 0).parts ?? []);
}

/** An activated ability's cost with what makes it cheaper taken off (CR 602.2b, 601.2f), as the permanent stands. */
export function reducedActivation(state: GameState, lib: CardLibrary, seat: Seat, source: ObjId, own: AbilityOf<'activated'>): CostIR {
  const cost = withoutOnly(state, lib, seat, source, own);
  if (cost.only?.part !== 'all' || !cost.mana) return cost;
  const sum = split(cost.mana, 0);
  return { ...cost, mana: [...genericOf(state, sum.generic, 0, cost.only, source), ...sum.rest] };
}
function withoutOnly(state: GameState, lib: CardLibrary, seat: Seat, source: ObjId, own: AbilityOf<'activated'>): CostIR {
  const nothing = nothingInstead(state, lib, seat, own);
  const ir = nothing ? { ...own, cost: nothing.cost } : own;
  const all = abilitiesLess(state, lib, seat, source, ir, null);
  if (!ir.cost.mana && all.more === 0) return ir.cost;
  const said = activationLess(state, lib, seat, source, ir.less, null, isEquip(ir));
  const off = (ir.less?.more ? 0 : said) + equipLess(state, lib, seat, ir, null);
  if (ir.less?.more) all.more += said;
  const fresh = [...powerUpLess(state, lib, source, ir), ...activationColored(state, lib, seat, source, ir.less, null)];
  if (off + all.off + all.floored + all.more + fresh.length === 0) return ir.cost;
  // (An {X} in it is still to be chosen: it is no mana the floor could count on.)
  const sum = split(ir.cost.mana ?? [], 0);
  sum.generic += all.more;
  takeOff(sum, fresh, off + all.off, all.floored);
  return { ...ir.cost, mana: [...(sum.generic > 0 ? [{ kind: 'generic', n: sum.generic } as CostSymbol] : []), ...sum.rest] };
}

/**
 * How much generic mana "this ability costs {N} less to activate for each ..." or "... if ..."
 * takes off now (CR 602.2b, 601.2f): 0 when it says nothing of the kind or its condition does not
 * hold. The one place that works it out, for the cost offered (reducedActivation) and the cost
 * paid (totalCost), so that the two cannot drift apart.
 */
function activationLess(state: GameState, lib: CardLibrary, seat: Seat, source: ObjId | null, less: AbilityOf<'activated'>['less'], targets: readonly Target[] | null, equip = false): number {
  if (!less) return 0;
  if (less.cond && condition(state, lib, less.cond, { controller: seat, source }) !== true) return 0;
  if (less.targets || less.of) {
    // Only offered yet: as much as the best of the permanents it could target would take off, for equip a creature of yours (the payment knows which it is).
    const at = (targets === null ? state.zones.battlefield : targets.flatMap((t) => ('obj' in t ? [t.obj] : []))).filter((id) => findObject(state, id)?.zone === 'battlefield').map((id) => chars(state, lib, id))
      .filter((d) => (targets !== null || !equip || (d.controller === seat && d.types.includes('creature'))) && (!less.targets || matchesObjectFilter(state, less.targets, d, seat, source, { lib })));
    const { of } = less;
    return less.n * Math.max(0, ...at.map((d) => (of === undefined ? 1 : of === 'power' ? d.power ?? 0 : of === 'colors' ? d.colors.length : d.counters[of.counter] ?? 0)));
  }
  const times = less.per === undefined ? 1 : counted(state, lib, less.per, seat, source, 0) ?? 0;
  return less.n * Math.max(0, Math.floor(times));
}

/** The mana of a color that goes with it ("costs {1}{U} less to activate if ..."): off as often as the generic of that sentence would be (CR 118.7c-d). */
function activationColored(state: GameState, lib: CardLibrary, seat: Seat, source: ObjId | null, less: AbilityOf<'activated'>['less'], targets: readonly Target[] | null): readonly CostSymbol[] {
  return less?.colored === undefined || activationLess(state, lib, seat, source, { ...less, n: 1 }, targets) === 0 ? [] : less.colored;
}

/** What a power-up ability costs less on the turn its permanent entered: that permanent's mana cost, colours and all (CR 702.193). */
function powerUpLess(state: GameState, lib: CardLibrary, source: ObjId | null, ir: AbilityOf<'activated'>): readonly CostSymbol[] {
  if (!ir.powerUp || source === null || !findObject(state, source)) return [];
  syncTurnLog(state, lib);
  const d = chars(state, lib, source);
  return d.zone === 'battlefield' && (readTurnLog(state)?.entered?.includes(source) ?? false) ? d.manaCost ?? [] : [];
}

/** Whether an activated ability is the one equip stands for (CR 702.6a; builtin.ts keywordAbilityOf). */

/**
 * What "equip abilities you activate cost {N} less to activate" takes off (CR 602.2b, 601.2f). targets null: the ability
 * is only offered, and the creature that says it of itself may still become its target.
 */
function equipLess(state: GameState, lib: CardLibrary, seat: Seat, ir: AbilityOf<'activated'>, targets: readonly Target[] | null): number {
  const equip = isEquip(ir);
  let off = 0;
  for (const m of ruleBoard(state, lib).mods) {
    if (m.rule.k === 'activateLess' && m.src.controller === seat) { off += aimedLess(state, lib, seat, m.rule, m.src.id, ir, targets); continue; }
    if (!equip) continue;
    if (m.rule.k !== 'equipLess' || m.src.controller !== seat) continue;
    if (m.rule.self && targets !== null && !targets.some((t) => 'obj' in t && t.obj === m.src.id)) continue;
    off += m.rule.n;
  }
  return off;
}

/** The sorts of ability of which a card may ask whether it is the first of the turn (TurnLog.sorts). */
export const countedSort = (ir: AbilityOf<'activated'>): 'equip' | 'cycling' | 'powerUp' | 'exhaust' | null => (isOfSort(ir, 'equip') ? 'equip' : isOfSort(ir, 'cycling') ? 'cycling' : isOfSort(ir, 'powerUp') ? 'powerUp' : isOfSort(ir, 'exhaust') ? 'exhaust' : null);

/** Counts an ability activated, or a card foretold, for "the first each turn". */
export function noteSort(state: GameState, seat: Seat, sort: 'equip' | 'cycling' | 'foretell' | 'powerUp' | 'exhaust' | 'ofArtifact'): void {
  const mine = ((turnLog(state).sorts ??= {})[sort] ??= Array.from({ length: state.seats }, () => 0));
  mine[seat] = (mine[seat] ?? 0) + 1;
}

/** The same for "the first activated ability of an artifact" (CR 602.2, 605.3): d, the source as the ability was activated. */
export function noteSource(state: GameState, seat: Seat, d: Derived | null): void {
  if (d?.zone === 'battlefield' && d.types.includes('artifact')) noteSort(state, seat, 'ofArtifact');
}

/**
 * The cost that may be paid in place of the ability's own when a rule in force lets its player pay {0} for it (CR 118.9),
 * or null. The card a cycling ability discards is no part of the cycling cost (CR 702.29a). must: it has to be.
 */
export function nothingInstead(state: GameState, lib: CardLibrary, seat: Seat, ir: AbilityOf<'activated'>): { cost: CostIR; must: boolean } | null {
  const rules = ruleBoard(state, lib).mods.flatMap((m) => (m.rule.k === 'payNothing' && m.src.controller === seat && isOfSort(ir, m.rule.sort)
    && (m.rule.first === undefined || (readTurnLog(state)?.sorts?.[m.rule.sort]?.[seat] ?? 0) === 0) && (m.rule.first !== 'yourTurn' || state.turn.active === seat) ? [m.rule] : []));
  if (rules.length === 0) return null;
  return { cost: { mana: [], parts: clone(ir.cost.parts.filter((p) => p.k === 'discard' && p.cycling)) }, must: rules.some((r) => r.must) };
}

/** "You may activate equip abilities any time you could cast an instant", and the like for foretelling. */
export const atAnyTime = (state: GameState, lib: CardLibrary, seat: Seat, ir: AbilityOf<'activated'>): boolean =>
  ruleBoard(state, lib).mods.some((m) => m.rule.k === 'anyTime' && m.src.controller === seat && isOfSort(ir, m.rule.sort));

/**
 * The cost of a keyword as its player pays it (CR 118.7a, 601.2f): "flashback costs you pay cost {2} less" takes generic
 * mana off it. What is more than that cost has (less, for the way it is cast) comes off the total: an X once it is known, the
 * commander tax and other increases (CR 601.2f, 903.8; the owners' ruling 7b), never off coloured mana.
 */
export function keywordCost(state: GameState, lib: CardLibrary, seat: Seat, kw: string, cost: CostIR): { cost: CostIR; less?: CostSymbol[] } {
  let off = 0;
  for (const m of ruleBoard(state, lib).mods) {
    const r = m.rule;
    if (r.k !== 'keywordLess' || r.kw !== kw || (r.who !== undefined && (r.who === 'you') !== (m.src.controller === seat))) continue;
    off += (r.more ? -1 : 1) * Math.max(0, Math.floor(counted(state, lib, r.n, m.src.controller, m.src.id, 0) ?? 0));
  }
  if (off === 0 || cost.mana === undefined) return { cost };
  const had = cost.mana.reduce((n, s) => n + (s.kind === 'generic' ? s.n : 0), 0);
  const left = Math.max(0, had - off);
  const out: CostIR = { ...cost, mana: [...(left > 0 ? [{ kind: 'generic', n: left } as CostSymbol] : []), ...cost.mana.filter((s) => s.kind !== 'generic')] };
  return off > had ? { cost: out, less: [{ kind: 'generic', n: off - had }] } : { cost: out };
}

/**
 * What "activated abilities of creatures you control cost {2} less to activate" takes off (CR 602.2b, 601.2f): floored is
 * the part that leaves at least one mana to pay, more what such a change adds. targets null: the ability is only offered,
 * so what depends on its target is taken off if it could be, and not added.
 */
function abilitiesLess(state: GameState, lib: CardLibrary, seat: Seat, source: ObjId | null, ir: AbilityOf<'activated'>, targets: readonly Target[] | null): { off: number; floored: number; more: number } {
  const out = { off: 0, floored: 0, more: 0 };
  const at = source !== null && findObject(state, source) ? chars(state, lib, source) : null;
  for (const m of ruleBoard(state, lib).mods) {
    const r = m.rule;
    if (r.k !== 'abilitiesLess' || (r.notMana && ir.mana) || !isOfSort(ir, r.sort)) continue;
    const you = m.src.controller;
    const held = findObject(state, m.src.id)?.attachedTo;
    const holder = held && 'obj' in held ? held.obj : null;
    if (r.sources === 'self' ? source !== m.src.id : r.sources === 'holder' ? source === null || holder !== source
      : r.sources ? at === null || (!r.sources.chosenName && at.zone !== (r.sources.zone ?? 'battlefield')) || !matchesObjectFilter(state, r.sources.chosenName ? { ...r.sources, zone: at.zone } : r.sources, at, you, m.src.id) : r.who === undefined && !r.everyone && you !== seat) continue;
    if (r.who !== undefined && (r.who === 'you') !== (you === seat)) continue;
    if (r.first && (readTurnLog(state)?.sorts?.ofArtifact?.[seat] ?? 0) > 0) continue;
    const { aimed } = r;
    if (aimed !== undefined) {
      const hit = (id: ObjId): boolean => (aimed === 'self' ? id === m.src.id : aimed === 'holder' ? id === holder : findObject(state, id) !== undefined && matchesObjectFilter(state, aimed, chars(state, lib, id), you, m.src.id));
      if (targets === null ? r.more || !JSON.stringify(ir.effect).includes('"t":"target"') : !targets.some((t) => 'obj' in t && hit(t.obj))) continue;
    }
    const n = Math.max(0, Math.floor(counted(state, lib, r.n, you, m.src.id, 0) ?? 0));
    if (r.more) out.more += n;
    else if (r.floor) out.floored += n;
    else out.off += n;
  }
  return out;
}

/** Takes mana off: first what may not bring the cost below one mana, then the rest, with its colored mana (CR 601.2f: reductions in any order, and this one takes off the most). */
function takeOff(sum: { generic: number; rest: CostSymbol[] }, colored: readonly CostSymbol[], off: number, floored: number): void {
  const spare = sum.rest.length > 0 ? sum.generic : Math.max(0, sum.generic - 1);
  const n = Math.min(floored, spare);
  if (n > 0) reduceBy(sum, { kind: 'generic', n });
  for (const s of colored) reduceBy(sum, s);
  if (off > 0) reduceBy(sum, { kind: 'generic', n: off });
}

/** The same for "the first activated ability you activate during your turn that targets a creature you control": 0 unless this one is it. */
function aimedLess(state: GameState, lib: CardLibrary, seat: Seat, r: Extract<RuleModIR, { k: 'activateLess' }>, src: ObjId, ir: AbilityOf<'activated'>, targets: readonly Target[] | null): number {
  if (r.yourTurn && state.turn.active !== seat) return 0;
  if (targets === null ? !JSON.stringify(ir.effect).includes('"t":"target"') : !targets.some((t) => 'obj' in t && findObject(state, t.obj) !== undefined && matchesObjectFilter(state, r.targets, chars(state, lib, t.obj), seat, src))) return 0;
  if (r.first) {
    syncTurnLog(state, lib);
    // Each earlier one is judged by its targets as they were when it was activated (CR 603.2h by analogy: what did happen).
    if ((readTurnLog(state)?.aimedAbilities ?? []).some((a) => a.seat === seat && a.at.some((d) => matchesObjectFilter(state, r.targets, d, seat, src)))) return 0;
  }
  return r.n;
}

/** Builds a cost without absent-or-undefined fields: state must stay plain JSON. */
function costOf(mana: CostSymbol[] | null, tap: boolean, untap: boolean, parts: CostPart[]): CostIR {
  const cost: CostIR = { parts };
  if (mana !== null) cost.mana = mana;
  if (tap) cost.tap = true;
  if (untap) cost.untap = true;
  return cost;
}

/** Whether seat could cast a sorcery now, not counting the spell being cast (CR 307.1). */
export function sorceryNow(state: GameState, seat: Seat, except: ObjId): boolean {
  const t = state.turn;
  return t.active === seat && (t.step === 'main1' || t.step === 'main2') && state.zones.stack.every((id) => id === except);
}

export const totalCost: CostsModule['totalCost'] = (state, lib, id, assemble) => {
  const obj = getObject(state, id);
  const sd = obj.stack;
  if (!sd) throw new Error('totalCost: ' + id + ' is not on the stack');
  const x = sd.x ?? 0;
  let base: CostIR = { parts: [] };
  if (sd.kind === 'spell') {
    if (obj.kind !== 'spellCopy' || sd.castCopy || state.casting?.obj === id) {
      const d = chars(state, lib, id);
      // CR 601.2b, 118.9: the way it is cast says what is paid: the mana cost, another cost
      // (flashback, escape, spectacle), or nothing in its place (castWays.ts).
      base = wayCost(sd.way, halfCosts(d.abilities.map((a) => a.ir)) ? [] : d.manaCost);
      // A spell put on the stack with no way said (a scenario, a fix): cast from a graveyard with
      // flashback, the flashback cost is paid rather than the mana cost (CR 702.34a).
      const flashback = sd.way === undefined && sd.castFrom === 'graveyard' ? d.abilities.find((a) => a.ir.kind === 'keyword' && a.ir.kw === 'flashback')?.ir : undefined;
      if (flashback && flashback.kind === 'keyword' && flashback.cost) base = clone(flashback.cost);
      // CR 601.2b, 601.2f: "as an additional cost to cast this spell"; an optional one only when its caster chose it (CR 118.8).
      let optional = 0;
      for (const a of d.abilities) {
        if (a.ir.kind !== 'static') continue;
        for (const m of a.ir.mods) {
          if (!('rule' in m) || m.rule.k !== 'additionalCost') continue;
          if (m.rule.forFlash && timelyAnyway(state, lib, obj.controller, d)) continue;
          if (m.rule.optional && !(sd.extras ?? []).includes(optional++)) continue;
          const extra = (sd.either === 1 ? m.rule.or : sd.either === 2 ? m.rule.orToo : undefined) ?? m.rule.cost;
          base = { ...base, mana: [...(base.mana ?? []), ...(extra.mana ?? [])], parts: [...base.parts, ...clone(extra.parts)], ...(extra.only ? { only: extra.only } : {}), ...(extra.waterbend ? { waterbend: [...(base.waterbend ?? []), ...clone(extra.waterbend)] } : {}) };
        }
      }
    }
  } else if (sd.ability && (sd.ability.kind === 'activated' || (sd.ability.kind === 'keyword' && sd.ability.cost))) {
    base = sd.ability.kind === 'activated' ? sd.ability.cost : (sd.ability.cost as CostIR);
    // CR 606.4: the cost of a loyalty ability with a minus is to remove that many loyalty counters
    // from its source. (One with a plus puts them on as the activation completes: casting.ts.)
    if (sd.ability.kind === 'activated' && sd.ability.loyalty !== undefined) {
      const remove: Quantity | null = sd.ability.loyaltyX === '-' ? { x: true } : sd.ability.loyalty < 0 ? -sd.ability.loyalty : null;
      if (remove !== null) base = { ...base, parts: [...base.parts, { k: 'removeCounters', kind: 'loyalty', n: remove }] };
    }
  }
  // What the modes, kickers and the like add joins the cost before any increase or reduction (CR 601.2f).
  if (assemble) base = assemble(base);
  const hasMana = base.mana !== undefined;
  const sum = split(base.mana ?? [], x);
  // Additional costs and cost increases, then reductions (CR 601.2f).
  if (sd.kind === 'spell' && (obj.kind !== 'spellCopy' || sd.castCopy)) {
    if (sd.castFrom === 'command' && obj.card !== null) sum.generic += tax(state, obj.card);
    const changes = costChanges(state, lib, id);
    for (const s of changes.add) {
      if (s.kind === 'generic') sum.generic += s.n; else if (s.kind === 'x') sum.generic += x; else sum.rest.push(clone(s));
    }
    for (const s of changes.reduce) reduceBy(sum, s);
    // "Spells you cast this way cost {2} less to cast": said by the permission it is cast with.
    for (const s of sd.way?.less ?? []) reduceBy(sum, s);
    // A colored-only reduction that may come off one hybrid symbol or another (CR 601.2b, 118.7c):
    // the caster's choice. They are not asked: the first outcome they could pay for is taken, with
    // everything else the spell costs counted (life paid for a Phyrexian symbol and life a rule
    // adds come from the same total, CR 119.4).
    const ways = reduceColored(sum, changes.colored ?? []);
    if (ways.length > 1) {
      const generic = (rest: readonly CostSymbol[]): CostSymbol[] => { const n = atLeast(sum.generic, rest, changes); return n > 0 ? [{ kind: 'generic', n }] : []; };
      const payable = ways.find((rest) => canPayFor(state, lib, obj.controller, { mana: payableWith(sd.way, [...generic(rest), ...rest]), parts: [...base.parts, ...(changes.parts ?? [])] }, sourceOf(state, id), id, sd.x));
      if (payable) sum.rest = clone(payable);
    }
    sum.generic = atLeast(sum.generic, sum.rest, changes);
    // "Spells that target ~ cost an additional 3 life to cast": a cost that is not mana (CR 118.8, 601.2f).
    if (changes.parts && changes.parts.length > 0) base = { ...base, parts: [...base.parts, ...clone(changes.parts)] };
  }
  // "This ability costs {1} less to activate for each ..." or "... if ..." (CR 602.2b, 601.2f).
  const less = sd.kind !== 'spell' && sd.ability?.kind === 'activated' ? sd.ability.less : undefined;
  const said = activationLess(state, lib, obj.controller, sourceOf(state, id), less, sd.targets.flat());
  const off = (less?.more ? 0 : said) + (sd.kind !== 'spell' && sd.ability?.kind === 'activated' ? equipLess(state, lib, obj.controller, sd.ability, sd.targets.flat()) : 0);
  const all = sd.kind !== 'spell' && sd.ability?.kind === 'activated' ? abilitiesLess(state, lib, obj.controller, sourceOf(state, id), sd.ability, sd.targets.flat()) : { off: 0, floored: 0, more: 0 };
  sum.generic += all.more + (less?.more ? said : 0);
  const colored = sd.kind !== 'spell' && sd.ability?.kind === 'activated' ? [...powerUpLess(state, lib, sourceOf(state, id), sd.ability), ...activationColored(state, lib, obj.controller, sourceOf(state, id), less, sd.targets.flat())] : [];
  takeOff(sum, colored, off + all.off, all.floored);
  const mana = [...genericOf(state, sum.generic, x, base.only, sourceOf(state, id)), ...sum.rest];
  const total = costOf(hasMana || sd.kind === 'spell' || mana.length > 0 ? mana : null, base.tap === true, base.untap === true, clone(base.parts));
  if (base.waterbend) total.waterbend = clone(base.waterbend);
  return total;
};

// ---------------------------------------------------------------------------------------------
// Non-mana parts
// ---------------------------------------------------------------------------------------------

/** How much mana value the evidence chosen must have between it (CR 701.59a), and what each card has. */
const evidenceOf = (part: CostPart): number | undefined => (part.k === 'exile' ? part.totalMana : undefined);
const manaValues = (state: GameState, lib: CardLibrary, ids: readonly ObjId[]): Record<ObjId, number> => Object.fromEntries(ids.map((id) => [id, chars(state, lib, id).manaValue]));
const manaTotal = (state: GameState, lib: CardLibrary, ids: readonly ObjId[]): number => Object.values(manaValues(state, lib, ids)).reduce((a, b) => a + b, 0);
/** As few cards as it takes, the dearest first; null when all of them do not reach it. */
function suggestEvidence(state: GameState, lib: CardLibrary, from: readonly ObjId[], need: number): ObjId[] | null {
  const values = manaValues(state, lib, from);
  const out: ObjId[] = [];
  let sum = 0;
  for (const id of [...from].sort((a, b) => (values[b] ?? 0) - (values[a] ?? 0))) { if (sum >= need) break; out.push(id); sum += values[id] ?? 0; }
  return sum >= need ? out : null;
}

/** "With mana value X" in a cost (CR 107.3a): with the X announced, or with none yet whatever its mana value. */
export function atX(cost: CostIR, x: number | null): CostIR {
  if (!asksValueX(cost)) return cost;
  return { ...cost, parts: cost.parts.map((p) => {
    if (!('what' in p) || p.what.t !== 'choose' || p.what.filter.manaValueX !== '=') return p;
    const { manaValueX: _x, ...filter } = p.what.filter;
    return { ...p, what: { ...p.what, filter: x === null ? filter : { ...filter, manaValue: ['=', x] } } } as CostPart;
  }) };
}
export const asksValueX = (cost: CostIR): boolean => cost.parts.some((p) => 'what' in p && p.what.t === 'choose' && p.what.filter.manaValueX === '=');
/** The mana values there are among what could be given for "with mana value X". */
export const valuesForX = (state: GameState, lib: CardLibrary, seat: Seat, cost: CostIR, source: ObjId | null): number[] => {
  const part = atX(cost, null).parts.find((_p, i) => asksValueX({ parts: [cost.parts[i] as CostPart] }));
  return [...new Set(Object.values(manaValues(state, lib, part && namesObjects(part) ? candidatesFor(state, lib, seat, part, source) : [])))].sort((a, b) => a - b);
};

/** The question which cards to collect evidence with, and the answer to suggest. */
export function evidenceBody(state: GameState, lib: CardLibrary, from: ObjId[], need: number): { body: PromptBody; default: Answer } {
  return {
    body: { k: 'chooseObjects', from, min: 0, max: from.length, text: 'Choose cards in your graveyard to exile, with total mana value ' + need + ' or greater', atLeast: { stat: 'manaValue', n: need, values: manaValues(state, lib, from) } },
    default: { k: 'chooseObjects', objs: suggestEvidence(state, lib, from, need) ?? [] },
  };
}

type ObjectPart = Extract<CostPart, { k: 'sacrifice' | 'discard' | 'exile' | 'returnToHand' | 'tapOther' | 'untapOther' | 'toGraveyard' | 'counterOn' | 'reveal' | 'toLibrary' }>;

const halfOf = (q: Extract<Quantity, { half: Quantity }>, n: number | null): number | null => (n === null ? null : partOf(q, n));
const quantity = (q: Quantity, x: number | null, who?: { state: GameState; lib: CardLibrary; seat: Seat }): number | null =>
  typeof q === 'object' && 'commanderColors' in q ? (who ? commanderColors(who.state, who.lib, who.seat) : null) :
  typeof q === 'object' && 'half' in q ? halfOf(q, quantity(q.half, x, who)) :
  typeof q === 'object' && 'cards' in q && q.cards === 'hand' && q.of === 'you' ? (who ? who.state.zones.hand[who.seat]?.length ?? 0 : null) :
  // "Half the lands you control", as the cost is paid.
  typeof q === 'object' && 'count' in q ? (who ? allChars(who.state, who.lib, 'battlefield').filter((d) => d.controller === who.seat && matchesFilter(q.count, d, { controller: who.seat, source: null })).length : null) :
  typeof q === 'object' && 'lifeOf' in q ? (who && q.lifeOf === 'you' ? Math.max(0, playerOf(who.state, who.seat).life) : null) :
  typeof q === 'number' ? (Number.isInteger(q) && q >= 0 ? q : null) : typeof q === 'object' && 'x' in q ? x : null;

const WORD: Record<ObjectPart['k'], string> = { sacrifice: 'sacrifice', discard: 'discard', exile: 'exile', returnToHand: 'return to hand', tapOther: 'tap', untapOther: 'untap', toGraveyard: 'put into its owner\'s graveyard', counterOn: 'put counters on', reveal: 'reveal', toLibrary: 'put on top of your library' };

/** The same cost paid as an effect resolves, or for a special action (CostIR free). */
export const freed = (cost: CostIR): CostIR => (cost.free ? cost : { ...cost, parts: cost.parts.map((p) => (p.k === 'sacrifice' ? { ...p, free: true as const } : p)), free: true });

/** The zone the objects of a part come from. */
function zoneOfPart(part: ObjectPart): ZoneName {
  if (part.opponents) return 'exile';
  if (part.what.t === 'choose' && part.what.filter.zone) return part.what.filter.zone;
  if (part.from) return part.from;
  if (part.k === 'toLibrary' && part.what.t === 'self') return 'battlefield';
  return part.k === 'discard' || part.k === 'reveal' || part.k === 'toLibrary' ? 'hand' : 'battlefield';
}
/** Whether a thing in that zone can pay the part: to behold, a permanent will do as well as a card in hand (CR 701.4a). */
const inZoneOf = (part: ObjectPart, zone: ZoneName): boolean => zone === zoneOfPart(part) || (part.orYours === true && zone === 'battlefield') || (part.orYard === true && zone === 'graveyard');

/** "A modified creature" (CR 700.9): whether an Equipment, or an Aura of who controls it, is attached to this permanent. */
const attachedIn = (state: GameState, lib: CardLibrary) => (f: ObjectFilter, d: Derived): boolean =>
  f.attached !== undefined && (f.attachedBy === undefined || f.attachedBy === 'itsController') && hasAttached(state, d.id, f.attached, { lib }, f.attachedBy === 'itsController' ? d.controller : undefined, f.attachedKind);

/** Whether seat may use this object for the part: where it is, whose it is, what it is, whether it is tapped. */
function usable(state: GameState, lib: CardLibrary, seat: Seat, part: ObjectPart, source: ObjId | null, id: ObjId, filter: ObjectFilter | null): boolean {
  const obj = findObject(state, id);
  if (!obj || !inZoneOf(part, obj.zone)) return false;
  if (part.what.t === 'choose' && part.what.only !== undefined && part.what.only !== id) return false;
  // What the source itself exiled may be anybody's card (CR 607.2a).
  if (part.opponents) return obj.owner !== seat && !obj.status.faceDown;
  if (obj.zone === 'battlefield' ? controllerOf(state, lib, obj) !== seat && !(part.what.t === 'host' && part.k === 'tapOther') : obj.owner !== seat && part.alike !== 'yard' && !(obj.zone === 'exile' && filter?.linkedTo === 'exiled')) return false;
  if (part.k === 'tapOther' && (obj.status.tapped || (part.besides && id === source))) return false;
  // "Can't crew Vehicles": not tapped for it, which says nothing of saddling a Mount or of teamwork (CR 702.122a, 702.171a).
  if (part.k === 'tapOther' && part.totalPower !== undefined && !part.team && !part.saddle && objectCant(state, lib, id, 'crewVehicles')) return false;
  // No creature is unblocked before blockers are declared (CR 509.1h, 702.49a).
  if (part.k === 'returnToHand' && part.what.t === 'choose' && part.what.filter.blocked === false
    && (state.turn.combat?.blockersDeclared !== true || state.turn.combat.attackers.find((a) => a.id === id)?.blocked !== false)) return false;
  if (part.k === 'counterOn' && !canPutOn(state, lib, id, part.counter?.kind ?? '')) return false;   // CR 701.68b
  if (part.k === 'untapOther' && (!obj.status.tapped || objectCant(state, lib, id, 'becomeUntapped'))) return false;
  if (part.k === 'sacrifice' && cantBeSacrificed(state, lib, id)) return false;   // CR 614.17b, 701.21
  if (part.k === 'sacrifice' && !part.free && sacrificeBarred(state, lib, id)) return false;
  if (filter === null) return true;
  return fitsPart(state, lib, seat, filter, chars(state, lib, id), source);
}

/** Whether something fits what a cost says is given for it, also where that needs the source or the game ("exiled with ~", CR 607.2a; "of the chosen type", CR 607.2d). */
function fitsPart(state: GameState, lib: CardLibrary, seat: Seat, filter: ObjectFilter, d: Derived, source: ObjId | null): boolean {
  return matchesFilter(filter, d, { controller: seat, source, attached: attachedIn(state, lib) }) && matchesObjectFilter(state, { ...filter, zone: d.zone }, d, seat, source, { lib });
}

const hostOf = (state: GameState, source: ObjId | null): ObjId | null => { const to = source === null ? null : findObject(state, source)?.attachedTo; return to && 'obj' in to ? to.obj : null; };
/** The very permanent a part speaks of: its own source, or the one that gives the ability (CR 201.5a); undefined when it is chosen. */
const theOne = (state: GameState, part: ObjectPart, source: ObjId | null): ObjId | null | undefined => (part.what.t === 'host' ? hostOf(state, source) : part.what.t === 'self' ? source : part.what.t === 'giver' ? part.what.id ?? null : undefined);
const comesOff = (part: Extract<CostPart, { k: 'unattach' }>, source: ObjId | null): ObjId | null => (part.giver === undefined ? source : part.giver === true ? null : part.giver);

/** Every object seat could pay this part with. */
export function candidatesFor(state: GameState, lib: CardLibrary, seat: Seat, part: ObjectPart, source: ObjId | null): ObjId[] {
  const one = theOne(state, part, source);
  if (one !== undefined) return one !== null && usable(state, lib, seat, part, source, one, null) ? [one] : [];
  const zone = zoneOfPart(part);
  // A spell is not in hand any more when its costs are paid (CR 601.2a): it cannot be discarded to itself.
  if (part.opponents) return zoneList(state, 'exile').filter((id) => usable(state, lib, seat, part, source, id, null));
  const ids = (part.alike === 'yard' ? state.players.flatMap((_p, k) => zoneList(state, zone, k)) : zoneList(state, zone, seat)).filter((id) => zone !== 'hand' || id !== source).concat(part.orYard ? zoneList(state, 'graveyard', seat) : [], part.orYours ? zoneList(state, 'battlefield', seat) : []);
  const fit = ids.filter((id) => usable(state, lib, seat, part, source, id, (part.what as { filter: ObjectFilter }).filter));
  // "Two that share a card type": what has nothing to go with is no choice at all.
  if (part.alike && typeof part.n === 'number') return alikeOnes(state, lib, fit, part.n, part.alike).able;
  return part.top ? fit.slice(-(typeof part.n === 'number' ? Math.max(1, part.n) : 1)) : fit;
}

/** Different objects for every part that has to be chosen for, or null when there are not enough of them: one permanent never pays for two parts (CR 118.3). Kuhn's matching, over a handful of candidates. */
export function apart(wants: readonly { from: readonly ObjId[]; n: number }[]): ObjId[][] | null {
  const slots = wants.flatMap((w, k) => Array.from({ length: w.n }, () => k));
  const held = new Map<ObjId, number>();
  const place = (slot: number, seen: Set<ObjId>): boolean => (wants[slots[slot] as number]?.from ?? []).some((id) => {
    if (seen.has(id)) return false;
    seen.add(id);
    const now = held.get(id);
    if (now !== undefined && !place(now, seen)) return false;
    held.set(id, slot);
    return true;
  });
  if (!slots.every((_k, slot) => place(slot, new Set()))) return null;
  const out: ObjId[][] = wants.map(() => []);
  for (const [id, slot] of held) out[slots[slot] as number]?.push(id);
  return out;
}

type RemovePart = Extract<CostPart, { k: 'removeCounters' }>;
/** Whether the payer says which counters these are: from which permanent, or of which kind ("remove a counter from ~"). */
const spreads = (part: CostPart): boolean => part.k === 'removeCounters' && (part.among !== undefined || part.kind === '*');
/** One counter of a choice: the permanent it comes off and its kind. */
const counterKey = (id: ObjId, kind: string): string => id + '|' + kind;
const counterOf = (key: string): { on: ObjId; kind: string } => ({ on: key.slice(0, key.indexOf('|')), kind: key.slice(key.indexOf('|') + 1) });
/** Where the counters of such a part can come from, with how many of each kind each permanent has (CR 118.3). */
function counterSources(state: GameState, lib: CardLibrary, seat: Seat, part: RemovePart, source: ObjId | null): { id: ObjId; kind: string; has: number }[] {
  const kinds = (id: ObjId): { id: ObjId; kind: string; has: number }[] => Object.entries(getObject(state, id).counters)
    .filter(([kind, has]) => has > 0 && (part.kind === '*' || kind === part.kind) && !counterStays(state, lib, id, kind)).map(([kind, has]) => ({ id, kind, has }));
  if (part.among === undefined) return source !== null && findObject(state, source)?.zone === 'battlefield' ? kinds(source) : [];
  if (typeof part.one === 'string') return findObject(state, part.one)?.zone === 'battlefield' ? kinds(part.one) : [];
  return allChars(state, lib, 'battlefield').filter((d) => controllerOf(state, lib, getObject(state, d.id)) === seat && fitsPart(state, lib, seat, part.among ?? {}, d, source))
    .flatMap((d) => kinds(d.id));
}
/** The permanents that hold n of them by themselves. */
const holders = (from: readonly { id: ObjId; has: number }[], n: number): ObjId[] => [...new Set(from.map((c) => c.id))].filter((id) => sumOf(from.filter((c) => c.id === id)) >= n);
/** Whether there are enough: together, or on one permanent when they must all come off one. */
const enoughOf = (part: RemovePart, from: readonly { id: ObjId; has: number }[], n: number): boolean => (part.one === true && n > 0 ? holders(from, n).length > 0 : sumOf(from) >= n);
const sumOf = (list: readonly { has: number }[]): number => list.reduce((n, c) => n + c.has, 0);

/** What one part of a cost takes off, and where from; one: all of it off one permanent. */
interface Removal { from: { id: ObjId; kind: string; has: number }[]; n: number; one: boolean }
/**
 * Whether the counters suffice for every part at once (CR 601.2h): one counter pays for one of them.
 * Enough for any of the parts together, among the counters those parts could take, is enough for all.
 */
function enoughTogether(all: readonly Removal[]): boolean {
  const single = all.findIndex((r) => r.one && r.n > 0);
  if (single >= 0) {
    const r = all[single] as Removal;
    return holders(r.from, r.n).some((id) => enoughTogether(all.map((x, i) => (i === single ? { ...x, from: x.from.filter((c) => c.id === id), one: false } : x))));
  }
  for (let set = 1; set < 2 ** all.length; set++) {
    const some = all.filter((_r, i) => (set >> i) % 2 === 1);
    const from = new Map(some.flatMap((r) => r.from).map((c) => [c.id + ' ' + c.kind, c]));
    if (sumOf([...from.values()]) < some.reduce((n, r) => n + r.n, 0)) return false;
  }
  return true;
}

/** The question how the removal is spread: one share for each permanent that has such counters, no more than it has. */
function spreadPrompt(state: GameState, lib: CardLibrary, ctx: PayContext, part: RemovePart, n: number): Prompt {
  const from = counterSources(state, lib, ctx.seat, part, ctx.source);
  let left = n;
  const amounts = from.map((c) => { const take = Math.min(left, c.has); left -= take; return take; });
  return makePrompt(state, {
    seat: ctx.seat, title: 'removing ' + (part.kind === '*' ? '' : part.kind + ' ') + 'counters to pay a cost', for: ctx.obj,
    body: { k: 'divide', total: n, among: from.map((c) => ({ obj: c.id })), min: 0, most: from.map((c) => c.has), ...(part.kind === '*' ? { of: from.map((c) => c.kind + ' counters') } : {}) }, default: { k: 'divide', amounts },
  });
}

/**
 * The counters a part takes when they can come off in one way only: one kind on one permanent, all there are, none.
 * Then there is nothing to ask (CR 118.3). null: it is the payer's choice.
 */
function onlySpread(from: readonly { id: ObjId; kind: string; has: number }[], n: number): string[] | null {
  if (n > 0 && from.length !== 1 && sumOf(from) !== n) return null;
  return from.flatMap((s) => Array.from({ length: s.has }, () => counterKey(s.id, s.kind))).slice(0, n);
}

/** For a payment inside an effect (effects/counterspells.ts): the question how a cost's counters are spread, or null when it has none to spread or there is one way only. */
export function askSpread(state: GameState, lib: CardLibrary, seat: Seat, cost: CostIR, source: ObjId | null, obj: ObjId): Prompt | null {
  const part = cost.parts.find((p): p is RemovePart => p.k === 'removeCounters' && spreads(p));
  return part && typeof part.n === 'number' && onlySpread(counterSources(state, lib, seat, part, source), part.n) === null ? spreadPrompt(state, lib, { seat, source, obj } as PayContext, part, part.n) : null;
}
/** The counters taken, as payCost wants them (one entry for each): as amounts says, else the first there are. */
export function spreadPicks(state: GameState, lib: CardLibrary, seat: Seat, part: CostPart, source: ObjId | null, amounts?: readonly number[]): string[] {
  if (part.k !== 'removeCounters' || !spreads(part) || typeof part.n !== 'number') return [];
  const from = counterSources(state, lib, seat, part, source);
  const keys = from.flatMap((c, i) => Array.from({ length: Math.min(c.has, amounts === undefined ? c.has : amounts[i] ?? 0) }, () => counterKey(c.id, c.kind)));
  return keys.slice(0, part.n);
}

/** The cost with the permanent named that part i takes its counters from. */
const fromOne = (cost: CostIR, i: number, id: ObjId): CostIR => ({ ...cost, parts: cost.parts.map((p, k) => (k === i && p.k === 'removeCounters' ? { ...p, one: id } : p)) });

interface Resolved { part: ObjectPart; objs: ObjId[] }
/** Whether counters of a kind can be put on the source as a cost: it is on the battlefield and no rule in force forbids it (CR 118.3, 614.17b). */
export function canPutOn(state: GameState, lib: CardLibrary, source: ObjId | null, kind: string): boolean {
  return source !== null && findObject(state, source)?.zone === 'battlefield' && !countersForbidden(state, lib, { obj: source }, kind);
}

interface PartsCheck { ok: true; objects: Resolved[]; life: number; energy: number; counters: { on: ObjId; kind: string; n: number }[]; put: { kind: string; n: number }[]; mill: number; exileTop: number; exert: boolean; unattach: ObjId | null }

/** Checks every non-mana part of a cost; chosen[i] are the objects for parts[i]. */
function checkParts(
  state: GameState, lib: CardLibrary, seat: Seat, cost: CostIR, source: ObjId | null, chosen: readonly (readonly ObjId[])[], x: number | null,
): PartsCheck | Refusal {
  const objects: Resolved[] = [];
  const counters: { on: ObjId; kind: string; n: number }[] = [];
  const put: { kind: string; n: number }[] = [];
  const taken = new Set<ObjId>();
  let life = 0;
  let energy = 0;
  let mill = 0;
  let exileTop = 0;
  let exerts = false;
  let unattaches: ObjId | null = null;
  for (let i = 0; i < cost.parts.length; i++) {
    const part = cost.parts[i] as CostPart;
    if (part.k === 'unread') return refuse('This cost was not understood and has to be paid by hand: ' + part.text);
    const n = quantity(part.n, x, { state, lib, seat });
    if (n === null) return refuse('The engine cannot work out how much this costs. Pay it by hand.');
    if (part.k === 'life') { life += n; continue; }
    if (part.k === 'givesLife') { if (!givenLife(state, lib, seat, part)) return refuse('A player who would gain life for this cost cannot.'); continue; }
    if (part.k === 'energy') {
      energy += n;
      if (energy > energyOf(state, seat)) return refuse(NO_ENERGY);
      continue;
    }
    if (part.k === 'removeCounters') {
      // One entry of the choice for each counter: the permanent it comes off.
      if (spreads(part)) {
        const few = 'There are not enough ' + (part.kind === '*' ? '' : part.kind + ' ') + 'counters to remove.';
        const keys = chosen[i] ?? [];
        const from = counterSources(state, lib, seat, part, source);
        if (keys.length !== n || (part.one !== undefined && new Set(keys.map((k) => counterOf(k).on)).size > 1)) return refuse(few);
        for (const key of new Set(keys)) {
          const c = counterOf(key);
          counters.push({ ...c, n: keys.filter((x) => x === key).length });
          const wanted = counters.filter((o) => o.on === c.on && o.kind === c.kind).reduce((s, o) => s + o.n, 0);
          if ((from.find((s) => s.id === c.on && s.kind === c.kind)?.has ?? 0) < wanted) return refuse(few);
        }
        continue;
      }
      const from = source === null ? [] : Array.from({ length: n }, () => source);
      if ( (source === null || !findObject(state, source))) return refuse('There are not enough ' + part.kind + ' counters to remove.');
      for (const id of new Set(from)) counters.push({ on: id, kind: part.kind, n: from.filter((x) => x === id).length });
      const wanted = (id: ObjId): number => counters.filter((c) => c.on === id && c.kind === part.kind).reduce((s, c) => s + c.n, 0);
      if (from.some((id) => (getObject(state, id).counters[part.kind] ?? 0) < wanted(id))) return refuse('There are not enough ' + part.kind + ' counters to remove.');
      // CR 118.3, 101.2: counters that can't be removed can't pay for anything.
      if (from.some((id) => counterStays(state, lib, id, part.kind))) return refuse('Its ' + part.kind + " counters can't be removed.");
      continue;
    }
    if (part.k === 'putCounters') {
      if (!canPutOn(state, lib, source, part.kind)) return refuse('The ' + part.kind + ' counters cannot be put on it now.');
      put.push({ kind: part.kind, n });
      continue;
    }
    if (part.k === 'exert') {
      if (source === null || findObject(state, source)?.zone !== 'battlefield') return refuse('Only a permanent on the battlefield can be exerted.');   // CR 701.43c
      exerts = true;
      continue;
    }
    if (part.k === 'unattach') {
      if (!canUnattach(state, lib, comesOff(part, source))) return refuse('It is attached to nothing, or cannot be unattached.');
      unattaches = comesOff(part, source);
      continue;
    }
    if (part.k === 'mill') {
      if (part.exile) exileTop += n; else mill += n;
      if (state.zones.library[seat]!.length < mill + exileTop) return refuse('There are not enough cards in your library' + (part.exile ? '.' : ' to mill.'));
      continue;
    }
    let objs: ObjId[];
    const one = theOne(state, part, source);
    if (one !== undefined) {
      if (one === null || !usable(state, lib, seat, part, source, one, null)) return refuse('This cannot be used to ' + WORD[part.k] + ' itself now.');
      objs = [one];
    } else if (part.all) {
      objs = candidatesFor(state, lib, seat, part, source);
    } else if (part.random) {
      // Which of them is settled as the cost is paid (payCost); here only that there are enough.
      objs = candidatesFor(state, lib, seat, part, source).filter((id) => !taken.has(id)).slice(0, n);
      if (objs.length !== n) return refuse('There are not enough cards in your hand to discard.');
    } else {
      objs = [...(chosen[i] ?? [])];
      // CR 702.122a: crew taps any number, whose power adds up to the total or more.
      const crew = part.k === 'tapOther' ? part.totalPower : undefined;
      const evidence = evidenceOf(part);
      if (evidence !== undefined && manaTotal(state, lib, objs) < evidence) return refuse('Exile cards with total mana value ' + evidence + ' or greater from your graveyard.');
      if (crew === undefined && evidence === undefined && (part.orMore ? objs.length < n : objs.length !== n)) return refuse('Choose exactly ' + n + ' to ' + WORD[part.k] + '.');
      if (part.alike && !goTogether(state, lib, objs, part.alike)) return refuse(UNLIKE[part.alike]);
      for (const id of objs) {
        if (!usable(state, lib, seat, part, source, id, part.what.t === 'choose' ? part.what.filter : null)) return refuse('One of the things chosen to ' + WORD[part.k] + ' does not qualify.');
      }
    }
    for (const id of objs) {
      if (taken.has(id)) return refuse('The same object cannot be chosen twice for a cost.');
      taken.add(id);
    }
    if (part.k === 'tapOther' && part.totalPower !== undefined && totalPower(state, lib, objs, part) < part.totalPower) {
      return refuse('Tap creatures with total power ' + part.totalPower + ' or more.');
    }
    objects.push({ part, objs });
  }
  return { ok: true, objects, life, energy, counters, put, mill, exileTop, exert: exerts, unattach: unattaches };
}

// ---------------------------------------------------------------------------------------------
// Checking a payment plan
// ---------------------------------------------------------------------------------------------

interface PlanCheck { ok: true; virtual: ManaUnit[]; spend: number[]; life: number; tapLife: number; tapEnergy: number; hurt: number }

/**
 * Whether the plan really pays the mana of the cost, and what it would do (CR 601.2g-h, 605.3a):
 * each tap is an ability the seat could activate in turn, the units named are in the pool as it
 * will be after the taps and may be spent here (CR 106.6), and they pay the cost exactly.
 */
function checkPlan(
  state: GameState, lib: CardLibrary, seat: Seat, symbols: readonly CostSymbol[], plan: PaymentPlan, x: number | null,
  forObj: ObjId | null, sourceTapped: ObjId | null, free = false,
): PlanCheck | Refusal {
  if (symbols.some((s) => s.kind === 'x') && x === null) return refuse('Announce X first.');
  if (plan.x !== null && x !== null && plan.x !== x) return refuse('The plan is for a different X.');
  const virtual: ManaUnit[] = playerOf(state, seat).pool.map((u) => clone(u));
  const tapped = new Set<ObjId>();
  const sacrificed = new Set<ObjId>();
  let tapLife = 0;
  let tapEnergy = 0;
  let hurt = 0;
  for (const tap of plan.taps) {
    const checked = checkActivation(state, lib, seat, tap.source, tap.ability);
    if (!checked.ok) return checked;
    const { info, d } = checked;
    if (info.tap || info.untap) {
      if (tapped.has(tap.source) || tap.source === sourceTapped) return refuse(d.name + ' cannot be tapped twice.');
      tapped.add(tap.source);
    }
    if (info.sacrificeSelf) {
      if (sacrificed.has(tap.source)) return refuse(d.name + ' cannot be sacrificed twice.');
      sacrificed.add(tap.source);
    }
    const option = optionFor(info, tap.produce);
    const picked = pickOption(info, option < 0 ? -1 : option);
    if (typeof picked !== 'number') return refuse(d.name + ' cannot add that mana.');
    tapLife += info.life;
    tapEnergy += info.energy ?? 0;
    if (tapEnergy > energyOf(state, seat)) return refuse(NO_ENERGY);
    hurt += info.riderLife ?? 0;
    virtual.push(...unitsOf(d, info, picked));
  }
  // (CR 119.4: a cost of no life can be paid at any life total, 0 or less included.)
  if (plan.life + tapLife > 0 && plan.life + tapLife > playerOf(state, seat).life) return refuse('You do not have enough life.');
  // What the mana's own ability takes is gone before life is paid as a cost (CR 601.2g-h, 605.3b).
  if (plan.life > 0 && plan.life + tapLife + hurt > playerOf(state, seat).life) return refuse('You do not have enough life.');
  if (plan.life + tapLife > 0 && lifeLocked(state, lib, seat, 'lose', 'payment')) return refuse(LIFE_LOCKED);
  if (plan.life > 0 && !free && lifeBarred(state, lib)) return refuse(LIFE_BARRED);
  const seen = new Set<number>();
  const target = payTargetOf(state, lib, forObj);
  for (const i of plan.fromPool) {
    const unit = virtual[i];
    if (!Number.isInteger(i) || !unit || seen.has(i)) return refuse('The plan spends mana that is not there.');
    seen.add(i);
    if (!maySpend(unit, target)) return refuse('That mana is restricted and cannot be spent here.');
  }
  const spent = plan.fromPool.map((i) => virtual[i] as ManaUnit);
  if (!exactlyPays(asPaid(state, lib, seat, target, symbols), x ?? 0, spent, plan.life)) {
    return refuse(plan.fromPool.length === 0 && symbols.length > 0 ? 'The plan does not pay the cost.' : 'The mana in the plan does not exactly pay the cost.');
  }
  return { ok: true, virtual, spend: [...plan.fromPool], life: plan.life, tapLife, tapEnergy, hurt };
}

/** The ability's source for a stack object, or null for a spell. */
function sourceOf(state: GameState, id: ObjId | null): ObjId | null {
  const obj = id === null ? undefined : findObject(state, id);
  return obj?.stack?.kind !== undefined && obj.stack.kind !== 'spell' ? obj.stack.source : null;
}

/** The players whose gain of life is the cost (CR 119.7: where one of them can't gain life it can't be paid), or null. */
function givenLife(state: GameState, lib: CardLibrary, seat: Seat, part: Extract<CostPart, { k: 'givesLife' }>): Seat[] | null {
  const who = typeof part.who === 'object' ? [part.who.seat] : opponentsOf(state, seat).slice(0, part.who === 'others' ? undefined : 1);
  return who.length === 0 || who.some((s) => state.players[s]?.status !== 'playing' || lifeLocked(state, lib, s, 'gain')) ? null : who;
}

function lifeOfParts(cost: CostIR, x: number | null, who: { state: GameState; lib: CardLibrary; seat: Seat }): number {
  return cost.parts.reduce((n, p) => n + (p.k === 'life' ? quantity(p.n, x, who) ?? 0 : 0), 0);
}

// ---------------------------------------------------------------------------------------------
// Paying
// ---------------------------------------------------------------------------------------------

/** n of these, picked by the game's generator (CR 701.9b). */
function randomOf(state: GameState, from: readonly ObjId[], n: number): ObjId[] {
  const left = [...from];
  return Array.from({ length: Math.min(n, left.length) }, () => left.splice(nextInt(state, left.length), 1)[0] as ObjId);
}

export const payCost: CostsModule['payCost'] = (state, lib, seat, cost, source, choices, forObj) => {
  const symbols = cost.mana ?? [];
  const x = choices.x ?? choices.plan?.x ?? null;
  if (symbols.some((s) => s.kind === 'x') && x === null) return refuse('Announce X first.');

  // 1. Everything is checked before anything happens (CR 118.3, 601.2h).
  const parts = checkParts(state, lib, seat, atX(cost, x), source, choices.chosen, x);
  if (!parts.ok) return parts;
  let sourceObj: ReturnType<typeof findObject> = undefined;
  if (cost.tap || cost.untap) {
    sourceObj = source === null ? undefined : findObject(state, source);
    if (!sourceObj || sourceObj.zone !== 'battlefield' || controllerOf(state, lib, sourceObj) !== seat) return refuse('There is nothing of yours to tap for this cost.');
    if (cost.tap && sourceObj.status.tapped) return refuse(chars(state, lib, sourceObj.id).name + ' is already tapped.');
    if (cost.untap && !sourceObj.status.tapped) return refuse(chars(state, lib, sourceObj.id).name + ' is not tapped.');
    if (sickForTap(state, sourceObj, chars(state, lib, sourceObj.id), lib)) return refuse('It came under your control this turn, so it cannot use {T} yet.');
  }
  let plan = choices.plan;
  if (plan === null) {
    plan = planPaymentWith(state, lib, seat, cost, { x, forObj }, { poolOnly: true });
    if (plan === null) return refuse('The mana in your pool cannot pay this cost.');
  }
  const checked = checkPlan(state, lib, seat, symbols, plan, x, forObj, cost.tap ? source : null, cost.free);
  if (!checked.ok) return checked;
  if (parts.energy > 0 && parts.energy + checked.tapEnergy > energyOf(state, seat)) return refuse(NO_ENERGY);
  const lifeTotal = checked.life + parts.life;
  if (lifeTotal + checked.tapLife > 0 && lifeTotal + checked.tapLife + (lifeTotal > 0 ? checked.hurt : 0) > playerOf(state, seat).life) return refuse('You do not have enough life.');
  if (lifeTotal + checked.tapLife > 0 && lifeLocked(state, lib, seat, 'lose', 'payment')) return refuse(LIFE_LOCKED);
  if (lifeTotal > 0 && !cost.free && lifeBarred(state, lib)) return refuse(LIFE_BARRED);

  // Asked before anything is paid: a tap may sacrifice what lets life be paid for a color.
  const spending = checked.spend.map((i) => checked.virtual[i] as ManaUnit);
  const phyrexian = checked.life === 0 ? 0 : phyrexianPaid(state, lib, seat, payTargetOf(state, lib, forObj), symbols, checked.life / PHYREXIAN_LIFE,
    (left, lives) => exactlyPays(left, x ?? 0, spending, lives * PHYREXIAN_LIFE));

  // 2. Doing it.
  const paid: PaidRecord = emptyPaid();
  for (const tap of plan.taps) {
    const info = checkActivation(state, lib, seat, tap.source, tap.ability);
    if (!info.ok) throw new Error('payCost: a checked tap became illegal: ' + info.reason);
    const out = activateNow(state, lib, seat, tap.source, tap.ability, optionFor(info.info, tap.produce), true);
    if (!out.ok) throw new Error('payCost: a checked tap was refused: ' + out.reason);
  }
  const pool = playerOf(state, seat).pool;
  const spend = [...checked.spend].sort((a, b) => b - a);
  const units = checked.spend.map((i) => pool[i] as ManaUnit);
  for (const i of spend) pool.splice(i, 1);
  paid.mana = units.map((u) => clone(u));
  paid.life = pay(state, seat, lifeTotal);
  for (const p of cost.parts) if (p.k === 'givesLife') for (const s of givenLife(state, lib, seat, p) ?? []) gainLife(state, lib, s, quantity(p.n, x, { state, lib, seat }) ?? 0);
  payEnergy(state, seat, parts.energy);
  if (phyrexian > 0) paid.phyrexian = phyrexian;
  if (cost.tap && sourceObj) { sourceObj.status.tapped = true; emit(state, 'public', { k: 'tap', obj: sourceObj.id }); paid.tapped.push(sourceObj.id); }
  if (cost.untap && sourceObj) { sourceObj.status.tapped = false; emit(state, 'public', { k: 'untap', obj: sourceObj.id }); }
  for (const c of parts.counters) {
    const have = getObject(state, c.on);
    const left = (have.counters[c.kind] ?? 0) - c.n;
    if (left > 0) have.counters[c.kind] = left; else delete have.counters[c.kind];
    emit(state, 'public', { k: 'counters', on: { obj: have.id }, kind: c.kind, delta: -c.n, by: seat });
  }
  if (parts.exert) exert(state, seat, source as ObjId);
  if (parts.unattach !== null) unattach(state, getObject(state, parts.unattach));
  for (const c of parts.put) putCounters(state, lib, source as ObjId, c.kind, c.n, seat, 0, undefined, true);
  const milled = millForCost(state, lib, seat, parts.mill);
  const moves = (milled > 0 ? state.zones.library[seat]!.slice(-milled).reverse() : []).map((id) => makeMoveRequest(id, 'graveyard', 'mill'));
  if (parts.exileTop > 0) {
    const library = state.zones.library[seat]!;
    const top = library.slice(0, library.length - moves.length).slice(-parts.exileTop).reverse();
    moves.push(...top.map((id) => makeMoveRequest(id, 'exile', 'cost')));
    paid.exiled.push(...top);
  }
  const named = parts.objects.flatMap((o) => (o.part.random ? [] : o.objs));
  for (const { part, objs: said } of parts.objects) {
    const objs = part.random ? randomOf(state, candidatesFor(state, lib, seat, part, source).filter((id) => !named.includes(id)), said.length) : said;
    // A card taken at random for one part is not there for the next.
    if (part.random) named.push(...objs);
    if (part.k === 'tapOther') {
      // Crew asks for a total power (CR 702.122a); its own line says who tapped for what. Teamwork does too, and crews nothing (CR 702.194a).
      if (part.totalPower !== undefined && !part.team && source !== null) { emit(state, 'public', { k: 'crew', seat, obj: source, crew: [...objs], ...(part.saddle ? { saddle: true as const } : {}) }); const by = (turnLog(state).crewedBy ??= {}); by[source] = [...(by[source] ?? []), ...objs]; }
      for (const id of objs) { getObject(state, id).status.tapped = true; emit(state, 'public', { k: 'tap', obj: id }); paid.tapped.push(id); }
      continue;
    }
    if (part.k === 'reveal') {
      // The card itself is shown by its ability (ActivatedIR shown; casting.ts).
      if (part.what.t === 'self') continue;
      // A card in hand is shown to all while what it pays for is on the stack; a permanent beheld is seen anyway (CR 701.4a, 701.20a).
      if (part.orYours) paid.beheld = [...objs];
      const shown = objs.filter((id) => getObject(state, id).zone === 'hand');
      if (shown.length > 0) paid.revealed = [...paid.revealed ?? [], ...shown.map((id) => clone(chars(state, lib, id)))];
      for (const id of shown) showInHand(state, id, 'all', state.casting ? { stack: state.casting.obj } : undefined);
      if (shown.length > 0) emit(state, 'public', { k: 'reveal', to: 'all', objs: shown });
      continue;
    }
    if (part.k === 'counterOn') { for (const id of objs) if (part.counter) putCounters(state, lib, id, part.counter.kind, typeof part.counter.n === 'number' ? part.counter.n : x ?? 0, seat, 0, undefined, true); continue; }
    if (part.k === 'returnToHand') {
      const was = state.turn.combat?.attackers.find((a) => objs.includes(a.id))?.target;
      if (was) paid.attacked = clone(was);
    }
    if (part.k === 'untapOther') {
      for (const id of objs) { getObject(state, id).status.tapped = false; emit(state, 'public', { k: 'untap', obj: id }); }
      continue;
    }
    const to: ZoneName = part.k === 'returnToHand' ? 'hand' : part.k === 'toLibrary' ? 'library' : part.k === 'exile' ? 'exile' : 'graveyard';
    const cause = part.k === 'sacrifice' ? 'sacrifice' : part.k === 'discard' ? (part.cycling ? 'cycle' : 'discard') : 'cost';
    for (const id of objs) moves.push(makeMoveRequest(id, to, cause, { ...(part.bottom ? { pos: 'bottom' as const } : {}), ...(cause === 'cycle' && x !== null ? { x } : {}), ...(cause === 'discard' && choices.by !== undefined ? { by: choices.by } : {}) }));
    const into = part.k === 'sacrifice' ? paid.sacrificed : part.k === 'discard' ? paid.discarded : part.k === 'exile' ? paid.exiled : paid.returned;
    if (part.k !== 'toGraveyard' && part.k !== 'toLibrary') into.push(...objs);
  }
  const gone = moves.length > 0 ? moveObjects(state, lib, moves, choices.moment) : [];
  const held = parts.objects.flatMap((o) => (o.part.linked ? o.objs : []));
  const linked = gone.flatMap((m) => (m.k === 'moved' && held.includes(m.old) && m.to === 'exile' && m.obj !== null ? [m.obj] : []));
  if (linked.length > 0) paid.linked = linked;
  const own = gone.find((m) => m.k === 'moved' && m.old === source);
  // CR 400.7j: a public zone only; a card in a hand or a library is found by nobody.
  if (own?.k === 'moved' && own.obj !== null && (own.to === 'exile' || own.to === 'graveyard')) paid.source = own.obj;
  if (cost.parts.some((p) => evidenceOf(p) !== undefined)) emit(state, 'public', { k: 'evidence', seat });
  if (cost.parts.some((p) => 'forage' in p && p.forage)) emit(state, 'public', { k: 'did', act: 'forages', seat });
  for (const { part, objs } of parts.objects) if (part.team) for (const id of objs) noteActed(state, id, 'teamsUp');
  return { ok: true, paid };
};

/** Whether a player could pay this much life now (CR 119.4, 119.8), and paying it outside a cost. */
export const canPayLife = (state: GameState, lib: CardLibrary, seat: Seat, n: number): boolean => n <= playerOf(state, seat).life && !lifeLocked(state, lib, seat, 'lose', 'payment');
export const payLife = (state: GameState, seat: Seat, n: number): void => { pay(state, seat, n); };

/** Pays life (CR 118.3b): lowers the total and tells everyone. Returns the amount. */
export function pay(state: GameState, seat: Seat, n: number): number {
  if (n <= 0) return 0;
  playerOf(state, seat).life -= n;
  emit(state, 'public', { k: 'life', seat, delta: -n, cause: 'payment' });
  return n;
}

// ---------------------------------------------------------------------------------------------
// Could it be paid
// ---------------------------------------------------------------------------------------------

/** canPay for a payment made for the stack object forObj, with X announced as x. */
export function canPayFor(state: GameState, lib: CardLibrary, seat: Seat, cost: CostIR, source: ObjId | null, forObj: ObjId | null, x: number | null, target?: PayTarget, bent: readonly ObjId[] = []): boolean {
  // CR 701.67a: untapped artifacts and creatures may pay the generic mana of a waterbend cost.
  if (cost.waterbend) {
    // What is tapped for that makes no mana for the rest: those that make none come first, and of the others as few as will do.
    const makers = new Set(manaSources(state, lib, seat).map((s) => s.source));
    const able = waterbenders(state, lib, seat, cost.tap ? source : null).sort((a, b) => Number(makers.has(a)) - Number(makers.has(b)));
    const most = waterbendReduce(cost, able.length, x ?? 0).used;
    for (let n = Math.min(most, able.filter((id) => !makers.has(id)).length); n <= most; n++) {
      const { waterbend: _w, ...less } = waterbendReduce(cost, n, x ?? 0).cost;
      if (canPayFor(state, lib, seat, less, source, forObj, x, target, able.slice(0, n))) return true;
    }
    return false;
  }
  if (cost.tap || cost.untap) {
    const obj = source === null ? undefined : findObject(state, source);
    if (!obj || obj.zone !== 'battlefield' || controllerOf(state, lib, obj) !== seat) return false;
    if (cost.tap && obj.status.tapped) return false;
    if (cost.untap && !obj.status.tapped) return false;
    if (sickForTap(state, obj, chars(state, lib, obj.id), lib)) return false;
  }
  cost = atX(cost, x);
  let life = 0;
  let energy = 0;
  let mill = 0;
  const removals: Removal[] = [];
  for (const part of cost.parts) {
    if (part.k === 'unread') return false;
    const n = quantity(part.n, x ?? 0, { state, lib, seat });
    if (n === null) return false;
    if (part.k === 'life') life += n;
    else if (part.k === 'givesLife') { if (!givenLife(state, lib, seat, part)) return false; }
    else if (part.k === 'energy') {
      energy += n;
      if (energy > energyOf(state, seat)) return false;
    }
    else if (part.k === 'removeCounters' && spreads(part)) {
      removals.push({ from: counterSources(state, lib, seat, part, source), n, one: part.one === true });
    } else if (part.k === 'removeCounters') {
      const obj = source === null ? undefined : findObject(state, source);
      if (!obj || (obj.counters[part.kind] ?? 0) < n || (n > 0 && counterStays(state, lib, obj.id, part.kind))) return false;
      removals.push({ from: [{ id: obj.id, kind: part.kind, has: obj.counters[part.kind] ?? 0 }], n, one: false });
    } else if (part.k === 'putCounters') {
      if (!canPutOn(state, lib, source, part.kind)) return false;
    } else if (part.k === 'exert') {
      if (source === null || findObject(state, source)?.zone !== 'battlefield') return false;
    } else if (part.k === 'unattach') {
      if (!canUnattach(state, lib, comesOff(part, source))) return false;
    } else if (part.k === 'mill') {
      mill += n;   // (What is exiled off the top of the library counts too.)
      if (state.zones.library[seat]!.length < mill) return false;
    } else if (part.all) {
      continue;   // CR 118.5: an empty hand can be discarded.
    } else if (part.k === 'tapOther' && part.totalPower !== undefined) {
      if (suggestCrew(state, lib, candidatesFor(state, lib, seat, part, source), part.totalPower, part) === null) return false;
    } else if (evidenceOf(part) !== undefined) {
      if (suggestEvidence(state, lib, candidatesFor(state, lib, seat, part as ObjectPart, source), evidenceOf(part) as number) === null) return false;
    } else if (candidatesFor(state, lib, seat, part, source).length < (part.what.t === 'choose' ? n : 1)) return false;
  }
  if (!enoughTogether(removals)) return false;
  const several = choosingParts(cost, x ?? 0, { state, lib, seat }).filter((c) => c.part.totalPower === undefined && evidenceOf(c.part) === undefined);
  if (several.length > 1 && apart(several.map((c) => ({ from: candidatesFor(state, lib, seat, c.part, source), n: c.n }))) === null) return false;
  if (life > 0 && life > playerOf(state, seat).life) return false;
  if (life > 0 && (lifeLocked(state, lib, seat, 'lose', 'payment') || (!cost.free && lifeBarred(state, lib)))) return false;
  const extra: PlanExtra = { exclude: [...(cost.tap && source !== null ? [source] : []), ...bent], reserveLife: life, ...(target ? { target } : {}) };
  return planPaymentWith(state, lib, seat, cost, { x, forObj }, extra) !== null;
}

/** Whether seat could pay to activate this ability of a source, also with mana that may only be spent on such abilities (CR 106.6). */
export function canPayAbility(state: GameState, lib: CardLibrary, seat: Seat, cost: CostIR, d: Derived, ir: AbilityOf<'activated'>): boolean {
  return canPayFor(state, lib, seat, cost, d.id, null, null, { kind: 'ability', d, ir, xCost: (cost.mana ?? []).some((s) => s.kind === 'x') });
}

/**
 * Why the parts of a cost that are not mana could not be paid, or null (CR 118.3, 601.2h): asked before a
 * spell or ability is begun, since a question that can only be cancelled helps nobody. Mana may still be
 * made on the way (CR 601.2g), and a part the engine does not read or count is settled by the players.
 */
export function partsProblem(state: GameState, lib: CardLibrary, seat: Seat, cost: CostIR, source: ObjId | null): string | null {
  const parts = cost.parts.filter((p) => p.k !== 'unread' && quantity(p.n, 0, { state, lib, seat }) !== null);
  const can = (some: CostPart[]): boolean => canPayFor(state, lib, seat, { parts: some, ...(cost.free ? { free: true as const } : {}) }, source, null, null);
  if (parts.length === 0 || can(parts)) return null;
  const bad = parts.filter((p) => !can([p]));
  const name = source === null || !findObject(state, source) ? 'it' : chars(state, lib, source).name;
  return 'You cannot pay this cost: ' + costText({ parts: bad.length > 0 ? bad : parts }).replace(/~/g, () => name) + '.';
}

/** Whether only a rule about casting and activating (RuleModIR payBan) keeps seat from paying the parts of this cost. */
export const costBarred = (state: GameState, lib: CardLibrary, seat: Seat, cost: CostIR, source: ObjId | null): boolean =>
  lifeBarred(state, lib) && partsProblem(state, lib, seat, cost, source) !== null && partsProblem(state, lib, seat, freed(cost), source) === null;

/** Whether seat could pay this cost for the spell or ability obj on the stack, with this X (casting.ts bounds X by it). */
export function couldPayFor(state: GameState, lib: CardLibrary, seat: Seat, cost: CostIR, obj: ObjId, x: number): boolean {
  return canPayFor(state, lib, seat, cost, sourceOf(state, obj), obj, x);
}

/**
 * Whether seat cannot pay a cost only because of which cards are in their hand ("discard a land card"), so that the
 * others could take it to be payable (CR 400.2, hidden.ts): the player is told so in private, where they would be asked.
 */
export function secretlyShort(state: GameState, lib: CardLibrary, seat: Seat, cost: CostIR, source: ObjId | null): boolean {
  let ofHand = false;
  const parts = cost.parts.map((part): CostPart => {
    if (!namesObjects(part) || part.what.t !== 'choose' || part.all || zoneOfPart(part) !== 'hand') return part;
    ofHand = true;
    return { ...part, what: { ...part.what, filter: { zone: 'hand' } } };
  });
  return ofHand && holdsSecret(state, seat) && !canPay(state, lib, seat, cost, source) && canPay(state, lib, seat, { ...cost, parts }, source);
}

export const canPay: CostsModule['canPay'] = (state, lib, seat, cost, source) => canPayFor(state, lib, seat, cost, source, null, null);

// ---------------------------------------------------------------------------------------------
// The 'pay' task and its answers
// ---------------------------------------------------------------------------------------------

interface PayContext { obj: ObjId; seat: Seat; cost: CostIR; source: ObjId | null; x: number | null }

function contextOf(state: GameState, t: TaskOf<'pay'>): PayContext {
  const obj = getObject(state, t.obj);
  return { obj: t.obj, seat: t.seat, cost: t.cost, source: sourceOf(state, t.obj), x: obj.stack?.x ?? null };
}

/**
 * The planner's proposal for the payment, or null when there is no way to pay as things stand:
 * any part of the cost that cannot be paid, not only the mana. A prompt with plan null is how
 * engine.defaultAnswer knows that the way on is to cancel (CR 601.2h, 734.1).
 */
function proposal(state: GameState, lib: CardLibrary, t: TaskOf<'pay'>, ctx: PayContext, memo: Record<string, Json>): PaymentPlan | null {
  const parts = checkParts(state, lib, ctx.seat, t.cost, ctx.source, chosenOf(t.cost, memo), ctx.x);
  const tapOk = !(t.cost.tap || t.cost.untap) || canPayFor(state, lib, ctx.seat, { parts: [], ...(t.cost.tap ? { tap: true as const } : {}), ...(t.cost.untap ? { untap: true as const } : {}) }, ctx.source, ctx.obj, ctx.x);
  return parts.ok && tapOk ? planFor(state, lib, ctx) : null;
}

/**
 * What a plan takes besides tapping (CR 118.3, 605.3a): life, a sacrifice, counters. The payer is
 * told before they agree to it, and not only which cards are used.
 */
export function planTakes(state: GameState, lib: CardLibrary, plan: PaymentPlan | null): { takes?: string[] } {
  const takes = (plan?.taps ?? []).flatMap((t) => {
    const d = findObject(state, t.source) ? chars(state, lib, t.source) : null;
    const ir = d?.abilities[t.ability]?.ir;
    if (!d || ir?.kind !== 'activated' || ir.cost.parts.length === 0) return [];
    return [d.name + ': ' + costText({ parts: ir.cost.parts }).replace(/^[A-Z]/, (c) => c.toLowerCase()).replace(/~/g, () => 'it')];
  });
  return takes.length > 0 ? { takes } : {};
}

/** The proposal of a waiting question changed: what it takes changes with it. */
function putPlan(state: GameState, lib: CardLibrary, body: Extract<PromptBody, { k: 'pay' }>, plan: PaymentPlan | null): void {
  body.plan = plan;
  delete body.takes;
  Object.assign(body, planTakes(state, lib, plan));
}

/** The question, with the proposal as its default. */
function askToPay(state: GameState, lib: CardLibrary, t: TaskOf<'pay'>, ctx: PayContext, memo: Record<string, Json>): void {
  const plan = proposal(state, lib, t, ctx, memo);
  // CR 601.2f: what made the total differ from the printed cost is said with it.
  const spell = findObject(state, t.obj);
  const changes = [...(spell && spell.stack?.kind === 'spell' && (spell.kind !== 'spellCopy' || spell.stack.castCopy) ? costChanges(state, lib, t.obj).notes : []), ...kickerNotes(state, lib, spell), ...wayNotes(state, lib, spell)];   // CR 702.33a: the kicker it includes; CR 118.9: the way it is cast
  const prompt = makePrompt(state, {
    seat: ctx.seat, title: 'paying a cost', for: ctx.obj,
    body: { k: 'pay', cost: t.cost, plan, ...(changes.length > 0 ? { changes } : {}), ...planTakes(state, lib, plan) }, default: { k: 'pay', plan },
  });
  ask(state, prompt, { ...t, stage: 3, memo });
}

/**
 * Brings the proposal of a waiting 'pay' prompt up to date. engine.apply calls it after every
 * accepted action: the payer may have made mana by hand (CR 605.3a) or the board may have been
 * fixed since the question was asked, and the prompt's default must stay a legal answer that
 * pays (contracts.ts, "Prompts"). The prompt keeps its id.
 */
export function refreshPayPrompt(state: GameState, lib: CardLibrary): void {
  const prompt = openPrompts(state).find((p) => p.body.k === 'pay');
  const t = state.agenda.at(-1);
  if (prompt && prompt.body.k === 'pay' && prompt.body.declaring !== undefined) {
    // A cost to attack or block (combat.ts asks): the default pays the plan, or takes the declaration back when there is none.
    const plan = planDeclarationPayment(state, lib, prompt.seat, prompt.body.cost, t && Array.isArray(t.memo.exclude) ? (t.memo.exclude as ObjId[]) : []);
    putPlan(state, lib, prompt.body, plan);
    prompt.default = plan ? { k: 'pay', plan } : { k: 'pay', plan: null, back: true };
    return;
  }
  if (!prompt || prompt.body.k !== 'pay' || !t || t.k !== 'pay') return;
  if (!findObject(state, t.obj)?.stack) return;
  const plan = proposal(state, lib, t, contextOf(state, t), t.memo);
  putPlan(state, lib, prompt.body, plan);
  prompt.default = { k: 'pay', plan };
}

function planFor(state: GameState, lib: CardLibrary, ctx: PayContext): PaymentPlan | null {
  const extra: PlanExtra = { exclude: ctx.cost.tap && ctx.source !== null ? [ctx.source] : [], reserveLife: lifeOfParts(ctx.cost, ctx.x, { state, lib, seat: ctx.seat }), ...(countsColors(state, lib, ctx) ? { colors: true } : {}) };
  return planPaymentWith(state, lib, ctx.seat, ctx.cost, { x: ctx.x, forObj: ctx.obj }, extra);
}

/** Whether the colors of the mana spent on a spell matter to it: sunburst (CR 702.44a), "for each color of mana spent to cast it", or a waiting "when you next cast ..., that spell gains sunburst". */
function countsColors(state: GameState, lib: CardLibrary, ctx: PayContext): boolean {
  if (findObject(state, ctx.obj)?.stack?.kind !== 'spell') return false;
  const d = chars(state, lib, ctx.obj);
  return d.abilities.some((a) => (a.ir.kind === 'keyword' && a.ir.kw === 'sunburst') || JSON.stringify(a.ir).includes('"spent":"colors"'))
    || state.delayed.some((w) => w.controller === ctx.seat && w.when.ev === 'cast' && JSON.stringify(w.effect).includes('"kw":"sunburst"') && matchBody(state, { ...w.when.filter, controller: 'any' }, d, ctx.seat, w.source));
}

const SAY: Record<ObjectPart['k'], string> = {
  sacrifice: 'Choose what to sacrifice', discard: 'Choose what to discard', exile: 'Choose what to exile',
  returnToHand: 'Choose what to return to your hand', tapOther: 'Choose what to tap', toGraveyard: 'Choose what to put into its owner\'s graveyard', counterOn: 'Choose what to put the counters on', reveal: 'Choose what to reveal', toLibrary: 'Choose what to put on top of your library', untapOther: 'Choose what to untap',
};
/** What is being paid for, by name: a spell, or the source of an ability. */
function payingFor(state: GameState, lib: CardLibrary, ctx: PayContext): string {
  const id = findObject(state, ctx.obj)?.stack?.kind === 'spell' ? ctx.obj : ctx.source;
  const o = id === null ? undefined : findObject(state, id);
  return o && !o.status.faceDown ? ' to pay for ' + chars(state, lib, o.id).name : '';
}
/** Prompt titles: what the player is doing, as the table reads it after their name (prompts.ts). */
const DOING: Record<ObjectPart['k'], string> = {
  sacrifice: 'choosing what to sacrifice', discard: 'choosing what to discard', exile: 'choosing what to exile',
  returnToHand: 'choosing what to return to their hand', tapOther: 'choosing what to tap', toGraveyard: 'choosing a card to pay with', counterOn: 'choosing what to put counters on', reveal: 'choosing what to reveal', toLibrary: 'choosing a card to put on their library', untapOther: 'choosing what to untap',
};

/** Whether anything among these is in a hand, which the others may not know (CR 400.2). */
export const fromHand = (state: GameState, from: readonly ObjId[]): boolean => from.some((id) => findObject(state, id)?.zone === 'hand');

/**
 * What a part takes when there is no choice: nothing (X = 0), or exactly as many cards or permanents as there are for it.
 * Of a hand only when that is the whole hand: else going on without a question would tell the others how many
 * cards in it fit (CR 400.2). null: the payer is asked.
 */
function onlyChoice(state: GameState, lib: CardLibrary, seat: Seat, part: ObjectPart, from: readonly ObjId[], n: number): ObjId[] | null {
  if (part.k === 'tapOther' && part.totalPower !== undefined) return null;
  if (part.alike && !goTogether(state, lib, from, part.alike)) return null;
  if (part.totalMana !== undefined) return null;
  if (n === 0) return [];
  if (from.length !== n) return null;
  return !fromHand(state, from) || zoneList(state, 'hand', seat).length === n ? [...from] : null;
}

const isEmptyCost = (cost: CostIR): boolean => (cost.mana?.length ?? 0) === 0 && !cost.tap && !cost.untap && cost.parts.length === 0;

/** Parts that need the payer to pick objects, with the number to pick. */
function choosingParts(cost: CostIR, x: number | null, who: { state: GameState; lib: CardLibrary; seat: Seat }): { i: number; part: ObjectPart; n: number }[] {
  const found: { i: number; part: ObjectPart; n: number }[] = [];
  cost.parts.forEach((part, i) => {
    if (!namesObjects(part) || part.what.t !== 'choose' || part.all || part.random) return;
    found.push({ i, part, n: quantity(part.n, x, who) ?? 0 });
  });
  return found;
}

/**
 * The 'pay' task. Stages (contracts.ts, "Tasks that ask": a task that asks comes back one stage
 * on, and run one stage back it asks the same question again):
 *   0  ask which objects pay the parts that need choosing (comes back at 1), or go to 2;
 *   1  take those choices into the memo, then as 2;
 *   2  pay at once when the cost has no mana in it; else ask the 'pay' prompt (comes back at 3);
 *   3  take the answer and pay; a payment that fails pays nothing and asks again as 2.
 */
export const runTask: TaskRunner<'pay'> = (state, lib, asked) => {
  const t = asksValueX(asked.cost) ? { ...asked, cost: atX(asked.cost, contextOf(state, asked).x) } : asked;
  if (!findObject(state, t.obj)?.stack) {
    // What was being paid for is gone (a fix took it off the stack): nothing is paid. An answer
    // already given is taken, so that nobody waits for it (agenda.ts).
    if (t.stage > 0 && state.pending && state.pending.answers.every((a) => a !== null)) takeAnswers(state);
    return;
  }
  const ctx = contextOf(state, t);
  const sd = getObject(state, t.obj).stack;
  if (!sd) throw new Error('pay: ' + t.obj + ' is not on the stack');
  let memo = t.memo;

  if (t.stage === 0) {
    if (isEmptyCost(t.cost)) { finish(state, ctx, emptyPaid()); return; }
    const choose = choosingParts(t.cost, ctx.x, { state, lib, seat: ctx.seat });
    const crewOf = (c: (typeof choose)[number]): number | undefined => (c.part.k === 'tapOther' ? c.part.totalPower : undefined);
    const doable = choose.every((c) => {
      const from = candidatesFor(state, lib, ctx.seat, c.part, ctx.source);
      const need = crewOf(c);
      const evidence = evidenceOf(c.part);
      if (evidence !== undefined) return suggestEvidence(state, lib, from, evidence) !== null;
      return need === undefined ? from.length >= c.n : suggestCrew(state, lib, from, need, c.part.k === 'tapOther' ? c.part : undefined) !== null;
    });
    const spread = t.cost.parts.flatMap((part, i) => (part.k === 'removeCounters' && spreads(part) ? [{ i, part, n: quantity(part.n, ctx.x) ?? 0 }] : []));
    const enough = spread.every((c) => enoughOf(c.part, counterSources(state, lib, ctx.seat, c.part, ctx.source), c.n));
    // "Remove X counters from a creature you control": which one first, when there is more than one that has them.
    const whose = spread.find((c) => c.part.one === true && c.n > 0);
    if (whose && doable && enough) {
      const on = holders(counterSources(state, lib, ctx.seat, whose.part, ctx.source), whose.n);
      if (on.length > 1) {
        ask(state, makePrompt(state, {
          seat: ctx.seat, title: 'choosing what the counters come off', for: ctx.obj,
          body: { k: 'chooseObjects', from: on, min: 1, max: 1, text: 'Remove ' + (whose.n === 1 ? 'a counter' : whose.n + ' counters') + ' from this' }, default: { k: 'chooseObjects', objs: on.slice(0, 1) },
        }), { ...t, stage: 1, memo: { oneOf: whose.i } });
        return;
      }
      pushTask(state, { ...t, stage: 0, memo: {}, cost: fromOne(t.cost, whose.i, on[0] as ObjId) });
      return;
    }
    if (choose.length + spread.length > 0 && doable && enough) {
      // What can be paid in one way only is no question (CR 118.3): it is settled, and only the rest is asked. (Of two removals each may
      // take what the other needs, so those are both asked.)
      const settled = { i: [] as number[], objs: [] as string[][] };
      const settle = (i: number, objs: string[] | null): boolean => { if (objs) { settled.i.push(i); settled.objs.push(objs); } return objs !== null; };
      // One permanent never pays for two parts, so what is settled for one leaves less for the next: until nothing more is.
      const left = (part: ObjectPart): ObjId[] => candidatesFor(state, lib, ctx.seat, part, ctx.source).filter((id) => !settled.objs.some((o) => o.includes(id)));
      let openChoose = choose;
      for (let was = -1; was !== openChoose.length;) {
        was = openChoose.length;
        openChoose = openChoose.filter((c) => !settle(c.i, onlyChoice(state, lib, ctx.seat, c.part, left(c.part), c.n)));
      }
      const openSpread = spread.filter((c) => !(spread.length === 1 && settle(c.i, onlySpread(counterSources(state, lib, ctx.seat, c.part, ctx.source), c.n))));
      if (openChoose.length + openSpread.length === 0) memo = { choose: settled.i, chosen: settled.objs };
      else {
        const each = choose.length > 1 && choose.every((c) => crewOf(c) === undefined && evidenceOf(c.part) === undefined) ? apart(choose.map((c) => ({ from: candidatesFor(state, lib, ctx.seat, c.part, ctx.source), n: c.n }))) : null;
        const prompts: Prompt[] = openChoose.map((c) => {
          const from = left(c.part);
          const need = crewOf(c);
          // CR 702.122a: any number of them, as long as their power adds up (crew.ts checks the answer).
          if (need !== undefined) {
            const { team, saddle }: PowerFor = c.part.k === 'tapOther' ? c.part : {};
            return makePrompt(state, {
              seat: ctx.seat, title: team ? 'choosing creatures for teamwork' : saddle ? 'choosing creatures to saddle with' : 'choosing creatures to crew with', for: ctx.obj,
              body: { k: 'chooseObjects', from, min: 0, max: from.length, text: crewText(need), totalPower: need, ...(team ? { team } : {}), ...(saddle ? { saddle } : {}) },
              default: { k: 'chooseObjects', objs: suggestCrew(state, lib, from, need, { ...(team ? { team } : {}), ...(saddle ? { saddle } : {}) }) ?? [] },
            });
          }
          const evidence = evidenceOf(c.part);
          if (evidence !== undefined) {
            return makePrompt(state, { seat: ctx.seat, title: 'collecting evidence', for: ctx.obj, ...evidenceBody(state, lib, from, evidence) });
          }
          return makePrompt(state, {
            seat: ctx.seat, title: DOING[c.part.k], for: ctx.obj, private: c.part.k === 'discard' || fromHand(state, from),
            body: { k: 'chooseObjects', from, min: c.n, max: c.part.orMore ? from.length : c.n, text: SAY[c.part.k] + payingFor(state, lib, ctx) + (c.part.alike ? TOGETHER[c.part.alike] : ''), ...(c.part.alike ? { alike: c.part.alike } : {}) },
            default: { k: 'chooseObjects', objs: c.part.alike ? alikeOnes(state, lib, from, c.n, c.part.alike).first : each?.[choose.indexOf(c)] ?? from.slice(0, c.n) },
          });
        });
        prompts.push(...openSpread.map((c) => spreadPrompt(state, lib, ctx, c.part, c.n)));
        ask(state, prompts, { ...t, stage: 1, memo: { choose: [...openChoose, ...openSpread].map((c) => c.i), settled: settled.i, settledAs: settled.objs, among: openSpread.map((c) => counterSources(state, lib, ctx.seat, c.part, ctx.source).map((s) => counterKey(s.id, s.kind))) } });
        return;
      }
    } else memo = {};
  } else if (t.stage === 1 && typeof t.memo.oneOf === 'number') {
    const a = takeAnswer(state, 'chooseObjects');
    pushTask(state, { ...t, stage: 0, memo: {}, cost: fromOne(t.cost, t.memo.oneOf, a.objs[0] as ObjId) });
    return;
  } else if (t.stage === 1) {
    const { answers } = takeAnswers(state);
    const idxs = (t.memo.choose ?? []) as number[];
    const among = (t.memo.among ?? []) as ObjId[][];
    const chosen: Json[] = idxs.map((_i, k) => {
      const a = answers[k];
      if (a?.k === 'divide') return a.amounts.flatMap((n, j) => Array.from({ length: n }, () => among[k - (idxs.length - among.length)]?.[j] as ObjId));
      if (!a || a.k !== 'chooseObjects') throw new Error('pay: expected a chooseObjects answer');
      return a.objs;
    });
    memo = { choose: [...idxs, ...((t.memo.settled ?? []) as number[])], chosen: [...chosen, ...((t.memo.settledAs ?? []) as string[][])] };
  } else if (t.stage >= 3) {
    const answer = takeAnswer(state, 'pay');
    const out = payCost(state, lib, ctx.seat, t.cost, ctx.source, { plan: answer.plan, x: ctx.x, chosen: chosenOf(t.cost, memo) }, ctx.obj);
    if (out.ok) {
      finish(state, ctx, out.paid);
      return;
    }
    // CR 601.2h: no partial payment. Nothing was paid; ask again until it can be, or is cancelled.
  }
  if (t.stage < 3 && (t.cost.mana ?? []).length === 0) {
    // Nothing to decide about a cost without mana ({T}, a sacrifice already chosen, life): it
    // is paid at once, with no question. When it cannot be paid the question is asked after
    // all, with no proposal, so that the player can cancel (CR 601.2h, 734.1).
    const out = payCost(state, lib, ctx.seat, t.cost, ctx.source, { plan: null, x: ctx.x, chosen: chosenOf(t.cost, memo) }, ctx.obj);
    if (out.ok) {
      finish(state, ctx, out.paid);
      return;
    }
  }
  askToPay(state, lib, t, ctx, memo);
};

/** The objects chosen for each part of the cost, from the task memo. */
function chosenOf(cost: CostIR, memo: Record<string, Json>): ObjId[][] {
  const idxs = (memo.choose ?? []) as number[];
  const stored = (memo.chosen ?? []) as ObjId[][];
  const chosen: ObjId[][] = cost.parts.map(() => []);
  idxs.forEach((i, k) => { chosen[i] = stored[k] ?? []; });
  return chosen;
}

/** Records what was paid on the stack object (CR 601.2h) and the commander tax inside it. */
function finish(state: GameState, ctx: PayContext, paid: PaidRecord): void {
  const obj = getObject(state, ctx.obj);
  const sd = obj.stack;
  if (!sd) throw new Error('pay: ' + ctx.obj + ' left the stack');
  paid.tax = sd.kind === 'spell' && sd.castFrom === 'command' && obj.card !== null ? tax(state, obj.card) : 0;
  sd.paid = paid;
}

/** The planner's proposal for the mana of a cost to attack or block (CR 508.1h, 509.1e), for nothing on the stack; null too when the life it asks is not there (CR 119.4). */
export function planDeclarationPayment(state: GameState, lib: CardLibrary, seat: Seat, cost: CostIR, exclude: readonly ObjId[] = []): PaymentPlan | null {
  const life = lifeOfParts(cost, null, { state, lib, seat });
  if (life > 0 && !canPayLife(state, lib, seat, life)) return null;
  return planPaymentWith(state, lib, seat, freed(cost), { x: null, forObj: null }, { exclude: [...exclude] });
}

export const checkAnswer: AnswerChecker = (state, lib, prompt, answer) => {
  if (prompt.body.k !== 'pay' || answer.k !== 'pay') return null;
  if (prompt.body.declaring !== undefined) {
    // Taking the declaration back is always allowed; a payment must really pay (CR 508.1i, 509.1f).
    if (answer.back) return null;
    const plan = answer.plan ?? planPaymentWith(state, lib, prompt.seat, freed(prompt.body.cost), { x: null, forObj: null }, { poolOnly: true });
    if (plan === null) return 'The mana in your pool cannot pay this cost yet.';
    const busy = plan.taps.find((tap) => tappedForAttack(state).includes(tap.source));
    if (busy) return chars(state, lib, busy.source).name + TAPPED_FOR_ATTACK;
    const checked = checkPlan(state, lib, prompt.seat, prompt.body.cost.mana ?? [], plan, null, null, null, true);
    return checked.ok ? null : checked.reason;
  }
  const obj = prompt.for === null ? undefined : findObject(state, prompt.for);
  if (!obj?.stack) return 'That payment is not for anything on the stack.';
  const cost = prompt.body.cost;
  const ctx: PayContext = { obj: obj.id, seat: prompt.seat, cost, source: sourceOf(state, obj.id), x: obj.stack.x };
  let plan = answer.plan;
  if (plan === null) {
    // The default of a prompt that had no proposal: always allowed (it only asks again, CR 601.2h).
    if (prompt.body.plan === null) return null;
    plan = planPaymentWith(state, lib, ctx.seat, cost, { x: ctx.x, forObj: ctx.obj }, { poolOnly: true });
    if (plan === null) return 'The mana in your pool cannot pay this cost yet.';
  }
  const checked = checkPlan(state, lib, ctx.seat, cost.mana ?? [], plan, ctx.x, ctx.obj, cost.tap ? ctx.source : null, cost.free);
  return checked.ok ? null : checked.reason;
};
