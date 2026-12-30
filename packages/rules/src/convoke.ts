// Convoke (CR 702.51): as a spell's cost is paid, each untapped creature its caster taps pays for
// {1} or for one mana of that creature's color (CR 702.51a-b).
//
// casting.ts queues the question just before the total cost is paid, so the creatures tapped here
// cannot also be tapped for mana; cancelling the cast untaps them with everything else (CR 734.1).
import type { Color, CostSymbol } from '@proxytable/shared';
import { ask, makePrompt, takeAnswers } from './agenda.js';
import { chars } from './characteristics.js';
import { clone } from './clone.js';
import { emit } from './events.js';
import type { CostIR } from './ir.js';
import type { CardLibrary } from './library.js';
import type { GameState, ObjId, Seat, Task } from './state.js';
import { findObject } from './state.js';

/** The untapped creatures a player could tap for convoke (CR 702.51a). */
export function convokers(state: GameState, lib: CardLibrary, seat: Seat): { id: ObjId; colors: readonly Color[] }[] {
  return state.zones.battlefield.flatMap((id) => {
    const d = chars(state, lib, id);
    return d && d.controller === seat && d.types.includes('creature') && !findObject(state, id)?.status.tapped ? [{ id, colors: d.colors }] : [];
  });
}

/** The untapped artifacts and creatures a player could tap to waterbend (CR 701.67a). */
export function waterbenders(state: GameState, lib: CardLibrary, seat: Seat, without: ObjId | null = null): ObjId[] {
  return state.zones.battlefield.filter((id) => {
    const d = chars(state, lib, id);
    return id !== without && d.controller === seat && (d.types.includes('creature') || d.types.includes('artifact')) && !findObject(state, id)?.status.tapped;
  });
}

/** How much generic mana a waterbend portion stands for, with X announced as x. */
export const waterbendAmount = (portion: readonly CostSymbol[], x: number): number =>
  portion.reduce((n, s) => n + (s.kind === 'generic' ? s.n : s.kind === 'x' ? x : 0), 0);

/** A cost once taps have paid up to n generic mana of its waterbend portion; used says how many did. */
export function waterbendReduce(cost: CostIR, n: number, x: number): { cost: CostIR; used: number } {
  const portion = waterbendAmount(cost.waterbend ?? [], x);
  const mana = clone(cost.mana ?? []);
  // The printed generic mana and an additional cost's are one amount (CR 601.2f).
  let used = 0;
  const most = Math.max(0, Math.min(n, portion));
  for (let i = 0; i < mana.length && used < most; i++) {
    const g = mana[i]!;
    if (g.kind !== 'generic') continue;
    const take = Math.min(g.n, most - used);
    used += take;
    if (g.n === take) mana.splice(i--, 1);
    else g.n -= take;
  }
  const { waterbend: _w, ...rest } = cost;
  return { cost: { ...rest, ...(cost.mana ? { mana } : {}), ...(portion > used ? { waterbend: [{ kind: 'generic', n: portion - used }] } : {}) }, used };
}

/** The task that asks which permanents waterbend, or null when nobody is to be asked. */
export function waterbendTask(state: GameState, lib: CardLibrary, stacked: ObjId, cost: CostIR): Task | null {
  const obj = findObject(state, stacked);
  if (!obj?.stack || obj.stack.waterbent !== undefined || !cost.waterbend) return null;
  const amount = waterbendReduce(cost, Number.MAX_SAFE_INTEGER, obj.stack.x ?? 0).used;   // what taps can still pay after reductions
  // What pays for itself with {T} can't also help with the same cost.
  const without = cost.tap ? obj.stack.source : null;
  if (amount < 1 || waterbenders(state, lib, obj.controller, without).length === 0) return null;
  return { k: 'custom', module: 'casting', name: 'waterbend', stage: 0, memo: { obj: stacked, amount, without } };
}

export function runWaterbend(state: GameState, lib: CardLibrary, t: Task): void {
  const id = typeof t.memo.obj === 'string' ? t.memo.obj : '';
  const obj = findObject(state, id);
  const st = obj?.stack;
  if (!obj || !st || state.casting?.obj !== id) {
    if (state.pending !== null && t.stage > 0) state.pending = null;
    return;
  }
  const able = waterbenders(state, lib, obj.controller, typeof t.memo.without === 'string' ? t.memo.without : null);
  const max = Math.min(able.length, Number(t.memo.amount));
  if (t.stage >= 1) {
    const answer = takeAnswers(state).answers[0];
    st.waterbent = answer?.k === 'chooseObjects' ? able.filter((c) => answer.objs.includes(c)).slice(0, max) : [];
    for (const c of st.waterbent) {
      const permanent = findObject(state, c);
      if (!permanent) continue;
      permanent.status.tapped = true;
      emit(state, 'public', { k: 'tap', obj: c });
    }
    return;
  }
  ask(state, makePrompt(state, {
    seat: obj.controller, for: obj.id, title: 'choosing what to tap to waterbend',
    body: { k: 'chooseObjects', from: able, min: 0, max, text: 'Waterbend: tap any of your artifacts and creatures. Each pays for {1}.' },
    default: { k: 'chooseObjects', objs: [] },
  }), { ...t, stage: 1 });
}

type Convoker = { id: ObjId; colors: readonly Color[] };

/**
 * Whether a creature of these colours pays this whole symbol with one mana of a colour (CR
 * 702.51a). A hybrid symbol is paid with any one of its colours (CR 107.4e), a Phyrexian one with
 * its colour (CR 107.4f); a bare {P} stands for one mana of any colour (shared/manaCost.ts).
 */
function paysWithColor(s: CostSymbol, colors: readonly Color[]): boolean {
  switch (s.kind) {
    case 'color': return colors.includes(s.c);
    case 'hybrid': return s.options.some((o) => typeof o === 'string' && o !== 'C' && colors.includes(o));
    case 'phyrexian':
      if (s.options) return s.options.some((o) => typeof o === 'string' && o !== 'C' && colors.includes(o));
      return s.c ? colors.includes(s.c) : colors.length > 0;
    // CR 702.51a: generic mana is paid one at a time below; {C} and {S} are neither generic nor of a colour.
    default: return false;
  }
}

/** The generic amount a symbol may be paid with instead ({2/W}: 2; CR 107.4e), or 0 when it has none. */
const genericOption = (s: CostSymbol): number =>
  ((s.kind === 'hybrid' || s.kind === 'phyrexian') ? (s.options ?? []).reduce<number>((n, o) => (typeof o === 'number' && o > n ? o : n), 0) : 0);

/**
 * The mana left of a cost once these creatures have paid their part, and which of them paid: each a
 * colored symbol of its color if one is left (those of fewer colors first; a plain colored symbol
 * before a hybrid one, which mana pays more easily), else {1}, also one of the generic mana a
 * symbol like {2/W} may be paid with.
 */
export function convokeReduce(mana: readonly CostSymbol[], creatures: readonly Convoker[]): { mana: CostSymbol[]; paid: ObjId[] } {
  const left = clone(mana) as CostSymbol[];
  const paid: ObjId[] = [];
  const rest: ObjId[] = [];
  const order = left.map((_, i) => i).sort((a, b) => Number(left[a]?.kind !== 'color') - Number(left[b]?.kind !== 'color') || a - b);
  // Which creature pays for which colored symbol: as many symbols as can be paid at once, moving an
  // earlier creature to another of its colors when that lets a later one pay too.
  const taken = new Map<number, Convoker>();
  const place = (c: Convoker, seen: Set<number>): boolean => order.some((i) => {
    const s = left[i];
    if (!s || !paysWithColor(s, c.colors) || seen.has(i)) return false;
    seen.add(i);
    const holder = taken.get(i);
    if (holder && !place(holder, seen)) return false;
    taken.set(i, c);
    return true;
  });
  for (const c of [...creatures].sort((a, b) => a.colors.length - b.colors.length)) {
    if (place(c, new Set())) paid.push(c.id);
    else rest.push(c.id);
  }
  for (const i of [...taken.keys()].sort((a, b) => b - a)) left.splice(i, 1);
  for (const id of rest) {
    let i = left.findIndex((s) => s.kind === 'generic' && s.n > 0);
    if (i < 0) {
      // CR 107.4e, 601.2f: its caster may pay {2/W} as {2}, and then a creature pays for one of the two.
      i = left.findIndex((s) => genericOption(s) > 0);
      const n = i < 0 ? 0 : genericOption(left[i] as CostSymbol);
      if (n > 0) left[i] = { kind: 'generic', n };
    }
    const g = left[i];
    if (!g || g.kind !== 'generic') continue;
    if (g.n === 1) left.splice(i, 1);
    else g.n -= 1;
    paid.push(id);
  }
  return { mana: left, paid };
}

/** How many ways to share out one cost are looked at: {2/W}{2/U}{2/B}{2/R}{2/G} has 243, and symbols alike count as one kind. */
const MAX_WAYS = 256;

/**
 * The ways these creatures may share out a cost, convokeReduce's own first and each once. In the
 * others some symbols are kept from the creatures, to be paid with mana or life (CR 107.4e-f): with
 * {1}{G/P} and no mana a green creature must pay {1}, and with {G/W}{G/U} and {W} it must pay {G/U}.
 * Or a symbol like {2/W} is paid as {2}, by two creatures where a white one could pay it alone.
 */
export function convokeWays(mana: readonly CostSymbol[], creatures: readonly Convoker[]): { mana: CostSymbol[]; paid: ObjId[] }[] {
  // The symbols a creature could pay by its color, those alike together: it does not matter which of them are kept.
  const kinds = new Map<string, number[]>();
  mana.forEach((s, i) => {
    if (s.kind !== 'color' && s.kind !== 'hybrid' && s.kind !== 'phyrexian') return;
    const key = JSON.stringify(s);
    kinds.set(key, [...(kinds.get(key) ?? []), i]);
  });
  let plans: { kept: number[]; generic: number[] }[] = [{ kept: [], generic: [] }];
  for (const alike of kinds.values()) {
    const most = genericOption(mana[alike[0] as number] as CostSymbol) > 0 ? alike.length : 0;
    const splits = alike.concat(-1).flatMap((_i, k) => Array.from({ length: Math.min(most, alike.length - k) + 1 }, (_g, g) => ({ kept: alike.slice(0, k), generic: alike.slice(k, k + g) })));
    plans = plans.flatMap((p) => splits.map((s) => ({ kept: [...p.kept, ...s.kept], generic: [...p.generic, ...s.generic] }))).slice(0, MAX_WAYS);
  }
  const ways = new Map<string, { mana: CostSymbol[]; paid: ObjId[] }>();
  for (const { kept, generic } of plans) {
    const open = mana.flatMap((s, i): CostSymbol[] => (kept.includes(i) ? [] : [generic.includes(i) ? { kind: 'generic', n: genericOption(s) } : s]));
    const { mana: left, paid } = convokeReduce(open, creatures);
    const way = { mana: [...left, ...kept.map((i) => clone(mana[i] as CostSymbol))], paid };
    const key = JSON.stringify([way.mana.map((s) => JSON.stringify(s)).sort(), [...paid].sort()]);
    if (!ways.has(key)) ways.set(key, way);
  }
  return [...ways.values()];
}

/** The most of these creatures that can pay for something at once (CR 702.51a). */
const mostPaid = (mana: readonly CostSymbol[], creatures: readonly Convoker[]): ObjId[] =>
  convokeWays(mana, creatures).reduce<ObjId[]>((best, w) => (w.paid.length > best.length ? w.paid : best), []);

/** The task that asks which creatures convoke, or null when nobody is to be asked. */
export function convokeTask(state: GameState, lib: CardLibrary, spell: ObjId): Task | null {
  const obj = findObject(state, spell);
  if (!obj?.stack || obj.stack.kind !== 'spell' || obj.stack.convoked !== undefined) return null;
  if (!chars(state, lib, spell).keywords.includes('convoke') || convokers(state, lib, obj.controller).length === 0) return null;
  return { k: 'custom', module: 'casting', name: 'convoke', stage: 0, memo: { obj: spell } };
}

/** mana: what the spell costs, so that no more creatures are offered than could pay for something. */
export function runConvoke(state: GameState, lib: CardLibrary, t: Task, mana: readonly CostSymbol[]): void {
  const id = typeof t.memo.obj === 'string' ? t.memo.obj : '';
  const obj = findObject(state, id);
  const st = obj?.stack;
  if (!obj || !st || state.casting?.obj !== id) {
    if (state.pending !== null && t.stage > 0) state.pending = null;
    return;
  }
  const able = convokers(state, lib, obj.controller);
  if (t.stage >= 1) {
    const answer = takeAnswers(state).answers[0];
    const chosen = answer?.k === 'chooseObjects' ? able.filter((c) => answer.objs.includes(c.id)) : [];
    st.convoked = mostPaid(mana, chosen);
    for (const c of st.convoked) {
      const creature = findObject(state, c);
      if (!creature) continue;
      creature.status.tapped = true;
      emit(state, 'public', { k: 'tap', obj: c });
    }
    return;
  }
  // No more than can pay for something, so that a creature chosen is a creature tapped.
  const max = mostPaid(mana, able).length;
  if (max === 0) { st.convoked = []; return; }
  ask(state, makePrompt(state, {
    seat: obj.controller, for: obj.id, title: 'choosing creatures to convoke with',
    body: { k: 'chooseObjects', from: able.map((c) => c.id), min: 0, max, text: 'Convoke: tap any of your creatures. Each pays for {1} or one mana of its color.' },
    default: { k: 'chooseObjects', objs: [] },
  }), { ...t, stage: 1 });
}
