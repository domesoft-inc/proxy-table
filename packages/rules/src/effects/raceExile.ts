// Instructions several players carry out with the tops of their libraries, each speaking of what the
// others revealed or exiled: two cards revealed and swapped as amounts of life lost, and cards exiled by
// each player of which an opponent takes one out (CR 608.2d-e, 701.20a).
import { makePrompt } from '../agenda.js';
import { allChars, chars } from '../characteristics.js';
import type { StepIR } from '../ir.js';
import { matchBody } from '../layers.js';
import type { Answer } from '../prompts.js';
import type { ObjId } from '../state.js';
import { apnapOrder, findObject, getObject, zoneList } from '../state.js';
import type { Out, Run, StepOf } from './context.js';
import { askFor, chosenOf, filterEnv, players, showTo, topOf } from './context.js';
import { moveNoted, setAside } from './results.js';

export function revealSwap(run: Run, step: StepOf<'revealSwap'>, answers: Answer[] | null): Out {
  const { state, lib, memo } = run;
  const other = players(run, step.who, step.whoRef)[0];
  if (other === undefined) return 'next';
  if (!answers) {
    const tops = [run.you, other].map((seat) => topOf(state, seat, 1)[0] ?? null);
    const shown = tops.filter((id): id is ObjId => id !== null);
    memo.scr = tops;
    if (shown.length === 0) return 'next';
    showTo(state, shown, 'all');
    return askFor(run, makePrompt(state, {
      seat: run.you, title: 'revealing cards from the top of a library',
      body: { k: 'chooseObjects', from: shown, min: 0, max: 0, text: 'These cards are revealed. Go on when everyone has seen them.' },
      default: { k: 'chooseObjects', objs: [] },
    }));
  }
  // A card a correction took off the library meanwhile is no longer one of the two.
  const [mine, theirs] = (Array.isArray(memo.scr) ? memo.scr as (ObjId | null)[] : []).map((id) => (id !== null && findObject(state, id)?.zone === 'library' ? id : null));
  const value = (id: ObjId | null | undefined): number => (id ? chars(state, lib, id).manaValue : 0);
  const loses = (n: number, of: Pick<StepOf<'revealSwap'>, 'who' | 'whoRef'>): StepIR[] => (n > 0 ? [{ op: 'loseLife', ...of, n }] : []);
  memo.them = [mine, theirs].filter((id): id is ObjId => !!id);
  return [...loses(value(theirs), { who: 'you' }), ...loses(value(mine), { who: step.who, ...(step.whoRef ? { whoRef: step.whoRef } : {}) }), { op: 'move', what: { t: 'it' }, to: 'hand' }];
}

export function exileEach(run: Run, step: StepOf<'exileEach'>, answers: Answer[] | null): Out {
  const { state, lib, memo } = run;
  const wanted = new Set<string | null>();
  const out: ObjId[] = [];
  if (answers) return 'next';
  const values = new Map(step.total === undefined ? [] : allChars(state, lib, 'library').map((d) => [d.id, d.manaValue] as const));
  const seats = step.who === undefined ? null : players(run, step.who);
  for (const seat of apnapOrder(state).filter((x) => seats === null || seats.includes(x))) {
    const fits = new Set(allChars(state, lib, 'library').filter((d) => d.owner === seat && matchBody(state, { ...step.until, controller: 'any' }, d, seat, run.self, filterEnv(run))).map((d) => d.id));
    // From the top down, to the first card that fits; with none, the whole library.
    let total = 0;
    for (const id of [...zoneList(state, 'library', seat)].reverse()) {
      out.push(id);
      if (step.total !== undefined) { total += values.get(id) ?? 0; if (total >= step.total) break; continue; }
      if (fits.has(id)) { wanted.add(getObject(state, id).card); break; }
    }
  }
  if (step.reveals) {
    // CR 701.20a: shown where they are, to everybody, until what follows moves them.
    const hits = out.filter((id) => wanted.has(getObject(state, id).card));
    setAside(run, out, hits);
    memo.them = hits;
    if (out.length === 0) return 'next';
    showTo(state, out, 'all');
    return askFor(run, makePrompt(state, {
      seat: run.you, title: 'revealing cards from the top of a library',
      body: { k: 'chooseObjects', from: out, min: 0, max: 0, text: 'These cards are revealed. Go on when everyone has seen them.' },
      default: { k: 'chooseObjects', objs: [] },
    }));
  }
  const all = moveNoted(run, 'exiled', out, 'exile', 'effect');
  memo.them = step.total !== undefined ? all : all.filter((id) => wanted.has(getObject(state, id).card));
  setAside(run, all, memo.them);
  return 'next';
}

export function keepOut(run: Run, step: StepOf<'keepOut'>, answers: Answer[] | null): Out {
  const { state, memo } = run;
  const seat = players(run, step.by)[0];
  const from = (memo.hits ?? []).filter((id) => findObject(state, id)?.zone === 'exile');
  if (seat === undefined || from.length === 0) return 'next';
  if (!answers && from.length > 1) {
    return askFor(run, makePrompt(state, {
      seat, for: run.obj.id, title: 'choosing one of them',
      body: { k: 'chooseObjects', from, min: 1, max: 1, text: 'Choose the card that can not be cast.' },
      default: { k: 'chooseObjects', objs: from.slice(0, 1) },
    }));
  }
  const taken = chosenOf(answers ?? [], 0).find((id) => from.includes(id)) ?? from[0];
  const rest = (memo.aside ?? []).filter((id) => id !== taken);
  setAside(run, rest, from.filter((id) => id !== taken));
  memo.them = rest;
  return 'next';
}
