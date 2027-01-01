// "Put the bottom card of your library into your graveyard", "exile the bottom card of target player's graveyard", "return the top creature card of
// your graveyard to your hand": one card by where it lies, nobody chooses (CR 401.1, 404.2).
import { zoneList } from '../state.js';
import { chars } from '../characteristics.js';
import { matchesFilter } from '../triggers.js';
import { moveAll, players, type Out, type Run, type StepOf } from './context.js';
import { tuck } from './tuck.js';

export function edgeCard(run: Run, step: StepOf<'edgeCard'>): Out {
  const { state, lib } = run;
  const moved = players(run, step.who, step.whoRef).flatMap((seat) => {
    // The last of a list is its top.
    const ids = zoneList(state, step.zone, seat).filter((id) => step.filter === undefined || matchesFilter(state, { ...step.filter, zone: step.zone }, chars(state, lib, id), { controller: run.you, source: run.self, lki: run.st.sourceLki, lib }));
    const id = step.end === 'top' ? ids.at(-1) : ids[0];
    if (id === undefined) return [];
    return step.to === 'library' ? tuck(run, [id], 'bottom') : moveAll(run, [id], step.to, 'effect');
  });
  run.memo.them = moved;
  return 'next';
}
