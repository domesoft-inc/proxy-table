// Replaced amounts that may need a question first (CR 616.1): counters put on a permanent, life
// gained, a card drawn. Where one effect at most changes the amount, the event is carried out at
// once. Where two or more do, the affected player is asked which applies first, by a task of its
// own, and the event is carried out when the order is known: before state-based actions are next
// checked, because the agenda runs first (as zones.askLoyalty).
//
// The task is a 'custom' task of the zones module named 'replCounters', 'replPlayer' (counters on a
// player), 'replMill' (cards milled for a cost), 'replLife' or 'replDraw', or 'replUntap' for "you may untap a permanent instead"; its memo holds the event and the picks so far (replace.ts replays them).
import { ask, makePrompt, pushTask, takeAnswers } from './agenda.js';
import { chars } from './characteristics.js';
import { changeCounters } from './effects/counters.js';
import { emit } from './events.js';
import type { CardLibrary } from './library.js';
import { randomizeBottom } from './bottom.js';
import { counterRoom, countersForbidden, lifeLocked } from './playerRules.js';
import type { Applicable, OrderAsk, Picker } from './replace.js';
import { amountPlan, arrivedWith, counterEffects, dredgeable, drawEffects, drawPlan, lifeGainPlan, markUsed, millEffects, moreCardsBetter, orderPrompt, playerCounterEffects, revealsAtRandom, revealsInstead, untapInstead } from './replace.js';
import { moreIsBetter } from './plainlyBetter.js';
import type { GameState, Json, ObjId, Seat, Task } from './state.js';
import { findObject, isPlaying, makeMoveRequest, untapOrUnstun, zoneList, lifeAfter, MAX_BATTLEFIELD } from './state.js';
import { MAX_SWARM_TRIGGERS } from './swarm.js';
import * as zones from './zones.js';

const NAMES: readonly string[] = ['replCounters', 'replPlayer', 'replMill', 'replLife', 'replDraw', 'replUntap'];
export const isReplaceTask = (t: Task): boolean => t.k === 'custom' && NAMES.includes(t.name);

const picksOf = (t: Task): number[] => (Array.isArray(t.memo.picks) ? (t.memo.picks as Json[]).filter((x): x is number => typeof x === 'number') : []);

/** Runs the task now, or beneath the task that waits for the open prompts (agenda.ts): that one must stay on top. */
function start(state: GameState, lib: CardLibrary, t: Task, draw: DrawOn): void {
  if (state.pending) state.agenda.splice(Math.max(0, state.agenda.length - 1), 0, t);
  else runReplaceTask(state, lib, t, draw);
}

/** How zones goes on with a draw once the order is known (zones.ts hands itself in, so that this file does not import it). */
export type DrawOn = (state: GameState, lib: CardLibrary, seat: Seat, n: number, picks: number[], sure?: boolean, plain?: number, used?: readonly string[], plainUsed?: readonly string[]) => void;

/**
 * Puts n counters of a kind on a permanent as an effect or a rule says (CR 122.6), after "twice
 * that many" and "that many plus one" (CR 614.1a). put: how many of the n are on it already (a
 * permanent that entered with them): only the difference is added. noEffect: a cost, a turn-based action or damage puts them. entering: it enters with them,
 * and was asked something first: what entered with it does not change how many. total: the ability that puts them can't bring it to more than this many.
 */
export function putCounters(state: GameState, lib: CardLibrary, on: ObjId, kind: string, n: number, by?: Seat, put = 0, source?: ObjId, noEffect = false, entering = false, total?: number): void {
  // CR 614.17, 101.2: a counter that can't be put there is not (riot's, one that comes as it enters).
  if (n <= 0 || !findObject(state, on) || countersForbidden(state, lib, { obj: on }, kind)) return;
  const plan = amountPlan(inForce(state, counterEffects(state, lib, chars(state, lib, on), kind, undefined, by, noEffect), on, entering), n, { picks: [], used: 0 }, () => countersWanted(state, lib, on, kind));
  if (!plan.ask) {
    for (const c of plan.applied) markUsed(state, c);
    changeCounters(state, { obj: on }, kind, Math.min(plan.n - put, roomOn(state, lib, on, kind, total)), by, source);
    return;
  }
  start(state, lib, { k: 'custom', module: 'zones', name: 'replCounters', stage: 0, memo: { obj: on, kind, n, put, by: by ?? null, source: source ?? null, ...(noEffect ? { noEffect } : {}), ...(entering ? { entering } : {}), ...(total === undefined ? {} : { total }), picks: [] } }, () => undefined);
}

/** How many counters would come there of n that a cost or an effect puts on a permanent, as putCounters does it; n where its controller would be asked about the order first. */
export function countersPut(state: GameState, lib: CardLibrary, on: ObjId, kind: string, n: number, by?: Seat, noEffect = false): number {
  if (n <= 0 || countersForbidden(state, lib, { obj: on }, kind)) return 0;
  const plan = amountPlan(counterEffects(state, lib, chars(state, lib, on), kind, undefined, by, noEffect), n, { picks: [], used: 0 }, () => countersWanted(state, lib, on, kind));
  return plan.ask ? n : Math.min(plan.n, roomOn(state, lib, on, kind));
}

/** Of the effects on counters put on a permanent, for those it enters with: the ones in force before it entered, without what entered at the same moment, and its own where it speaks of itself alone (CR 614.12). */
function inForce(state: GameState, effects: Applicable[], on: ObjId, entering: boolean): Applicable[] {
  if (!entering || effects.length === 0) return effects;
  const beside = arrivedWith(state, on);
  return effects.filter((c) => c.source === null || (c.source === on ? c.rep.match.what === 'self' : !beside.includes(c.source)));
}

const roomOn = (state: GameState, lib: CardLibrary, on: ObjId, kind: string, total = Infinity): number => {
  const has = findObject(state, on)?.counters[kind] ?? 0;
  return Math.min(counterRoom(chars(state, lib, on), kind, has), Math.max(0, total - has));
};

/** Whether more counters of this kind are plainly better for the controller of this permanent (ruling 9b). */
const countersWanted = (state: GameState, lib: CardLibrary, on: ObjId, kind: string): boolean => moreIsBetter(state, lib, chars(state, lib, on).controller, { k: 'counters', kind, on: 'permanent' });

/** Puts the counters, or hands on the question about their number. */
function countersToPlayer(state: GameState, lib: CardLibrary, seat: Seat, kind: string, n: number, by: Seat, source: ObjId | undefined, p: Picker, asks: (q: OrderAsk) => void): void {
  const plan = amountPlan(playerCounterEffects(state, lib, kind, by, seat), n, p, () => moreIsBetter(state, lib, seat, { k: 'counters', kind, on: 'player' }));
  if (plan.ask) { asks({ seat, options: plan.ask.map((o) => o + ' (' + n + ' ' + kind + ')') }); return; }
  for (const c of plan.applied) markUsed(state, c);
  changeCounters(state, { player: seat }, kind, plan.n, by, source);
}

/** The same for a player, who says the order themselves (CR 616.1): poison counters from damage (CR 120.3b), and those from proliferating. The caller has checked that they can get them. */
export function putPlayerCounters(state: GameState, lib: CardLibrary, seat: Seat, kind: string, n: number, by: Seat, source?: ObjId): void {
  if (n <= 0) return;
  countersToPlayer(state, lib, seat, kind, n, by, source, { picks: [], used: 0 }, () => {
    start(state, lib, { k: 'custom', module: 'zones', name: 'replPlayer', stage: 0, memo: { seat, kind, n, by, source: source ?? null, picks: [] } }, () => undefined);
  });
}

/** Mills n cards, or as many as the effects on it make of them. */
function milled(state: GameState, lib: CardLibrary, seat: Seat, n: number, p: Picker, asks: (q: OrderAsk) => void, dry: boolean): number {
  const plan = amountPlan(millEffects(state, lib, seat), n, p);
  if (plan.ask) { asks({ seat, options: plan.ask.map((o) => o + ' (' + n + ' milled)') }); return 0; }
  for (const c of plan.applied) markUsed(state, c);
  if (!dry && plan.n > 0) zones.moveObjects(state, lib, zoneList(state, 'library', seat).slice(-plan.n).reverse().map((c) => makeMoveRequest(c, 'graveyard', 'mill')));
  return plan.n;
}

/**
 * How many cards a player mills to pay a cost (CR 701.13, 614.1a). Where two or more effects make a difference by their
 * order it is 0: the player is asked (CR 616.1), and the cards are milled as soon as they have answered.
 */
export function millForCost(state: GameState, lib: CardLibrary, seat: Seat, n: number): number {
  if (n <= 0) return 0;
  return milled(state, lib, seat, n, { picks: [], used: 0 }, () => {
    start(state, lib, { k: 'custom', module: 'zones', name: 'replMill', stage: 0, memo: { seat, n, picks: [] } }, () => undefined);
  }, true);
}

/** A player gains n life (CR 119.3) after "that much plus 1" and "twice that much" (CR 614.1a). The caller has checked that they can gain life. times: so many gains of n each, told as one (a swarm). */
export function gainLife(state: GameState, lib: CardLibrary, seat: Seat, n: number, times = 1): void {
  if (n <= 0 || times <= 0) return;
  const plan = lifeGainPlan(state, lib, seat, n, { picks: [], used: 0 });
  if (!plan.ask) {
    for (const c of plan.applied) markUsed(state, c);
    lifeDone(state, lib, seat, plan, times);
    return;
  }
  start(state, lib, { k: 'custom', module: 'zones', name: 'replLife', stage: 0, memo: { seat, n, ...(times > 1 ? { times } : {}), picks: [] } }, () => undefined);
}

/** What has become of so many gains, each the same. */
function lifeDone(state: GameState, lib: CardLibrary, seat: Seat, plan: ReturnType<typeof lifeGainPlan>, times: number): void {
  const all = Math.min(Number.MAX_SAFE_INTEGER, plan.n * times);
  const shares: [n: number, tokens: number][] | undefined = times > 1 ? [[plan.n, times]] : undefined;
  if (plan.draws) for (let i = 0; i < Math.min(times, MAX_BATTLEFIELD); i++) pushTask(state, drawsLater(seat, plan.n, 0, []));
  else if (plan.lost) lost(state, lib, seat, all, shares);
  else gained(state, seat, all, shares);
}

/** A gain turned into a loss is a loss, which may be forbidden too (CR 119.8). */
function lost(state: GameState, lib: CardLibrary, seat: Seat, n: number, shares?: [n: number, tokens: number][]): void {
  const p = state.players[seat];
  if (!p || n <= 0 || lifeLocked(state, lib, seat, 'lose')) return;
  p.life = lifeAfter(p.life, -n);
  emit(state, 'public', { k: 'life', seat, delta: -n, cause: 'loss', ...(shares ? { shares } : {}) });
}

function gained(state: GameState, seat: Seat, n: number, shares?: [n: number, tokens: number][]): void {
  const p = state.players[seat];
  if (!p || n <= 0) return;
  p.life = lifeAfter(p.life, n);
  emit(state, 'public', { k: 'life', seat, delta: n, cause: 'gain', ...(shares ? { shares } : {}) });
}

/**
 * How many cards one draw of this player becomes (CR 121.6, 614.11: "draw two cards instead"), or
 * the question about the order of the effects on it.
 */
export function drawCount(state: GameState, lib: CardLibrary, seat: Seat, picks: readonly number[], used: readonly string[]): { n: number; by?: Applicable; used: string[] } | { ask: OrderAsk } {
  const cands = drawEffects(state, lib, seat, used);
  if (cands.length === 0) return { n: 1, used: [...used] };
  const plan = drawPlan(cands, { picks, used: 0 }, () => moreCardsBetter(state, lib, seat, cands));
  if (plan.ask) return { ask: { seat, options: plan.ask } };
  for (const c of plan.applied) markUsed(state, c);
  return { n: plan.n, ...(plan.by ? { by: plan.by } : {}), used: [...used, ...plan.applied.map((c) => c.key)] };
}

/** The effects the task's draws have had already (CR 614.5). */
const usedOf = (t: Task): string[] => (Array.isArray(t.memo.used) ? (t.memo.used as Json[]).filter((x): x is string => typeof x === 'string') : []);

/** The same of its plain ones: one draw made into several (zones.drawCards). */
const plainUsedOf = (t: Task): string[] => (t.memo.plainUsed === undefined ? usedOf(t) : usedOf({ ...t, memo: { used: t.memo.plainUsed } }));

/** The task that draws left cards, after plain ones, once what is above it on the agenda is done. */
export const drawsLater = (seat: Seat, left: number, plain: number, used: readonly string[], plainUsed: readonly string[] = used): Task =>
  ({ k: 'custom', module: 'zones', name: 'replUntap', stage: 0, memo: { seat, left, plain, used: [...used], ...(plainUsed.length > used.length ? { plainUsed: [...plainUsed] } : {}) } });

/** A draw of left cards that stopped at a question about its first card: asked now, or once the open prompts are answered. */
export function deferDraw(state: GameState, lib: CardLibrary, seat: Seat, left: number, draw: DrawOn, used: readonly string[]): void {
  start(state, lib, { k: 'custom', module: 'zones', name: 'replDraw', stage: 0, memo: { seat, left, picks: [], used: [...used] } }, draw);
}

/** A draw of left cards, after plain ones another effect already made of a draw, whose first may be a permanent untapped instead (CR 121.6, 614.1a): the player is asked, then the rest goes on. */
export function askUntapInstead(state: GameState, lib: CardLibrary, seat: Seat, left: number, plain: number, draw: DrawOn, used: readonly string[], plainUsed: readonly string[] = used): void {
  start(state, lib, drawsLater(seat, left, plain, used, plainUsed), draw);
}

function runUntapInstead(state: GameState, lib: CardLibrary, t: Extract<Task, { k: 'custom' }>, seat: Seat, draw: DrawOn): void {
  const left = typeof t.memo.left === 'number' ? t.memo.left : 0;
  const plain = typeof t.memo.plain === 'number' ? t.memo.plain : 0;
  if (left + plain <= 0) return;
  if (!t.memo.noReveal && revealsInstead(state, lib, seat)) { runRevealInstead(state, lib, t, seat, draw, left, plain); return; }
  const untap = untapInstead(state, lib, seat);
  const dredge = dredgeable(state, lib, seat);
  const from = [...untap, ...dredge.map((c) => c.id)];
  const a = t.stage >= 1 && state.pending ? takeAnswers(state).answers[0] : undefined;
  if (a === undefined && from.length > 0) {
    ask(state, makePrompt(state, {
      seat, title: dredge.length > 0 ? 'drawing a card or dredging instead' : 'drawing a card or untapping a permanent instead',
      body: { k: 'chooseObjects', from, min: 0, max: 1, text: [
        ...(untap.length > 0 ? ['Choose a permanent to untap instead of drawing a card, or none to draw it.'] : []),
        ...(dredge.length > 0 ? ['Choose a card with dredge to return to your hand instead of drawing a card, or none to draw it: ' + dredge.map((c) => chars(state, lib, c.id).name + ' mills ' + c.n).join(', ') + '.'] : []),
      ].join(' ') },
      default: { k: 'chooseObjects', objs: [] },
    }), { ...t, stage: t.stage + 1 });
    return;
  }
  const id = a?.k === 'chooseObjects' ? a.objs[0] : undefined;
  const chosen = id === undefined || !from.includes(id) ? undefined : findObject(state, id);
  if (!chosen) { draw(state, lib, seat, left, [], true, plain, usedOf(t), plainUsedOf(t)); return; }
  const dredged = dredge.find((c) => c.id === chosen.id);
  if (dredged) {
    // CR 702.52a: not a draw, so nothing that watches draws sees it.
    zones.moveObjects(state, lib, zoneList(state, 'library', seat).slice(-dredged.n).reverse().map((c) => makeMoveRequest(c, 'graveyard', 'mill')));
    zones.moveObject(state, lib, makeMoveRequest(chosen.id, 'hand', 'effect'));
  }
  // CR 122.1d: a stun counter goes instead of untapping.
  else if (untapOrUnstun(chosen)) emit(state, 'public', { k: 'untap', obj: chosen.id });
  else emit(state, 'public', { k: 'counters', on: { obj: chosen.id }, kind: 'stun', delta: -1 });
  if (plain > 0) { if (left + plain > 1) draw(state, lib, seat, left, [], false, plain - 1, usedOf(t), plainUsedOf(t)); } else if (left > 1) draw(state, lib, seat, left - 1, [], false, 0, usedOf(t));
}

/** "You may instead choose land or nonland and reveal ...": not a draw, so nothing that watches draws sees it (CR 121.5). */
function runRevealInstead(state: GameState, lib: CardLibrary, t: Extract<Task, { k: 'custom' }>, seat: Seat, draw: DrawOn, left: number, plain: number): void {
  const a = t.stage >= 1 && state.pending ? takeAnswers(state).answers[0] : undefined;
  if (a === undefined) {
    ask(state, makePrompt(state, {
      seat, title: 'drawing a card or revealing for one instead',
      body: { k: 'modes', min: 1, max: 1, texts: ['Draw the card', 'Reveal until a land card', 'Reveal until a nonland card', ...(untapInstead(state, lib, seat).length > 0 ? ['Untap a permanent instead'] : dredgeable(state, lib, seat).length > 0 ? ['Dredge instead'] : [])] },
      default: { k: 'modes', modes: [0] },
    }), { ...t, stage: t.stage + 1 });
    return;
  }
  const mode = a.k === 'modes' ? a.modes[0] : 0;
  if (mode === 3) { start(state, lib, { k: 'custom', module: 'zones', name: 'replUntap', stage: 0, memo: { ...drawsLater(seat, left, plain, usedOf(t), plainUsedOf(t)).memo, noReveal: true } }, draw); return; }
  if (mode !== 1 && mode !== 2) { draw(state, lib, seat, left, [], true, plain, usedOf(t), plainUsedOf(t)); return; }
  const top = [...zoneList(state, 'library', seat)].reverse();
  const at = top.findIndex((id) => chars(state, lib, id).types.includes('land') === (mode === 1));
  const seen = at < 0 ? top : top.slice(0, at + 1);
  if (seen.length > 0) emit(state, 'public', { k: 'note', text: 'Revealed: ' + seen.map((id) => chars(state, lib, id).name).join(', ') + '.' });
  const rest = seen.filter((_, i) => i !== at);
  if (at >= 0) zones.moveObject(state, lib, makeMoveRequest(top[at] as ObjId, 'hand', 'effect'));
  const under = rest.map((id) => { const m = zones.moveObject(state, lib, makeMoveRequest(id, 'library', 'effect', { pos: 'bottom' })); return m.k === 'moved' && m.obj !== null ? m.obj : id; });
  if (revealsAtRandom(state, lib, seat)) randomizeBottom(state, seat, under);
  if (plain > 0) { if (left + plain > 1) draw(state, lib, seat, left, [], false, plain - 1, usedOf(t), plainUsedOf(t)); } else if (left > 1) draw(state, lib, seat, left - 1, [], false, 0, usedOf(t));
}

/** The task: takes the answer that came, then asks the next question or carries the event out (the stage rule, agenda.ts). */
export function runReplaceTask(state: GameState, lib: CardLibrary, t: Task, draw: DrawOn): void {
  if (t.k !== 'custom') return;
  if (t.name === 'replUntap') {
    if (typeof t.memo.seat === 'number' && isPlaying(state, t.memo.seat)) runUntapInstead(state, lib, t, t.memo.seat, draw);
    else if (t.stage >= 1 && state.pending) takeAnswers(state);
    return;
  }
  const picks = picksOf(t);
  if (t.stage >= 1 && state.pending) {
    const a = takeAnswers(state).answers[0];
    if (a && a.k === 'replacement') picks.push(a.choice);
  }
  const p: Picker = { picks, used: 0 };
  const again = (q: OrderAsk, about: ObjId | null): void => ask(state, orderPrompt(state, q, about), { ...t, stage: t.stage + 1, memo: { ...t.memo, picks } });
  const seat = typeof t.memo.seat === 'number' ? t.memo.seat : -1;
  if (t.name === 'replCounters') {
    const id = typeof t.memo.obj === 'string' ? t.memo.obj : '';
    const kind = typeof t.memo.kind === 'string' ? t.memo.kind : '';
    const n = typeof t.memo.n === 'number' ? t.memo.n : 0;
    const obj = findObject(state, id);
    // Gone meanwhile: the counters are put on nothing (CR 400.7).
    if (!obj || obj.zone !== 'battlefield') return;
    const d = chars(state, lib, id);
    const plan = amountPlan(inForce(state, counterEffects(state, lib, d, kind, undefined, typeof t.memo.by === 'number' ? t.memo.by : undefined, t.memo.noEffect === true), id, t.memo.entering === true), n, p, () => countersWanted(state, lib, id, kind));
    if (plan.ask) { again({ seat: d.controller, options: plan.ask.map((o) => o + ' (' + kind + ' counters on ' + d.name + ')') }, id); return; }
    for (const c of plan.applied) markUsed(state, c);
    changeCounters(state, { obj: id }, kind, Math.min(plan.n - (typeof t.memo.put === 'number' ? t.memo.put : 0), roomOn(state, lib, id, kind, typeof t.memo.total === 'number' ? t.memo.total : undefined)), typeof t.memo.by === 'number' ? t.memo.by : undefined, typeof t.memo.source === 'string' ? t.memo.source : undefined);
    return;
  }
  if (!isPlaying(state, seat)) return;
  if (t.name === 'replLife') {
    const n = typeof t.memo.n === 'number' ? t.memo.n : 0;
    if (lifeLocked(state, lib, seat, 'gain')) return;
    const plan = lifeGainPlan(state, lib, seat, n, p);
    if (plan.ask) { again({ seat, options: plan.ask.map((o) => o + ' (' + n + ' life)') }, null); return; }
    for (const c of plan.applied) markUsed(state, c);
    lifeDone(state, lib, seat, plan, typeof t.memo.times === 'number' ? t.memo.times : 1);
    return;
  }
  if (t.name === 'replPlayer') {
    const { kind, n, by, source } = t.memo;
    if (typeof kind === 'string' && typeof n === 'number' && typeof by === 'number') countersToPlayer(state, lib, seat, kind, n, by, typeof source === 'string' ? source : undefined, p, (q) => { again(q, null); });
    return;
  }
  if (t.name === 'replMill') {
    if (typeof t.memo.n === 'number') milled(state, lib, seat, t.memo.n, p, (q) => { again(q, null); }, false);
    return;
  }
  if (t.name === 'replDraw') {
    const left = typeof t.memo.left === 'number' ? t.memo.left : 0;
    if (left <= 0) return;
    // (Not drawCount: the draw itself counts a "once each turn" effect as used.)
    const cands = drawEffects(state, lib, seat, usedOf(t));
    const first = drawPlan(cands, p, () => moreCardsBetter(state, lib, seat, cands));
    if (first.ask) { again({ seat, options: first.ask.map((o) => o + ' (a card you would draw)') }, null); return; }
    // Whether to untap instead was settled before the order was asked.
    draw(state, lib, seat, left, picks, true, 0, usedOf(t));
  }
}
