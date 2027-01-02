// "~ becomes a copy of that card until end of turn" (CR 707.2, 707.9, 613.1a): a continuous effect
// of layer 1 on the permanent, with the copiable values of what it copies fixed as the effect
// begins (CR 707.2c). While it lasts the permanent has those values and none of its own: its name,
// types, power and toughness and abilities are the copied ones. Counters, damage, being tapped
// and who controls it are not copiable and stay (CR 707.2).
import { clone } from '../clone.js';
import { withExceptions } from '../copies.js';
import { copiableValuesOf } from '../copyValues.js';
import type { AbilityIR, StepIR } from '../ir.js';
import { printedName } from '../library.js';
import type { CopiableValues, GameObject } from '../state.js';
import { findObject } from '../state.js';
import type { Out, Run } from './context.js';
import { MANUAL, addEffect, objectsOf } from './context.js';
import { collect } from '../triggers.js';

/**
 * What "it" was, when it has changed zones since: the card it is now, whose face says what it was
 * (CR 608.2h). 'lost': it was there and is nothing now (a token that left, CR 111.7), or it was
 * not what its card says as it left (it was a copy of something else, or showed its other face:
 * CR 707.2, 712.8), so what it was is not known any more.
 */
function movedCard(run: Run, step: Extract<StepIR, { op: 'becomeCopy' }>): GameObject | 'lost' | undefined {
  const b = step.of.t === 'it' ? run.st.bindings.it : undefined;
  const gone = b && 'obj' in b ? b.obj : run.memo.them.find((id) => findObject(run.state, id) === undefined);
  if (gone === undefined) return undefined;
  for (let i = run.state.events.length - 1; i >= 0; i--) {
    const e = run.state.events[i]?.e;
    if (e && e.k === 'zone' && e.old === gone) {
      const now = e.new === null ? undefined : findObject(run.state, e.new);
      if (!now) return 'lost';
      // The engine keeps no copiable values of an object that is gone (CR 608.2h), only that they
      // were not its card's own as it left: a copy effect applied to it (zones.ts notes that, also
      // for a copy that kept its own name and happened to cost the same, CR 707.9b), it was face
      // down (CR 708.2) or it showed another face than its card shows now (CR 712.8). The card's
      // own values must not stand in for them.
      if (e.lki.copied === true || e.lki.faceDown || e.lki.face !== now.face) return 'lost';
      // And whatever else made its name or mana cost another's: only copiable values hold those.
      const own = copiableValuesOf(run.state, run.lib, now);
      if (own !== null && (own.name !== e.lki.name || JSON.stringify(own.manaCost) !== JSON.stringify(e.lki.manaCost))) return 'lost';
      return now;
    }
  }
  return undefined;
}

export function becomeCopy(run: Run, step: Extract<StepIR, { op: 'becomeCopy' }>): Out {
  const { state, lib } = run;
  const mine = objectsOf(run, step.what).filter((id) => findObject(state, id)?.zone === 'battlefield');
  if (mine.length === 0) return 'next';
  const { copied } = run.memo;
  if (step.noted && copied) {
    // What has happened before it became the copy it did not see as one (CR 603.2, 603.10a).
    collect(state, lib);
    for (const target of mine) addEffect(run, '1', [target], { k: 'copy', values: clone(copied) }, step.dur);
    run.memo.them = mine;
    return 'next';
  }
  const id = objectsOf(run, step.of).find((x) => findObject(state, x) !== undefined);
  // "If you do" after a search that found nothing: there is no card to copy, and what the ability
  // was told of before the search (the creature that entered or died) is not "that card".
  const model = id !== undefined ? findObject(state, id) : step.ifFound ? undefined : movedCard(run, step);
  // What it was to copy has ceased to be: the engine keeps no copiable values of an object that is
  // gone, so the players say what it becomes rather than nothing happening (CR 608.2h).
  if (model === 'lost') return MANUAL('It becomes a copy of something that has left the battlefield (the engine no longer knows what that was): set what it is by hand.');
  // Nothing to copy: the search found no card ("if you do"), or nothing was spoken of.
  if (!model) return 'next';
  // A card in a hidden zone, or a card face down, is not something everybody can see the values of.
  if (model.kind !== 'card' && model.kind !== 'token') return 'next';
  const seen = copiableValuesOf(state, lib, model);
  if (seen === null) return MANUAL('It becomes a copy (the engine cannot tell of what).');
  for (const target of mine) {
    let values: CopiableValues | null = step.except ? withExceptions(seen, step.except.mods) : (clone(seen) as CopiableValues);
    if (values === null) return MANUAL('It becomes a copy, with the exceptions the card states.');
    if (step.keepAbility && run.st.ability) values = withExceptions(values, [{ k: 'addAbilities', abilities: [run.st.ability as AbilityIR] }]);
    if (values === null) return MANUAL('It becomes a copy, and keeps this ability.');
    if (step.keepName) {
      // "Except its name is ~": the name it has by itself (CR 707.9b).
      const own = printedName(state, lib, findObject(state, target) as GameObject);
      if (own === null) return MANUAL('It becomes a copy, but keeps its own name.');
      values = { ...values, name: own, ...(values.room === undefined ? {} : { ownName: own }) };
    }
    addEffect(run, '1', [target], { k: 'copy', values }, step.dur);
  }
  // "... It gains haste until end of turn": "it" from here on is what became the copy.
  run.memo.them = mine;
  return 'next';
}
