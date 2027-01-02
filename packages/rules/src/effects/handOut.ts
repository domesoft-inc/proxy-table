// "For each of those permanents, choose a different opponent. Each opponent gains control of the
// permanent for which they were chosen" (CR 608.2d, 613.1b).
import { controllerOf } from '../characteristics.js';
import { giveControl, mayTake } from '../control.js';
import type { Answer } from '../prompts.js';
import { makePrompt } from '../agenda.js';
import type { ObjId, Seat } from '../state.js';
import { findObject, getObject, isPlaying, opponentsOf } from '../state.js';
import type { Out, Run, StepOf } from './context.js';
import { askFor, objectsOf } from './context.js';
import { openName } from './choices.js';

type Given = { id: ObjId; seat: Seat };

/** One opponent for each permanent, nobody twice; all of them change hands at the same time. With more permanents than opponents the last ones stay. */
export function handOut(run: Run, step: StepOf<'handOut'>, answers: Answer[] | null): Out {
  const { state, lib, memo } = run;
  // scr: who was chosen so far, in the order of the permanents; also when the question is asked again (agenda.ts).
  const kept = memo.scr !== null && typeof memo.scr === 'object' && !Array.isArray(memo.scr) ? memo.scr.given : undefined;
  const given: Given[] = Array.isArray(kept) ? (kept as unknown as Given[]) : [];
  const left = (): ObjId[] => objectsOf(run, step.what).filter((id) => getObject(state, id).zone === 'battlefield' && !given.some((g) => g.id === id));
  const free = (): Seat[] => opponentsOf(state, run.you).filter((s) => !given.some((g) => g.seat === s));
  const a = answers?.[0];
  const first = left()[0];
  if (a && first !== undefined) {
    const options = free();
    const seat = a.k === 'choosePlayer' && options.includes(a.seat) ? a.seat : options[0];
    if (seat !== undefined) given.push({ id: first, seat });
  }
  for (let id = left()[0]; id !== undefined; id = left()[0]) {
    const options = free();
    if (options.length === 0) break;
    if (options.length > 1) {
      memo.scr = { given } as unknown as typeof memo.scr;
      return askFor(run, makePrompt(state, {
        seat: run.you, for: run.obj.id, title: 'choosing who gets each permanent',
        body: { k: 'choosePlayer', options, text: 'Choose the opponent who gains control of ' + openName(run, id) + '.' }, default: { k: 'choosePlayer', seat: options[0] as Seat },
      }));
    }
    given.push({ id, seat: options[0] as Seat });
  }
  memo.scr = null;
  const changes = given.filter((g) => {
    // (Either may have left while the next one was asked about.)
    const o = findObject(state, g.id);
    return o?.zone === 'battlefield' && isPlaying(state, g.seat) && controllerOf(state, lib, o) !== g.seat && mayTake(state, lib, o, g.seat);
  }).map((g) => ({ obj: g.id, to: g.seat }));
  if (changes.length > 0) giveControl(state, lib, changes, { source: run.self, controller: run.you, duration: 'permanent' });
  memo.them = given.map((g) => g.id);
  return 'next';
}
