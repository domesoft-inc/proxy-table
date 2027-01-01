// Haunt (CR 702.55): "exile it haunting target creature". The card in exile keeps the creature it
// haunts (GameObject.haunting); its other ability listens from exile for that creature to die
// (TriggerIR subject 'haunted', triggers.ts).
import { chars } from '../characteristics.js';
import { emit } from '../events.js';
import { findObject } from '../state.js';
import type { Out, Run, StepOf } from './context.js';
import { moveAll, objectsOf } from './context.js';

export function haunt(run: Run, step: StepOf<'haunt'>): Out {
  const { state, lib } = run;
  const on = objectsOf(run, step.on)[0];
  // CR 608.2b: with no legal target it stays in the graveyard. A token has ceased to exist, and a card that left the graveyard is another object (CR 400.7).
  const cards = objectsOf(run, step.what).filter((id) => { const o = findObject(state, id); return o?.zone === 'graveyard' && o.kind === 'card'; });
  if (on === undefined || findObject(state, on)?.zone !== 'battlefield') return 'next';
  for (const id of moveAll(run, cards, 'exile', 'effect')) {
    const card = findObject(state, id);
    if (card?.zone !== 'exile') continue;
    card.haunting = on;
    const name = findObject(state, on)?.status.faceDown ? 'a face-down creature' : chars(state, lib, on).name;
    emit(state, 'public', { k: 'note', text: chars(state, lib, id).name + ' haunts ' + name + '.' });
  }
  return 'next';
}
