// Divided amounts (CR 601.2d): "deals 5 damage divided as you choose among any number of targets",
// "distribute three +1/+1 counters among one, two, or three target creatures". How the amount is
// split is announced as the spell is cast, the ability activated or the triggered ability put on
// the stack, right after its targets (CR 601.2c-d, 603.3d), and every target gets at least 1. The
// split is kept on the stack object (StackData.division, parallel to its targets written out in
// one list) and is not changed afterwards: a target that is illegal on resolution gets nothing,
// and its share goes to nobody (CR 608.2b).
import { creatureTypesOf, everyCreatureType } from './creatureTypes.js';
import { timelyAnyway } from './castWays.js';
import { makePrompt } from './agenda.js';
import { effectSteps, isLegalTarget, targetSlots } from './casting.js';
import { emit } from './events.js';
import { clone } from './clone.js';
import { TIMES_PAID } from './copyKeywords.js';
import type { Quantity, Ref, StepIR, TargetReq, TotalStat } from './ir.js';
import type { CardLibrary } from './library.js';
import type { Prompt } from './prompts.js';
import { allChars, chars } from './characteristics.js';
import type { ModeLists } from './modes.js';
import { chosenSteps, modeLists } from './modes.js';
import type { Derived, GameObject, GameState, Seat, StackData, Target } from './state.js';
import { findObject, opponentsOf } from './state.js';
import { itOf, quantity } from './triggers.js';

type Divided = Extract<StepIR, { op: 'damage' | 'counters' | 'prevent' }> & { divide: true; n: Quantity };

/** The instruction of the stack object that divides an amount among targets, with the number of its target requirement; one at most is read. */
function dividedStep(steps: readonly StepIR[], lists: ModeLists): { step: Divided; i: number } | null {
  // "You may sacrifice an artifact. If you do, ~ deals 4 damage divided as you choose ...": announced with the ability itself (CR 603.3d).
  const all = (list: readonly StepIR[]): StepIR[] => list.flatMap((s) => [s, ...(s.op === 'may' ? [...all(s.body.steps), ...all(s.ifYouDo?.steps ?? [])] : s.op === 'pay' ? all(s.then?.steps ?? []) : [])]);
  for (const s of all(chosenSteps(steps, lists))) {
    if ((s.op !== 'damage' && s.op !== 'counters' && s.op !== 'prevent') || s.divide !== true) continue;
    const ref = s.op === 'damage' ? s.to : s.op === 'prevent' ? s.what : s.on;
    if (ref?.t === 'target') return { step: s as Divided, i: ref.i };
  }
  return null;
}

/**
 * The amount to divide as it is known while the spell or ability is announced: a number, the
 * announced X (CR 601.2b comes first), or a number bound on the stack object. null for anything
 * that can only be told on resolution: the reader lets no such amount through.
 */
function totalOf(state: GameState, lib: CardLibrary, obj: GameObject, st: StackData, n: Quantity): number | null {
  if (typeof n === 'number') return Math.max(0, Math.floor(n));
  if ('x' in n) return st.x ?? 0;
  if ('xFrom' in n) return totalOf(state, lib, obj, st, (st.x ?? 0) >= n.xFrom ? n.then : n.otherwise);
  if ('times' in n) { const v = totalOf(state, lib, obj, st, n.of); return v === null ? null : v * n.times; }
  // "Another target for each time it was kicked": how often that cost was paid is settled before targets are (CR 601.2b).
  if ('bound' in n && n.bound === TIMES_PAID && st.kind === 'spell') return st.times ?? 0;
  if ('minus' in n && !n.abs) { const [a, b] = n.minus; const v = totalOf(state, lib, obj, st, a); return v === null || typeof b !== 'number' ? null : Math.max(0, v - b); }
  // "Where X is the greatest power among creatures you control as you cast this spell": what it is while the spell is announced (CR 601.2d).
  if ('asCast' in n) { const v = quantity(state, lib, n.asCast, { controller: obj.controller, source: st.source, lki: st.sourceLki, lib }); return v === null ? null : Math.max(0, Math.floor(v)); }
  if ('bound' in n) { const b = st.bindings[n.bound]; return b && 'n' in b ? Math.max(0, Math.floor(b.n)) : null; }
  // What a permanent that died was as it died: "distribute a number of counters equal to its power" (CR 603.10a; settleChance.ts lets no other through).
  // "If you gained life this turn, distribute up to that many": as the ability goes on the stack.
  if ('happened' in n) { const v = quantity(state, lib, n, { controller: obj.controller, source: st.source, lki: st.sourceLki, lib }); return v === null ? null : Math.max(0, Math.floor(v)); }
  if ('countersOn' in n || 'stat' in n || 'count' in n) { const v = quantity(state, lib, n, { controller: obj.controller, source: st.source, lki: st.sourceLki, lib, it: itOf(state, lib, st.bindings) }); return v === null ? null : Math.max(0, Math.floor(v)); }
  return null;
}

/**
 * The target requirements to ask for (casting.targetReqs), with the requirement of a divided
 * amount limited to as many targets as the amount allows: each must get at least 1 (CR 601.2d),
 * so 3 damage cannot be divided among four targets, and nothing can be divided among any.
 */
export function announcedReqs(state: GameState, lib: CardLibrary, obj: GameObject): TargetReq[] {
  const st = obj.stack;
  const steps = effectSteps(state, lib, obj);
  const lists = st ? modeLists(steps, st) : [];
  const slots = targetSlots(steps, lists);
  const d = dividedStep(steps, lists);
  const total = d && st ? totalOf(state, lib, obj, st, d.step.n) : null;
  // "Up to X target creatures" (CR 107.3): the X as things stand while the targets are chosen; one the engine can't tell is left to the player.
  const itLki = st?.bindings.itLki;
  // Cast as though it had flash because of what it targets: it may target only that (CR 601.3c).
  // Only while being cast (not new targets for it later, or for a copy), and only when nothing else gives the timing.
  const d0 = st?.kind === 'spell' && st.castFrom !== null && !st.complete ? chars(state, lib, obj.id) : null;
  const early = d0 && !timelyAnyway(state, lib, obj.controller, d0)
    ? d0.abilities.flatMap((a) => (a.ir.kind === 'static' ? a.ir.mods.flatMap((m) => ('rule' in m && m.rule.k === 'flashIfTargets' ? [m.rule.filter] : [])) : []))[0]
    : undefined;
  const amountNow = (q: Quantity): number | null => (!st ? null : totalOf(state, lib, obj, st, q) ?? quantity(state, lib, q, { controller: obj.controller, source: st.source, lki: st.sourceLki, lib, it: itOf(state, lib, st.bindings) ?? (itLki && 'lki' in itLki ? itLki.lki : null) }));
  const upTo = (req: TargetReq, i: number): TargetReq => {
    if (early) req = { ...req, filter: { ...req.filter, ...early } };
    if (req.onePer) {
      const seats = req.onePer === 'opponent' ? opponentsOf(state, obj.controller) : state.players.map((_p, i) => i as Seat);
      // "Counter up to one target spell that player controls": the groups are of the zone the targets come from.
      const board = allChars(state, lib, req.filter?.zone ?? 'battlefield');
      const groups = seats.map((seat) => board.filter((c) => c.controller === seat).map((c) => c.id));
      // "For each opponent, destroy target creature that player controls": one for each such player
      // who has a legal target (CR 601.2c); at most one each (targetChoice.ts), so that many in all.
      const needed = req.min === 0 ? 0 : groups.filter((ids) => ids.some((id) => isLegalTarget(state, lib, obj, req, { obj: id }))).length;
      return { ...req, min: needed, max: seats.length, groups };
    }
    if (req.share) {
      // Of the target before it as well, which may lie in another zone ("a card from your graveyard that shares a card type with it").
      const zones = new Set([req, ...(req.shareWithPrevious ? slots.slice(i - 1, i).map((s) => s.req) : [])].map((r) => r.filter?.zone ?? 'battlefield'));
      const board = [...zones].flatMap((zone) => allChars(state, lib, zone));
      // A changeling (CR 702.73a) has every type there is here, and '*' for another changeling.
      const every = [...new Set(board.flatMap((c) => creatureTypesOf(c))), '*'];
      const kinds = Object.fromEntries(board.map((c) => [c.id, req.share === 'owner' || (req.share === 'yardOf' && c.zone !== 'battlefield') ? ['P' + c.owner] : req.share === 'yardOf' ? ['P' + c.controller] : req.share === 'controller' ? ['P' + c.controller] : req.share !== 'creatureType' ? [...c.types]
        : everyCreatureType(c) && (c.types.includes('creature') || c.types.includes('kindred')) ? every : creatureTypesOf(c)]));
      return { ...req, kinds };
    }
    const board = req.apartPlayers || req.apartBy || req.atMost || req.equal ? allChars(state, lib, req.filter?.zone ?? 'battlefield') : [];
    const valuesOf = (stat: TotalStat): Record<string, number> => Object.fromEntries(board.map((c) => [c.id, c[stat] ?? 0]));
    // "Controlled by different players", "with total power 10 or less", "with equal toughness": judged over the targets together (targetChoice.ts).
    if (req.apartBy) {
      const by = req.apartBy;
      const kinds = new Map<string, string[]>();
      // (Of creature types one may have several, and a changeling has every one.)
      const every = by === 'creatureType' ? [...new Set(board.flatMap((c) => creatureTypesOf(c))), '*'] : [];
      const keys = (c: Derived): string[] => (by === 'creatureType' ? (everyCreatureType(c) ? every : creatureTypesOf(c)) : [by === 'name' ? c.name.toLowerCase() : String(c[by] ?? 0)]);
      for (const c of board) for (const k of keys(c)) kinds.set(k, [...(kinds.get(k) ?? []), c.id]);
      req = { ...req, groups: [...kinds.values()] };
    }
    if (req.apartPlayers) return { ...req, groups: state.players.map((_p, i) => board.filter((c) => c.controller === i).map((c) => c.id)) };
    if (req.atMost) {
      const { by, ...limit } = req.atMost;
      const n = by === undefined ? limit.n : amountNow(by);
      // An amount nobody can tell is no limit the engine keeps: the words stand in the question.
      const { atMost: _a, ...open } = req;
      req = n === null ? open : { ...req, text: by === undefined ? req.text : req.text.replace(/\bX or less\b/, () => 'X (' + n + ') or less'), atMost: { ...limit, n, values: valuesOf(limit.stat) } };
    }
    if (req.equal) req = { ...req, equal: { ...req.equal, values: req.equal.stat === 'controller' ? Object.fromEntries(board.map((c) => [c.id, c.controller])) : req.equal.stat === 'graveyard' ? Object.fromEntries(board.map((c) => [c.id, c.owner])) : valuesOf(req.equal.stat) } };
    if (req.upTo === undefined || !st) return req;
    const n = amountNow(req.upTo);
    const { upTo: _u, exactly, ...rest } = req;
    const max = Math.min(req.max, n === null ? req.max : Math.max(0, Math.floor(n)));
    // The number is said with the words, which speak of an X nobody was told (CR 107.3).
    const text = n === null ? req.text : req.text.replace(/\bup to x\b/i, () => 'up to X (' + max + ')');
    return { ...rest, text, max, ...(exactly && n !== null ? { min: max } : {}) };
  };
  return slots.map((s, i) => ({ ...s, req: upTo(s.req, i) })).map((slot) => (d && total !== null && slot.i === d.i ? { ...slot.req, min: Math.min(slot.req.min, total), max: Math.min(slot.req.max, total) } : slot.req));
}

/** Where the divided requirement's targets sit in the stack object's targets written out in one list. */
function layout(state: GameState, lib: CardLibrary, obj: GameObject): { step: Divided; total: number | null; among: Target[]; before: number; flat: number; req: TargetReq } | null {
  const st = obj.stack;
  if (!st) return null;
  const steps = effectSteps(state, lib, obj);
  const lists = modeLists(steps, st);
  const d = dividedStep(steps, lists);
  if (!d) return null;
  const slots = targetSlots(steps, lists);
  const at = slots.findIndex((slot) => slot.i === d.i);
  const slot = slots[at];
  if (!slot) return null;
  const before = st.targets.slice(0, at).reduce((n, list) => n + list.length, 0);
  return { step: d.step, total: totalOf(state, lib, obj, st, d.step.n), among: st.targets[at] ?? [], before, flat: st.targets.reduce((n, list) => n + list.length, 0), req: slot.req };
}

function setDivision(state: GameState, obj: GameObject, l: NonNullable<ReturnType<typeof layout>>, amounts: readonly number[]): void {
  const st = obj.stack;
  if (!st) return;
  const division = Array.from({ length: l.flat }, () => 0);
  l.among.forEach((_t, k) => { division[l.before + k] = amounts[k] ?? 0; });
  st.division = division;
  // Everyone sees the division as it is announced (CR 601.2d).
  if (l.among.length > 0) emit(state, 'public', { k: 'divided', obj: obj.id, controller: obj.controller, among: clone(l.among), amounts: l.among.map((_t, k) => amounts[k] ?? 0) });
}

/**
 * CR 601.2d, after the targets are chosen: the question that asks how the amount is divided, or
 * null when there is nothing to ask (nothing is divided, the amount cannot be told yet, or there
 * is only one way: one target, or as many targets as the amount). What needs no question is
 * written on the stack object at once.
 */
export function divisionPrompt(state: GameState, lib: CardLibrary, obj: GameObject): Prompt | null {
  const l = layout(state, lib, obj);
  if (!l || l.total === null) return null;
  const n = l.among.length;
  if (n === 0) { setDivision(state, obj, l, []); return null; }
  const upTo = l.step.op === 'counters' && l.step.upTo === true;
  if (n === 1 && !(upTo && l.total > 1)) { setDivision(state, obj, l, [l.total]); return null; }
  if (l.total <= n) { setDivision(state, obj, l, l.among.map((_t, k) => (k < l.total! ? 1 : 0))); return null; }
  return makePrompt(state, {
    seat: obj.controller, for: obj.id, title: 'dividing an amount among targets',
    body: { k: 'divide', total: l.total, among: clone(l.among), min: 1, ...(upTo ? { upTo: true as const } : {}) },
    default: { k: 'divide', amounts: l.among.map((_t, k) => (k === 0 ? l.total! - (n - 1) : 1)) },
  });
}

/** Takes the answer to divisionPrompt (answers.ts has checked the sum and the least for each). */
export function applyDivision(state: GameState, lib: CardLibrary, obj: GameObject, amounts: readonly number[]): void {
  const l = layout(state, lib, obj);
  if (l) setDivision(state, obj, l, amounts);
}

/**
 * On resolution: what each target of the divided requirement gets. Only targets that are still
 * legal are listed (CR 608.2b), each with the share announced for it. null when no division was
 * announced for the targets as they are (the amount could not be told then): by hand.
 */
export function dividedShares(state: GameState, lib: CardLibrary, obj: GameObject, ref: Ref): { to: Target; n: number }[] | null {
  const st = obj.stack;
  const l = layout(state, lib, obj);
  if (!st || !l || ref.t !== 'target') return null;
  if (l.among.length === 0) return [];
  if (st.division.length !== l.flat) return null;
  return l.among.map((to, k) => ({ to, n: st.division[l.before + k] ?? 0 })).filter((share) => share.n > 0 && isLegalTarget(state, lib, obj, l.req, share.to));
}
