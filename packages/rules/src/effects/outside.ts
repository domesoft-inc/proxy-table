// "You may reveal a Lesson card you own from outside the game and put it into your hand" (CR 400.11b,
// 701.48): the question, and the cards brought in. Which cards may come is outside.ts.
import { makePrompt } from '../agenda.js';
import { allChars } from '../characteristics.js';
import { matchBody } from '../layers.js';
import type { ObjectFilter } from '../ir.js';
import { bringIn, identityOfSeat, shuffleAfter, takenNames } from '../outside.js';
import type { Answer } from '../prompts.js';
import type { ObjId } from '../state.js';
import { emit } from '../events.js';
import { findObject } from '../state.js';
import { outsideCardText } from '../text/explain.js';
import type { Out, Run, StepOf } from './context.js';
import { MANUAL, askFor, filterEnv, moveAll, showTo, sourceDerived } from './context.js';

export function outside(run: Run, step: StepOf<'outside'>, answers: Answer[] | null): Out {
  const { state, lib, you: seat, memo } = run;
  // "A card you own named ~": the name the source has, or last had (CR 201.2, 608.2h).
  const own = step.filter.name === '~' ? sourceDerived(run)?.name : undefined;
  if (step.filter.name === '~' && own === undefined) return MANUAL('Bring in a card with the same name as this one from outside the game (the engine no longer knows that name).');
  const filter: ObjectFilter = own === undefined ? step.filter : { ...step.filter, name: own };
  const exile = (): ObjId[] => (!step.orExile ? [] : allChars(state, lib, 'exile')
    .filter((d) => d.owner === seat && d.kind === 'card' && !findObject(state, d.id)?.status.faceDown && matchBody(state, { ...filter, controller: 'any' }, d, seat, run.self, filterEnv(run))).map((d) => d.id));
  const taken = takenNames(state, lib, seat);
  if (!answers) {
    const there = exile();
    // CR 903.11a: a second card of a name the player has in this game can never come, so nothing is asked.
    if (filter.name !== undefined && taken.includes(filter.name.toLowerCase()) && there.length === 0) {
      emit(state, 'public', { k: 'note', text: 'Seat ' + (seat + 1) + ' can bring in no card of that name: they have one in this game already.' });
      memo.them = [];
      return 'next';
    }
    const where = step.to === 'hand' ? 'put into your hand' : step.to === 'libraryTop' ? 'put on top of your library' : 'shuffle into your library';
    return askFor(run, makePrompt(state, {
      seat, for: run.obj.id, title: 'choosing a card from outside the game', private: true,
      body: {
        k: 'outside', filter, max: step.n, taken, identity: identityOfSeat(state, lib, seat), ...(step.orExile ? { exile: there } : {}),
        text: 'You may choose ' + outsideCardText(filter, step.n) + ' you own from outside the game' + (step.orExile ? ', or a face-up one you own in exile,' : '') + ' to ' + (step.reveal ? 'reveal and ' : '') + where + '.',
      },
      default: { k: 'outside', defs: [], objs: [] },
    }));
  }
  const a = answers[0];
  const chosen = a?.k === 'outside' ? a : { defs: [], objs: [] };
  const there = exile();
  const to = step.to === 'hand' ? 'hand' : 'library';
  // The answer was judged by outsideProblem against this same state (answers.ts).
  const came = chosen.defs.map((def) => bringIn(state, lib, seat, def, to));
  const back = moveAll(run, chosen.objs.filter((id) => there.includes(id)), to, 'effect');
  if (step.to === 'libraryShuffled') {
    shuffleAfter(state, lib, seat);
    memo.them = [];
    return 'next';
  }
  // CR 701.20a: shown to everyone where the card says so. Otherwise the player knows what they put on top.
  if (step.reveal) showTo(state, came, 'all');
  else if (to === 'library') showTo(state, came, [seat]);
  memo.them = [...came, ...back].filter((id) => findObject(state, id) !== undefined);
  return 'next';
}
