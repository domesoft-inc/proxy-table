// Assist (CR 702.132a): "Another player can pay up to {5} of this spell's cost." Once the total cost is known, and
// before mana is made for it, the caster may ask one other player, who then says how much of the generic mana they
// pay; the game taps for them as it proposes for any payment. What they pay is taken off the cost as a creature
// tapped for convoke takes it off (casting.ts wholeCost, StackData genericHelp), and what is left is its caster's.
// Cancelling the cast gives everything back (CR 734.1).
import type { Color, CostSymbol } from '@proxytable/shared';
import { ask, makePrompt, takeAnswers } from './agenda.js';
import { chars } from './characteristics.js';
import * as costs from './costs.js';
import { lifeColors } from './anyMana.js';
import { mostPaid } from './convoke.js';
import { emit } from './events.js';
import type { CostIR } from './ir.js';
import type { CardLibrary } from './library.js';
import { planPayment } from './payment.js';
import { ASSIST_AMOUNT_TITLE, ASSIST_TITLE } from './promptTitles.js';
import type { Derived, GameState, ObjId, Seat, Task } from './state.js';
import { findObject, opponentsOf } from './state.js';
import { seatWord } from './turnOrder.js';

const ASSIST = 'assist';
const generic = (n: number): CostIR => ({ mana: [{ kind: 'generic', n }], parts: [] });

/** How much of its cost another player may pay, with X as announced; 0 for a spell without assist. */
export function assistLimit(d: Derived, x: number): number {
  return d.abilities.reduce((n, a) => (a.ir.kind === 'static' ? a.ir.mods.reduce((m, mod) => ('rule' in mod && mod.rule.k === 'assist' ? Math.max(m, mod.rule.n === 'x' ? x : mod.rule.n) : m), n) : n), 0);
}

/** The most generic mana, up to limit, this player could pay as things stand. */
function couldGive(state: GameState, lib: CardLibrary, seat: Seat, limit: number): number {
  let lo = 0;
  let hi = limit + 1;
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2);
    if (costs.canPay(state, lib, seat, generic(mid), null)) lo = mid; else hi = mid;
  }
  return lo;
}

/** The most another player could pay for this spell, as payers of {1} each (convoke.ts): for the question whether it could be cast at all, and how large X may be. */
export function assistPayers(state: GameState, lib: CardLibrary, seat: Seat, d: Derived, x: number): { id: ObjId; colors: [] }[] {
  const limit = assistLimit(d, x);
  if (limit === 0) return [];
  const most = Math.max(0, ...opponentsOf(state, seat).map((s) => couldGive(state, lib, s, limit)));
  return Array.from({ length: most }, (_x, i) => ({ id: 'assist' + i, colors: [] }));
}

const genericIn = (mana: readonly CostSymbol[]): number => mana.reduce((n, s) => n + (s.kind === 'generic' ? s.n : 0), 0);

/**
 * How much of this cost another player is asked for, up to limit: its generic mana. Where a symbol is paid with life or with less mana, what
 * that lacks of the least mana the cost takes is generic mana too (CR 601.2b, 601.2f; leastMana.ts). It is asked for only
 * where the caster could not pay otherwise, and no more than they need then: the helper's answer would settle how the caster pays the symbol.
 */
function askedFor(mana: readonly CostSymbol[], limit: number, lifeFor: readonly Color[], payable: (helped: number) => boolean): number {
  const plain = Math.min(genericIn(mana), limit);
  const most = mostPaid(mana, Array.from({ length: limit }, (_x, i) => ({ id: 'assist' + i, colors: [] })), lifeFor).length;
  if (most <= plain || payable(plain)) return plain;
  for (let n = plain + 1; n <= most; n++) if (payable(n)) return n;
  return plain;
}

/** The task that asks for help, or null when there is nothing to ask (any more). mana: the total cost as it stands. payable: whether its caster could pay the rest once another player has paid so much of it. */
export function assistTask(state: GameState, lib: CardLibrary, spell: ObjId, mana: readonly CostSymbol[], payable: (helped: number) => boolean): Task | null {
  const obj = findObject(state, spell);
  const st = obj?.stack;
  if (!obj || !st || st.kind !== 'spell' || (st.helpAsked ?? []).includes(ASSIST)) return null;
  const may = assistLimit(chars(state, lib, spell), st.x ?? 0);
  if (may < 1) return null;
  const limit = askedFor(mana, may, lifeColors(state, lib, obj.controller), payable);
  if (limit < 1 || !opponentsOf(state, obj.controller).some((s) => couldGive(state, lib, s, 1) > 0)) return null;
  return { k: 'custom', module: 'casting', name: ASSIST, stage: 0, memo: { obj: spell, limit } };
}

/** Stage 0 asks the caster whom to ask, stage 1 asks that player how much, stage 2 has them pay. */
export function runAssist(state: GameState, lib: CardLibrary, t: Task): void {
  const id = String(t.memo.obj);
  const obj = findObject(state, id);
  const st = obj?.stack;
  if (!obj || !st || state.casting?.obj !== id) {
    if (state.pending !== null && t.stage > 0) state.pending = null;
    return;
  }
  const limit = Number(t.memo.limit);
  const seats = opponentsOf(state, obj.controller).filter((s) => couldGive(state, lib, s, 1) > 0);
  const name = chars(state, lib, id).name;
  if (t.stage === 0) {
    st.helpAsked = [...(st.helpAsked ?? []), ASSIST];
    if (seats.length === 0) return;
    ask(state, makePrompt(state, {
      seat: obj.controller, for: id, title: ASSIST_TITLE,
      body: { k: 'modes', min: 0, max: 1, texts: seats.map((s) => 'Ask ' + seatWord(s) + ' to pay up to {' + limit + '} of the cost of ' + name + '.') },
      default: { k: 'modes', modes: [] },
    }), { ...t, stage: 1, memo: { ...t.memo, seats } });
    return;
  }
  // Asked how much once more (fix.ts reaskPrompt): who is asked was said already.
  const again = t.stage === 1 && state.pending === null && typeof t.memo.helper === 'number' ? t.memo.helper : null;
  const answer = again === null ? takeAnswers(state).answers[0] : undefined;
  if (t.stage === 1) {
    const helper = again ?? (answer?.k === 'modes' && answer.modes[0] !== undefined ? (t.memo.seats as Seat[])[answer.modes[0]] : undefined);
    const max = helper === undefined ? 0 : couldGive(state, lib, helper, limit);
    if (helper === undefined || max === 0) return;
    ask(state, makePrompt(state, {
      seat: helper, for: id, title: ASSIST_AMOUNT_TITLE,
      body: { k: 'chooseNumber', min: 0, max, text: seatWord(obj.controller) + ' asks you to help pay for ' + name + '. How much mana do you pay?' },
      default: { k: 'chooseNumber', n: 0 },
    }), { ...t, stage: 2, memo: { ...t.memo, helper } });
    return;
  }
  const helper = Number(t.memo.helper);
  const n = answer?.k === 'chooseNumber' ? Math.max(0, Math.min(limit, Math.floor(answer.n))) : 0;
  if (n === 0) return;
  const plan = planPayment(state, lib, helper, generic(n), { x: null, forObj: null });
  if (plan === null || !costs.payCost(state, lib, helper, generic(n), null, { plan, x: null, chosen: [], by: helper }, null).ok) return;
  st.genericHelp = (st.genericHelp ?? 0) + n;
  emit(state, 'public', { k: 'note', text: seatWord(helper) + ' pays {' + n + '} of the cost of ' + name + '.' });
}
