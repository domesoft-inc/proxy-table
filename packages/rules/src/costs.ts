// Costs and paying them (CR 118, 601.2f-h, 107.3).
//
// totalCost works out what a spell or ability on the stack costs (CR 601.2f). payCost pays a cost
// in full or not at all (CR 601.2h, 118.3): everything is checked first, so a refusal leaves the
// state untouched, and only then is anything done. The 'pay' task asks the player to accept the
// planner's proposal (payment.ts) or to pay from the pool after tapping by hand (CR 605.3a).
import { millCount } from './replace.js';
import type { Color, CostSymbol } from '@proxytable/shared';
import { ask, makePrompt, openPrompts, takeAnswer, takeAnswers } from './agenda.js';
import { allChars, chars, controllerOf } from './characteristics.js';
import { clone } from './clone.js';
import { tax } from './commander.js';
import { waterbendReduce, waterbenders } from './convoke.js';
import type { AnswerChecker, CostsModule, Refusal, TaskRunner } from './contracts.js';
import { emit } from './events.js';
import type { AbilityOf, CostIR, CostPart, ObjectFilter, Quantity } from './ir.js';
import type { CardLibrary } from './library.js';
import { halfCosts } from './library.js';
import {
  activateNow, checkActivation, matchesFilter, maySpend, optionFor, payTargetOf, pickOption, refuse, sickForTap, unitsOf,
} from './mana.js';
import { exactlyPays, planPaymentWith, type PlanExtra } from './payment.js';
import type { CostChanges } from './playerRules.js';
import { cantBeSacrificed, counted, lifeLocked, spellCostChanges } from './playerRules.js';
import { condition } from './triggers.js';
import type { PaymentPlan, Prompt } from './prompts.js';
import type { Derived, GameState, Json, ManaUnit, ObjId, PaidRecord, Seat, TaskOf, ZoneName } from './state.js';
import { emptyPaid, findObject, getObject, makeMoveRequest, playerOf, turnLog, zoneList } from './state.js';
import { moveObjects } from './zones.js';
import { kickerNotes } from './kicker.js';
import { payableWith, wayCost, wayNotes } from './castWays.js';
import { crewText, suggestCrew, totalPower } from './crew.js';

// ---------------------------------------------------------------------------------------------
// The total cost (CR 601.2f)
// ---------------------------------------------------------------------------------------------

/** CR 119.8: a player whose life total can't change can't pay life. */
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
  // CR 601.2f: {1} less for each permanent the caster said they will sacrifice.
  const times = sacrificesForLess(d) ? obj.stack?.times ?? 0 : 0;
  return times > 0 ? { ...changes, reduce: [...changes.reduce, { kind: 'generic', n: times }] } : changes;
}

const sacrificesForLess = (d: Derived): boolean => d.abilities.some((a) => a.ir.kind === 'static' && a.ir.mods.some((m) => 'rule' in m && m.rule.k === 'sacrificeForLess'));

/** Applies cost changes to mana symbols: increases, then reductions (CR 601.2f). One result for each way a colored-only reduction may come off (reduceColored). */
function applyChanges(symbols: readonly CostSymbol[], x: number, changes: CostChanges): CostSymbol[][] {
  const sum = split(symbols, x);
  for (const s of changes.add) {
    if (s.kind === 'generic') sum.generic += s.n; else if (s.kind === 'x') sum.generic += x; else sum.rest.push(clone(s));
  }
  for (const s of changes.reduce) reduceBy(sum, s);
  return reduceColored(sum, changes.colored ?? []).map((rest) => [...(sum.generic > 0 ? [{ kind: 'generic', n: sum.generic } as CostSymbol] : []), ...rest]);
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
    if (spare > 0) reduce.push({ kind: 'generic', n: spare });
  }
  return changes.add.length + reduce.length + (changes.colored?.length ?? 0) === 0 ? [mana] : applyChanges(mana, 0, { ...changes, reduce });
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
export function reducedActivation(state: GameState, lib: CardLibrary, seat: Seat, source: ObjId, ir: AbilityOf<'activated'>): CostIR {
  const off = ir.cost.mana ? activationLess(state, lib, seat, source, ir.less) : 0;
  if (off === 0 || !ir.cost.mana) return ir.cost;
  const sum = split(ir.cost.mana, 0);
  reduceBy(sum, { kind: 'generic', n: off });
  return { ...ir.cost, mana: [...(sum.generic > 0 ? [{ kind: 'generic', n: sum.generic } as CostSymbol] : []), ...sum.rest] };
}

/**
 * How much generic mana "this ability costs {N} less to activate for each ..." or "... if ..."
 * takes off now (CR 602.2b, 601.2f): 0 when it says nothing of the kind or its condition does not
 * hold. The one place that works it out, for the cost offered (reducedActivation) and the cost
 * paid (totalCost), so that the two cannot drift apart.
 */
function activationLess(state: GameState, lib: CardLibrary, seat: Seat, source: ObjId | null, less: AbilityOf<'activated'>['less']): number {
  if (!less) return 0;
  if (less.cond && condition(state, lib, less.cond, { controller: seat, source }) !== true) return 0;
  const times = less.per === undefined ? 1 : counted(state, lib, less.per, seat, source, 0) ?? 0;
  return less.n * Math.max(0, Math.floor(times));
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
    // A copy that is cast pays the card's additional costs like any spell (CR 601.2b, 707.12).
    if (obj.kind !== 'spellCopy' || sd.prepared || state.casting?.obj === id) {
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
          if (m.rule.forFlash && sorceryNow(state, obj.controller, id)) continue;
          if (m.rule.optional && !(sd.extras ?? []).includes(optional++)) continue;
          const extra = m.rule.or && sd.either === 1 ? m.rule.or : m.rule.cost;
          base = { ...base, mana: [...(base.mana ?? []), ...(extra.mana ?? [])], parts: [...base.parts, ...clone(extra.parts)], ...(extra.waterbend ? { waterbend: [...(base.waterbend ?? []), ...clone(extra.waterbend)] } : {}) };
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
  if (sd.kind === 'spell' && (obj.kind !== 'spellCopy' || sd.prepared || state.casting?.obj === id)) {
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
      const generic: CostSymbol[] = sum.generic > 0 ? [{ kind: 'generic', n: sum.generic }] : [];
      const payable = ways.find((rest) => canPayFor(state, lib, obj.controller, { mana: payableWith(sd.way, [...generic, ...rest]), parts: [...base.parts, ...(changes.parts ?? [])] }, sourceOf(state, id), id, sd.x));
      if (payable) sum.rest = clone(payable);
    }
    // "Spells that target ~ cost an additional 3 life to cast": a cost that is not mana (CR 118.8, 601.2f).
    if (changes.parts && changes.parts.length > 0) base = { ...base, parts: [...base.parts, ...clone(changes.parts)] };
  }
  // "This ability costs {1} less to activate for each ..." or "... if ..." (CR 602.2b, 601.2f).
  const less = sd.kind !== 'spell' && sd.ability?.kind === 'activated' ? sd.ability.less : undefined;
  const off = activationLess(state, lib, obj.controller, sourceOf(state, id), less);
  if (off > 0) reduceBy(sum, { kind: 'generic', n: off });
  const mana = [...(sum.generic > 0 ? [{ kind: 'generic', n: sum.generic } as CostSymbol] : []), ...sum.rest];
  const total = costOf(hasMana || sd.kind === 'spell' || mana.length > 0 ? mana : null, base.tap === true, base.untap === true, clone(base.parts));
  if (base.waterbend) total.waterbend = clone(base.waterbend);
  return total;
};

// ---------------------------------------------------------------------------------------------
// Non-mana parts
// ---------------------------------------------------------------------------------------------

type ObjectPart = Extract<CostPart, { k: 'sacrifice' | 'discard' | 'exile' | 'returnToHand' | 'tapOther' | 'untapOther' }>;

const quantity = (q: Quantity, x: number | null): number | null =>
  typeof q === 'number' ? (Number.isInteger(q) && q >= 0 ? q : null) : typeof q === 'object' && 'x' in q ? x : null;

const WORD: Record<ObjectPart['k'], string> = { sacrifice: 'sacrifice', discard: 'discard', exile: 'exile', returnToHand: 'return to hand', tapOther: 'tap', untapOther: 'untap' };

/** The zone the objects of a part come from. */
function zoneOfPart(part: ObjectPart): ZoneName {
  if (part.from) return part.from;
  if (part.what.t === 'choose' && part.what.filter.zone) return part.what.filter.zone;
  return part.k === 'discard' ? 'hand' : 'battlefield';
}

/** Whether seat may use this object for the part: where it is, whose it is, what it is, whether it is tapped. */
function usable(state: GameState, lib: CardLibrary, seat: Seat, part: ObjectPart, source: ObjId | null, id: ObjId, filter: ObjectFilter | null): boolean {
  const obj = findObject(state, id);
  if (!obj || obj.zone !== zoneOfPart(part)) return false;
  if (obj.zone === 'battlefield' ? controllerOf(state, lib, obj) !== seat : obj.owner !== seat) return false;
  if (part.k === 'tapOther' && obj.status.tapped) return false;
  if (part.k === 'untapOther' && !obj.status.tapped) return false;
  if (part.k === 'sacrifice' && cantBeSacrificed(state, lib, id)) return false;   // CR 614.17b, 701.21
  if (filter === null) return true;
  return matchesFilter(filter, chars(state, lib, id), { controller: seat, source });
}

/** Every object seat could pay this part with. */
export function candidatesFor(state: GameState, lib: CardLibrary, seat: Seat, part: ObjectPart, source: ObjId | null): ObjId[] {
  if (part.what.t === 'self') return source !== null && usable(state, lib, seat, part, source, source, null) ? [source] : [];
  const zone = zoneOfPart(part);
  // A spell is not in hand any more when its costs are paid (CR 601.2a): it cannot be discarded to itself.
  const ids = zoneList(state, zone, seat).filter((id) => zone !== 'hand' || id !== source);
  return ids.filter((id) => usable(state, lib, seat, part, source, id, (part.what as { filter: ObjectFilter }).filter));
}

interface Resolved { part: ObjectPart; objs: ObjId[] }
interface PartsCheck { ok: true; objects: Resolved[]; mill: number; life: number; counters: { kind: string; n: number; obj?: ObjId }[] }

/** The payer's permanents a "from among" counter cost may take from. */
function counterHolders(state: GameState, lib: CardLibrary, seat: Seat, filter: ObjectFilter, source: ObjId | null): ObjId[] {
  return zoneList(state, 'battlefield', seat).filter((id) => {
    const obj = findObject(state, id);
    return obj !== undefined && controllerOf(state, lib, obj) === seat && Object.values(obj.counters).some((n) => n > 0) && matchesFilter(filter, chars(state, lib, id), { controller: seat, source });
  });
}
const countersOnAll = (state: GameState, ids: readonly ObjId[]): number => ids.reduce((sum, id) => sum + Object.values(getObject(state, id).counters).reduce((a, b) => a + b, 0), 0);

/** Checks every non-mana part of a cost; chosen[i] are the objects for parts[i]. */
function checkParts(
  state: GameState, lib: CardLibrary, seat: Seat, cost: CostIR, source: ObjId | null, chosen: readonly (readonly ObjId[])[], x: number | null,
): PartsCheck | Refusal {
  const objects: Resolved[] = [];
  const counters: { kind: string; n: number; obj?: ObjId }[] = [];
  const taken = new Set<ObjId>();
  let life = 0;
  let mill = 0;
  for (let i = 0; i < cost.parts.length; i++) {
    const part = cost.parts[i] as CostPart;
    if (part.k === 'unread') return refuse('This cost was not understood and has to be paid by hand: ' + part.text);
    const n = quantity(part.n, x);
    if (n === null) return refuse('The engine cannot work out how much this costs. Pay it by hand.');
    if (part.k === 'life') { life += n; continue; }
    if (part.k === 'mill') {
      // CR 701.13b: a player can't mill more than their library holds.
      mill += n;
      if (mill > zoneList(state, 'library', seat).length) return refuse('There are not enough cards in your library to mill.');
      continue;
    }
    if (part.k === 'countersFrom') {
      // Each entry is one counter, as "object|kind".
      const picks = (chosen[i] ?? []) as readonly string[];
      if (picks.length !== n) return refuse('Choose ' + n + ' counters to remove.');
      const holders = counterHolders(state, lib, seat, part.filter, source);
      const used = new Map<string, number>();
      for (const pick of picks) {
        const [id = '', kind = ''] = pick.split('|');
        used.set(pick, (used.get(pick) ?? 0) + 1);
        if (!holders.includes(id) || (getObject(state, id).counters[kind] ?? 0) < (used.get(pick) as number)) return refuse('There are not that many counters there to remove.');
        counters.push({ kind, n: 1, obj: id });
      }
      continue;
    }
    if (part.k === 'removeCounters') {
      const have = source === null ? undefined : findObject(state, source);
      if (!have || (have.counters[part.kind] ?? 0) < n) return refuse('There are not enough ' + part.kind + ' counters to remove.');
      counters.push({ kind: part.kind, n });
      continue;
    }
    let objs: ObjId[];
    if (part.what.t === 'self') {
      if (source === null || !usable(state, lib, seat, part, source, source, null)) return refuse('This cannot be used to ' + WORD[part.k] + ' itself now.');
      objs = [source];
    } else {
      objs = [...(chosen[i] ?? [])];
      // CR 702.122a: crew taps any number, whose power adds up to the total or more.
      const crew = part.k === 'tapOther' ? part.totalPower : undefined;
      if (crew === undefined && objs.length !== n) return refuse('Choose exactly ' + n + ' to ' + WORD[part.k] + '.');
      for (const id of objs) {
        if (!usable(state, lib, seat, part, source, id, part.what.filter)) return refuse('One of the things chosen to ' + WORD[part.k] + ' does not qualify.');
      }
    }
    for (const id of objs) {
      if (taken.has(id)) return refuse('The same object cannot be chosen twice for a cost.');
      taken.add(id);
    }
    if (part.k === 'tapOther' && part.totalPower !== undefined && totalPower(state, lib, objs) < part.totalPower) {
      return refuse('Tap creatures with total power ' + part.totalPower + ' or more.');
    }
    objects.push({ part, objs });
  }
  return { ok: true, objects, mill, life, counters };
}

// ---------------------------------------------------------------------------------------------
// Checking a payment plan
// ---------------------------------------------------------------------------------------------

interface PlanCheck { ok: true; virtual: ManaUnit[]; spend: number[]; life: number; tapLife: number }

/**
 * Whether the plan really pays the mana of the cost, and what it would do (CR 601.2g-h, 605.3a):
 * each tap is an ability the seat could activate in turn, the units named are in the pool as it
 * will be after the taps and may be spent here (CR 106.6), and they pay the cost exactly.
 */
function checkPlan(
  state: GameState, lib: CardLibrary, seat: Seat, symbols: readonly CostSymbol[], plan: PaymentPlan, x: number | null,
  forObj: ObjId | null, sourceTapped: ObjId | null,
): PlanCheck | Refusal {
  if (symbols.some((s) => s.kind === 'x') && x === null) return refuse('Announce X first.');
  if (plan.x !== null && x !== null && plan.x !== x) return refuse('The plan is for a different X.');
  const virtual: ManaUnit[] = playerOf(state, seat).pool.map((u) => clone(u));
  const tapped = new Set<ObjId>();
  const sacrificed = new Set<ObjId>();
  let tapLife = 0;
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
    virtual.push(...unitsOf(d, info, picked));
  }
  // (CR 119.4: a cost of no life can be paid at any life total, 0 or less included.)
  if (plan.life + tapLife > 0 && plan.life + tapLife > playerOf(state, seat).life) return refuse('You do not have enough life.');
  if (plan.life + tapLife > 0 && lifeLocked(state, lib, seat, 'lose', 'payment')) return refuse(LIFE_LOCKED);
  const seen = new Set<number>();
  const target = payTargetOf(state, lib, forObj);
  for (const i of plan.fromPool) {
    const unit = virtual[i];
    if (!Number.isInteger(i) || !unit || seen.has(i)) return refuse('The plan spends mana that is not there.');
    seen.add(i);
    if (!maySpend(unit, target)) return refuse('That mana is restricted and cannot be spent here.');
  }
  const spent = plan.fromPool.map((i) => virtual[i] as ManaUnit);
  if (!exactlyPays(symbols, x ?? 0, spent, plan.life)) {
    return refuse(plan.fromPool.length === 0 && symbols.length > 0 ? 'The plan does not pay the cost.' : 'The mana in the plan does not exactly pay the cost.');
  }
  return { ok: true, virtual, spend: [...plan.fromPool], life: plan.life, tapLife };
}

/** The ability's source for a stack object, or null for a spell. */
function sourceOf(state: GameState, id: ObjId | null): ObjId | null {
  const obj = id === null ? undefined : findObject(state, id);
  return obj?.stack?.kind !== undefined && obj.stack.kind !== 'spell' ? obj.stack.source : null;
}

function lifeOfParts(cost: CostIR, x: number | null): number {
  return cost.parts.reduce((n, p) => n + (p.k === 'life' ? quantity(p.n, x) ?? 0 : 0), 0);
}

// ---------------------------------------------------------------------------------------------
// Paying
// ---------------------------------------------------------------------------------------------

export const payCost: CostsModule['payCost'] = (state, lib, seat, cost, source, choices, forObj) => {
  const symbols = cost.mana ?? [];
  const x = choices.x ?? choices.plan?.x ?? null;
  if (symbols.some((s) => s.kind === 'x') && x === null) return refuse('Announce X first.');

  // 1. Everything is checked before anything happens (CR 118.3, 601.2h).
  const parts = checkParts(state, lib, seat, cost, source, choices.chosen, x);
  if (!parts.ok) return parts;
  let sourceObj: ReturnType<typeof findObject> = undefined;
  if (cost.tap || cost.untap) {
    sourceObj = source === null ? undefined : findObject(state, source);
    if (!sourceObj || sourceObj.zone !== 'battlefield' || controllerOf(state, lib, sourceObj) !== seat) return refuse('There is nothing of yours to tap for this cost.');
    if (cost.tap && sourceObj.status.tapped) return refuse(chars(state, lib, sourceObj.id).name + ' is already tapped.');
    if (cost.untap && !sourceObj.status.tapped) return refuse(chars(state, lib, sourceObj.id).name + ' is not tapped.');
    if (sickForTap(state, sourceObj, chars(state, lib, sourceObj.id))) return refuse('It came under your control this turn, so it cannot use {T} yet.');
  }
  let plan = choices.plan;
  if (plan === null) {
    plan = planPaymentWith(state, lib, seat, cost, { x, forObj }, { poolOnly: true });
    if (plan === null) return refuse('The mana in your pool cannot pay this cost.');
  }
  const checked = checkPlan(state, lib, seat, symbols, plan, x, forObj, cost.tap ? source : null);
  if (!checked.ok) return checked;
  const lifeTotal = checked.life + parts.life;
  if (lifeTotal + checked.tapLife > 0 && lifeTotal + checked.tapLife > playerOf(state, seat).life) return refuse('You do not have enough life.');
  if (lifeTotal + checked.tapLife > 0 && lifeLocked(state, lib, seat, 'lose', 'payment')) return refuse(LIFE_LOCKED);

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
  if (checked.life > 0) paid.symbolLife = checked.life;
  if (parts.mill > 0) moveObjects(state, lib, zoneList(state, 'library', seat).slice(-millCount(state, lib, seat, parts.mill)).reverse().map((obj) => makeMoveRequest(obj, 'graveyard', 'mill')));
  if (cost.tap && sourceObj) { sourceObj.status.tapped = true; emit(state, 'public', { k: 'tap', obj: sourceObj.id }); paid.tapped.push(sourceObj.id); }
  if (cost.untap && sourceObj) { sourceObj.status.tapped = false; emit(state, 'public', { k: 'untap', obj: sourceObj.id }); }
  for (const c of parts.counters) {
    const have = getObject(state, c.obj ?? (source as ObjId));
    const left = (have.counters[c.kind] ?? 0) - c.n;
    if (left > 0) have.counters[c.kind] = left; else delete have.counters[c.kind];
    emit(state, 'public', { k: 'counters', on: { obj: have.id }, kind: c.kind, delta: -c.n, by: seat });
  }
  const moves = [] as ReturnType<typeof makeMoveRequest>[];
  for (const { part, objs } of parts.objects) {
    if (part.k === 'tapOther') {
      // Only crew asks for a total power (CR 702.122a); its own line says who tapped for what.
      if (part.totalPower !== undefined && source !== null) { emit(state, 'public', { k: 'crew', seat, obj: source, crew: [...objs] }); const by = (turnLog(state).crewedBy ??= {}); by[source] = [...(by[source] ?? []), ...objs]; }
      for (const id of objs) { getObject(state, id).status.tapped = true; emit(state, 'public', { k: 'tap', obj: id }); paid.tapped.push(id); }
      continue;
    }
    if (part.k === 'untapOther') {
      for (const id of objs) { getObject(state, id).status.tapped = false; emit(state, 'public', { k: 'untap', obj: id }); }
      continue;
    }
    const to: ZoneName = part.k === 'returnToHand' ? 'hand' : part.k === 'exile' ? 'exile' : 'graveyard';
    const cause = part.k === 'sacrifice' ? 'sacrifice' : part.k === 'discard' ? (part.cycling ? 'cycle' : 'discard') : 'cost';
    for (const id of objs) moves.push(makeMoveRequest(id, to, cause));
    const into = part.k === 'sacrifice' ? paid.sacrificed : part.k === 'discard' ? paid.discarded : part.k === 'exile' ? paid.exiled : paid.returned;
    into.push(...objs);
  }
  if (moves.length > 0) moveObjects(state, lib, moves);
  return { ok: true, paid };
};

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
export function canPayFor(state: GameState, lib: CardLibrary, seat: Seat, cost: CostIR, source: ObjId | null, forObj: ObjId | null, x: number | null): boolean {
  // CR 701.67a: untapped artifacts and creatures may pay the generic mana of a waterbend cost.
  if (cost.waterbend) {
    const help = waterbenders(state, lib, seat, cost.tap ? source : null).length;
    const { waterbend: _w, ...less } = waterbendReduce(cost, help, x ?? 0).cost;
    cost = less;
  }
  if (cost.tap || cost.untap) {
    const obj = source === null ? undefined : findObject(state, source);
    if (!obj || obj.zone !== 'battlefield' || controllerOf(state, lib, obj) !== seat) return false;
    if (cost.tap && obj.status.tapped) return false;
    if (cost.untap && !obj.status.tapped) return false;
    if (sickForTap(state, obj, chars(state, lib, obj.id))) return false;
  }
  let life = 0;
  for (const part of cost.parts) {
    if (part.k === 'unread') return false;
    const n = quantity(part.n, x ?? 0);
    if (n === null) return false;
    if (part.k === 'life') life += n;
    else if (part.k === 'mill') {
      if (zoneList(state, 'library', seat).length < n) return false;
    } else if (part.k === 'countersFrom') {
      if (countersOnAll(state, counterHolders(state, lib, seat, part.filter, source)) < n) return false;
    } else if (part.k === 'removeCounters') {
      const obj = source === null ? undefined : findObject(state, source);
      if (!obj || (obj.counters[part.kind] ?? 0) < n) return false;
    } else if (part.k === 'tapOther' && part.totalPower !== undefined) {
      if (suggestCrew(state, lib, candidatesFor(state, lib, seat, part, source), part.totalPower) === null) return false;
    } else if (candidatesFor(state, lib, seat, part, source).length < (part.what.t === 'self' ? 1 : n)) return false;
  }
  if (life > 0 && life > playerOf(state, seat).life) return false;
  if (life > 0 && lifeLocked(state, lib, seat, 'lose', 'payment')) return false;
  const extra: PlanExtra = { exclude: cost.tap && source !== null ? [source] : [], reserveLife: life };
  return planPaymentWith(state, lib, seat, cost, { x, forObj }, extra) !== null;
}

/** Whether seat could pay this cost for the spell or ability obj on the stack, with this X (casting.ts bounds X by it). */
export function couldPayFor(state: GameState, lib: CardLibrary, seat: Seat, cost: CostIR, obj: ObjId, x: number): boolean {
  return canPayFor(state, lib, seat, cost, sourceOf(state, obj), obj, x);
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

/** The question, with the proposal as its default. */
function askToPay(state: GameState, lib: CardLibrary, t: TaskOf<'pay'>, ctx: PayContext, memo: Record<string, Json>): void {
  const plan = proposal(state, lib, t, ctx, memo);
  // CR 601.2f: what made the total differ from the printed cost is said with it.
  const spell = findObject(state, t.obj);
  const changes = [...(spell && spell.stack?.kind === 'spell' && spell.kind !== 'spellCopy' ? costChanges(state, lib, t.obj).notes : []), ...kickerNotes(state, lib, spell), ...wayNotes(state, lib, spell)];   // CR 702.33a: the kicker it includes; CR 118.9: the way it is cast
  const prompt = makePrompt(state, {
    seat: ctx.seat, title: 'paying a cost', for: ctx.obj,
    body: { k: 'pay', cost: t.cost, plan, ...(changes.length > 0 ? { changes } : {}) }, default: { k: 'pay', plan },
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
    prompt.body.plan = plan;
    prompt.default = plan ? { k: 'pay', plan } : { k: 'pay', plan: null, back: true };
    return;
  }
  if (!prompt || prompt.body.k !== 'pay' || !t || t.k !== 'pay') return;
  if (!findObject(state, t.obj)?.stack) return;
  const plan = proposal(state, lib, t, contextOf(state, t), t.memo);
  prompt.body.plan = plan;
  prompt.default = { k: 'pay', plan };
}

function planFor(state: GameState, lib: CardLibrary, ctx: PayContext): PaymentPlan | null {
  const extra: PlanExtra = { exclude: ctx.cost.tap && ctx.source !== null ? [ctx.source] : [], reserveLife: lifeOfParts(ctx.cost, ctx.x) };
  return planPaymentWith(state, lib, ctx.seat, ctx.cost, { x: ctx.x, forObj: ctx.obj }, extra);
}

const SAY: Record<ObjectPart['k'], string> = {
  sacrifice: 'Choose what to sacrifice', discard: 'Choose what to discard', exile: 'Choose what to exile',
  returnToHand: 'Choose what to return to your hand', tapOther: 'Choose what to tap', untapOther: 'Choose what to untap',
};
/** Prompt titles: what the player is doing, as the table reads it after their name (prompts.ts). */
const DOING: Record<ObjectPart['k'], string> = {
  sacrifice: 'choosing what to sacrifice', discard: 'choosing what to discard', exile: 'choosing what to exile',
  returnToHand: 'choosing what to return to their hand', tapOther: 'choosing what to tap', untapOther: 'choosing what to untap',
};

const isEmptyCost = (cost: CostIR): boolean => (cost.mana?.length ?? 0) === 0 && !cost.tap && !cost.untap && cost.parts.length === 0;

/** Parts that need the payer to pick objects, with the number to pick. */
function choosingParts(cost: CostIR, x: number | null): { i: number; part: ObjectPart; n: number }[] {
  const found: { i: number; part: ObjectPart; n: number }[] = [];
  cost.parts.forEach((part, i) => {
    if (part.k === 'life' || part.k === 'mill' || part.k === 'removeCounters' || part.k === 'countersFrom' || part.k === 'unread' || part.what.t !== 'choose') return;
    found.push({ i, part, n: quantity(part.n, x) ?? 0 });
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
export const runTask: TaskRunner<'pay'> = (state, lib, t) => {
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
    const choose = choosingParts(t.cost, ctx.x);
    const crewOf = (c: (typeof choose)[number]): number | undefined => (c.part.k === 'tapOther' ? c.part.totalPower : undefined);
    const doable = choose.every((c) => {
      const from = candidatesFor(state, lib, ctx.seat, c.part, ctx.source);
      const need = crewOf(c);
      return need === undefined ? from.length >= c.n : suggestCrew(state, lib, from, need) !== null;
    });
    // One question for each counter taken "from among": which permanent it comes off.
    const fromAmong = t.cost.parts.flatMap((part, i) => (part.k === 'countersFrom' ? [{ i, part, n: quantity(part.n, ctx.x) ?? 0 }] : []));
    const among = fromAmong[0];
    if (among) {
      const holders = counterHolders(state, lib, ctx.seat, among.part.filter, ctx.source);
      if (holders.length > 0 && countersOnAll(state, holders) >= among.n) {
        // One slot for each counter, so that the defaults never take more than a permanent has.
        const slots = holders.flatMap((id) => Array<ObjId>(countersOnAll(state, [id])).fill(id));
        const each = Array.from({ length: among.n }, (_, k) => makePrompt(state, {
          seat: ctx.seat, title: 'choosing counters to remove', for: ctx.obj,
          body: { k: 'chooseObjects', from: holders, min: 1, max: 1, text: 'Choose a permanent to remove one counter from.' },
          default: { k: 'chooseObjects', objs: slots.slice(k, k + 1) },
        }));
        const rest = doable ? objectPrompts() : [];
        ask(state, [...each, ...rest], { ...t, stage: 1, memo: { among: among.i, n: among.n, choose: rest.length > 0 ? choose.map((c) => c.i) : [] } });
        return;
      }
    }
    if (choose.length > 0 && doable) {
      ask(state, objectPrompts(), { ...t, stage: 1, memo: { choose: choose.map((c) => c.i) } });
      return;
    }
    memo = {};
    function objectPrompts(): Prompt[] {
      return choose.map((c) => {
        const from = candidatesFor(state, lib, ctx.seat, c.part, ctx.source);
        const need = crewOf(c);
        // CR 702.122a: any number of them, as long as their power adds up (crew.ts checks the answer).
        if (need !== undefined) {
          return makePrompt(state, {
            seat: ctx.seat, title: 'choosing creatures to crew with', for: ctx.obj,
            body: { k: 'chooseObjects', from, min: 0, max: from.length, text: crewText(need), totalPower: need },
            default: { k: 'chooseObjects', objs: suggestCrew(state, lib, from, need) ?? [] },
          });
        }
        return makePrompt(state, {
          seat: ctx.seat, title: DOING[c.part.k], for: ctx.obj, private: c.part.k === 'discard',
          body: { k: 'chooseObjects', from, min: c.n, max: c.n, text: SAY[c.part.k] },
          default: { k: 'chooseObjects', objs: from.slice(0, c.n) },
        });
      });
    }
  } else if (t.stage === 1 && typeof t.memo.among === 'number') {
    const { answers } = takeAnswers(state);
    const n = Number(t.memo.n);
    const picked = answers.slice(0, n).flatMap((a) => (a && a.k === 'chooseObjects' ? a.objs.slice(0, 1) : []));
    const choose = (t.memo.choose ?? []) as number[];
    const others = answers.slice(n).map((a) => (a && a.k === 'chooseObjects' ? a.objs : []));
    if (picked.some((id) => picked.filter((p) => p === id).length > countersOnAll(state, [id]))) {
      runTask(state, lib, { ...t, stage: 0, memo: {} });   // more from one permanent than it has: asked again
      return;
    }
    // A permanent with counters of several kinds: which kind comes off is asked too.
    const left = new Map<ObjId, Record<string, number>>(picked.map((id) => [id, { ...getObject(state, id).counters }]));
    const kindsOf = (id: ObjId): string[] => Object.entries(left.get(id) ?? {}).filter(([, n]) => n > 0).map(([k]) => k);
    const mixed = picked.filter((id) => kindsOf(id).length > 1);
    if (mixed.length > 0) {
      const asks = mixed.map((id) => makePrompt(state, {
        seat: ctx.seat, title: 'choosing a kind of counter', for: ctx.obj,
        body: { k: 'chooseType', options: kindsOf(id), free: false, text: 'Which kind of counter comes off ' + chars(state, lib, id).name + '?' },
        default: { k: 'chooseType', type: kindsOf(id)[0] as string },
      }));
      ask(state, asks, { ...t, stage: 2, memo: { among: t.memo.among, picked, choose, others } });
      return;
    }
    memo = { choose: [t.memo.among, ...choose], chosen: [picked.map((id) => id + '|' + (kindsOf(id)[0] ?? '')), ...others] };
  } else if (t.stage === 2 && Array.isArray(t.memo.picked)) {
    const { answers } = takeAnswers(state);
    let next = 0;
    const picks = (t.memo.picked as ObjId[]).map((id) => {
      const kinds = Object.entries(getObject(state, id).counters).filter(([, n]) => n > 0).map(([k]) => k);
      if (kinds.length < 2) return id + '|' + (kinds[0] ?? '');
      const a = answers[next++];
      return id + '|' + (a && a.k === 'chooseType' ? a.type : kinds[0]);
    });
    memo = { choose: [t.memo.among as number, ...((t.memo.choose ?? []) as number[])], chosen: [picks, ...((t.memo.others ?? []) as ObjId[][])] };
  } else if (t.stage === 1) {
    const { answers } = takeAnswers(state);
    const idxs = (t.memo.choose ?? []) as number[];
    const chosen: Json = idxs.map((_i, k) => {
      const a = answers[k];
      if (!a || a.k !== 'chooseObjects') throw new Error('pay: expected a chooseObjects answer');
      return a.objs;
    });
    memo = { choose: idxs, chosen };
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

/** The planner's proposal for a cost to attack or block (CR 508.1h, 509.1e): mana only, for nothing on the stack. */
export function planDeclarationPayment(state: GameState, lib: CardLibrary, seat: Seat, cost: CostIR, exclude: readonly ObjId[] = []): PaymentPlan | null {
  return planPaymentWith(state, lib, seat, cost, { x: null, forObj: null }, { exclude: [...exclude] });
}

export const checkAnswer: AnswerChecker = (state, lib, prompt, answer) => {
  if (prompt.body.k !== 'pay' || answer.k !== 'pay') return null;
  if (prompt.body.declaring !== undefined) {
    // Taking the declaration back is always allowed; a payment must really pay (CR 508.1i, 509.1f).
    if (answer.back) return null;
    const plan = answer.plan ?? planPaymentWith(state, lib, prompt.seat, prompt.body.cost, { x: null, forObj: null }, { poolOnly: true });
    if (plan === null) return 'The mana in your pool cannot pay this cost yet.';
    const checked = checkPlan(state, lib, prompt.seat, prompt.body.cost.mana ?? [], plan, null, null, null);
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
  const checked = checkPlan(state, lib, ctx.seat, cost.mana ?? [], plan, ctx.x, ctx.obj, cost.tap ? ctx.source : null);
  return checked.ok ? null : checked.reason;
};
