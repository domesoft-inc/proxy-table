// "Exchange your hand and graveyard", "exchange your graveyard and library" (CR 701.12f): every card of each goes to the other, all at once.
import { goesTo } from '../castWays.js';
import { makeMoveRequest, zoneList, type ZoneName } from '../state.js';
import * as zones from '../zones.js';
import type { Out, Run, StepOf } from './context.js';

export function exchangeZones(run: Run, step: StepOf<'exchangeZones'>): Out {
  const { state, lib } = run;
  const [a, b] = step.zones;
  const to = (from: 'hand' | 'graveyard' | 'library', zone: ZoneName) => zoneList(state, from, run.you).map((id) => makeMoveRequest(id, goesTo(state, lib, id, zone), 'effect'));
  const both = [...to(a, b), ...to(b, a)];
  if (both.length > 0) zones.moveObjects(state, lib, both);
  return 'next';
}
