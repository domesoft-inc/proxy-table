// Separating cards into piles (CR 701.33): one player makes the two piles, another chooses one.
import { makePrompt } from '../agenda.js';
import { chars } from '../characteristics.js';
import type { Answer } from '../prompts.js';
import type { ObjId } from '../state.js';
import { findObject } from '../state.js';
import type { Out, Run, StepOf } from './context.js';
import { askFor, chosenOf, moveAll, players } from './context.js';

/** The titles the computer player knows these questions by (bot/mind.ts). */
export const SEPARATE_TITLE = 'separating cards into two piles';
export const PILE_TITLE = 'choosing one of two piles';

interface Scratch { from: ObjId[]; first?: ObjId[] }

export function piles(run: Run, step: StepOf<'piles'>, answers: Answer[] | null): Out {
  const { state, lib, memo } = run;
  const kept = memo.scr as unknown as Scratch | null;
  const here = (ids: readonly ObjId[]): ObjId[] => ids.filter((id) => findObject(state, id) !== undefined);
  const scr: Scratch = answers && kept ? kept : { from: [...memo.them] };
  const from = here(scr.from);
  const maker = players(run, 'thatPlayer')[0];
  if (from.length === 0 || maker === undefined) {
    memo.them = [];
    return 'next';
  }
  const names = (ids: readonly ObjId[]): string => (ids.length === 0 ? 'no cards' : ids.map((id) => chars(state, lib, id).name).join(', '));
  if (!answers) {
    memo.scr = { from } as unknown as typeof memo.scr;
    return askFor(run, makePrompt(state, {
      seat: maker, for: run.obj.id, title: SEPARATE_TITLE,
      body: { k: 'chooseObjects', from, min: 0, max: from.length, text: 'Separate these cards into two piles: choose the cards of the first pile, the others are the second. Another player then chooses one of the piles for their hand.' },
      default: { k: 'chooseObjects', objs: from.filter((_, i) => i % 2 === 0) },
    }));
  }
  if (scr.first === undefined) {
    const said = new Set(chosenOf(answers, 0));
    const first = from.filter((id) => said.has(id));
    memo.scr = { from, first } as unknown as typeof memo.scr;
    const second = from.filter((id) => !said.has(id));
    // What is proposed is the pile with more to it: each card counts for one and for its mana value.
    const worth = (ids: readonly ObjId[]): number => ids.reduce((n, id) => n + 1 + chars(state, lib, id).manaValue, 0);
    return askFor(run, makePrompt(state, {
      seat: run.you, for: run.obj.id, title: PILE_TITLE,
      body: { k: 'modes', min: 1, max: 1, texts: [first, second].map((ids) => 'Put this pile into your ' + step.one + ': ' + names(ids)) },
      default: { k: 'modes', modes: [worth(second) > worth(first) ? 1 : 0] },
    }));
  }
  const first = here(scr.first);
  const second = from.filter((id) => !first.includes(id));
  const a = answers[0];
  const [mine, other] = a?.k === 'modes' && a.modes[0] === 1 ? [second, first] : [first, second];
  const got = moveAll(run, mine, step.one, 'effect');
  moveAll(run, other, step.other, 'effect');
  memo.them = got;
  return 'next';
}
