// Clashing (CR 701.30) and an effect that is carried out again (CR 608.2c "repeat this process").
import { makePrompt } from '../agenda.js';
import { chars } from '../characteristics.js';
import { emit } from '../events.js';
import type { Answer } from '../prompts.js';
import type { ObjId, Seat } from '../state.js';
import { apnapOrder, findObject } from '../state.js';
import { CLASH_WON } from '../text/grammar/chanceWords.js';
import type { Out, Run, StepOf } from './context.js';
import { MANUAL, askFor, chosenOf, moveAll, players, quantity, showTo, topOf, whole } from './context.js';

/** The most times one resolution repeats its process: a guard, no rule (docs/RULES-ENGINE.md section 2.1). */
const MAX_REPEATS = 100;

export function clash(run: Run, step: StepOf<'clash'>, answers: Answer[] | null): Out {
  const { state, lib, memo } = run;
  const other = players(run, step.who)[0];
  run.st.bindings[CLASH_WON] = { n: 0 };
  if (other === undefined) return 'next';
  if (!answers) {
    const tops = apnapOrder(state).filter((s) => s === run.you || s === other).flatMap((seat) => topOf(state, seat, 1).map((id): { seat: Seat; id: ObjId; value: number } => ({ seat, id, value: chars(state, lib, id).manaValue })));
    memo.scr = tops;
    if (tops.length === 0) return 'next';
    // CR 701.30c: both at the same time; where each goes is decided in turn order, and then they move together.
    showTo(state, tops.map((x) => x.id), 'all');
    return askFor(run, tops.map((x) => makePrompt(state, {
      seat: x.seat, for: run.obj.id, title: 'clashing',
      body: { k: 'chooseObjects', from: [x.id], min: 0, max: 1, text: 'You revealed this card in a clash. Choose it to put it on the bottom of your library; choose nothing to leave it on top.' },
      default: { k: 'chooseObjects', objs: [] },
    })));
  }
  const tops = (Array.isArray(memo.scr) ? memo.scr : []) as { seat: Seat; id: ObjId; value: number }[];
  // CR 701.30d: a higher mana value than every other card revealed; with no card revealed nobody wins.
  const mine = tops.find((x) => x.seat === run.you);
  const won = mine !== undefined && tops.every((x) => x === mine || mine.value > x.value);
  run.st.bindings[CLASH_WON] = { n: won ? 1 : 0 };
  emit(state, 'public', { k: 'clash', seats: tops.map((x) => x.seat), won: tops.find((x) => tops.every((y) => y === x || x.value > y.value))?.seat ?? null });
  moveAll(run, tops.flatMap((x, i) => (chosenOf(answers, i).includes(x.id) && findObject(state, x.id)?.zone === 'library' ? [x.id] : [])), 'library', 'effect', { pos: 'bottom' });
  return 'next';
}

export function process(run: Run, step: StepOf<'process'>): Out {
  if (step.times !== undefined) {
    // "Repeat the following process X times" (CR 608.2c): X is worked out once, before it begins.
    const n = whole(quantity(run, step.times)) ?? 0;
    if (n <= 0) return [];
    run.memo.process = { body: step.body, times: 0, left: n - 1 };
    return n === 1 ? step.body.steps : [...step.body.steps, { op: 'again' }];
  }
  run.memo.process = { body: step.body, times: 0, them: [...run.memo.them] };
  return step.body.steps;
}

export function again(run: Run, step: StepOf<'again'>): Out {
  const p = run.memo.process;
  if (!p) return 'next';
  p.times += 1;
  if (p.left !== undefined && p.times <= MAX_REPEATS) {
    p.left -= 1;
    return p.left <= 0 ? p.body.steps : [...p.body.steps, { op: 'again' }];
  }
  // "It" is again what it was as the process began.
  if (p.them) run.memo.them = [...p.them];
  // The process is what comes before the instruction this one stands in, and that one too unless it is done "once"; what is said after it is done when the rounds are over.
  const at = p.body.steps.findIndex((s) => JSON.stringify(s).includes('"op":"again"'));
  const round = at < 0 ? p.body.steps : p.body.steps.slice(0, step.once ? at : at + 1);
  return p.times > MAX_REPEATS ? MANUAL('Repeat the process (the engine stopped after ' + MAX_REPEATS + ' times).') : round;
}
