// Splice (CR 702.47): as a spell of the named quality is cast, cards with splice in its caster's hand
// may be shown, and the spell has their text as well as its own; each costs its splice cost more.
//
// casting.ts asks last of all that is decided before modes and targets (queueCast), and reads the
// text along with the spell's own (effectSteps), so that targets, legality and copies follow by
// themselves. The cards stay in the hand. What was added is kept with the spell on the stack and is
// gone when it leaves it (CR 702.47e).
import { ask, makePrompt, pushTask, takeAnswers } from './agenda.js';
import { OVERLOAD_TAG } from './castWays.js';
import { spellTargetSlots, targetsFor } from './casting.js';
import { chars } from './characteristics.js';
import { partsProblem } from './costs.js';
import { emit } from './events.js';
import { holdsSecret, showInHand } from './hidden.js';
import type { CostIR, StepIR } from './ir.js';
import { shiftTargets } from './ir.js';
import type { CardLibrary } from './library.js';
import type { GameObject, GameState, ObjId, StackData, Task } from './state.js';
import { findObject } from './state.js';
import { matchesFilter } from './mana.js';
import { SPLICE_TITLE } from './promptTitles.js';
import { costText } from './text/explain.js';

type Spliced = NonNullable<StackData['spliced']>[number];

/** What a card in hand would add to this spell, or null when it cannot be spliced onto it now (CR 702.47a-b). */
function offer(state: GameState, lib: CardLibrary, spell: GameObject, id: ObjId): Spliced | null {
  const card = chars(state, lib, id);
  const target = chars(state, lib, spell.id);
  const seat = spell.controller;
  for (const { ir } of card.abilities) {
    if (ir.kind !== 'keyword' || ir.kw !== 'splice' || !ir.cost || !ir.filter || !matchesFilter(ir.filter, target, { controller: seat, source: null })) continue;
    // CR 702.96a: an overloaded spell says "each" for "target" in all of its text.
    const each = spell.stack?.way?.tag === OVERLOAD_TAG;
    const steps = card.abilities.flatMap((a) => (a.ir.kind === 'spell' && a.ir.way === undefined ? ((each && a.ir.overload) || a.ir.effect).steps : []));
    // One whose text was not read that way is not offered: it would still have its targets (CR 702.96b).
    if (steps.length === 0 || (each && targetsUsed(steps) > 0)) return null;
    if (!spellTargetSlots(steps).every((req) => req.min === 0 || targetsFor(state, lib, spell, req))) return null;
    if (partsProblem(state, lib, seat, { parts: ir.cost.parts }, spell.id) !== null) return null;
    return { name: card.name, cost: ir.cost, steps };
  }
  return null;
}

const offers = (state: GameState, lib: CardLibrary, spell: GameObject): { id: ObjId; adds: Spliced }[] =>
  (state.zones.hand[spell.controller] ?? []).flatMap((id) => { const adds = id === spell.id ? null : offer(state, lib, spell, id); return adds ? [{ id, adds }] : []; });

/**
 * Whether a card of this player's deck, wherever it is, has splice onto spells like this one. A deck does not change
 * during a game, so a question that hangs on it says nothing of the hand (CR 400.2, hidden.ts).
 */
function deckSplices(state: GameState, lib: CardLibrary, spell: GameObject): boolean {
  const target = chars(state, lib, spell.id);
  const seat = spell.controller;
  return Object.values(lib.defs).some((def) => def.owner === seat && def.faces.some((f) => f.abilities.some((ir) =>
    ir.kind === 'keyword' && ir.kw === 'splice' && ir.filter !== undefined && matchesFilter(ir.filter, target, { controller: seat, source: null }))));
}

/** The task that asks which cards are spliced onto the spell, or null when there can be none, whatever the hand holds. */
export function spliceTask(state: GameState, lib: CardLibrary, spell: ObjId): Task | null {
  const obj = findObject(state, spell);
  return obj && (state.zones.hand[obj.controller] ?? []).length > 0 && deckSplices(state, lib, obj) ? { k: 'custom', module: 'casting', name: 'splice', stage: 0, memo: { obj: spell } } : null;
}

export function runSplice(state: GameState, lib: CardLibrary, t: Task): void {
  const obj = findObject(state, typeof t.memo.obj === 'string' ? t.memo.obj : '');
  if (!obj?.stack || state.casting?.obj !== obj.id) {
    if (state.pending !== null && t.stage > 0) state.pending = null;
    return;
  }
  const able = offers(state, lib, obj);
  if (t.stage === 0) {
    // Asked whatever fits, unless everyone knows the whole hand: no question would tell that no such card is in it.
    if (able.length === 0 && !holdsSecret(state, obj.controller)) return;
    const name = chars(state, lib, obj.id).name;
    ask(state, makePrompt(state, {
      seat: obj.controller, for: obj.id, title: SPLICE_TITLE, private: true,
      body: {
        k: 'chooseObjects', from: able.map((a) => a.id), min: 0, max: able.length,
        text: able.length === 0 ? 'No card in your hand can be spliced onto ' + name + ' now.' : 'Choose the cards to splice onto ' + name + ', in the order their text is added: ' + able.map((a) => a.adds.name + ' (' + costText(a.adds.cost) + ')').join(', ') + '. They are shown to everyone and stay in your hand.',
      },
      default: { k: 'chooseObjects', objs: [] },
    }), { ...t, stage: 1 });
    return;
  }
  const answer = takeAnswers(state).answers[0];
  // CR 702.47b: no card twice, in the order said.
  const picked = answer?.k === 'chooseObjects' ? [...new Set(answer.objs)].flatMap((id) => able.find((a) => a.id === id) ?? []) : [];
  const parts = picked.flatMap((p) => p.adds.cost.parts);
  // Each could be paid by itself, but not all of them together (CR 118.3): asked again.
  if (partsProblem(state, lib, obj.controller, { parts }, obj.id) !== null) { pushTask(state, { ...t, stage: 0 }); return; }
  if (picked.length === 0) { delete obj.stack.spliced; return; }
  for (const p of picked) showInHand(state, p.id, 'all', { stack: obj.id });
  emit(state, 'public', { k: 'reveal', to: 'all', objs: picked.map((p) => p.id) });
  obj.stack.spliced = picked.map((p) => p.adds);
}

/** The highest number a target has in these instructions, and one more. */
function targetsUsed(steps: readonly StepIR[]): number {
  let n = 0;
  JSON.stringify(steps, (_k, v: unknown) => {
    const r = v as { t?: unknown; i?: unknown } | null;
    if (r && typeof r === 'object' && r.t === 'target' && typeof r.i === 'number') n = Math.max(n, r.i + 1);
    return v;
  });
  return n;
}

/** The spell's instructions with those of the cards spliced onto it after them (CR 702.47b). */
export function withSpliced(st: StackData, own: StepIR[]): StepIR[] {
  return (st.spliced ?? []).reduce<StepIR[]>((steps, s) => [...steps, ...shiftTargets(s.steps, targetsUsed(steps))], own);
}

export const splicedCosts = (st: StackData | null | undefined): CostIR[] => (st?.spliced ?? []).map((s) => s.cost);
/** What the pay prompt says of it. */
export const splicedNotes = (st: StackData | null | undefined): string[] => (st?.spliced ?? []).map((s) => 'spliced with ' + s.name + ': ' + costText(s.cost) + ' more');
