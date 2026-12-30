// "One of them", "one of those cards" (Ref oneOf, CR 608.2d): the controller picks one of a group
// as the instruction is carried out; nothing is targeted (CR 115.1). The driver splits such an
// instruction in two: the pick, which makes the chosen object "it", and the instruction itself
// speaking of "it".
import { makePrompt } from '../agenda.js';
import type { Ref } from '../ir.js';
import type { Answer } from '../prompts.js';
import type { ObjId } from '../state.js';
import { findObject } from '../state.js';
import { matchesFilter } from '../triggers.js';
import type { Out, QStep, Run, StepOf } from './context.js';
import { MANUAL, askFor, chosenOf, objectsOf } from './context.js';

/** The parts of an instruction that are instructions of their own: they are split when their turn comes. */
const LATER: ReadonlySet<string> = new Set(['body', 'ifYouDo', 'whenYouDo', 'ifYouDont', 'then', 'otherwise', 'win', 'lose', 'modes', 'effect', 'abilities']);

/** The pick and the instruction that follows it, for an instruction that speaks of "one of ..."; null for any other. */
export function splitOneOf(step: QStep): QStep[] | null {
  if (step.op === '_pick' || step.op === '_chosen') return null;
  let found: Ref | null = null;
  const walk = (v: unknown): unknown => {
    if (typeof v !== 'object' || v === null) return v;
    if (Array.isArray(v)) return v.map(walk);
    const rec = v as Record<string, unknown>;
    if (found === null && rec.t === 'oneOf' && typeof rec.of === 'object' && rec.of !== null) {
      found = rec.of as Ref;
      return { t: 'it' };
    }
    return Object.fromEntries(Object.entries(rec).map(([k, x]) => [k, LATER.has(k) ? x : walk(x)]));
  };
  const rest = walk(step) as QStep;
  return found === null ? null : [{ op: '_pick', of: found }, rest];
}

/**
 * "Whenever you mill one or more land cards, put one of them ...": every card of that mill the
 * trigger speaks of (CR 603.2c), found from the event of the one card the trigger was bound to;
 * null for any other ability.
 */
function milledTogether(run: Run): ObjId[] | 'lost' | null {
  const { state, st } = run;
  const ir = st.kind === 'triggered' ? st.ability : null;
  const it = st.bindings.it;
  if (!ir || ir.kind !== 'triggered' || ir.when.ev !== 'mills' || !ir.when.oneOrMore || !it || !('obj' in it)) return null;
  const first = state.events.map((x) => x.e).find((b) => b.k === 'zone' && b.new === it.obj);
  // state.events is a ring: the mill may have fallen off it.
  if (!first || first.k !== 'zone') return 'lost';
  const ctx = { controller: run.you, source: run.self, lki: st.sourceLki, lib: run.lib };
  const out: ObjId[] = [];
  for (const { e: b } of state.events) {
    if (b.k !== 'zone' || b.batch !== first.batch || b.from !== first.from || b.to !== first.to || b.seat !== first.seat || b.new === null) continue;
    const { zone: _z, ...f } = ir.when.filter ?? {};
    if (findObject(state, b.new)?.zone === b.to && matchesFilter(state, f, b.lki, ctx)) out.push(b.new);
  }
  return out;
}

export function pick(run: Run, step: StepOf<'_pick'>, answers: Answer[] | null): Out {
  const { state, memo } = run;
  const milled = step.of.t === 'it' ? milledTogether(run) : null;
  if (milled === 'lost') {
    memo.them = [];
    return MANUAL('Choose one of them and carry out the instruction (the engine no longer knows which cards there were).');
  }
  const from = milled ?? objectsOf(run, step.of);
  if (!answers && from.length > 1) {
    return askFor(run, makePrompt(state, {
      seat: run.you, for: run.obj.id, title: 'choosing one of them',
      body: { k: 'chooseObjects', from, min: 1, max: 1, text: 'Choose one of these.' },
      default: { k: 'chooseObjects', objs: from.slice(0, 1) },
    }));
  }
  const chosen = chosenOf(answers, 0).find((id) => from.includes(id)) ?? from[0];
  memo.them = chosen === undefined ? [] : [chosen];
  // "Populate" with no creature token (CR 701.36b): the instruction that would speak of the one chosen does nothing.
  if (chosen === undefined && step.of.t === 'each') memo.q.shift();
  return 'next';
}
