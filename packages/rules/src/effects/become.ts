// "Becomes", "loses all abilities", base power and toughness, switching them (CR 613.1d-f, 613.4):
// one instruction makes one continuous effect for each characteristic it changes, each in its own
// layer, all with the same objects and the same duration (CR 611.2a, 611.2c). layers.ts applies them.
import { noteBend } from '../bends.js';
import { emit } from '../events.js';
import { chars } from '../characteristics.js';
import { removeFromCombat } from '../combat.js';
import type { Modification } from '../state.js';
import { getObject } from '../state.js';
import type { Out, Run, StepOf } from './context.js';
import { MANUAL, addEffect, objectsOf, quantity } from './context.js';

export function become(run: Run, step: StepOf<'become'>): Out {
  const { state, lib, memo } = run;
  const all = objectsOf(run, step.what);
  const ids = all.filter((id) => getObject(state, id).zone === 'battlefield');
  if (step.earthbend) noteBend(state, run.you, 'earth');
  if (step.crew) for (const id of ids) emit(state, 'public', { k: 'crewed', obj: id });
  // A spell that "becomes" something (CR 611.2c: the permanent it becomes too) is not followed.
  if (ids.length < all.length && all.some((id) => getObject(state, id).zone === 'stack')) return MANUAL('Change the spell as the text says: the engine only changes permanents.');
  // CR 608.2h: a number the text counts is worked out once, as the instruction runs.
  const mods: { layer: (typeof step.mods)[number]['layer']; modify: Modification }[] = [];
  for (const m of step.mods) {
    let modify = m.modify;
    if (modify.k === 'setPT' || modify.k === 'addPT') {
      const p = modify.power === null ? null : quantity(run, modify.power);
      const t = modify.toughness === null ? null : quantity(run, modify.toughness);
      if ((modify.power !== null && p === null) || (modify.toughness !== null && t === null)) return MANUAL('Change the power and toughness (the engine could not work out the amount).');
      modify = modify.k === 'setPT' ? { k: 'setPT', power: p, toughness: t } : { k: 'addPT', power: p ?? 0, toughness: t ?? 0 };
    }
    mods.push({ layer: m.layer, modify });
  }
  // The parts take rising timestamps in the order written: they are in different layers, or the
  // text's own order is the one meant ("loses all abilities and has flying").
  for (const m of mods) {
    // The counters it has now go on counting: each permanent has its own (state.ts noIncrease).
    if (m.modify.k === 'noIncrease') for (const id of ids) addEffect(run, m.layer, [id], { k: 'noIncrease', counters: { ...getObject(state, id).counters } }, step.dur);
    else addEffect(run, m.layer, ids, m.modify, step.dur);
  }
  // CR 506.4: a permanent that stops being a creature is removed from combat.
  if (state.turn.combat) for (const id of ids) if (!chars(state, lib, id).types.includes('creature')) removeFromCombat(state, id);
  memo.them = ids;
  return 'next';
}
