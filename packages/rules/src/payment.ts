// The automatic payment planner (docs section 2.5; CR 601.2g-h, 107.4, 118).
//
// What it decides. Given the mana in a pool, the untapped mana abilities a seat can activate and
// a cost, it finds a concrete PaymentPlan: which sources to tap for which mana, and which units
// of the pool to spend. It is EXACT: it returns a plan whenever one exists (for the model below)
// and null only when none does. Preference order: pool mana, then sources with one type of mana,
// then lands before other permanents before creatures; sources that cost something besides
// tapping (sacrifice, life, counters) and Phyrexian life only when nothing else works. Of the plan found,
// a tap that makes more than is left to pay gives way to one that makes less, where there is one (finish).
//
// The model. A cost becomes a handful of Requirements (CR 107.4): hybrid and Phyrexian symbols
// each offer a choice, so a cost has one Requirement per distinct way to pay it: how many mana
// of each type, how many mana "of a snow source" (CR 107.4h), how many generic, and how much
// life. Units of mana (pool units and what a source would make) then fill those slots. A
// typed slot takes only its type, a snow slot any unit from a snow source, a generic slot any
// unit. X is paid at the announced value as generic mana (CR 107.3).
//
// The search. Sources are tried in preference order; each is used with one of its modes (what it
// adds, at what cost) or skipped. A search state is (next source, slots still open, life left),
// and a state that failed once is remembered, so the work is bounded by the number of distinct
// states, not by the number of ways to tap. Two tricks keep it small: a unit that can fill a
// typed slot of its own type never goes to a generic slot (swapping the two is always possible,
// CR 107.4b), and a state is dropped at once when the sources left cannot supply some open slot.
//
// Bounds (documented, tested with 30 sources):
//  - MAX_REQUIREMENTS = 4096 distinct ways to pay one cost (a cost would need 12 different
//    hybrid symbols to get there); more are ignored, preferring the cheapest in life.
//  - MAX_NODES = 1,500,000 search states per requirement searched. A real board stays under a few thousand: the
//    30-source test visits well under 100,000. If the cap is hit the planner answers null, which
//    is the one case where it may miss a plan; nothing in a real game comes near it.
//  - A permanent is used at most once per plan (so a permanent with a tap ability AND a
//    sacrifice ability is never both tapped and sacrificed), and an ability at most once. The one
//    exception is an ability that takes nothing but counters or life (CR 118.3): each further use of it is a
//    source of its own, up to MAX_AGAIN of them.
//  - A spell that counts the colors of mana spent on it (converge, sunburst: PlanExtra.colors) gets,
//    among the plans that tap no more and cost no more, one that spends the most colors.
import type { CostSymbol } from '@proxytable/shared';
import { manaSourcesDetailed, maySpend, payTargetOf, type ManaSourceDetail, type PayTarget } from './mana.js';
import { asPaid } from './anyMana.js';
import { leastOf } from './leastMana.js';
import { lifeBarred, lifeLocked } from './playerRules.js';
import type { CostIR } from './ir.js';
import type { PaymentModule } from './contracts.js';
import type { CardLibrary } from './library.js';
import type { PaymentPlan } from './prompts.js';
import type { GameState, ManaType, ManaUnit, ObjId, Seat } from './state.js';
import { playerOf } from './state.js';

export const MAX_REQUIREMENTS = 4096;
export const MAX_NODES = 1_500_000;
/** How many further uses of one ability that takes only counters or only life are planned. */
export const MAX_AGAIN = 20;
/** Life paid for one Phyrexian symbol (CR 107.4f). */
export const PHYREXIAN_LIFE = 2;

// ---------------------------------------------------------------------------------------------
// Requirements
// ---------------------------------------------------------------------------------------------

const TYPE_IX: Readonly<Record<ManaType, number>> = { W: 0, U: 1, B: 2, R: 3, G: 4, C: 5 };
const SNOW = 6;
const GEN = 7;
const DIMS = 8;
/** One mana of any type for a symbol that is not generic (CR 609.4b): told from generic mana only beside mana that pays for none of that. */
const ANY = 8;

/** One way to pay a whole cost: slots per mana type (0-5), snow (6), generic (7), any type (8, where there are such), and the life. */
export interface Requirement { need: number[]; life: number }

type Way = { slot: number | null; size: number; life: number };

function waysOf(symbol: CostSymbol, x: number): Way[] {
  const typed = (t: ManaType): Way => ({ slot: TYPE_IX[t], size: 1, life: 0 });
  const generic = (n: number): Way => ({ slot: GEN, size: n, life: 0 });
  const options = (list: readonly (ManaType | number)[]): Way[] => list.map((o) => (typeof o === 'number' ? generic(o) : typed(o)));
  switch (symbol.kind) {
    case 'generic': return [generic(symbol.n)];
    case 'color': return [typed(symbol.c)];
    case 'colorless': return [typed('C')];
    case 'snow': return [{ slot: SNOW, size: 1, life: 0 }];
    case 'x': return [generic(x)];
    case 'hybrid': return options(symbol.options);
    case 'phyrexian': {
      const mana = symbol.options ? options(symbol.options) : symbol.c === undefined ? [generic(1)] : [typed(symbol.c)];
      return [...mana, { slot: null, size: 0, life: PHYREXIAN_LIFE }];
    }
  }
}

/**
 * Every distinct way to pay the symbols (CR 107.4e-f), cheapest in life first. Ways that differ
 * only in life keep the cheaper one, or with everyLife each of them: a player may choose to pay more life (CR 107.4f). apart: generic mana and what any type of mana may pay are not the same.
 */
export function requirementsOf(symbols: readonly CostSymbol[], x: number, apart = false, everyLife = false): Requirement[] {
  const first = new Array<number>(DIMS).fill(0);
  const typed = (s: CostSymbol): number => (apart && s.kind === 'generic' ? Math.min(s.typed ?? 0, s.n) : 0);
  const any = symbols.reduce((n, s) => n + typed(s), 0);
  if (any > 0) first[ANY] = any;
  const keyOf = (need: readonly number[], life: number): string => need.join(',') + (everyLife ? '/' + life : '');
  let ways = new Map<string, Requirement>([[first.join(','), { need: first, life: 0 }]]);
  for (const symbol of symbols) {
    const options = waysOf(symbol.kind === 'generic' ? { kind: 'generic', n: symbol.n - typed(symbol) } : symbol, x);
    const next = new Map<string, Requirement>();
    for (const way of ways.values()) {
      for (const o of options) {
        const need = way.need.slice();
        if (o.slot !== null) need[o.slot] = (need[o.slot] ?? 0) + o.size;
        const life = way.life + o.life;
        const key = keyOf(need, life);
        const known = next.get(key);
        if (known === undefined || life < known.life) next.set(key, { need, life });
      }
    }
    ways = next;
    if (ways.size > MAX_REQUIREMENTS) {
      ways = new Map([...ways].sort((a, b) => a[1].life - b[1].life).slice(0, MAX_REQUIREMENTS));
    }
  }
  // What a way of paying lacks of the least mana the cost takes is generic mana (CR 601.2b, 601.2f; leastMana.ts).
  const least = leastOf(symbols);
  if (least > 0) {
    const raised = new Map<string, Requirement>();
    for (const { need, life } of ways.values()) {
      const more = Math.max(0, least - need.reduce((a, b) => a + b, 0));
      const all = need.map((n, slot) => (slot === GEN ? n + more : n));
      const known = raised.get(keyOf(all, life));
      if (known === undefined || life < known.life) raised.set(keyOf(all, life), { need: all, life });
    }
    ways = raised;
  }
  return [...ways.values()].sort((a, b) => a.life - b.life);
}

// ---------------------------------------------------------------------------------------------
// Matching units to slots
// ---------------------------------------------------------------------------------------------

/** What a unit of mana is for matching: its type and whether a snow source made it. */
export interface Unit { type: ManaType; snow: boolean; /** Mana that "can't be spent to pay generic mana costs" fills no generic slot. */ restriction?: ManaUnit['restriction'] }
const notGeneric = (u: { restriction?: ManaUnit['restriction'] }): boolean => u.restriction?.k === 'notGeneric';

type Slot = 'snow' | 'any' | 'generic' | number;

/**
 * Whether the units can pay the requirement, and which ones do: the indexes of a smallest set
 * that pays it, preferring earlier units. Typed and snow slots are matched first (augmenting
 * paths), then generic slots take the earliest units left; beside mana that pays for nothing generic
 * they are matched as the others are. null when they cannot.
 */
export function assignUnits(req: Requirement, units: readonly Unit[]): number[] | null {
  const slots: Slot[] = [];
  for (let t = 0; t < 6; t++) for (let k = 0; k < (req.need[t] ?? 0); k++) slots.push(t);
  for (let k = 0; k < (req.need[SNOW] ?? 0); k++) slots.push('snow');
  for (let k = 0; k < (req.need[ANY] ?? 0); k++) slots.push('any');
  const generic = req.need[GEN] ?? 0;
  if (slots.length + generic > units.length) return null;
  // Nothing but generic mana: any units that may pay it do, and there is nothing to match.
  if (slots.length === 0) {
    const first: number[] = [];
    for (let u = 0; u < units.length && first.length < generic; u++) if (!notGeneric(units[u] as Unit)) first.push(u);
    return first.length === generic ? first : null;
  }
  const fits = (slot: Slot, u: Unit): boolean => (slot === 'snow' ? u.snow : slot === 'any' ? true : slot === 'generic' ? !notGeneric(u) : TYPE_IX[u.type] === slot);
  const owner = new Array<number>(units.length).fill(-1);
  // What can pay for nothing generic goes first to what asks for its type.
  const order = units.map((_, i) => i);
  let spare = generic;
  if (units.some(notGeneric)) {
    for (; spare > 0; spare--) slots.push('generic');
    order.sort((a, b) => Number(notGeneric(units[b] as Unit)) - Number(notGeneric(units[a] as Unit)) || a - b);
  }
  const tryFor = (slot: number, seen: boolean[]): boolean => {
    for (const u of order) {
      if (seen[u] || !fits(slots[slot] as Slot, units[u] as Unit)) continue;
      seen[u] = true;
      const other = owner[u] as number;
      if (other === -1 || tryFor(other, seen)) { owner[u] = slot; return true; }
    }
    return false;
  };
  for (let s = 0; s < slots.length; s++) if (!tryFor(s, new Array<boolean>(units.length).fill(false))) return null;
  const used: number[] = [];
  for (let u = 0; u < units.length; u++) {
    if (owner[u] !== -1) used.push(u);
    else if (spare > 0) { used.push(u); spare--; }
  }
  return spare === 0 ? used : null;
}

/** Whether exactly these units pay exactly this cost, with this much life (a manual payment, CR 118.3). */
export function exactlyPays(symbols: readonly CostSymbol[], x: number, units: readonly Unit[], life: number): boolean {
  for (const req of requirementsOf(symbols, x, units.some(notGeneric), true)) {
    if (req.life !== life) continue;
    const total = req.need.reduce((a, b) => a + b, 0);
    if (total !== units.length) continue;
    if (assignUnits(req, units) !== null) return true;
  }
  return false;
}

// ---------------------------------------------------------------------------------------------
// The search
// ---------------------------------------------------------------------------------------------

interface Mode {
  ability: number;
  produce: ManaType[];
  /** What using it takes beyond tapping: 0 nothing, 1 only what its mana comes with (manaRider.ts), 2 a cost of its own (a sacrifice, life, a counter). */
  level: 0 | 1 | 2;
  /** The life its cost takes. */
  life: number;
  /** The life its rider takes. */
  hurt: number;
  /** What a search weighs it at: that life, or 1 for a rider that takes none. */
  toll: number;
  /** Each mana of produce by itself: what another permanent adds to it has its own maker and no restriction. usable: it may pay for this at all. */
  units: (Unit & { usable: boolean })[];
}
interface Src {
  /** The permanent to tap; null for a unit of the pool. */
  obj: ObjId | null;
  /** Index into the pool; -1 for a permanent. */
  pool: number;
  modes: Mode[];
  /** For ordering: how many types of mana, then land (0), other (1), creature (2). */
  rank: [number, number];
}
interface Pick { src: number; mode: number; used: number[] }

function suffixCaps(srcs: readonly Src[]): { type: number[][]; snow: number[]; all: number[]; /** Whether any of them takes life. */ life: boolean } {
  const type: number[][] = [];
  const snow: number[] = [];
  const all: number[] = [];
  let t = new Array<number>(6).fill(0);
  let s = 0;
  let a = 0;
  type[srcs.length] = t; snow[srcs.length] = 0; all[srcs.length] = 0;
  for (let i = srcs.length - 1; i >= 0; i--) {
    const src = srcs[i] as Src;
    t = t.slice();
    for (let k = 0; k < 6; k++) t[k] = (t[k] as number) + Math.max(0, ...src.modes.map((m) => m.units.filter((u) => u.usable && TYPE_IX[u.type] === k).length));
    s += Math.max(0, ...src.modes.map((m) => (m.units.filter((u) => u.usable && u.snow).length)));
    a += Math.max(0, ...src.modes.map((m) => m.units.filter((u) => u.usable).length));
    type[i] = t; snow[i] = s; all[i] = a;
  }
  return { type, snow, all, life: srcs.some((x) => x.modes.some((m) => m.life > 0 || m.hurt > 0)) };
}

/**
 * Whether a player with this much life can take it: paying the last life as a cost is allowed (CR 119.4),
 * but a payment never plans damage that kills.
 */
const bearable = (life: number, paid: number, hurt: number): boolean => (hurt === 0 ? paid <= life : paid + hurt < life);

/** Finds the picks that fill req within this room for their toll and that the player's life can bear, or null; overflow is set when the node cap stopped the search. */
function search(srcs: readonly Src[], req: Requirement, room: number, life: number, failed: Set<string>, budget: { nodes: number; overflow: boolean }): Pick[] | null {
  const caps = suffixCaps(srcs);
  const picks: Pick[] = [];
  const rem = req.need.slice();
  // Beside mana that pays for nothing generic, the rest may be needed for that though its own type is asked for too.
  const anyTyped = srcs.some(paysTyped);
  const total = (): number => rem.reduce((a, b) => a + b, 0);
  let paid = 0;
  let hurt = 0;

  const place = (i: number, mi: number, unitIx: number, units: Mode['units'], used: number[], lifeLeft: number): boolean => {
    if (unitIx === units.length) {
      if (used.length === 0) return false;
      picks.push({ src: i, mode: mi, used: used.slice() });
      if (go(i + 1, lifeLeft)) return true;
      picks.pop();
      return false;
    }
    const unit = units[unitIx] as Mode['units'][number];
    if (!unit.usable) return place(i, mi, unitIx + 1, units, used, lifeLeft);
    const t = TYPE_IX[unit.type];
    const tries: number[] = [];
    if ((rem[t] as number) > 0) tries.push(t);
    if (unit.snow && (rem[SNOW] as number) > 0) tries.push(SNOW);
    if ((rem[ANY] ?? 0) > 0) tries.push(ANY);
    if (((rem[t] as number) === 0 || anyTyped) && (rem[GEN] as number) > 0 && !notGeneric(unit)) tries.push(GEN);
    if (tries.length === 0) return place(i, mi, unitIx + 1, units, used, lifeLeft);
    for (const slot of tries) {
      rem[slot] = (rem[slot] as number) - 1;
      used.push(unitIx);
      if (place(i, mi, unitIx + 1, units, used, lifeLeft)) return true;
      used.pop();
      rem[slot] = (rem[slot] as number) + 1;
    }
    return false;
  };

  const go = (i: number, lifeLeft: number): boolean => {
    const open = total();
    if (open === 0) return true;
    if (i >= srcs.length || open > (caps.all[i] as number) || (rem[SNOW] as number) > (caps.snow[i] as number)) return false;
    for (let k = 0; k < 6; k++) if ((rem[k] as number) > ((caps.type[i] as number[])[k] as number)) return false;
    const key = i + '|' + rem.join(',') + '|' + lifeLeft + (caps.life ? '|' + (life - paid - hurt) + (hurt > 0 ? '!' : '') : '');
    if (failed.has(key)) return false;
    if (++budget.nodes > MAX_NODES) { budget.overflow = true; return false; }
    const src = srcs[i] as Src;
    for (let mi = 0; mi < src.modes.length; mi++) {
      const mode = src.modes[mi] as Mode;
      if (mode.toll > lifeLeft || !bearable(life, paid + mode.life, hurt + mode.hurt)) continue;
      paid += mode.life; hurt += mode.hurt;
      if (place(i, mi, 0, mode.units, [], lifeLeft - mode.toll)) return true;
      paid -= mode.life; hurt -= mode.hurt;
      if (budget.overflow) return false;
    }
    if (go(i + 1, lifeLeft)) return true;
    if (!budget.overflow) failed.add(key);
    return false;
  };

  return go(0, room) ? picks : null;
}

// ---------------------------------------------------------------------------------------------
// Planning
// ---------------------------------------------------------------------------------------------

/** What the planner may use, beyond the contract's options: used by costs.ts. */
export interface PlanExtra {
  /** Permanents that must not be tapped for mana: the source of an ability whose cost taps it. */
  exclude?: readonly ObjId[];
  /** How often an ability may be used for it at most, where the rest of the cost needs its permanent (costs.ts payTogether). */
  limit?: (source: ObjId, ability: number) => number;
  /** Spend only what is in the pool. */
  poolOnly?: boolean;
  /** Life the rest of the cost will take (a pay-life part): not available for Phyrexian symbols. */
  reserveLife?: number;
  /** The colors of mana spent count for what is paid for: as many as the plan can have without costing more. */
  colors?: boolean;
  /** Not a cost of casting or activating (CostIR free). */
  free?: boolean;
  /** Filled in with how many search states the planner visited (for tests of the bound). */
  stats?: { nodes: number };
  /** What is being paid for, when it is not on the stack yet: an ability somebody could activate (CR 106.6). */
  target?: PayTarget;
}

const unitOf = (u: ManaUnit): Unit => ({ type: u.type, snow: u.snow, ...(notGeneric(u) ? { restriction: u.restriction } : {}) });

function buildSources(state: GameState, lib: CardLibrary, seat: Seat, target: PayTarget | null, extra: PlanExtra): Src[] {
  const pool = playerOf(state, seat).pool;
  const srcs: Src[] = [];
  const poolSrcs: Src[] = [];
  pool.forEach((u, i) => {
    if (!maySpend(u, target)) return;
    poolSrcs.push({ obj: null, pool: i, modes: [{ ability: -1, produce: [u.type], level: 0, life: 0, hurt: 0, toll: 0, units: [{ ...unitOf(u), usable: true }] }], rank: [-1, u.restriction === null ? 1 : 0] });
  });
  // Restricted mana first (use it or lose it), then in pool order.
  poolSrcs.sort((a, b) => a.rank[1] - b.rank[1] || a.pool - b.pool);
  srcs.push(...poolSrcs);
  if (extra.poolOnly) return srcs;
  const byObj = new Map<ObjId, { details: ManaSourceDetail[]; src: Src }>();
  const limitOf = (x: ManaSourceDetail): number => extra.limit?.(x.source, x.ability) ?? Infinity;
  for (const detail of manaSourcesDetailed(state, lib, seat)) {
    if (limitOf(detail) <= 0) continue;
    if (extra.exclude?.includes(detail.source)) continue;
    // A card drawn, scry, a die: a payment does not set that off by itself; the player may (CR 605.3a).
    if (!detail.plain) continue;
    const own: Omit<ManaUnit, 'type'> = { snow: detail.snow, source: detail.source, ...detail.made, restriction: detail.restriction };
    const modes = detail.produces.flatMap((produce, k): Mode[] => {
      const bonus = detail.bonus[k] ?? [];
      const units = produce.map((type, i) => {
        const by = bonus[i - (produce.length - bonus.length)];
        const unit: ManaUnit = { type, ...(by ? { ...by, restriction: null } : own) };
        return { ...unitOf(unit), usable: maySpend(unit, target) };
      });
      return units.some((u) => u.usable) ? [{ ability: detail.ability, produce, level: detail.dear ? 2 : detail.rider ? 1 : 0, life: detail.life, hurt: detail.riderLife, toll: detail.life + Math.max(detail.riderLife, detail.rider ? 1 : 0), units }] : [];
    });
    if (modes.length === 0) continue;
    let entry = byObj.get(detail.source);
    if (!entry) {
      entry = { details: [], src: { obj: detail.source, pool: -1, modes: [], rank: [0, detail.isLand ? 0 : detail.creature ? 2 : 1] } };
      byObj.set(detail.source, entry);
    }
    entry.details.push(detail);
    entry.src.modes.push(...modes);
  }
  const perms = [...byObj.values()].flatMap((e) => {
    /** Abilities that may not be used for the first use of this permanent, where they are limited. */
    const notFirst = new Set<number>();
    // Abilities that take the same counters share what there is of them: together they are used as often as the counters allow.
    const kindOf = (x: ManaSourceDetail): string | null => (x.times > 1 && x.takes.length === 1 ? x.takes[0]!.kind : null);
    const further = e.details.flatMap((x, i): Src[] => {
      const kind = kindOf(x);
      const same = kind === null ? [x] : e.details.filter((y) => kindOf(y) === kind);
      if (same[0] !== x) return [];
      // Where one takes more at once than another, each use is counted as the dearest.
      const n = (y: ManaSourceDetail): number => y.takes[0]?.n ?? 1;
      const most = Math.max(...same.map(n));
      const times = same.length === 1 ? x.times : Math.max(1, Math.floor(Math.min(...same.map((y) => y.times * n(y))) / most));
      const uses = Math.min(MAX_AGAIN + 1, times);
      // A limit is that ability's own: it may be used for so many of the uses, and what it leaves is there for the others.
      let at = 0;
      const allowed = same.map((y) => {
        const from = at;
        const limit = Math.min(limitOf(y), uses);
        if (limit < uses) at += limit;
        return { ability: y.ability, may: (use: number): boolean => (((use - from) % uses) + uses) % uses < limit };
      });
      for (const a of allowed) if (!a.may(0)) notFirst.add(a.ability);
      return Array.from({ length: uses - 1 }, (_, k): Src => ({ ...e.src, rank: [...e.src.rank], modes: e.src.modes.filter((m) => allowed.some((a) => a.ability === m.ability && a.may(k + 1))) }));
    });
    return [notFirst.size === 0 ? e.src : { ...e.src, modes: e.src.modes.filter((m) => !notFirst.has(m.ability)) }, ...further].filter((s) => s.modes.length > 0);
  });
  for (const s of perms) {
    s.modes.sort((a, b) => a.level - b.level || a.toll - b.toll || new Set(a.produce).size - new Set(b.produce).size);
    s.rank[0] = new Set(s.modes.flatMap((m) => m.produce)).size;
  }
  perms.sort((a, b) => a.rank[0] - b.rank[0] || a.rank[1] - b.rank[1] || String(a.obj).localeCompare(String(b.obj)));
  srcs.push(...perms);
  return srcs;
}

/** Whether some of its mana pays for nothing generic. */
const paysTyped = (s: Src): boolean => s.modes.some((m) => m.units.some((u) => u.usable && notGeneric(u)));

const modeOf = (srcs: readonly Src[], p: Pick): Mode => (srcs[p.src] as Src).modes[p.mode] as Mode;

/**
 * The search, for the picks that hurt least: once some picks fill the requirement, it is asked again with
 * less and less room for what they take from the player. A payment never plans the player's own death:
 * mana that deals its damage has to leave them alive (paying the last life as a cost is another matter, CR 119.4).
 */
function leastToll(srcs: readonly Src[], req: Requirement, life: number, failed: Set<string>, budget: { nodes: number; overflow: boolean }): Pick[] | null {
  const sum = (picks: readonly Pick[], of: (m: Mode) => number): number => picks.reduce((n, p) => n + of(modeOf(srcs, p)), 0);
  // Riders that take no life weigh 1 each and are not held against a low life total.
  const most = srcs.reduce((n, s) => n + Math.max(0, ...s.modes.map((m) => m.toll)), 0);
  let best = search(srcs, req, most, life, failed, budget);
  if (best === null || most === 0) return best;
  const top = sum(best, (m) => m.toll);
  for (let room = 0; room < top; room++) {
    const less = search(srcs, req, room, life, failed, budget);
    // Too many ways to look through: what was found stands.
    if (budget.overflow) { budget.overflow = false; break; }
    if (less !== null) { best = less; break; }
  }
  return best;
}

/**
 * The same payment with fewer permanents sacrificed, counters removed or the like, when one of them can make more
 * at once ("{T}, Sacrifice this token: Add two mana of any one color" beside its own one mana): their larger
 * amounts are tried first, and the result is taken when it uses fewer of them and takes no more life or taps.
 */
function fewerDear(srcs: Src[], found: Pick[], req: Requirement, life: number): Pick[] {
  const dear = (picks: readonly Pick[]): number => picks.filter((p) => modeOf(srcs, p).level === 2).length;
  const toll = (picks: readonly Pick[]): number => picks.reduce((n, p) => n + modeOf(srcs, p).toll, 0);
  if (dear(found) < 2) return found;
  const place = (s: Src): number[] => s.modes.map((_, i) => i).sort((a, b) => {
    const [x, y] = [s.modes[a] as Mode, s.modes[b] as Mode];
    return x.level - y.level || (x.level === 2 ? y.produce.length - x.produce.length : 0) || a - b;
  });
  const order = srcs.map(place);
  const large = srcs.map((s, i) => ({ ...s, modes: (order[i] as number[]).map((k) => s.modes[k] as Mode) }));
  const other = leastToll(large, req, life, new Set(), { nodes: 0, overflow: false })?.map((p) => ({ ...p, mode: (order[p.src] as number[])[p.mode] as number }));
  return other && dear(other) < dear(found) && toll(other) <= toll(found) && other.length <= found.length ? other : found;
}

/** What one try of planning returns. */
function plan(
  state: GameState, lib: CardLibrary, seat: Seat, printed: readonly CostSymbol[], opts: { x: number | null; forObj: ObjId | null }, extra: PlanExtra,
): PaymentPlan | null {
  const x = opts.x ?? 0;
  const life = Math.max(0, playerOf(state, seat).life - (extra.reserveLife ?? 0));
  const target = extra.target ?? payTargetOf(state, lib, opts.forObj);
  const symbols = asPaid(state, lib, seat, target, printed);
  // Where no life may be paid for spells and abilities, a Phyrexian symbol takes its mana (CR 107.4f, 601.2h).
  const all = buildSources(state, lib, seat, target, extra);
  const every = requirementsOf(symbols, x, all.some(paysTyped));
  // So it does where the player's life total can't change, for a cost of any kind (CR 119.8).
  const noLife = every.some((r) => r.life > 0) && ((!extra.free && lifeBarred(state, lib)) || lifeLocked(state, lib, seat, 'lose', 'payment'));
  const reqs = noLife ? every.filter((r) => r.life === 0) : every;
  const pool = playerOf(state, seat).pool;
  const poolOrder = all.filter((s) => s.pool >= 0).map((s) => s.pool);

  // Free sources first; then those whose mana comes with something (1 damage from a painland is less
  // than the 2 life of a Phyrexian symbol, CR 107.4f); then that life; then what costs a permanent, counters or life.
  const tiers: { level: 0 | 1 | 2; life: boolean }[] = [
    { level: 0, life: false }, { level: 1, life: false }, { level: 0, life: true }, { level: 1, life: true }, { level: 2, life: false }, { level: 2, life: true },
  ];
  for (const tier of tiers) {
    if (tier.life && !reqs.some((r) => r.life > 0)) continue;
    const srcs: Src[] = all
      .map((s) => ({ ...s, modes: s.modes.filter((m) => m.level <= tier.level) }))
      .filter((s) => s.modes.length > 0);
    if (tier.level > 0 && !all.some((s) => s.modes.some((m) => m.level === tier.level))) continue;
    const failed = new Set<string>();
    const budget = { nodes: 0, overflow: false };
    let best: { picks: Pick[]; srcs: Src[]; req: Requirement } | null = null;
    let bestTaps = Infinity;
    // Least life first (CR 107.4f: life only when needed); among ways with that life, the fewest taps.
    for (const req of reqs) {
      if (req.life > 0 && !tier.life) continue;
      if (req.life > life) continue;
      if (best && req.life > best.req.life) break;
      const found = leastToll(srcs, req, life - req.life, failed, budget);
      const picks = found && fewerDear(srcs, found, req, life - req.life);
      if (extra.stats) extra.stats.nodes += budget.nodes;
      budget.nodes = 0;
      if (budget.overflow) return null;
      if (!picks) continue;
      const taps = picks.filter((p) => (srcs[p.src] as Src).obj !== null).length;
      if (taps < bestTaps) { best = { picks, srcs, req }; bestTaps = taps; }
    }
    if (best) return finish(symbols, x, (extra.colors ? moreColors(best, life) : null) ?? best, pool, poolOrder, opts.x);
  }
  return null;
}

type Found = { picks: Pick[]; srcs: Src[]; req: Requirement; /** Pay exactly this way: a generic slot was given a color. */ exact?: true };

/**
 * The same payment with more colors of mana (CR 702.44a sunburst, converge): generic mana is asked for in
 * colors not needed otherwise, the most of them first, and a plan is taken when it taps no more permanents
 * and takes no more than the one found. null when none has more colors.
 */
function moreColors(found: Found, life: number): Found | null {
  // Asked for as a color, generic mana would be paid with what may not pay it.
  if (found.srcs.some(paysTyped)) return null;
  const cost = (picks: readonly Pick[]): { taps: number; toll: number; dear: number } => ({
    taps: picks.filter((p) => (found.srcs[p.src] as Src).obj !== null).length,
    toll: picks.reduce((n, p) => n + modeOf(found.srcs, p).toll, 0),
    dear: picks.filter((p) => modeOf(found.srcs, p).level === 2).length,
  });
  const most = cost(found.picks);
  const free = [0, 1, 2, 3, 4].filter((c) => found.req.need[c] === 0);
  const generic = found.req.need[GEN] ?? 0;
  const sets = Array.from({ length: 1 << free.length }, (_, bits) => free.filter((_c, k) => (bits >> k) & 1)).filter((s) => s.length > 0 && s.length <= generic).sort((a, b) => b.length - a.length);
  for (const set of sets) {
    const need = found.req.need.slice();
    for (const c of set) need[c] = 1;
    need[GEN] = generic - set.length;
    const req: Requirement = { need, life: found.req.life };
    const budget = { nodes: 0, overflow: false };
    const picks = leastToll(found.srcs, req, life - req.life, new Set(), budget);
    if (picks === null) continue;
    const now = cost(picks);
    if (now.taps <= most.taps && now.toll <= most.toll && now.dear <= most.dear) return { picks, srcs: found.srcs, req, exact: true };
  }
  return null;
}

/** Turns picks into a plan, dropping any tap another unit could replace (never tap more than needed). */
function finish(
  symbols: readonly CostSymbol[], x: number, found: Found,
  pool: readonly ManaUnit[], poolOrder: readonly number[], announced: number | null,
): PaymentPlan {
  const srcs = found.srcs;
  let picks = found.picks;
  const reqs = found.exact ? [found.req] : requirementsOf(symbols, x, srcs.some(paysTyped)).filter((r) => r.life <= found.req.life);
  /** The units available if exactly these permanents are tapped: the spendable pool, then what each tap makes. ix is the index in the pool as it will be after the taps. */
  const build = (list: readonly Pick[]): { taps: PaymentPlan['taps']; cands: { u: Unit; ix: number }[] } => {
    const cands = poolOrder.map((ix) => ({ u: unitOf(pool[ix] as ManaUnit), ix }));
    const taps: PaymentPlan['taps'] = [];
    let next = pool.length;
    for (const p of list) {
      const src = srcs[p.src] as Src;
      if (src.obj === null) continue;
      const mode = src.modes[p.mode] as Mode;
      taps.push({ source: src.obj, ability: mode.ability, produce: mode.produce.slice() });
      // (What may not pay for this takes a place in the pool all the same.)
      for (const u of mode.units) { if (u.usable) cands.push({ u, ix: next }); next++; }
    }
    return { taps, cands };
  };
  const payable = (list: readonly Pick[]): { used: number[]; life: number } | null => {
    const { cands } = build(list);
    for (const r of reqs) {
      const used = assignUnits(r, cands.map((c) => c.u));
      if (used) return { used: used.map((k) => (cands[k] as { ix: number }).ix), life: r.life };
    }
    return null;
  };
  for (let changed = true; changed;) {
    changed = false;
    for (const victim of picks.filter((p) => (srcs[p.src] as Src).obj !== null).reverse()) {
      const rest = picks.filter((p) => p !== victim);
      if (payable(rest)) { picks = rest; changed = true; break; }
    }
  }
  // Nothing floats that need not: a tap that makes more than is left to pay is left for one that makes less, of the same
  // permanent or of one that is free, and takes nothing dearer (CR 106.4: what is not spent is lost).
  for (const victim of picks.slice()) {
    const src = srcs[victim.src] as Src;
    const mode = src.modes[victim.mode] as Mode;
    if (src.obj === null || mode.produce.length < 2) continue;
    const rest = picks.filter((p) => p !== victim);
    const busy = new Set(rest.map((p) => (srcs[p.src] as Src).obj));
    const less = srcs.flatMap((s, i) => (s.obj === null || busy.has(s.obj) || (s.obj !== src.obj && s.rank[1] > src.rank[1] && mode.level < 2) ? [] : s.modes.flatMap((m, k): Pick[] =>
      (m.produce.length < mode.produce.length && m.level <= mode.level && m.toll <= mode.toll ? [{ src: i, mode: k, used: [] }] : []))));
    const size = (p: Pick): number => modeOf(srcs, p).produce.length;
    const better = less.sort((a, b) => size(a) - size(b)).find((p) => payable([...rest, p]) !== null);
    if (better) picks = [...rest, better];
  }
  const spend = payable(picks) as { used: number[]; life: number };
  return { taps: build(picks).taps, fromPool: spend.used, life: spend.life, x: announced };
}

export const planPayment: PaymentModule['planPayment'] = (state, lib, seat, cost, opts) =>
  plan(state, lib, seat, cost.mana ?? [], opts, cost.free ? { free: true } : {});

/** planPayment with the extras of PlanExtra. */
export function planPaymentWith(
  state: GameState, lib: CardLibrary, seat: Seat, cost: CostIR, opts: { x: number | null; forObj: ObjId | null }, extra: PlanExtra,
): PaymentPlan | null {
  return plan(state, lib, seat, cost.mana ?? [], opts, cost.free ? { ...extra, free: true } : extra);
}

/** The largest X the seat could pay for this mana cost, or null when the cost has no X. */
export function maxAffordableX(state: GameState, lib: CardLibrary, seat: Seat, cost: CostIR, forObj: ObjId | null): number | null {
  const symbols = cost.mana ?? [];
  if (!symbols.some((s) => s.kind === 'x')) return null;
  const p = playerOf(state, seat);
  let hi = p.pool.length + manaSourcesDetailed(state, lib, seat).reduce((n, s) => n + Math.min(MAX_AGAIN + 1, s.times) * Math.max(0, ...s.produces.map((o) => o.length)), 0);
  const ok = (x: number): boolean => plan(state, lib, seat, symbols, { x, forObj }, {}) !== null;
  if (!ok(0)) return 0;
  let lo = 0;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (ok(mid)) lo = mid; else hi = mid - 1;
  }
  return lo;
}
