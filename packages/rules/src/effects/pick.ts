// "One of them", "one of those cards" (Ref oneOf, CR 608.2d): the controller picks one of a group
// as the instruction is carried out; nothing is targeted (CR 115.1). The driver splits such an
// instruction in two: the pick, which makes the chosen object "it", and the instruction itself
// speaking of "it".
import { makePrompt } from '../agenda.js';
import type { Ref } from '../ir.js';
import type { Answer } from '../prompts.js';
import type { ObjId, ZoneName } from '../state.js';
import { chars } from '../characteristics.js';
import { findObject } from '../state.js';
import { matchesFilter } from '../triggers.js';
import type { Out, QStep, Run, StepOf } from './context.js';
import { purpose } from './choices.js';
import { MANUAL, askFor, chosenOf, objectsOf } from './context.js';

/** The parts of an instruction that are instructions of their own: they are split when their turn comes. */
const LATER: ReadonlySet<string> = new Set(['body', 'ifYouDo', 'whenYouDo', 'ifYouDont', 'then', 'otherwise', 'win', 'lose', 'modes', 'effect', 'abilities']);

/** The pick and the instruction that follows it, for an instruction that speaks of "one of ..."; null for any other. */
export function splitOneOf(step: QStep): QStep[] | null {
  if (step.op === '_pick' || step.op === '_chosen') return null;
  let found: Extract<Ref, { t: 'oneOf' }> | null = null;
  const walk = (v: unknown): unknown => {
    if (typeof v !== 'object' || v === null) return v;
    if (Array.isArray(v)) return v.map(walk);
    const rec = v as Record<string, unknown>;
    if (found === null && rec.t === 'oneOf' && typeof rec.of === 'object' && rec.of !== null) {
      found = rec as unknown as Extract<Ref, { t: 'oneOf' }>;
      return { t: 'it' };
    }
    return Object.fromEntries(Object.entries(rec).map(([k, x]) => [k, LATER.has(k) ? x : walk(x)]));
  };
  const rest = walk(step) as QStep;
  const one = found as Extract<Ref, { t: 'oneOf' }> | null;
  return one === null ? null : [{ op: '_pick', of: one.of, ...(one.only ? { only: one.only } : {}) }, rest];
}

/**
 * "Whenever you mill one or more land cards, put one of them ...", "whenever one or more cards leave
 * your graveyard", "whenever you discard one or more cards": every card of that event the
 * trigger speaks of (CR 603.2c), found from the event of the one card the trigger was bound to;
 * null for any other ability.
 */
function movedTogether(run: Run): ObjId[] | 'lost' | null {
  const { state, st } = run;
  const ir = st.kind === 'triggered' ? st.ability : null;
  const it = st.bindings.it;
  if (!ir || ir.kind !== 'triggered' || !['mills', 'discards', 'leavesGraveyard', 'putIntoGraveyard'].includes(ir.when.ev) || !ir.when.oneOrMore || !it || !('obj' in it)) return null;
  const first = state.events.map((x) => x.e).find((b) => b.k === 'zone' && b.new === it.obj);
  // state.events is a ring: the mill may have fallen off it.
  if (!first || first.k !== 'zone') return 'lost';
  const ctx = { controller: run.you, source: run.self, lki: st.sourceLki, lib: run.lib };
  const out: ObjId[] = [];
  const leaves = ir.when.ev === 'leavesGraveyard';
  // "From anywhere": what was sacrificed goes there with what was discarded.
  const origin = (from: ZoneName | null): boolean => (ir.when.from ? from !== null && ir.when.from.includes(from) : ir.when.ev === 'putIntoGraveyard' ? from !== 'graveyard' : from === first.from);
  for (const { e: b } of state.events) {
    if (b.k !== 'zone' || b.batch !== first.batch || (leaves ? b.from !== 'graveyard' || b.to === 'graveyard' : !origin(b.from) || b.to !== first.to) || (b.seat !== first.seat && ir.when.whose !== undefined) || b.new === null) continue;
    const { zone: _z, ...f } = ir.when.filter ?? {};
    if (!matchesFilter(state, f, b.lki, ctx)) continue;
    // Shuffled into a library it can't be found again, and whether it was the one meant is the players' to say.
    if (leaves && b.to === 'library') return 'lost';
    if (findObject(state, b.new)?.zone === b.to) out.push(b.new);
  }
  return out;
}

export function pick(run: Run, step: StepOf<'_pick'>, answers: Answer[] | null): Out {
  const { state, memo } = run;
  const moved = step.of.t === 'it' ? movedTogether(run) : null;
  if (moved === 'lost') {
    memo.them = [];
    return MANUAL('Choose one of them and carry out the instruction (the engine no longer knows which cards there were).');
  }
  const { zone, ...only } = step.only ?? {};
  const from = (moved ?? objectsOf(run, step.of)).filter((id) => step.only === undefined || ((zone === undefined || (findObject(state, id)?.zone === zone && (zone !== 'graveyard' || findObject(state, id)?.owner === run.you)))
    && matchesFilter(state, only, chars(state, run.lib, id), { controller: run.you, source: run.self, lki: run.st.sourceLki, lib: run.lib })));
  if (!answers && from.length > 1) {
    return askFor(run, makePrompt(state, {
      seat: run.you, for: run.obj.id, title: 'choosing one of them',
      body: { k: 'chooseObjects', from, min: 1, max: 1, text: 'Choose one of these' + purpose(run, false, from) + '.' },
      default: { k: 'chooseObjects', objs: from.slice(0, 1) },
    }));
  }
  const chosen = chosenOf(answers, 0).find((id) => from.includes(id)) ?? from[0];
  memo.them = chosen === undefined ? [] : [chosen];
  // "Populate" with no creature token (CR 701.36b): the instruction that would speak of the one chosen does nothing.
  if (chosen === undefined && step.of.t === 'each') memo.q.shift();
  return 'next';
}
