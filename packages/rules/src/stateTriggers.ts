// State triggers (CR 603.8): "When you control no Islands, sacrifice ~", "When ~ has no time
// counters on it, ...". Such an ability triggers as soon as the state it watches for is true, and
// does not trigger again while it is waiting to go on the stack or is on it; once it has resolved,
// been countered or otherwise left the stack it triggers again if the state is still true.
// priority.advance asks here each time it has checked state-based actions and collected the
// triggers of events, which is each time a player would receive priority (CR 603.3b).
import { allChars } from './characteristics.js';
import { clone } from './clone.js';
import { emblemChars } from './emblems.js';
import type { AbilityIR } from './ir.js';
import type { CardLibrary } from './library.js';
import { printedValues } from './library.js';
import { newId } from './rng.js';
import type { Derived, GameState, ObjId } from './state.js';
import { isPlaying, objectsIn } from './state.js';
import { condition } from './triggers.js';

/** Whether a list of abilities holds a state trigger anywhere, also inside an ability it grants; remembered for the frozen lists of the library. */
const MENTIONS = new WeakMap<readonly AbilityIR[], boolean>();
function mentions(abilities: readonly AbilityIR[]): boolean {
  let known = MENTIONS.get(abilities);
  if (known === undefined) {
    known = abilities.length > 0 && JSON.stringify(abilities).includes('"ev":"state"');
    MENTIONS.set(abilities, known);
  }
  return known;
}

const isStateTrigger = (a: AbilityIR | null): boolean => a !== null && a.kind === 'triggered' && a.when.ev === 'state';

/** Whether this ability of this source is waiting or on the stack already (CR 603.8). */
function busy(state: GameState, source: ObjId, index: number): boolean {
  if (state.pendingTriggers.some((t) => t.source === source && t.abilityIndex === index && isStateTrigger(t.ability))) return true;
  return objectsIn(state, 'stack').some((o) => o.stack !== null && o.stack.source === source && o.stack.abilityIndex === index && isStateTrigger(o.stack.ability));
}

/** The table said no to the win or loss of this state trigger: it waits until its state has ended once. */
export function refuseState(state: GameState, source: ObjId, ability: number): void {
  state.refusedStates = [...(state.refusedStates ?? []).filter((r) => state.objects[r.source] !== undefined && !(r.source === source && r.ability === ability)), { source, ability }];
}

/** Adds the state triggers whose state is true now to state.pendingTriggers; returns how many. */
export function collectStateTriggers(state: GameState, lib: CardLibrary): number {
  if (state.result !== null) return 0;
  let added = 0;
  const look = (d: Derived): void => {
    d.abilities.forEach((entry, index) => {
      const ir = entry.ir;
      if (ir.kind !== 'triggered' || ir.when.ev !== 'state' || !ir.when.cond) return;
      if (!isPlaying(state, d.controller) || busy(state, d.id, index)) return;
      const ctx = { controller: d.controller, source: d.id, lib };
      // Only a state the engine can tell is true triggers; one it cannot tell is never guessed.
      const holds = condition(state, lib, ir.when.cond, ctx);
      if (state.refusedStates?.some((r) => r.source === d.id && r.ability === index)) {
        if (holds !== false) return;
        const left = state.refusedStates.filter((r) => !(r.source === d.id && r.ability === index));
        if (left.length > 0) state.refusedStates = left; else delete state.refusedStates;
      }
      if (holds !== true) return;
      if (ir.ifCond && condition(state, lib, ir.ifCond, ctx) === false) return;
      state.pendingTriggers.push({
        id: newId(state, 't', (id) => state.pendingTriggers.some((t) => t.id === id)),
        controller: d.controller, source: d.id, sourceLki: clone(d), abilityIndex: index, ability: clone(ir),
        delayed: null, builtin: null, event: state.eventSeq, confidence: ir.conf, text: ir.span.text,
        // "sacrifice it": in a state trigger "it" is the source.
        bindings: { it: { obj: d.id } },
      });
      added += 1;
    });
  };
  // Cheap way out: most boards have no such ability at all, printed or given by another's words.
  const maybe = state.zones.battlefield.some((id) => {
    const o = state.objects[id];
    const v = o ? printedValues(state, lib, o) : null;
    return v !== null && mentions(v.abilities);
  }) || state.effects.some((e) => e.modify.k === 'addAbilities' && mentions(e.modify.abilities));
  if (maybe) for (const d of allChars(state, lib, 'battlefield')) if (d.abilities.some((a) => isStateTrigger(a.ir))) look(d);
  for (const d of emblemChars(state, lib)) look(d);
  return added;
}
