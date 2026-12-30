// Dice and values chosen as an effect resolves (CR 706, 608.2d). Every roll comes from the seeded
// generator in the state (rng.ts) and is an event everyone sees; what the card does with the
// result or with the choice is the "if" instructions that follow (the 'rolled' and 'chosenValue' bindings).
import { isCreatureType } from '../creatureTypes.js';
import { allChars } from '../characteristics.js';
import { writeChosen } from '../chosen.js';
import { makePrompt } from '../agenda.js';
import { rememberWord } from '../enterChoice.js';
import { emit } from '../events.js';
import type { Answer } from '../prompts.js';
import { nextInt } from '../rng.js';
import type { Out, Run, StepOf } from './context.js';
import { MANUAL, askFor } from './context.js';

/** The most sides a die may have: far more than any card asks for, and well inside what the generator draws from. */
export const MAX_SIDES = 1000;

export function roll(run: Run, step: StepOf<'roll'>): Out {
  const { state } = run;
  if (!Number.isInteger(step.sides) || step.sides < 1 || step.sides > MAX_SIDES) return MANUAL('Roll the die (the engine has no die with ' + step.sides + ' sides).');
  // CR 706.1a: one of the numbers from 1 to the number of sides, each as likely as the others.
  const result = nextInt(state, step.sides) + 1;
  run.st.bindings.rolled = { n: result };
  // "That much", "that many" right after a roll is the result: the number said last.
  run.st.bindings.amount = { n: result };
  emit(state, 'public', { k: 'roll', seat: run.you, sides: step.sides, result });
  return 'next';
}

/**
 * "Choose a number from 1 to 10", "choose 8 or 24", "choose Blood, Food, or Treasure" (CR 608.2d):
 * the controller chooses as the instruction runs, in front of everyone. With one thing to choose
 * nobody is asked.
 */
export function chooseValue(run: Run, step: StepOf<'chooseValue'>, answers: Answer[] | null): Out {
  const { state } = run;
  const say = (text: string): void => { emit(state, 'public', { k: 'choice', seat: run.you, text }); };
  if (step.of === 'creatureType') {
    // Kept on the spell, where "of the chosen type" looks. A permanent may already hold a choice made as it entered: by hand there.
    if (run.self !== run.obj.id) return MANUAL('Choose a creature type.');
    if (!answers) {
      const seen = [...new Set(allChars(state, run.lib, 'battlefield').filter((d) => !d.faceDown && d.types.includes('creature')).flatMap((d) => d.subtypes.filter(isCreatureType)))].sort((a, b) => a.localeCompare(b));
      return askFor(run, makePrompt(state, {
        seat: run.you, for: run.obj.id, title: 'choosing a creature type',
        body: { k: 'chooseType', options: seen.slice(0, 60), free: true, text: 'Choose a creature type (one shown, or type any other).' }, default: { k: 'chooseType', type: seen[0] ?? 'Human' },
      }));
    }
    const a = answers[0];
    const type = a && a.k === 'chooseType' ? a.type.trim() : '';
    if (type === '') return MANUAL('Choose a creature type.');
    writeChosen(run.obj, { types: [type.charAt(0).toUpperCase() + type.slice(1).toLowerCase()] });
    say(type);
    return 'next';
  }
  if (step.of === 'number' && step.values === undefined) {
    const min = step.min ?? 0;
    const max = step.max ?? min;
    if (max < min) return MANUAL('Choose a number (the engine could not tell from which).');
    if (!answers && max > min) {
      return askFor(run, makePrompt(state, {
        seat: run.you, for: run.obj.id, title: 'choosing a number',
        body: { k: 'chooseNumber', min, max, text: 'Choose a number from ' + min + ' to ' + max + '.' }, default: { k: 'chooseNumber', n: min },
      }));
    }
    const a = answers?.[0];
    const n = a && a.k === 'chooseNumber' ? Math.max(min, Math.min(max, Math.floor(a.n))) : min;
    run.st.bindings.chosenValue = { n };
    run.st.bindings.amount = { n };
    say(String(n));
    return 'next';
  }
  const options = step.of === 'number' ? (step.values ?? []).map(String) : step.options ?? [];
  if (options.length === 0) return MANUAL('Make the choice the card asks for (the engine could not tell among what).');
  if (!answers && options.length > 1) {
    return askFor(run, makePrompt(state, {
      seat: run.you, for: run.obj.id, title: 'choosing for an effect',
      body: { k: 'chooseType', options: [...options], free: false, text: 'Choose one.' }, default: { k: 'chooseType', type: options[0] as string },
    }));
  }
  const a = answers?.[0];
  const at = Math.max(0, a && a.k === 'chooseType' ? options.indexOf(a.type) : 0);
  // A number chosen from a list is that number; a word is its place in the list.
  run.st.bindings.chosenValue = { n: step.of === 'number' ? (step.values?.[at] ?? 0) : at };
  if (step.of === 'number') run.st.bindings.amount = { n: step.values?.[at] ?? 0 };
  // "When ~ enters, choose Dawn or Dusk.": the source remembers the word (enterChoice.ts).
  if (step.of === 'word' && step.remember) rememberWord(state, run.lib, run.self, options[at] as string);
  say(options[at] as string);
  return 'next';
}
