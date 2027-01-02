// Properties of the payment planner, over random boards and costs from a seeded generator.
//   1. mana paid equals cost: executing a plan pays exactly the cost and taps nothing needless;
//   2. the planner agrees with a brute-force search on small boards;
//   3. the planner agrees with evaluateCast of @proxytable/shared where both can say.
// The oracles below are written separately from payment.ts on purpose: plain recursion over the
// symbols and the units, with no memo and no matching algorithm.
import { evaluateCast, parseManaCost, type CostSymbol, type SourceProfile } from '@proxytable/shared';
import { describe, expect, it } from 'vitest';
import { payCost } from './costs.js';
import type { AbilityOf } from './ir.js';
import { dataSpan, tapForMana } from './ir.js';
import { maxAffordableX, planPayment } from './payment.js';
import { nextInt, seedFrom, type HasRng } from './rng.js';
import type { ManaType, ManaUnit } from './state.js';
import { costOf } from './testing/harness.js';
import { artifact, basic, creature, expectInvariants, land, placed, scenario, sorcery, type Placement, type Scenario } from './testing/scenario.js';


const COLORS = ['W', 'U', 'B', 'R', 'G'] as const;
const TYPES = ['W', 'U', 'B', 'R', 'G', 'C'] as const;

// --- The generator -----------------------------------------------------------------------------

interface SrcSpec {
  name: string;
  kind: 'basic' | 'multi' | 'vault' | 'creature' | 'treasure' | 'snowland';
  /** What one tap can make: one entry per choice. */
  choices: string[];
  sick: boolean;
  tapped: boolean;
}
interface Case { sources: SrcSpec[]; pool: ManaType[]; cost: string; x: number; life: number }

const pick = <T>(rng: HasRng, list: readonly T[]): T => list[nextInt(rng, list.length)] as T;
const chance = (rng: HasRng, percent: number): boolean => nextInt(rng, 100) < percent;

function randomSource(rng: HasRng, i: number, opts: { costly: boolean; snow: boolean; sick: boolean }): SrcSpec {
  const kinds: SrcSpec['kind'][] = ['basic', 'basic', 'basic', 'multi', 'multi', 'vault', 'creature'];
  if (opts.costly) kinds.push('treasure');
  if (opts.snow) kinds.push('snowland');
  const kind = pick(rng, kinds);
  const name = 'Source ' + i;
  const sick = opts.sick && chance(rng, 30);
  const tapped = chance(rng, 10);
  switch (kind) {
    case 'basic': return { name, kind, choices: [pick(rng, COLORS)], sick: false, tapped };
    case 'multi': {
      const a = pick(rng, TYPES);
      const b = pick(rng, TYPES);
      const c = pick(rng, TYPES);
      return { name, kind, choices: [...new Set(chance(rng, 50) ? [a, b] : [a, b, c])], sick: false, tapped };
    }
    case 'vault': return { name, kind, choices: [pick(rng, ['CC', 'GG', 'WU', 'C'])], sick: false, tapped };
    case 'creature': return { name, kind, choices: chance(rng, 70) ? [pick(rng, TYPES)] : [pick(rng, COLORS), pick(rng, COLORS)], sick, tapped };
    case 'treasure': return { name, kind, choices: ['G', 'W', 'U'], sick: false, tapped: false };
    case 'snowland': return { name, kind, choices: [pick(rng, COLORS)], sick: false, tapped };
  }
}

function randomSymbol(rng: HasRng, opts: { snow: boolean; x: boolean; phyrexian: boolean }): string {
  const c = (): string => pick(rng, COLORS);
  /** Two different colors: 'W/U'. */
  const two = (): string => { const a = c(); let b = c(); while (b === a) b = c(); return a + '/' + b; };
  const options: string[] = ['n', 'n', 'color', 'color', 'color', 'colorless', 'hybrid', 'hybrid2'];
  if (opts.phyrexian) options.push('phy', 'phyH', 'phyP');
  if (opts.snow) options.push('snow');
  if (opts.x) options.push('x');
  switch (pick(rng, options)) {
    case 'n': return '{' + (1 + nextInt(rng, 2)) + '}';
    case 'color': return '{' + c() + '}';
    case 'colorless': return '{C}';
    case 'hybrid': return chance(rng, 80) ? '{' + two() + '}' : '{C/' + c() + '}';
    case 'hybrid2': return '{2/' + c() + '}';
    case 'phy': return '{' + c() + '/P}';
    case 'phyH': return '{' + two() + '/P}';
    case 'phyP': return '{P}';
    case 'snow': return '{S}';
    default: return '{X}';
  }
}

function randomCase(rng: HasRng, o: { maxSources: number; maxSymbols: number; costly: boolean; snow: boolean; sick: boolean; x: boolean; phyrexian: boolean; pool: boolean }): Case {
  const sources = Array.from({ length: nextInt(rng, o.maxSources + 1) }, (_, i) => randomSource(rng, i, o));
  const pool: ManaType[] = o.pool ? Array.from({ length: nextInt(rng, 3) }, () => pick(rng, TYPES)) : [];
  let cost = '';
  const n = nextInt(rng, o.maxSymbols + 1);
  for (let i = 0; i < n; i++) cost += randomSymbol(rng, o);
  return { sources, pool, cost, x: o.x ? nextInt(rng, 3) : 0, life: 1 + nextInt(rng, 6) };
}

function build(c: Case): Scenario {
  const board: Placement[] = c.sources.map((s) => {
    if (s.kind === 'treasure') {
      const ability: AbilityOf<'activated'> = {
        kind: 'activated', conf: 'understood', span: dataSpan('treasure'), mana: true, timing: 'instant',
        cost: { tap: true, parts: [{ k: 'sacrifice', what: { t: 'self' }, n: 1 }] },
        effect: { steps: [{ op: 'addMana', choices: s.choices.map((x) => [x] as ('G' | 'W' | 'U')[]), n: 1 }] },
      };
      return artifact(s.name, '{0}', { abilities: [ability] });
    }
    if (s.kind === 'creature') return placed(creature(s.name, '{G}', 1, 1, { abilities: [tapForMana(...s.choices)] }), { sick: s.sick, tapped: s.tapped });
    const card = s.kind === 'basic'
      ? basic(({ W: 'Plains', U: 'Island', B: 'Swamp', R: 'Mountain', G: 'Forest' } as const)[s.choices[0] as 'W'], s.name)
      : land(s.name, s.choices, s.kind === 'snowland' ? { supertypes: ['snow'] } : {});
    return s.tapped ? placed(card, { tapped: true }) : card;
  });
  return scenario({ battlefield: [board], pools: [c.pool.join('')], life: [c.life], hands: [[sorcery('Spell', '{1}')]] });
}

// --- The oracles -------------------------------------------------------------------------------

interface U { type: string; snow: boolean }

/** Whether these units pay the cost: exactly (every unit used) or with some to spare. Plain recursion. */
function oraclePays(symbols: readonly CostSymbol[], x: number, units: readonly U[], life: number, exact: boolean): boolean {
  type Way = { kind: 'life'; n: number } | { kind: 'generic'; n: number } | { kind: 'type'; t: string } | { kind: 'snow' };
  const ways = (s: CostSymbol): Way[] => {
    const typed = (o: string | number): Way => (typeof o === 'number' ? { kind: 'generic', n: o } : { kind: 'type', t: o });
    switch (s.kind) {
      case 'generic': return [{ kind: 'generic', n: s.n }];
      case 'color': return [{ kind: 'type', t: s.c }];
      case 'colorless': return [{ kind: 'type', t: 'C' }];
      case 'snow': return [{ kind: 'snow' }];
      case 'x': return [{ kind: 'generic', n: x }];
      case 'hybrid': return s.options.map(typed);
      case 'phyrexian': return [...(s.options ? s.options.map(typed) : s.c ? [typed(s.c)] : [{ kind: 'generic', n: 1 } as Way]), { kind: 'life', n: 2 }];
    }
  };
  const taken: boolean[] = units.map(() => false);
  const rec = (i: number, lifeLeft: number, generic: number): boolean => {
    if (i === symbols.length) {
      const free = taken.filter((t) => !t).length;
      return exact ? free === generic : free >= generic;
    }
    for (const way of ways(symbols[i] as CostSymbol)) {
      if (way.kind === 'life') { if (lifeLeft >= way.n && rec(i + 1, lifeLeft - way.n, generic)) return true; continue; }
      if (way.kind === 'generic') { if (rec(i + 1, lifeLeft, generic + way.n)) return true; continue; }
      for (let u = 0; u < units.length; u++) {
        const unit = units[u] as U;
        if (taken[u] || (way.kind === 'type' ? unit.type !== way.t : !unit.snow)) continue;
        taken[u] = true;
        const ok = rec(i + 1, lifeLeft, generic);
        taken[u] = false;
        if (ok) return true;
      }
    }
    return false;
  };
  return rec(0, life, 0);
}

/** Whether some choice of sources (each at most once, each with one of its choices) and the pool pay. */
function oracleCanPay(c: Case, symbols: readonly CostSymbol[]): boolean {
  const live = c.sources.filter((s) => !s.tapped && !s.sick);
  const poolUnits: U[] = c.pool.map((t) => ({ type: t, snow: false }));
  const go = (i: number, units: U[]): boolean => {
    if (i === live.length) return oraclePays(symbols, c.x, units, c.life, false);
    const s = live[i] as SrcSpec;
    if (go(i + 1, units)) return true;
    for (const choice of s.choices) {
      const made = [...choice].map((t) => ({ type: t, snow: s.kind === 'snowland' }));
      if (go(i + 1, [...units, ...made])) return true;
    }
    return false;
  };
  return go(0, poolUnits);
}

const seeds = (n: number): number[] => Array.from({ length: n }, (_, i) => i + 1);
/** One test over many seeds, as the property tests of this package do; a failure names its seed. */
function forSeeds(n: number, check: (seed: number) => void): void {
  for (const seed of seeds(n)) {
    try {
      check(seed);
    } catch (err) {
      throw new Error('seed ' + seed + ': ' + (err as Error).message, { cause: err });
    }
  }
}
const parse = (text: string): CostSymbol[] => parseManaCost(text) as CostSymbol[];

// --- The properties ----------------------------------------------------------------------------

describe('mana paid equals cost', () => {
  it('holds for 400 seeded boards', () => forSeeds(400, (seed) => {
    const rng: HasRng = { rng: seedFrom([seed, 1]) };
    const c = randomCase(rng, { maxSources: 9, maxSymbols: 5, costly: true, snow: true, sick: true, x: true, phyrexian: true, pool: true });
    const sc = build(c);
    const symbols = parse(c.cost);
    const cost = costOf(c.cost);
    const plan = planPayment(sc.state, sc.lib, 0, cost, { x: c.x, forObj: null });
    // The planner is exact (also checked against the oracle below), so null means no way.
    expect(plan !== null, 'oracle and planner agree on ' + c.cost).toBe(oracleCanPay(c, symbols));
    if (!plan) return;

    const before = sc.state.players[0]!.pool.map((u) => ({ ...u }));
    const lifeBefore = sc.state.players[0]!.life;
    const result = payCost(sc.state, sc.lib, 0, cost, null, { plan, x: c.x, chosen: [] }, null);
    expect(result.ok, result.ok ? '' : result.reason).toBe(true);
    if (!result.ok) return;
    expectInvariants(sc.state, sc.lib);

    // Exactly the cost was paid: the mana spent covers every symbol and nothing more.
    const spent: U[] = result.paid.mana.map((u: ManaUnit) => ({ type: u.type, snow: u.snow }));
    expect(oraclePays(symbols, c.x, spent, result.paid.life, true), 'spent ' + JSON.stringify(spent) + ' for ' + c.cost).toBe(true);
    expect(sc.state.players[0]!.life).toBe(lifeBefore - result.paid.life);
    expect(result.paid.life).toBe(plan.life);

    // Every tap was needed: without it, the rest of the pool and the other taps cannot pay.
    const left = sc.state.players[0]!.pool.map((u) => ({ type: u.type as string, snow: u.snow }));
    expect(left.length + spent.length).toBe(before.length + plan.taps.reduce((n, t) => n + t.produce.length, 0));
    plan.taps.forEach((tap, i) => {
      const others = plan.taps.filter((_t, j) => j !== i);
      const units: U[] = [
        ...before.map((u) => ({ type: u.type as string, snow: u.snow })),
        ...others.flatMap((o) => o.produce.map((t) => ({ type: t as string, snow: snowFlag(c, sc, o.source) }))),
      ];
      expect(oraclePays(symbols, c.x, units, plan.life, false), 'tap ' + i + ' of ' + JSON.stringify(plan.taps)).toBe(false);
    });
  }));
});

/** Whether the source named by this id is a snow land of the case. */
function snowFlag(c: Case, sc: Scenario, id: string): boolean {
  return c.sources.some((s) => s.kind === 'snowland' && sc.id(s.name) === id);
}

describe('the planner agrees with brute force on small boards', () => {
  it('holds for 500 seeded boards', () => forSeeds(500, (seed) => {
    const rng: HasRng = { rng: seedFrom([seed, 2]) };
    const c = randomCase(rng, { maxSources: 5, maxSymbols: 4, costly: true, snow: true, sick: true, x: true, phyrexian: true, pool: true });
    const sc = build(c);
    const plan = planPayment(sc.state, sc.lib, 0, costOf(c.cost), { x: c.x, forObj: null });
    expect(plan !== null, c.cost + ' on ' + JSON.stringify(c.sources) + ' pool ' + c.pool.join('') + ' life ' + c.life).toBe(oracleCanPay(c, parse(c.cost)));
  }));
});

describe('the planner agrees with evaluateCast', () => {
  it('holds for 500 seeded boards', () => forSeeds(500, (seed) => {
    const rng: HasRng = { rng: seedFrom([seed, 3]) };
    const c = randomCase(rng, { maxSources: 8, maxSymbols: 5, costly: false, snow: false, sick: true, x: true, phyrexian: true, pool: false });
    const sc = build(c);
    // The same board, as the quick check reads it: the untapped sources that can use {T}.
    const sources: SourceProfile[] = c.sources
      .filter((s) => !s.tapped && !s.sick)
      .map((s) => ({ kind: 'known', choices: s.choices.map((x) => [...x] as ('W' | 'U' | 'B' | 'R' | 'G' | 'C')[]) }));
    const symbols = parse(c.cost);
    const verdict = evaluateCast({ cost: symbols, sources, life: c.life });
    const plan = planPayment(sc.state, sc.lib, 0, costOf(c.cost), { x: 0, forObj: null });
    expect(plan !== null, c.cost + ' ' + JSON.stringify(verdict)).toBe(verdict.status === 'castable');
    if (verdict.status === 'castable') {
      expect(plan!.life).toBe(verdict.lifeCost);
      const hasPhyrexian = symbols.some((s) => s.kind === 'phyrexian');
      if (verdict.maxX !== undefined && !hasPhyrexian) {
        expect(maxAffordableX(sc.state, sc.lib, 0, costOf(c.cost), null)).toBe(verdict.maxX);
      }
    }
  }));
});

describe('the generator reaches the interesting cases', () => {
  it('has payable and unpayable costs, taps, life, sacrifices and restrictions-free pools', () => {
    const seen = { payable: 0, unpayable: 0, manyTaps: 0, life: 0, sacrifice: 0, fromPool: 0 };
    for (const seed of seeds(400)) {
      const rng: HasRng = { rng: seedFrom([seed, 1]) };
      const c = randomCase(rng, { maxSources: 9, maxSymbols: 5, costly: true, snow: true, sick: true, x: true, phyrexian: true, pool: true });
      const sc = build(c);
      const plan = planPayment(sc.state, sc.lib, 0, costOf(c.cost), { x: c.x, forObj: null });
      if (!plan) { seen.unpayable++; continue; }
      seen.payable++;
      if (plan.taps.length >= 3) seen.manyTaps++;
      if (plan.life > 0) seen.life++;
      if (plan.taps.some((t) => c.sources.find((s) => s.kind === 'treasure' && sc.id(s.name) === t.source))) seen.sacrifice++;
      if (plan.fromPool.some((i) => i < c.pool.length)) seen.fromPool++;
    }
    expect(seen.payable).toBeGreaterThan(100);
    expect(seen.unpayable).toBeGreaterThan(50);
    expect(seen.manyTaps).toBeGreaterThan(30);
    expect(seen.life).toBeGreaterThan(10);
    expect(seen.sacrifice).toBeGreaterThan(3);
    expect(seen.fromPool).toBeGreaterThan(20);
  });
});
