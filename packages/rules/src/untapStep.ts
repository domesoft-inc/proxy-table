// The untap step's own action (CR 502.3): the active player settles which permanents untap, then they
// untap all at once. A question is asked only where a permanent says "You may choose not to untap ~
// during your untap step"; everybody else's untap step goes by without one.
import { objectCant } from './playerRules.js';
import { ask, makePrompt, takeAnswer } from './agenda.js';
import { controlledBy } from './characteristics.js';
import { emit } from './events.js';
import { matchesObjectFilter } from './layers.js';
import type { CardLibrary } from './library.js';
import { COUNTERS_OFF_TITLE, STAY_TAPPED_TITLE, UNTAP_FEW_TITLE } from './promptTitles.js';
import { changeCounters } from './effects/counters.js';
import { hasRule, hasRuleOfOwn, ruleBoard, staticRulesOn } from './rules.js';
import type { GameObject, GameState, ObjId, Seat, Task } from './state.js';
import { findObject, howMany, tally, untapOrUnstun } from './state.js';
import { readyToChoose } from './swarm.js';

export const UNTAP = 'untap';

/** The tapped permanents this player may leave tapped, of those that would untap. */
function mayStay(state: GameState, lib: CardLibrary, seat: Seat): ObjId[] {
  const rb = ruleBoard(state, lib);
  return controlledBy(state, lib, seat).filter((o) => {
    const d = o.status.tapped ? rb.byId.get(o.id) : undefined;
    return d !== undefined && !hasRule(state, rb, 'doesntUntap', d) && staticRulesOn(state, rb, 'mayStayTapped', d).length > 0;
  }).map((o) => o.id);
}

/** Whether an effect lasts only while this stays tapped (CR 611.2b): then the answer proposed is to leave it so. */
const holds = (state: GameState, id: ObjId): boolean =>
  [...state.effects, ...state.ruleEffects, ...(state.combatRules ?? [])].some((e) => e.sourceTapped === true && e.source === id);

export function untapStep(state: GameState, lib: CardLibrary, seat: Seat): void {
  const from = mayStay(state, lib, seat);
  if (from.length === 0) { withinLimits(state, lib, seat, [], 0); return; }
  ask(state, makePrompt(state, {
    seat, for: null, title: STAY_TAPPED_TITLE,
    body: { k: 'chooseObjects', from, min: 0, max: from.length, text: 'Choose what stays tapped. Everything else you control untaps.' },
    default: { k: 'chooseObjects', objs: from.filter((id) => holds(state, id)) },
  }), { k: 'custom', module: 'turn', name: UNTAP, stage: 1, memo: { seat } });
}

/** The task: the answer is there, so the step's action is carried out. */
export function runUntap(state: GameState, lib: CardLibrary, t: Task): void {
  if (typeof t.memo.seat !== 'number') return;
  const m = t.memo as { seat: Seat; kept?: ObjId[]; pool?: ObjId[]; next?: number; off?: Record<ObjId, string>; of?: ObjId; kinds?: string[] };
  // The last kind of question: which counters come off one of them in place of its untapping.
  if (m.off) {
    if (state.pending) {
      const [i] = takeAnswer(state, 'modes').modes;
      const kind = m.kinds?.[i ?? 0];
      if (m.of !== undefined && kind !== undefined) m.off[m.of] = kind;
    }
    whichCounters(state, lib, m.seat, m.kept ?? [], m.off);
    return;
  }
  // The question was dropped to be asked again (agenda.ts), for the board as it is now: that limit's, with what was kept before it, or the first one.
  if (!state.pending) {
    if (m.pool) withinLimits(state, lib, m.seat, m.kept ?? [], Math.max(0, (m.next ?? 1) - 1)); else untapStep(state, lib, m.seat);
    return;
  }
  const answer = takeAnswer(state, 'chooseObjects');
  // The second kind of question: what untaps of those a limit speaks of; the rest of them stays tapped.
  if (m.pool) withinLimits(state, lib, m.seat, [...(m.kept ?? []), ...m.pool.filter((id) => !answer.objs.includes(id))], m.next ?? 0);
  else withinLimits(state, lib, m.seat, answer.objs, 0);
}

/** "Players can't untap more than one land during their untap steps" (CR 502.3): one limit after the other, each asked only where more would untap. */
function withinLimits(state: GameState, lib: CardLibrary, seat: Seat, kept: readonly ObjId[], from: number): void {
  let rb = ruleBoard(state, lib);
  const limits = rb.mods.flatMap((m) => (m.rule.k === 'untapLimit' && (m.rule.who === undefined || (m.rule.who === 'you') === (m.src.controller === seat)) ? [{ rule: m.rule, src: m.src }] : [])).sort((a, b) => a.rule.n - b.rule.n);
  for (let i = from; i < limits.length; i++) {
    const { rule, src } = limits[i] as (typeof limits)[number];
    const poolNow = () => controlledBy(state, lib, seat).flatMap((o) => {
      const d = o.status.tapped && !kept.includes(o.id) ? rb.byId.get(o.id) : undefined;
      return d && !hasRule(state, rb, 'doesntUntap', d) && !objectCant(state, lib, d.id, 'becomeUntapped') && matchesObjectFilter(state, rule.filter, d, src.controller, src.id, { all: rb.all }) ? [d] : [];
    });
    let pool = poolNow();
    if (tally(pool) <= rule.n) continue;
    // Each token of a stack is one of them (swarm.ts): so many are taken out to be chosen. Of more than are chosen one by one
    // the rest comes off the biggest stacks and untaps without being asked about (lot).
    const lot = readyToChoose(state, pool.map((d) => d.id), rule.n);
    rb = ruleBoard(state, lib);
    pool = poolNow().filter((d) => !lot.includes(d.id));
    const n = rule.n - tally(lot.map((id) => findObject(state, id) ?? {}));
    const ids = pool.map((d) => d.id);
    // What is left of a stack is not offered, but stays in the pool, and so stays tapped.
    const single = pool.filter((d) => howMany(d) === 1);
    const offered = single.map((d) => d.id);
    ask(state, makePrompt(state, {
      seat, for: src.id, title: UNTAP_FEW_TITLE,
      body: { k: 'chooseObjects', from: offered, min: n, max: n, text: src.name + ': choose ' + n + ' of these to untap. ' + (lot.length > 0 ? 'So do ' + (rule.n - n) + ' more of the stacks. ' : '') + 'The others stay tapped.' },
      default: { k: 'chooseObjects', objs: [...single].sort((a, b) => b.manaValue - a.manaValue).slice(0, n).map((d) => d.id) },
    }), { k: 'custom', module: 'turn', name: UNTAP, stage: 1, memo: { seat, kept: [...kept], pool: ids, next: i + 1 } });
    return;
  }
  whichCounters(state, lib, seat, kept, {});
}

/** The kinds of counter of which all come off this permanent in place of its untapping, the one with the fewest first. */
function kindsOff(state: GameState, rb: ReturnType<typeof ruleBoard>, id: ObjId): string[] {
  const has = (kind: string): number => findObject(state, id)?.counters[kind] ?? 0;
  return [...new Set(rb.mods.flatMap((m) => (m.rule.k === 'untapsForCounter' && m.rule.who === 'any' && has(m.rule.counter) > 0 ? [m.rule.counter] : [])))].sort((a, b) => has(a) - has(b) || (a < b ? -1 : 1));
}

/** Where more than one such effect would replace its untapping the controller of the permanent chooses (CR 616.1), for each of them before anything untaps; then all untap. */
function whichCounters(state: GameState, lib: CardLibrary, seat: Seat, kept: readonly ObjId[], off: Record<ObjId, string>): void {
  const rb = ruleBoard(state, lib);
  if (rb.mods.filter((m) => m.rule.k === 'untapsForCounter' && m.rule.who === 'any').length < 2) { untapAll(state, lib, seat, kept, off); return; }
  const open = untapping(state, lib, rb, seat, kept).find(({ obj, theirs }) => theirs && off[obj.id] === undefined && kindsOff(state, rb, obj.id).length > 1);
  if (!open) { untapAll(state, lib, seat, kept, off); return; }
  const { obj } = open;
  const kinds = kindsOff(state, rb, obj.id);
  ask(state, makePrompt(state, {
    seat, for: obj.id, title: COUNTERS_OFF_TITLE,
    body: { k: 'modes', min: 1, max: 1, texts: kinds.map((kind) => (rb.byId.get(obj.id)?.name ?? 'It') + ' stays tapped: remove all ' + kind + ' counters (' + (obj.counters[kind] ?? 0) + ') from it.') },
    default: { k: 'modes', modes: [0] },
  }), { k: 'custom', module: 'turn', name: UNTAP, stage: 1, memo: { seat, kept: [...kept], off: { ...off }, of: obj.id, kinds } });
}

/**
 * Counters removed in place of its untapping (CR 614.1a, 616.1); whether it untaps all the same. One that says "remove all
 * ... instead" leaves it tapped, before or after the permanent's own "remove a ... counter instead. If you do, untap it",
 * whose untapping it would replace too. So that comes first, the order that costs its controller the fewest counters; of two
 * such kinds its controller chose one (chosen). Each of its own takes a counter, and with none left it stays tapped.
 */
function untapsFor(state: GameState, rb: ReturnType<typeof ruleBoard>, obj: GameObject, chosen: string | undefined): boolean {
  const has = (kind: string): number => obj.counters[kind] ?? 0;
  const prices = rb.mods.flatMap((m) => (m.rule.k === 'untapsForCounter' && (m.rule.who === 'any' || m.src.id === obj.id) ? [m.rule] : []));
  if (prices.length === 0) return true;
  const kinds = kindsOff(state, rb, obj.id);
  const all = chosen !== undefined && kinds.includes(chosen) ? chosen : kinds[0];
  if (all !== undefined) { changeCounters(state, { obj: obj.id }, all, -has(all)); return false; }
  for (const { who, counter } of prices) {
    if (who !== 'self') continue;
    if (has(counter) === 0) return false;
    changeCounters(state, { obj: obj.id }, counter, -1);
  }
  return true;
}

/** What untaps in this player's untap step, settled for the whole board before any of it has (CR 502.3). theirs: the player's own, which alone "during its controller's untap step" speaks of. */
function untapping(state: GameState, lib: CardLibrary, rb: ReturnType<typeof ruleBoard>, seat: Seat, kept: readonly ObjId[]): { obj: GameObject; theirs: boolean }[] {
  // "Untap all artifacts you control during each other player's untap step": those untap with them.
  // ("Doesn't untap during its controller's untap step" says nothing of this step.)
  const others = [...rb.byId.values()].filter((d) => d.controller !== seat && hasRuleOfOwn(state, rb, 'untapsWithOthers', d)).map((d) => findObject(state, d.id)).filter((o) => o !== undefined);
  return [...controlledBy(state, lib, seat), ...others].flatMap((obj) => {
    if (!obj.status.tapped || objectCant(state, lib, obj.id, 'becomeUntapped')) return [];
    // CR 502.3: "doesn't untap during its controller's untap step".
    const d = rb.byId.get(obj.id);
    const theirs = d !== undefined && d.controller === seat;
    return theirs && (kept.includes(obj.id) || hasRule(state, rb, 'doesntUntap', d)) ? [] : [{ obj, theirs }];
  });
}

/** CR 502.3: the active player's permanents untap, all at once. off: which counters come off one of them instead, where its controller chose. */
function untapAll(state: GameState, lib: CardLibrary, seat: Seat, kept: readonly ObjId[], off: Readonly<Record<ObjId, string>>): void {
  const rb = ruleBoard(state, lib);
  const own = controlledBy(state, lib, seat);
  for (const { obj, theirs } of untapping(state, lib, rb, seat, kept)) {
    if (theirs && !untapsFor(state, rb, obj, off[obj.id])) continue;
    // CR 122.1d: a stun counter is removed instead.
    if (untapOrUnstun(obj)) emit(state, 'public', { k: 'untap', obj: obj.id });
    else emit(state, 'public', { k: 'counters', on: { obj: obj.id }, kind: 'stun', delta: -1 });
  }
  // "... during its controller's next untap step": this was that step.
  const ids = new Set(own.map((o) => o.id));
  state.ruleEffects = state.ruleEffects
    .map(({ untapsAfter, ...e }) => (untapsAfter ? { ...e, ...(e.objs.some((id) => ids.has(id)) ? untapsAfter > 1 ? { untapsAfter: untapsAfter - 1 } : {} : { untapsAfter }) } : e.duration === 'nextUntap' && e.untapOf === undefined ? { ...e, objs: e.objs.filter((id) => !ids.has(id)) } : e))
    .filter((e) => e.duration !== 'nextUntap' || e.untapOf !== seat)
    .filter((e) => e.duration !== 'nextUntap' || e.match !== undefined || e.objs.some((id) => findObject(state, id) !== undefined));
}
