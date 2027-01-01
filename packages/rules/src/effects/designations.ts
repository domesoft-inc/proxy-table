// Designations a resolving effect gives a permanent (CR 702.112b): "it becomes renowned"; the
// monarch, a designation of a player (CR 726, monarch.ts); and emblems (CR 114, emblems.ts).
import { becomePlotted } from '../plot.js';
import { noteActed } from './acted.js';
import { emit } from '../events.js';
import { chars } from '../characteristics.js';
import { objectCant } from '../playerRules.js';
import { copiableValuesOf } from '../copyValues.js';
import { getObject } from '../state.js';
import type { Out, Run, StepOf } from './context.js';
import { MANUAL, addEffect, objectsOf, players, sourceDerived, speakOf } from './context.js';
import { suspectedAbilities, unsuspect } from '../suspect.js';
import { createEmblem } from '../emblems.js';
import { becomeDayNight } from '../dayNight.js';
import { becomeMonarch } from '../monarch.js';
import { MAX_SPEED, setSpeed, speedOf } from '../speed.js';

/**
 * The permanent has the designation until it leaves the battlefield: it is kept on the object,
 * which is a new one after any zone change (CR 400.7), and is no part of its copiable values.
 */
/** CR 702.179d: looked at again as the ability resolves (CR 603.4). */
export function speedUpStep(run: Run): Out {
  if (speedOf(run.state, run.you) < MAX_SPEED) setSpeed(run.state, run.you, speedOf(run.state, run.you) + 1);
  return 'next';
}

/** "It becomes night" (CR 732.1). */
export function dayNightStep(run: Run, step: StepOf<'dayNight'>): Out {
  becomeDayNight(run.state, run.lib, step.is);
  return 'next';
}

/** "You become the monarch", "target player becomes the monarch" (CR 726.1, 726.3): one player; more than one named is left to the table. */
export function becomeMonarchStep(run: Run, step: StepOf<'becomeMonarch'>): Out {
  const seats = players(run, step.who, step.whoRef);
  if (seats.length > 1) return MANUAL('Only one player can be the monarch: say who becomes it, with a fix.');
  const seat = seats[0];
  if (seat !== undefined) becomeMonarch(run.state, run.lib, seat);
  return 'next';
}

/** "You get an emblem with ..." (CR 114.1, 114.2): the controller of the effect gets it. */
export function emblem(run: Run, step: StepOf<'emblem'>): Out {
  for (const seat of step.who === undefined ? [run.you] : players(run, step.who, step.whoRef)) {
    createEmblem(run.state, seat, step.abilities);
    emit(run.state, 'public', { k: 'note', text: 'Seat ' + (seat + 1) + ' gets an emblem (' + (sourceDerived(run)?.name ?? 'an effect') + '): ' + step.abilities.map((a) => a.span.text).join(' ') });
  }
  return 'next';
}

export function designate(run: Run, step: StepOf<'designate'>): Out {
  const { state } = run;
  if (step.as === 'plotted') {
    const cards = objectsOf(run, step.what);
    for (const id of cards) becomePlotted(state, id);
    speakOf(run, step.what, cards);
    return 'next';
  }
  const ids = objectsOf(run, step.what).filter((id) => getObject(state, id).zone === 'battlefield');
  for (const id of ids) {
    const o = getObject(state, id);
    if (step.off) {
      // CR 723.3b: it is not prepared any more.
      if ((o.designations ?? []).includes(step.as)) {
        o.designations = (o.designations ?? []).filter((x) => x !== step.as);
        if (step.as === 'suspected') unsuspect(state, id);
        emit(state, 'public', { k: 'note', text: chars(state, run.lib, id).name + ' is no longer ' + step.as + '.' });
      }
      continue;
    }
    if ((o.designations ?? []).includes(step.as) || (step.as === 'suspected' && objectCant(state, run.lib, id, 'becomeSuspected'))) continue;
    // CR 723.3a: only a permanent with a prepare spell can become prepared.
    if (step.as === 'prepared' && !copiableValuesOf(state, run.lib, o)?.inset) continue;
    o.designations = [...(o.designations ?? []), step.as];
    if (step.as === 'suspected') addEffect(run, '6', [id], { k: 'addAbilities', abilities: suspectedAbilities() }, 'permanent');
    if (step.as === 'renowned') noteActed(state, id, 'becomesRenowned');
    if (step.as === 'saddled') noteActed(state, id, 'saddled');
    if (step.as === 'solved') emit(state, 'public', { k: 'did', act: 'solvesCase', seat: o.controller });
    if (step.as === 'monstrous') emit(state, 'public', { k: 'monstrous', obj: id, ...(typeof run.st.x === 'number' ? { x: run.st.x } : {}) });
    else emit(state, 'public', { k: 'note', text: (step.as === 'prepared' && !o.status.faceDown ? chars(state, run.lib, id).name : ids.length === 1 && id === run.self ? sourceDerived(run)?.name ?? 'It' : 'A permanent') + ' is now ' + step.as.replace('level', 'level ') + '.', ...(/^level\d+$/.test(step.as) ? { level: { obj: id, n: Number(step.as.slice(5)) } } : {}) });
  }
  speakOf(run, step.what, ids);
  return 'next';
}
