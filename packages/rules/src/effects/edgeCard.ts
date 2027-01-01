// "Return the top creature card of your graveyard to your hand": one card by where it lies, nobody chooses (CR 404.2).
import { zoneList } from '../state.js';
import { chars } from '../characteristics.js';
import { matchesFilter } from '../triggers.js';
import { moveAll, players, type Out, type Run, type StepOf } from './context.js';

export function edgeCard(run: Run, step: StepOf<'edgeCard'>): Out {
  const { state, lib } = run;
  const ctx = { controller: run.you, source: run.self, lki: run.st.sourceLki, lib };
  run.memo.them = players(run, step.who).flatMap((seat) => {
    // The last of the list is the top of the graveyard.
    const id = zoneList(state, 'graveyard', seat).filter((x) => matchesFilter(state, { ...step.filter, zone: 'graveyard' }, chars(state, lib, x), ctx)).at(-1);
    return id === undefined ? [] : moveAll(run, [id], step.to, 'effect');
  });
  return 'next';
}
