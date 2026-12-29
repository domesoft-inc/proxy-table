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
  const i = mana.findIndex((s) => s.kind === 'generic');
  const g = mana[i];
  const used = g && g.kind === 'generic' ? Math.max(0, Math.min(n, portion, g.n)) : 0;
  if (used > 0 && g && g.kind === 'generic') {
    if (g.n === used) mana.splice(i, 1);
    else g.n -= used;
  }
  const { waterbend: _w, ...rest } = cost;
  return { cost: { ...rest, ...(cost.mana ? { mana } : {}), ...(portion > used ? { waterbend: [{ kind: 'generic', n: portion - used }] } : {}) }, used };
}

/** The task that asks which permanents waterbend, or null when nobody is to be asked. */
export function waterbendTask(state: GameState, lib: CardLibrary, stacked: ObjId, cost: CostIR): Task | null {
  const obj = findObject(state, stacked);
  if (!obj?.stack || obj.stack.waterbent !== undefined || !cost.waterbend) return null;
  const amount = waterbendAmount(cost.waterbend, obj.stack.x ?? 0);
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

/**
 * The mana left of a cost once these creatures have paid their part, and which of them paid: each a
 * colored symbol of its color if one is left (those of fewer colors first), else {1}.
 */
export function convokeReduce(mana: readonly CostSymbol[], creatures: readonly { id: ObjId; colors: readonly Color[] }[]): { mana: CostSymbol[]; paid: ObjId[] } {
  const left = clone(mana) as CostSymbol[];
  const paid: ObjId[] = [];
  const rest: ObjId[] = [];
  // Which creature pays for which colored symbol: as many symbols as can be paid at once, moving an
  // earlier creature to another of its colors when that lets a later one pay too.
  const taken = new Map<number, { id: ObjId; colors: readonly Color[] }>();
  const place = (c: { id: ObjId; colors: readonly Color[] }, seen: Set<number>): boolean => left.some((s, i) => {
    if (s.kind !== 'color' || !c.colors.includes(s.c) || seen.has(i)) return false;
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
    const i = left.findIndex((s) => s.kind === 'generic' && s.n > 0);
    const g = left[i];
    if (!g || g.kind !== 'generic') continue;
    if (g.n === 1) left.splice(i, 1);
    else g.n -= 1;
    paid.push(id);
  }
  return { mana: left, paid };
}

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
    st.convoked = convokeReduce(mana, chosen).paid;
    for (const c of st.convoked) {
      const creature = findObject(state, c);
      if (!creature) continue;
      creature.status.tapped = true;
      emit(state, 'public', { k: 'tap', obj: c });
    }
    return;
  }
  const max = Math.min(able.length, mana.reduce((n, s) => n + (s.kind === 'generic' ? s.n : 1), 0));
  ask(state, makePrompt(state, {
    seat: obj.controller, for: obj.id, title: 'choosing creatures to convoke with',
    body: { k: 'chooseObjects', from: able.map((c) => c.id), min: 0, max, text: 'Convoke: tap any of your creatures. Each pays for {1} or one mana of its color.' },
    default: { k: 'chooseObjects', objs: [] },
  }), { ...t, stage: 1 });
}
