// Tribute (CR 702.104): as the creature enters, its controller chooses an opponent, who may put the
// +1/+1 counters on it. Asked like devour's sacrifice once it is on the battlefield and before
// anything that triggers on it is looked at (zones.ts runs the task). Whether it was paid is kept as
// the designation 'tributePaid' of the permanent, which "if tribute wasn't paid" asks for.
import { ask, makePrompt, takeAnswers } from './agenda.js';
import { chars } from './characteristics.js';
import { emit } from './events.js';
import type { CardLibrary } from './library.js';
import { TRIBUTE_TITLE } from './promptTitles.js';
import { putCounters } from './replaceTasks.js';
import type { GameState, ObjId, Seat, Task } from './state.js';
import { findObject, isPlaying } from './state.js';

export const TRIBUTE = 'tribute';

/** The numbers of the tribute abilities a permanent that has just entered has. */
export const tributesOf = (state: GameState, lib: CardLibrary, id: ObjId): number[] =>
  chars(state, lib, id).abilities.flatMap((a) => (a.ir.kind === 'keyword' && a.ir.kw === 'tribute' && a.ir.n !== undefined ? [a.ir.n] : []));

/** Stage 0: its controller chooses the opponent; 1: that opponent is asked; 2: the counters. memo.left: the tributes still to come. */
export function runTribute(state: GameState, lib: CardLibrary, t: Task): void {
  const id = typeof t.memo.obj === 'string' ? t.memo.obj : '';
  const left = Array.isArray(t.memo.left) ? t.memo.left.filter((x): x is number => typeof x === 'number') : [];
  const n = left[0];
  const answer = t.stage >= 1 && state.pending ? takeAnswers(state).answers[0] : undefined;
  const obj = findObject(state, id);
  if (n === undefined || obj?.zone !== 'battlefield') return;
  const d = chars(state, lib, id);
  const on = (): void => { if (left.length > 1) state.agenda.push({ ...t, stage: 0, memo: { obj: id, left: left.slice(1) } } as Task); };
  const opponents = state.players.map((p) => p.seat).filter((s) => s !== d.controller && isPlaying(state, s));
  if (t.stage === 2) {
    if (answer?.k === 'yesNo' && answer.yes) {
      // CR 122.6: counters it enters with are put on it.
      putCounters(state, lib, id, '+1/+1', n, d.controller, 0, undefined, false, true);
      if (!(obj.designations ?? []).includes('tributePaid')) obj.designations = [...(obj.designations ?? []), 'tributePaid'];
      emit(state, 'public', { k: 'note', text: 'Tribute was paid for ' + d.name + '.' });
    } else emit(state, 'public', { k: 'note', text: 'Tribute was not paid for ' + d.name + '.' });
    on();
    return;
  }
  if (t.stage === 0 && opponents.length > 1) {
    ask(state, makePrompt(state, {
      seat: d.controller, for: id, title: 'choosing an opponent for tribute',
      body: { k: 'choosePlayer', options: opponents, text: 'Choose an opponent. They may put ' + n + ' +1/+1 ' + (n === 1 ? 'counter' : 'counters') + ' on ' + d.name + ' as tribute.' },
      default: { k: 'choosePlayer', seat: opponents[0] as Seat },
    }), { ...t, stage: 1 } as Task);
    return;
  }
  const chosen = answer?.k === 'choosePlayer' && opponents.includes(answer.seat) ? answer.seat : opponents[0];
  if (chosen === undefined) { on(); return; }
  ask(state, makePrompt(state, {
    seat: chosen, for: id, title: TRIBUTE_TITLE,
    body: { k: 'yesNo', text: 'Tribute ' + n + ': does ' + d.name + ' enter with ' + n + ' more +1/+1 ' + (n === 1 ? 'counter' : 'counters') + '? No: its ability for unpaid tribute triggers.' },
    default: { k: 'yesNo', yes: false },
  }), { ...t, stage: 2 } as Task);
}
