// Counterspells and payments inside an effect (CR 701.6, 118.12).
import { makePrompt } from '../agenda.js';
import { chars } from '../characteristics.js';
import { clone } from '../clone.js';
import { noteBend } from '../bends.js';
import * as costs from '../costs.js';
import type { CostIR, StepIR } from '../ir.js';
import type { CardLibrary } from '../library.js';
import { planPayment } from '../payment.js';
import { waterbendReduce, waterbenders } from '../convoke.js';
import { emit } from '../events.js';
import { ruledUncounterable } from '../playerRules.js';
import type { Answer } from '../prompts.js';
import { removeFromStack } from '../stack.js';
import type { GameState, ObjId, Seat } from '../state.js';
import { findObject, getObject, isPlaying } from '../state.js';
import type { Out, QStep, Run } from './context.js';
import { MANUAL, askFor, describe, objectsOf, players, quantity, showTo, topOf, whole } from './context.js';
import { began, noteCountered } from './results.js';

// --- counterspells and payments --------------------------------------------------------------

/** CR 101.2: whether the spell says it can't be countered (a rule on the spell itself). */
export function cantBeCountered(state: GameState, lib: CardLibrary, id: ObjId): boolean {
  return chars(state, lib, id).abilities.some((a) => a.ir.kind === 'static' && a.ir.mods.some((m) => 'rule' in m && m.rule.k === 'cantBeCountered'))
    || ruledUncounterable(state, lib, id);   // "spells can't be countered" of another object
}

/** Whether a seat could pay a cost right now, without choosing anything (the quick check behind the question). */
function canPayNow(run: Run, seat: Seat, cost: CostIR, source: ObjId | null): boolean {
  return costs.canPay(run.state, run.lib, seat, cost, source);
}

/**
 * Pays a cost as part of an effect (CR 118.12): the engine's own plan for the mana, the first
 * candidates for anything to be chosen. False when it could not be paid; nothing is paid then.
 */
function payNow(run: Run, seat: Seat, cost: CostIR, source: ObjId | null): boolean {
  const { state, lib } = run;
  if (cost.waterbend) {
    // CR 701.67a: mana first, and only as many taps as the mana falls short of; artifacts that are no creature before creatures,
    // and before either whatever could give mana instead.
    const able = waterbenders(state, lib, seat);
    const keep = (id: ObjId): number => {
      const d = chars(state, lib, id);
      return (d.abilities.some((a) => a.ir.kind === 'activated' && a.ir.mana) ? 2 : 0) + (d.types.includes('creature') ? 1 : 0);
    };
    able.sort((a, b) => keep(a) - keep(b));
    for (let k = 0; k <= able.length; k++) {
      const { waterbend: _w, ...less } = waterbendReduce(cost, k, 0).cost;
      // The mana is planned with those already tapped: one permanent can't do both.
      const taps = able.slice(0, k).flatMap((id) => findObject(state, id) ?? []);
      for (const o of taps) o.status.tapped = true;
      // The whole of the rest is judged before anything stays tapped (CR 118.3): a creature that
      // waterbends can't also be what another part of the cost taps.
      const short = (less.mana ?? []).length > 0 && planPayment(state, lib, seat, less, { x: null, forObj: null }) === null
        || less.parts.length > 0 && !costs.canPay(state, lib, seat, less, source);
      for (const o of taps) o.status.tapped = false;
      if (short) continue;
      for (const id of able.slice(0, k)) {
        const o = findObject(state, id);
        if (!o) continue;
        o.status.tapped = true;
        emit(state, 'public', { k: 'tap', obj: id });
      }
      const paid = payNow(run, seat, less, source);
      if (paid) noteBend(state, seat, 'water');
      return paid;
    }
    return false;
  }
  const plan = planPayment(state, lib, seat, cost, { x: null, forObj: null });
  if (plan === null && (cost.mana ?? []).length > 0) return false;
  const chosen: ObjId[][] = cost.parts.map((part) => {
    if (part.k === 'life' || part.k === 'mill' || part.k === 'removeCounters' || part.k === 'countersFrom' || part.k === 'unread' || part.what.t === 'self') return [];
    const n = typeof part.n === 'number' ? part.n : 0;
    return costs.candidatesFor(state, lib, seat, part, source).slice(0, n);
  });
  return costs.payCost(state, lib, seat, cost, source, { plan, x: null, chosen }, null).ok;
}

function costText(cost: CostIR): string {
  const mana = (cost.mana ?? []).map((s) => {
    switch (s.kind) {
      case 'generic': return '{' + s.n + '}';
      case 'color': return '{' + s.c + '}';
      case 'colorless': return '{C}';
      case 'x': return '{X}';
      case 'snow': return '{S}';
      default: return '{?}';
    }
  }).join('');
  if (cost.waterbend) return 'Waterbend ' + mana;
  const parts = cost.parts.map((p) => (p.k === 'life' ? 'pay ' + (typeof p.n === 'number' ? p.n : 'some') + ' life' : p.k === 'unread' ? p.text : p.k));
  return [mana, ...parts].filter((x) => x !== '').join(', ') || 'nothing';
}

export function counter(run: Run, step: Extract<StepIR, { op: 'counter' }>, answers: Answer[] | null): Out {
  const { state, lib, memo } = run;
  const ids = objectsOf(run, step.what).filter((id) => findObject(state, id)?.zone === 'stack' && id !== run.obj.id);
  const id = ids[0];
  if (!answers) memo.paid = null;
  if (!answers) began(run, 'countered');
  if (id === undefined) return 'next';
  const target = getObject(state, id);
  if (step.ifTopMatches) {
    // CR 701.20a: the card is shown to everyone; with an empty library nothing is revealed and nothing matches.
    const top = topOf(state, run.you, 1)[0];
    if (top === undefined) return 'next';
    showTo(state, [top], 'all');
    const shown = chars(state, lib, top);
    const match = shown.manaValue === chars(state, lib, id).manaValue;
    emit(state, 'public', { k: 'note', text: shown.name + ' is revealed, mana value ' + shown.manaValue + (match ? ': the same, so the spell is countered.' : ': not the same.') });
    if (!match) return 'next';
  }
  if (step.unless) {
    // CR 118.12: its controller may pay to stop it.
    const payer = target.controller;
    if (!answers && isPlaying(state, payer) && canPayNow(run, payer, step.unless, target.id)) {
      return askFor(run, makePrompt(state, {
        seat: payer, for: target.id, title: 'deciding whether to pay',
        body: { k: 'yesNo', text: 'Pay ' + costText(step.unless) + '? Otherwise your spell or ability is countered.' }, default: { k: 'yesNo', yes: false },
      }));
    }
    const a = answers?.[0];
    if (a && a.k === 'yesNo' && a.yes && payNow(run, payer, step.unless, target.id)) {
      memo.paid = true;
      return 'next';
    }
    // "If they don't, ..." (ConditionIR unpaid) asks about this.
    memo.paid = false;
  }
  // CR 701.6a; CR 101.2 for a spell that can't be countered.
  if (target.stack?.kind === 'spell' && cantBeCountered(state, lib, id)) return 'next';
  const lki = clone(chars(state, lib, id));
  removeFromStack(state, lib, id, 'countered', step.to ?? 'graveyard');
  // Only a spell or ability that really left the stack was countered (CR 701.6a, 608.2c).
  // A commander whose owner is still being asked is on the stack yet, and countered all the same (CR 903.9b).
  noteCountered(run, id, lki, target.card);
  run.st.bindings.itLki = { lki };   // "its controller", also in an ability made now for later (CR 603.7c, 608.2h)
  memo.them = [];
  return 'next';
}

/** A cost with its {X} given a value (CR 107.3c): X generic mana. */
/** A cost so many times over: its mana and its life (CR 702.24a). */
function timesCost(cost: CostIR, n: number): CostIR {
  return {
    ...cost,
    ...(cost.mana ? { mana: Array.from({ length: n }, () => cost.mana ?? []).flat() } : {}),
    parts: cost.parts.map((p) => (p.k === 'life' && typeof p.n === 'number' ? { ...p, n: p.n * n } : p)),
  };
}

function withX(cost: CostIR, x: number): CostIR {
  const mana = (cost.mana ?? []).flatMap((s) => (s.kind === 'x' ? (x > 0 ? [{ kind: 'generic' as const, n: x }] : []) : [s]));
  return { ...cost, ...(cost.mana ? { mana } : {}) };
}

const isFree = (cost: CostIR): boolean => (cost.mana ?? []).length === 0 && cost.parts.length === 0 && !cost.tap && !cost.untap;

export function pay(run: Run, step: Extract<StepIR, { op: 'pay' }>, answers: Answer[] | null): Out {
  const { state, memo } = run;
  const seats = players(run, step.who, step.whoRef);
  let cost = step.cost;
  if (step.x !== undefined) {
    // "pay {X}, where X is ...": worked out as the payment is offered (CR 107.3c, 608.2h).
    const x = whole(quantity(run, step.x));
    if (x === null) return MANUAL('Offer the payment (the engine could not work out X).');
    cost = withX(cost, x);
  }
  if (step.per !== undefined) {
    const n = whole(quantity(run, step.per));
    if (n === null) return MANUAL('Offer the payment (the engine could not work out how many times).');
    cost = timesCost(cost, n);
  }
  if (step.together) return payTogether(run, step, cost, seats, answers);
  if (step.each) return payEach(run, step, cost, seats, answers);
  // One player at a time; scr is how many have answered. The first who pays decides it.
  let done = typeof memo.scr === 'number' ? memo.scr : 0;
  for (;;) {
    const seat = seats[done];
    if (seat === undefined) return step.otherwise?.steps ?? 'next';
    if (answers) {
      const a = answers[0];
      answers = null;
      if (a && a.k === 'yesNo' && a.yes && payNow(run, seat, cost, run.self)) return step.then?.steps ?? 'next';
    } else if (canPayNow(run, seat, cost, run.self)) {
      memo.scr = done;
      return askFor(run, makePrompt(state, {
        seat, for: run.obj.id, title: 'deciding whether to pay',
        body: { k: 'yesNo', text: 'Pay ' + costText(cost) + '?' }, default: { k: 'yesNo', yes: false },
      }));
    }
    done += 1;
    memo.scr = done;
  }
}

/**
 * "Each opponent may pay {2}. For each opponent who doesn't, ..." (CR 118.12, 101.4): every player
 * decides, in turn order starting with the active player, before anything happens; then those
 * who said yes pay, and for each player in the same order what follows from their answer is
 * carried out, "that player" being that one. A cost of nothing is a plain choice.
 */
function payEach(run: Run, step: Extract<StepIR, { op: 'pay' }>, cost: CostIR, seats: Seat[], answers: Answer[] | null): Out {
  const { state, memo } = run;
  const said: boolean[] = Array.isArray(memo.scr) ? [...(memo.scr as boolean[])] : [];
  const free = isFree(cost);
  if (answers) {
    const a = answers[0];
    said.push(a !== undefined && a.k === 'yesNo' && a.yes);
  }
  for (;;) {
    const seat = seats[said.length];
    if (seat === undefined) break;
    if (!free && !canPayNow(run, seat, cost, run.self)) { said.push(false); continue; }
    memo.scr = said;
    const yes = step.then ? describe(step.then) : 'nothing more';
    const no = step.otherwise ? ' If you do not: ' + describe(step.otherwise) + '.' : '';
    return askFor(run, makePrompt(state, {
      seat, for: run.obj.id, title: free ? 'deciding whether to allow something' : 'deciding whether to pay',
      body: { k: 'yesNo', text: (free ? 'Have this happen: ' + yes + '?' : 'Pay ' + costText(cost) + '?' + (step.then ? ' If you do: ' + yes + '.' : '')) + no }, default: { k: 'yesNo', yes: false },
    }));
  }
  // Everyone has chosen: the payments, then what follows for each player in the same order.
  const paid = seats.map((seat, k) => said[k] === true && (free || payNow(run, seat, cost, run.self)));
  const before = run.st.bindings.player ?? null;
  const out: QStep[] = [];
  seats.forEach((seat, k) => {
    const steps = (paid[k] ? step.then : step.otherwise)?.steps ?? [];
    if (steps.length > 0) out.push({ op: '_player', binding: { player: seat } }, ...clone(steps));
  });
  if (out.length === 0) return 'next';
  out.push({ op: '_player', binding: before });
  return out;
}

/**
 * "... unless all players pay a combined cost of {5}" (CR 118.12a, 101.4): each player in turn
 * order says how much of what is left they pay, knowing what was offered before them; when the
 * whole cost is offered everybody pays their part, otherwise nobody pays anything (CR 118.3).
 * Only a cost of generic mana is shared out by the engine.
 */
function payTogether(run: Run, step: Extract<StepIR, { op: 'pay' }>, cost: CostIR, seats: Seat[], answers: Answer[] | null): Out {
  const { state, memo } = run;
  const symbols = cost.mana ?? [];
  if (cost.parts.length > 0 || cost.tap || cost.untap || symbols.some((s) => s.kind !== 'generic')) return MANUAL('The players pay ' + costText(cost) + ' between them, or not: the game cannot share this cost out by itself.');
  const total = symbols.reduce((n, s) => n + (s.kind === 'generic' ? s.n : 0), 0);
  const offers: number[] = Array.isArray(memo.scr) ? [...(memo.scr as number[])] : [];
  const left = (): number => total - offers.reduce((x, y) => x + y, 0);
  const generic = (n: number): CostIR => ({ mana: n > 0 ? [{ kind: 'generic', n }] : [], parts: [] });
  const affordable = (seat: Seat): number => {
    for (let n = left(); n > 0; n--) if (canPayNow(run, seat, generic(n), run.self)) return n;
    return 0;
  };
  if (answers) {
    const a = answers[0];
    const seat = seats[offers.length];
    const max = seat === undefined ? 0 : affordable(seat);
    offers.push(a !== undefined && a.k === 'chooseNumber' ? Math.max(0, Math.min(max, Math.floor(a.n))) : 0);
  }
  while (left() > 0) {
    const seat = seats[offers.length];
    if (seat === undefined) break;
    const max = affordable(seat);
    if (max === 0) { offers.push(0); continue; }
    memo.scr = offers;
    return askFor(run, makePrompt(state, {
      seat, for: run.obj.id, title: 'deciding how much to pay',
      body: { k: 'chooseNumber', min: 0, max, text: 'The players may pay ' + costText(cost) + ' between them; ' + left() + ' is still to be paid. How much of it do you pay?' + (step.otherwise ? ' If it is not paid in full: ' + describe(step.otherwise) + '.' : '') },
      default: { k: 'chooseNumber', n: 0 },
    }));
  }
  // Paid in full or not at all: everything is checked before anybody pays.
  const payers = seats.flatMap((seat, k) => ((offers[k] ?? 0) > 0 ? [{ seat, n: offers[k] as number }] : []));
  if (left() === 0 && payers.every((p) => canPayNow(run, p.seat, generic(p.n), run.self)) && payers.every((p) => payNow(run, p.seat, generic(p.n), run.self))) return step.then?.steps ?? 'next';
  return step.otherwise?.steps ?? 'next';
}

/** Sets who "that player" is for the instructions that follow (the 'player' binding), or clears it. */
export function bindPlayer(run: Run, step: Extract<QStep, { op: '_player' }>): Out {
  if (step.binding === null) delete run.st.bindings.player;
  else run.st.bindings.player = clone(step.binding);
  return 'next';
}
