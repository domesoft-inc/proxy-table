// Separating cards into piles (CR 701.33): one player makes the two piles, another chooses one.
import { makePrompt } from '../agenda.js';
import { chars } from '../characteristics.js';
import { matchBody } from '../layers.js';
import type { Answer } from '../prompts.js';
import { PICK_TITLE, PILE_TITLE, SEPARATE_TITLE } from '../promptTitles.js';
import type { ObjId, ZoneName } from '../state.js';
import { findObject, getObject } from '../state.js';
import type { Out, Run, StepOf } from './context.js';
import type { PileFate } from '../ir.js';
import { ableToEnter } from './aside.js';
import { askFor, chosenOf, moveEach, objectsOf, players, showTo } from './context.js';

interface Scratch { from: ObjId[]; first?: ObjId[] }

export function piles(run: Run, step: StepOf<'piles'>, answers: Answer[] | null): Out {
  const { state, lib, memo } = run;
  const kept = memo.scr as unknown as Scratch | null;
  const here = (ids: readonly ObjId[]): ObjId[] => ids.filter((id) => findObject(state, id) !== undefined);
  const scr: Scratch = answers && kept ? kept : { from: step.of ? objectsOf(run, step.of) : [...memo.them] };
  const from = here(scr.from);
  const chooser = step.who === undefined ? run.you : players(run, step.who, step.whoRef)[0];
  const maker = step.pick ? chooser : step.maker === 'you' ? run.you : players(run, 'thatPlayer')[0];
  if (from.length === 0 || maker === undefined || chooser === undefined) {
    memo.them = [];
    return 'next';
  }
  const field = step.of !== undefined && from.every((id) => getObject(state, id).zone === 'battlefield');
  const things = field ? 'permanents' : 'cards';
  const names = (ids: readonly ObjId[]): string => (ids.length === 0 ? 'no ' + things : ids.map((id) => chars(state, lib, id).name).join(', '));
  if (step.pick) {
    const { filter } = step.pick;
    const able = filter ? from.filter((id) => matchBody(state, filter, chars(state, lib, id), run.you, run.self)) : from;
    const n = Math.min(step.pick.n, able.length);
    if (!answers && n > 0 && n < able.length) {
      memo.scr = { from } as unknown as typeof memo.scr;
      return askFor(run, makePrompt(state, {
        seat: chooser, for: run.obj.id, title: PICK_TITLE,
        body: { k: 'chooseObjects', from: able, min: n, max: n, text: 'Choose ' + (n === 1 ? 'one of these cards: it ' : n + ' of these cards: they ') + FATE[step.one](n === 1) + '. The rest ' + FATE[step.other](false) + '.' },
        // Another player gives you the least, and takes the most from you; you do the opposite.
        default: { k: 'chooseObjects', objs: [...able].sort((x, y) => (chars(state, lib, x).manaValue - chars(state, lib, y).manaValue) * (GOOD.includes(step.one) === (chooser !== run.you) ? 1 : -1)).slice(0, n) },
      }));
    }
    const said = answers ? new Set(chosenOf(answers, 0)) : null;
    const picked = said ? able.filter((id) => said.has(id)) : able.slice(0, n);
    return fates(run, step, picked, from.filter((id) => !picked.includes(id)));
  }
  if (!answers) {
    memo.scr = { from } as unknown as typeof memo.scr;
    return askFor(run, makePrompt(state, {
      seat: maker, for: run.obj.id, title: SEPARATE_TITLE,
      body: { k: 'chooseObjects', from, min: 0, max: from.length, text: step.secret ? 'Separate these cards into a face-down pile and a face-up pile: choose the cards of the face-down pile, the others are shown.' : 'Separate these ' + things + ' into two piles: choose the ' + things + ' of the first pile, the others are the second. ' + (chooser === run.you ? 'Another player' : 'Player ' + (chooser + 1)) + ' then chooses one of the piles.' },
      default: { k: 'chooseObjects', objs: from.filter((_, i) => i % 2 === 0) },
    }));
  }
  if (scr.first === undefined) {
    const said = new Set(chosenOf(answers, 0));
    const first = from.filter((id) => said.has(id));
    memo.scr = { from, first } as unknown as typeof memo.scr;
    const second = from.filter((id) => !said.has(id));
    if (step.secret) showTo(state, second, 'all');
    // What is proposed is the pile with more to it (each card counts for one and for its mana value), or with less where the chooser would lose it or give it.
    const worth = (ids: readonly ObjId[]): number => ids.reduce((n, id) => n + 1 + (step.secret && ids === first ? 2 : chars(state, lib, id).manaValue), 0);
    const wanted = step.one !== 'sacrifice' && step.one !== 'destroy' && step.one !== 'destroyForGood' && GOOD.includes(step.one) === (chooser === run.you);
    return askFor(run, makePrompt(state, {
      seat: chooser, for: run.obj.id, title: PILE_TITLE,
      body: { k: 'modes', min: 1, max: 1, texts: [first, second].map((ids) => (step.maker ? 'Choose this pile (it ' + FATE[step.one](true) + (step.other === 'stays' ? '' : ', the other ' + FATE[step.other](true)) + '): ' : 'Put this pile into your ' + step.one + ': ') + (step.secret && ids === first ? 'the face-down pile, ' + (ids.length === 1 ? 'one card' : ids.length + ' cards') : names(ids))) },
      default: { k: 'modes', modes: [(worth(second) > worth(first)) === wanted ? 1 : 0] },
    }));
  }
  const first = here(scr.first);
  const second = from.filter((id) => !first.includes(id));
  const a = answers[0];
  const [mine, other] = a?.k === 'modes' && a.modes[0] === 1 ? [second, first] : [first, second];
  return fates(run, step, mine, other);
}

/** Fates the player whose cards they are is glad of. */
const GOOD: readonly PileFate[] = ['hand', 'battlefield', 'stays'];
/** What the prompts say becomes of a pile: "it goes to its owner's hand", "they are exiled". */
const FATE: Readonly<Record<PileFate, (one: boolean) => string>> = {
  hand: (one) => (one ? 'goes' : 'go') + ' into the hand', graveyard: (one) => (one ? 'goes' : 'go') + ' into the graveyard', library: (one) => (one ? 'is' : 'are') + ' shuffled into the library', exile: (one) => (one ? 'is' : 'are') + ' exiled',
  battlefield: (one) => (one ? 'goes' : 'go') + ' onto the battlefield', sacrifice: (one) => (one ? 'is' : 'are') + ' sacrificed', destroy: (one) => (one ? 'is' : 'are') + ' destroyed', destroyForGood: (one) => (one ? 'is' : 'are') + ' destroyed',
  stays: (one) => (one ? 'stays' : 'stay') + ' as ' + (one ? 'it is' : 'they are'),
  bottom: (one) => (one ? 'goes' : 'go') + ' to the bottom of the library',
};

/** Both piles meet their fate at once as the instruction says; "it" afterwards is the chosen one. */
function fates(run: Run, step: StepOf<'piles'>, mine: ObjId[], other: ObjId[]): Out {
  const { state, memo } = run;
  const stays = (to: PileFate): to is Exclude<PileFate, ZoneName> => to === 'stays' || to === 'bottom' || to === 'sacrifice' || to === 'destroy' || to === 'destroyForGood';
  // (A card found in a library and shuffled into it is there already.)
  const goes = (ids: ObjId[], to: PileFate): ObjId[] => (stays(to) ? [] : to === 'battlefield' ? ableToEnter(run, ids, run.you) : ids.filter((id) => to !== 'library' || getObject(state, id).zone !== 'library'));
  const piled = [{ ids: mine, to: step.one }, { ids: other, to: step.other }].map(({ ids, to }) => ({ ids, to, going: goes(ids, to) }));
  // Everything that moves does so in one event, wherever it goes (CR 608.2c).
  const moved = moveEach(run, piled.flatMap(({ going, to }) => (stays(to) ? [] : going.map((id) => ({ id, to, over: to === 'battlefield' ? { controller: run.you } : {} })))), 'effect');
  const [got, left] = piled.map(({ ids, to, going }) => (stays(to) ? ids : [...ids.filter((id) => to === 'library' && !going.includes(id)), ...going.flatMap((id) => moved.get(id) ?? [])])) as [ObjId[], ObjId[]];
  memo.them = step.others === 'it' ? left : got;
  if (step.others === 'aside') memo.aside = left;
  // (They are still on top: what was looked at and not taken.)
  if (step.other === 'bottom') { memo.them = other; return [{ op: 'move', what: { t: 'it' }, to: 'library', pos: 'bottom' }]; }
  if (step.one === 'sacrifice') return [{ op: 'sacrifice', what: { t: 'it' }, byController: true }];
  if (step.one === 'destroy' || step.one === 'destroyForGood') return [{ op: 'destroy', what: { t: 'it' }, ...(step.one === 'destroyForGood' ? { noRegenerate: true as const } : {}) }];
  return 'next';
}
