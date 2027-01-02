// Convoke (CR 702.51): as a spell's cost is paid, each untapped creature its caster taps pays for
// {1} or for one mana of that creature's color (CR 702.51a-b). Improvise (CR 702.126) taps
// artifacts and delve (CR 702.66) exiles cards of the graveyard, each for {1}: neither is an
// additional or alternative cost, and both apply once the total cost is known. A spell cast for its
// harmonize cost (CR 702.180) costs less by the power of one creature tapped, asked in the same place.
//
// casting.ts queues the question just before the total cost is paid, so the creatures tapped here
// cannot also be tapped for mana; cancelling the cast untaps them with everything else (CR 734.1).
import { giftsIn, giftsToSpell } from './spellKeywords.js';
import type { Color, CostSymbol } from '@proxytable/shared';
import { ask, makePrompt, takeAnswers } from './agenda.js';
import { chars } from './characteristics.js';
import { clone } from './clone.js';
import { emit } from './events.js';
import { matchBody } from './layers.js';
import { lifeColors } from './anyMana.js';
import { leastOf, most as mostMana, smaller, withLeast } from './leastMana.js';
import { nextSpellGets } from './playerRules.js';
import { ruleBoard } from './rules.js';
import type { CostIR } from './ir.js';
import type { CardLibrary } from './library.js';
import type { Derived, GameObject, GameState, ObjId, Seat, Task } from './state.js';
import { findObject, makeMoveRequest, zoneList } from './state.js';
import { moveObjects } from './zones.js';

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
  const least = leastOf(cost.mana ?? []);
  let mana = clone(cost.mana ?? []) as CostSymbol[];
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
  if (least > 0) mana = withLeast(mana, least - used, [], true);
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

/** off: it stands for mana taken off the cost, and never for what the least mana of a cost adds to it. */
type Convoker = { id: ObjId; colors: readonly Color[]; off?: true };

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
 * Where the cost takes a least amount of mana (leastMana.ts), what the symbols lack of it is generic mana that creatures pay for
 * as well: {1}{B/P}{B/P} that takes three, with life for both symbols, is paid by three creatures of any color (CR 601.2b, 601.2f).
 * lifeFor: the colors a rule lets its caster pay life for (anyMana.ts).
 */
export function convokeWays(printed: readonly CostSymbol[], creatures: readonly Convoker[], lifeFor: readonly Color[] = []): { mana: CostSymbol[]; paid: ObjId[] }[] {
  // The least mana the cost takes counts what the creatures pay for as well (leastMana.ts).
  const least = leastOf(printed);
  const mana = least === 0 ? printed : printed.map((s) => (s.kind === 'generic' ? { kind: s.kind, n: s.n, ...(s.typed === undefined ? {} : { typed: s.typed }) } : s)).filter((s) => s.kind !== 'generic' || s.n > 0);
  // The symbols a creature could pay by its color, those alike together: it does not matter which of them are kept.
  const kinds = new Map<string, number[]>();
  mana.forEach((s, i) => {
    if (s.kind !== 'color' && s.kind !== 'hybrid' && s.kind !== 'phyrexian') return;
    const key = JSON.stringify(s);
    kinds.set(key, [...(kinds.get(key) ?? []), i]);
  });
  let plans: { kept: number[]; generic: number[]; less: { i: number; as: CostSymbol }[] }[] = [{ kept: [], generic: [], less: [] }];
  for (const alike of kinds.values()) {
    const one = mana[alike[0] as number] as CostSymbol;
    const most = genericOption(one) > 0 ? alike.length : 0;
    // Those paid with life, or with the one mana of {2/W}: they matter only where that leaves more generic mana to pay.
    let lesser: { i: number; as: CostSymbol }[][] = [[]];
    if (least > 0) for (const as of smaller(one, lifeFor)) lesser = lesser.flatMap((had) => Array.from({ length: alike.length - had.length + 1 }, (_n, n) => [...had, ...alike.slice(had.length, had.length + n).map((i) => ({ i, as }))]));
    const splits = lesser.flatMap((less) => { const rest = alike.slice(less.length); return rest.concat(-1).flatMap((_i, k) =>
      Array.from({ length: Math.min(most, rest.length - k) + 1 }, (_g, g) => ({ kept: rest.slice(0, k), generic: rest.slice(k, k + g), less }))); });
    plans = plans.flatMap((p) => splits.map((s) => ({ kept: [...p.kept, ...s.kept], generic: [...p.generic, ...s.generic], less: [...p.less, ...s.less] })))
      .sort((a, b) => a.less.length - b.less.length).slice(0, MAX_WAYS);
  }
  const ways = new Map<string, { mana: CostSymbol[]; paid: ObjId[] }>();
  for (const { kept, generic, less } of plans) {
    const small = less.map((x) => x.i);
    const open = mana.flatMap((s, i): CostSymbol[] => (kept.includes(i) || small.includes(i) ? [] : [generic.includes(i) ? { kind: 'generic', n: genericOption(s) } : s]));
    const { mana: left, paid: shared } = convokeReduce(open, creatures);
    const unpaid = [...left, ...kept.map((i) => clone(mana[i] as CostSymbol)), ...less.map((x) => clone(x.as))];
    // What all of this lacks of the least mana, for the creatures that have paid for nothing yet. (How much {X} is, is not known here.)
    const lack = least === 0 || mana.some((s) => s.kind === 'x') ? 0 : Math.max(0, least - shared.length - unpaid.reduce((n, s) => n + (s.kind === 'generic' ? s.n : mostMana(s)), 0));
    const more = creatures.filter((c) => !c.off && !shared.includes(c.id)).slice(0, lack).map((c) => c.id);
    if (less.length > 0 && more.length === 0) continue;
    const paid = [...shared, ...more];
    const way = { mana: least === 0 ? unpaid : withLeast(unpaid, least - paid.length, [], true), paid };
    const key = JSON.stringify([way.mana.map((s) => JSON.stringify(s)).sort(), [...paid].sort()]);
    if (!ways.has(key)) ways.set(key, way);
  }
  return [...ways.values()];
}

/** The most of these creatures that can pay for something at once (CR 702.51a). */
export const mostPaid = (mana: readonly CostSymbol[], creatures: readonly Convoker[], lifeFor: readonly Color[]): ObjId[] =>
  convokeWays(mana, creatures, lifeFor).reduce<ObjId[]>((best, w) => (w.paid.length > best.length ? w.paid : best), []);

/** How a spell may be paid in part with something besides mana: by tapping permanents, or by exiling cards. */
type HelpKind = 'convoke' | 'improvise' | 'delve' | 'harmonize';
const HELP: readonly HelpKind[] = ['convoke', 'improvise', 'delve', 'harmonize'];
/** The way a spell cast for its harmonize cost is marked (StackData.way): only then does harmonize help to pay (CR 702.180a). */
const HARMONIZE_TAG = 'harmonize';
/** The keywords a spell is cast with: its own, and those a static ability says spells like it have ("nonartifact spells you cast have improvise", CR 611.3a). */
export function helpWords(state: GameState, lib: CardLibrary, seat: Seat, spell: Derived): string[] {
  const more: string[] = ruleBoard(state, lib).mods.flatMap((m) => (m.rule.k === 'spellsHelped' && m.src.controller === seat && matchBody(state, m.rule.spells, spell, seat, m.src.id) ? [m.rule.by] : []));
  // (A spell on the stack has what it was given among its keywords; a card about to be cast has not yet.)
  if (spell.zone !== 'stack') more.push(...giftsToSpell(state, lib, spell, seat, giftsIn(state, lib)).flatMap((a) => (a.kind === 'keyword' && (a.kw === 'convoke' || a.kw === 'improvise' || a.kw === 'delve') ? [a.kw] : [])));
  for (const by of ['convoke', 'improvise'] as const) if (nextSpellGets(state, seat, spell, by)) more.push(by);
  return more.length === 0 ? [...spell.keywords] : [...new Set([...spell.keywords, ...more])];
}

const helps = (kind: HelpKind, keywords: readonly string[], tag: string | undefined): boolean => (kind === 'harmonize' ? tag === HARMONIZE_TAG : keywords.includes(kind));

/** What each of them has the caster do, for the question. */
const ASKS: Record<HelpKind, { title: string; text: string }> = {
  convoke: { title: 'choosing creatures to convoke with', text: 'Convoke: tap any of your creatures. Each pays for {1} or one mana of its color.' },
  improvise: { title: 'choosing artifacts to improvise with', text: 'Improvise: tap any of your artifacts. Each pays for {1}.' },
  delve: { title: 'choosing cards to delve', text: 'Delve: exile any number of cards from your graveyard. Each pays for {1}.' },
  harmonize: { title: 'choosing a creature to harmonize with', text: 'Harmonize: you may tap one of your creatures. The spell costs {1} less for each point of its power.' },
};

/**
 * What could pay for part of a spell with these keywords: the untapped creatures for convoke (CR
 * 702.51a), the untapped artifacts for improvise (CR 702.126a) and the cards of its caster's
 * graveyard for delve (CR 702.66a). An artifact or an exiled card pays for generic mana only, as
 * one that has no color to pay with. spell: the card itself, which cannot be exiled for itself.
 * tag: the way it is cast; for its harmonize cost, the creature with the most power stands for as
 * many payers of {1} (CR 702.180a).
 */
export function helpers(state: GameState, lib: CardLibrary, seat: Seat, keywords: readonly string[], spell: ObjId | null, tag?: string): Convoker[] {
  const counted = new Set<ObjId>();
  return HELP.flatMap((kind) => {
    if (!helps(kind, keywords, tag)) return [];
    // One permanent helps once: an artifact creature counts for convoke, which its colors can pay for, and not for improvise as well.
    const all = helpersOf(state, lib, seat, kind, spell).filter((c) => !counted.has(c.id));
    if (kind !== 'harmonize') for (const c of all) counted.add(c.id);
    return kind === 'harmonize' ? byPower(Math.max(0, ...all.map((c) => powerOf(state, lib, c.id)))) : all;
  });
}

const powerOf = (state: GameState, lib: CardLibrary, id: ObjId): number => Math.max(0, chars(state, lib, id).power ?? 0);
/** A creature of this power, as so many payers of {1}. */
const byPower = (power: number): Convoker[] => Array.from({ length: power }, (_x, i) => ({ id: 'power' + i, colors: [], off: true }));

function helpersOf(state: GameState, lib: CardLibrary, seat: Seat, kind: HelpKind, spell: ObjId | null): Convoker[] {
  if (kind === 'convoke' || kind === 'harmonize') return convokers(state, lib, seat);
  if (kind === 'delve') return zoneList(state, 'graveyard', seat).filter((id) => id !== spell).map((id) => ({ id, colors: [] }));
  return state.zones.battlefield.flatMap((id) => {
    const d = chars(state, lib, id);
    return d.controller === seat && d.types.includes('artifact') && !findObject(state, id)?.status.tapped ? [{ id, colors: [] }] : [];
  });
}

/** What has been tapped or exiled to pay for part of this spell, as payers of its cost. */
export function helped(state: GameState, lib: CardLibrary, spell: GameObject): Convoker[] {
  const st = spell.stack;
  return [
    ...(st?.convoked ?? []).map((id) => ({ id, colors: chars(state, lib, id).colors })),
    ...Array.from({ length: st?.genericHelp ?? 0 }, (_x, i) => ({ id: 'help' + i, colors: [] })),
  ];
}

/** The task that asks what helps to pay, or null when nobody is to be asked (any more). */
export function convokeTask(state: GameState, lib: CardLibrary, spell: ObjId): Task | null {
  const obj = findObject(state, spell);
  if (!obj?.stack || obj.stack.kind !== 'spell') return null;
  const asked = obj.stack.helpAsked ?? [];
  const words = helpWords(state, lib, obj.controller, chars(state, lib, spell));
  const kind = HELP.find((k) => helps(k, words, obj.stack?.way?.tag) && !asked.includes(k) && helpersOf(state, lib, obj.controller, k, spell).length > 0);
  if (!kind) return null;
  return { k: 'custom', module: 'casting', name: 'convoke', stage: 0, memo: { obj: spell, kind } };
}

/**
 * mana: what the spell costs, so that no more are offered than could pay for something. payable:
 * whether its caster could pay what is left; the answer proposed is the fewest helpers with which
 * they could, so that a player who just goes on, and the computer player, can cast what was offered.
 * What helps is tapped by then and makes no mana (tapped), so those that make none are proposed first.
 */
export function runConvoke(state: GameState, lib: CardLibrary, t: Task, mana: readonly CostSymbol[], payable: (mana: CostSymbol[], tapped: readonly ObjId[]) => boolean): void {
  const id = typeof t.memo.obj === 'string' ? t.memo.obj : '';
  const kind = HELP.find((k) => k === t.memo.kind) ?? 'convoke';
  const obj = findObject(state, id);
  const st = obj?.stack;
  if (!obj || !st || state.casting?.obj !== id) {
    if (state.pending !== null && t.stage > 0) state.pending = null;
    return;
  }
  const able = helpersOf(state, lib, obj.controller, kind, id);
  const lifeFor = lifeColors(state, lib, obj.controller);
  const done = (): void => { st.helpAsked = [...(st.helpAsked ?? []), kind]; };
  if (t.stage >= 1) {
    const answer = takeAnswers(state).answers[0];
    const chosen = answer?.k === 'chooseObjects' ? able.filter((c) => answer.objs.includes(c.id)) : [];
    done();
    if (kind === 'harmonize') {
      const one = chosen[0];
      const permanent = one ? findObject(state, one.id) : undefined;
      if (!permanent) return;
      const off = mostPaid(mana, byPower(powerOf(state, lib, permanent.id)), lifeFor).length;
      st.genericHelp = (st.genericHelp ?? 0) + off;
      if (off > 0) st.harmonized = { obj: permanent.id, n: off };
      permanent.status.tapped = true;
      emit(state, 'public', { k: 'tap', obj: permanent.id });
      return;
    }
    const paid = mostPaid(mana, chosen, lifeFor);
    if (kind === 'convoke') st.convoked = paid;
    else if (paid.length > 0) st.genericHelp = (st.genericHelp ?? 0) + paid.length;
    if (kind === 'delve') {
      moveObjects(state, lib, paid.map((c) => makeMoveRequest(c, 'exile', 'cost')));
      return;
    }
    for (const c of paid) {
      const permanent = findObject(state, c);
      if (!permanent) continue;
      permanent.status.tapped = true;
      emit(state, 'public', { k: 'tap', obj: c });
    }
    return;
  }
  if (kind === 'harmonize') {
    // Proposed: nobody if the cost can be paid as it is, else the creature of the least power with which it can.
    const weakest = [...able].sort((a, b) => powerOf(state, lib, a.id) - powerOf(state, lib, b.id));
    const enough = (c: Convoker): boolean => { const pay = byPower(powerOf(state, lib, c.id)); return convokeWays(mana, pay, lifeFor).some((w) => payable(w.mana, [c.id])); };
    const one = payable([...mana], []) ? undefined : weakest.find(enough);
    ask(state, makePrompt(state, {
      seat: obj.controller, for: obj.id, title: ASKS[kind].title,
      body: { k: 'chooseObjects', from: able.map((c) => c.id), min: 0, max: 1, text: ASKS[kind].text },
      default: { k: 'chooseObjects', objs: one ? [one.id] : [] },
    }), { ...t, stage: 1 });
    return;
  }
  // No more than can pay for something, so that whatever is chosen is used.
  const max = mostPaid(mana, able, lifeFor).length;
  if (max === 0) { done(); return; }
  const makesMana = (c: Convoker): boolean => kind !== 'delve' && chars(state, lib, c.id).abilities.some((a) => a.ir.kind === 'activated' && a.ir.mana === true);
  const first = [...able.filter((c) => !makesMana(c)), ...able.filter(makesMana)];
  const works = (n: number): boolean => convokeWays(mana, first.slice(0, n), lifeFor).some((w) => w.paid.length === n && payable(w.mana, kind === 'delve' ? [] : w.paid));
  let least = 0;
  while (least < max && !works(least)) least++;
  const enough = works(least);
  ask(state, makePrompt(state, {
    seat: obj.controller, for: obj.id, title: ASKS[kind].title,
    body: { k: 'chooseObjects', from: able.map((c) => c.id), min: 0, max, text: ASKS[kind].text },
    default: { k: 'chooseObjects', objs: enough ? first.slice(0, least).map((c) => c.id) : [] },
  }), { ...t, stage: 1 });
}
