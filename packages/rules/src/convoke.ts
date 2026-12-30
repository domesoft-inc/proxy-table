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

/** Phyrexian symbols of one cost that are each tried both ways; no printed cost has as many. */
const MAX_HELD = 6;

/**
 * The ways these creatures may share out a cost, convokeReduce's own first. The others leave some
 * Phyrexian symbols to be paid with life (CR 107.4f), so that the creatures pay for the rest: with
 * {1}{G/P} and no mana, a green creature must pay {1}.
 */
export function convokeWays(mana: readonly CostSymbol[], creatures: readonly Convoker[]): { mana: CostSymbol[]; paid: ObjId[] }[] {
  const phyrexian = mana.flatMap((s, i) => (s.kind === 'phyrexian' ? [i] : [])).slice(0, MAX_HELD);
  return Array.from({ length: 2 ** phyrexian.length }, (_, pick) => {
    const held = phyrexian.filter((_i, k) => Math.floor(pick / 2 ** k) % 2 === 1);
    const { mana: left, paid } = convokeReduce(mana.filter((_s, i) => !held.includes(i)), creatures);
    return { mana: [...left, ...held.map((i) => clone(mana[i] as CostSymbol))], paid };
  });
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
  // No more than can pay for something, so that a creature chosen is a creature tapped.
  const max = convokeReduce(mana, able).paid.length;
  if (max === 0) { st.convoked = []; return; }
  ask(state, makePrompt(state, {
    seat: obj.controller, for: obj.id, title: 'choosing creatures to convoke with',
    body: { k: 'chooseObjects', from: able.map((c) => c.id), min: 0, max, text: 'Convoke: tap any of your creatures. Each pays for {1} or one mana of its color.' },
    default: { k: 'chooseObjects', objs: [] },
  }), { ...t, stage: 1 });
}
