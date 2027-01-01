// "For each creature, destroy it unless its controller pays {2}", "~ deals damage to each player equal to
// the number of cards in their hand": what is done to several objects or players is done to all of them at the
// same time (CR 608.2f), and with several sentences the first is done to all, then the next (CR 608.2e). StepIR
// eachOne and eachDoes (inTurn.ts) ask their questions one after the other; what the answers lead to is held
// back here until the last of them is in, and then carried out together, one instruction of the card at a time.
import { clone } from '../clone.js';
import type { Ref, StepIR } from '../ir.js';
import type { ObjId, StackData } from '../state.js';
import { findObject } from '../state.js';
import type { Out, QStep, Run, StepOf } from './context.js';
import { movedTo, objectsOf } from './context.js';

/** An instruction held back: which of the card's it is, and what it speaks of. */
export interface Held { k: number; step: StepIR; bindings: StackData['bindings']; them: ObjId[]; /** What one and the same object or player of the loop has still to do. */ turn: string }

/** The number an instruction of a loop is held under. */
const heldAt = (s: object): number | undefined => (s as { held?: number }).held;

const OF_ONE = /"t":"it"|OfIt"|"thatPlayer"|"name":"player"|"self"/;
/** An instruction that is one for all the objects together, when "it" is all of them. */
function grouped(s: StepIR): boolean {
  if (s.op === 'damage') return true;
  if (s.op !== 'destroy' && s.op !== 'exile' && s.op !== 'sacrifice' && s.op !== 'returnToHand' && s.op !== 'move') return false;
  if ((s.op === 'destroy' && (s.spareThem || s.andSameName)) || (s.op === 'exile' && (s.thenDraw || s.until || s.linked || s.faceDown || s.castFor || s.tokensToo))) return false;
  if (s.op === 'move' && (s.pick || s.attachTo || s.entersWith || s.countersIf || s.attacking || s.transformed || s.flipped || s.onlyTypes || s.to === 'library')) return false;
  const { what, ...rest } = s;
  return (what.t === 'it' || (what.t === 'bound' && what.name === 'it')) && !OF_ONE.test(JSON.stringify(rest));
}

/** What would need to know what became of the one it was done to, before the others: done one after the other. */
const LOOKS_BACK = /"result"|"couldNot"|"dealtThisWay"|"op":"(?:eachOne|eachDoes|process|modal|explore|castNow|vote|delayed|revealUntil)"/;
const INSIDE = ['then', 'otherwise', 'ifYouDo', 'ifYouDont', 'win', 'lose'] as const;

/** The instructions of a loop with those marked that wait for the questions of all the others; null when none of them has to. */
export function heldBack(steps: readonly StepIR[]): StepIR[] | null {
  if (LOOKS_BACK.test(JSON.stringify(steps))) return null;
  let k = 0;
  let able = true;
  const walk = (list: readonly StepIR[]): { steps: StepIR[]; held: boolean } => {
    let held = false;
    const out = list.map((s): StepIR => {
      if (held || grouped(s)) { held = true; return { ...s, ...{ held: k++ } }; }
      const was = k;
      const one: Record<string, unknown> = { ...s };
      if (s.op === 'may') {
        one.body = { steps: walk(s.body.steps).steps };
        // "If you do" asks what was done at once.
        if (k > was && (s.ifYouDo || s.whenYouDo)) able = false;
      }
      for (const key of s.op === 'pay' || s.op === 'if' || s.op === 'flip' || s.op === 'may' ? INSIDE : []) {
        const inner = one[key] as { steps?: StepIR[] } | undefined;
        if (inner?.steps) one[key] = { steps: walk(inner.steps).steps };
      }
      held = k > was;
      return one as unknown as StepIR;
    });
    return { steps: out, held };
  };
  const out = walk(steps);
  return able && out.held ? out.steps : null;
}

/** Holds an instruction back, when it is one of those marked. */
export function holds(run: Run, step: QStep): boolean {
  const k = heldAt(step);
  if (k === undefined) return false;
  const one = { ...step } as StepIR & { held?: number };
  delete one.held;
  (run.memo.held ??= []).push({ k, step: one, bindings: clone(run.st.bindings), them: [...run.memo.them], turn: JSON.stringify([run.st.bindings, run.memo.them]) });
  return true;
}

/** The moves and the tokens of a loop that is not held back are of one moment all the same (events.ts batch). */
export function loop(run: Run, step: StepOf<'_loop'>): Out {
  if (step.at === 'start') { run.memo.batches = {}; run.memo.madeHere = []; } else { delete run.memo.batches; delete run.memo.madeHere; }
  return 'next';
}

/** What the words of a held instruction speak of, again: an object that was moved meanwhile is where it went (CR 400.7j), or what it last was. */
export function speakAgain(run: Run, step: StepOf<'_as'>): Out {
  run.st.bindings = clone(step.bindings);
  run.memo.them = step.them.map((id) => (findObject(run.state, id) ? id : movedTo(run, id)?.id ?? id));
  return 'next';
}

/** What an instruction held back chose or made is what the next ones of the same turn of the loop speak of (CR 608.2c). */
export function carry(run: Run, step: StepOf<'_carry'>): Out {
  run.memo.held = run.memo.held?.map((h) => (h.turn === step.turn ? { ...h, bindings: clone(run.st.bindings), them: [...run.memo.them] } : h));
  return 'next';
}

/** Carries out what was held back: the first instruction of the card for all of them, then the next one. */
export function atOnce(run: Run, step: StepOf<'_atOnce'>): Out {
  const { memo } = run;
  const back = (them: ObjId[]): QStep => ({ op: '_as', bindings: step.bindings, them });
  // "Those creatures" after the turns of several players: as they are now that they were moved.
  if (step.moved && memo.turnsFrom !== undefined) memo.turnsThem = [...memo.them];
  const held = memo.held ?? [];
  if (held.length === 0) { delete memo.held; return step.moved ? 'next' : [back(memo.them)]; }
  const k = Math.min(...held.map((h) => h.k));
  const now = held.filter((h) => h.k === k);
  memo.held = held.filter((h) => h.k !== k);
  const one = (now[0] as Held).step;
  const as = (h: Held): QStep => ({ op: '_as', bindings: h.bindings, them: h.them });
  if (one.op === 'damage') {
    const noted: QStep[] = memo.turnsFrom === undefined ? [] : [{ op: '_inTurn', at: 'done' }];
    return [{ op: '_gather', on: true }, ...now.flatMap((h): QStep[] => [as(h), h.step, ...noted]), { op: '_gather', on: false }, { op: '_atOnce', bindings: step.bindings }];
  }
  if (!grouped(one)) return [...now.flatMap((h): QStep[] => [as(h), h.step, { op: '_carry', turn: h.turn }]), { op: '_atOnce', bindings: step.bindings }];
  const ids: ObjId[] = [];
  for (const h of now) {
    speakAgain(run, { op: '_as', bindings: h.bindings, them: h.them });
    for (const id of objectsOf(run, (h.step as unknown as { what: Ref }).what)) if (!ids.includes(id)) ids.push(id);
  }
  return [back(ids), { ...one, what: { t: 'it' } } as StepIR, { op: '_atOnce', bindings: step.bindings, moved: true }];
}
