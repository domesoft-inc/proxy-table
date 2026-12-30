// What the game's generator decides for a spell or ability besides coins and dice: its modes
// ("choose one at random", CR 700.2). Every pick comes from the seeded generator in the state
// (rng.ts) and is an event everyone sees.
import { modeTexts, targetReqs, targetsFor } from './casting.js';
import { emit } from './events.js';
import type { StepIR } from './ir.js';
import type { CardLibrary } from './library.js';
import type { Modal } from './modes.js';
import { onlyModes } from './modes.js';
import { nextInt } from './rng.js';
import type { GameObject, GameState } from './state.js';

/**
 * The modes of "choose one at random" (two: "choose two at random"), picked as the modes would
 * be chosen: as the spell is cast, the ability activated or the triggered ability put on the stack
 * (CR 601.2b, 603.3c). A mode that could not be chosen, because a target it needs is not there
 * (CR 700.2a-b), is left out of the draw; when none can be chosen the draw is among them all, and
 * the rules about a missing target then say what becomes of the spell or ability.
 */
export function randomModes(state: GameState, lib: CardLibrary, obj: GameObject, steps: readonly StepIR[], modal: Modal): number[] {
  const all = modal.modes.map((_m, i) => i);
  const there = (mode: number): boolean => targetReqs(steps, onlyModes(steps, modal, [mode])).every((req) => targetsFor(state, lib, obj, req));
  const able = all.filter(there);
  const from = able.length > 0 ? able : all;
  const want = Math.min(Math.max(1, modal.min), from.length);
  const picked: number[] = [];
  while (picked.length < want) {
    const [mode] = from.splice(nextInt(state, from.length), 1);
    if (mode !== undefined) picked.push(mode);
  }
  picked.sort((a, b) => a - b);
  const texts = modeTexts(state, lib, obj, modal);
  for (const mode of picked) emit(state, 'public', { k: 'random', seat: obj.controller, what: 'mode', obj: obj.id, text: texts[mode] ?? 'mode ' + (mode + 1) });
  return picked;
}
