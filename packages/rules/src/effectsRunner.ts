// The door from the mana code to the executor of effects (effects.ts), which itself needs the mana
// code: effects.ts puts its driver here as it is loaded, so that neither file imports the other in a
// circle while modules are still being set up. This file imports nothing that runs.
import type { CardLibrary } from './library.js';
import type { GameState, TaskOf } from './state.js';

type Runner = (state: GameState, lib: CardLibrary, t: TaskOf<'resolveTop'>) => void;
const held: { run: Runner | null } = { run: null };

export const setEffectsRunner = (run: Runner): void => { held.run = run; };
export const effectsRunner: Runner = (state, lib, t) => {
  if (held.run === null) throw new Error('effectsRunner: effects.ts was not loaded');
  held.run(state, lib, t);
};
