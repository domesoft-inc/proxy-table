// Dice and values chosen as an effect resolves (CR 706, 608.2d). Every roll comes from the seeded
// generator in the state (rng.ts) and is an event everyone sees; what the card does with the
// result or with the choice is the "if" instructions that follow (the 'rolled' and 'chosenValue' bindings).
import type { Color } from '@proxytable/shared';
import { makePrompt } from '../agenda.js';
import { namesToOffer, rememberColor, rememberName, rememberType, rememberWord, typesToOffer } from '../enterChoice.js';
import { nameKindText } from '../text/grammar/searchTheirs.js';
import { chosenWords, typeWord } from '../chosen.js';
import { allChars } from '../characteristics.js';
import { COLORS, hasSubtype } from '../state.js';
import type { Derived } from '../state.js';
import { emit } from '../events.js';
import type { Answer } from '../prompts.js';
import { nextInt } from '../rng.js';
import { ruleBoard } from '../rules.js';
import type { Out, Run, StepOf } from './context.js';
import { MANUAL, askFor, players, quantity, whole } from './context.js';
import { commanderValues } from '../statics.js';

/** The most sides a die may have: far more than any card asks for, and well inside what the generator draws from. */
export const MAX_SIDES = 1000;
/** The most dice one instruction rolls: each is a line in the log. */
const MAX_DICE = 100;

/**
 * So many dice rolled, with one more for each "roll that many dice plus one and ignore the lowest roll" of the player
 * (CR 706.6, 616.1: one after the other). An ignored roll never happened: it is told in words, and is no roll event.
 */
function rolled(run: Run, sides: number, n: number): number[] {
  const { state } = run;
  const kept = Array.from({ length: n }, () => nextInt(state, sides) + 1);
  if (n > 0) for (const { rule, src } of ruleBoard(state, run.lib).mods) {
    if (rule.k !== 'extraDie' || src.controller !== run.you) continue;
    kept.push(nextInt(state, sides) + 1);
    const lowest = Math.min(...kept);
    kept.splice(kept.lastIndexOf(lowest), 1);
    emit(state, 'public', { k: 'note', text: src.name + ': one more die is rolled, and a ' + lowest + ' is ignored.' });
  }
  for (const result of kept) emit(state, 'public', { k: 'roll', seat: run.you, sides, result });
  return kept;
}

/** "Each player chooses a creature type", "a color", in turn order and for all to see (CR 101.4); then the objects those choices single out are "it" (StepIR eachNames). */
export function eachNames(run: Run, step: StepOf<'eachNames'>, answers: Answer[] | null): Out {
  const { state, lib } = run;
  const seats = players(run, 'eachPlayer');
  const types = typesToOffer(state, lib);
  if (!answers) {
    return askFor(run, seats.map((seat) => makePrompt(state, {
      seat, for: run.obj.id, ...(step.of === 'color'
        ? { title: 'choosing a color', body: { k: 'chooseColor' as const, options: [...COLORS], text: 'Choose a color.' }, default: { k: 'chooseColor' as const, color: 'W' as const } }
        : { title: 'choosing a creature type', body: { k: 'chooseType' as const, options: types.options, free: true, text: 'Choose a creature type (one shown, or type any other).' }, default: { k: 'chooseType' as const, type: types.fallback } }),
    })));
  }
  const said = seats.map((_s, i) => { const a = answers[i]; return a?.k === 'chooseColor' ? a.color : a?.k === 'chooseType' && a.type.trim() !== '' ? typeWord(a.type) : step.of === 'color' ? 'W' : types.fallback; });
  seats.forEach((seat, i) => emit(state, 'public', { k: 'choice', seat, text: step.of === 'color' ? chosenWords({ color: said[i] as Color }) : said[i] as string }));
  const ofThem = (d: Derived): boolean => said.some((type) => hasSubtype(d, type));
  run.memo.them = (step.take === 'cardsOfThem' ? allChars(state, lib, 'graveyard').filter((d) => d.types.includes('creature') && ofThem(d))
    : step.take === 'creaturesOfNone' ? allChars(state, lib, 'battlefield').filter((d) => d.types.includes('creature') && !ofThem(d))
      : allChars(state, lib, 'battlefield').filter((d) => d.colors.length > 0 && !(d.colors.length === 1 && d.colors[0] === said[seats.indexOf(d.controller)]))).map((d) => d.id);
  return 'next';
}

export function roll(run: Run, step: StepOf<'roll'>): Out {
  const { state } = run;
  if (!Number.isInteger(step.sides) || step.sides < 1 || step.sides > MAX_SIDES) return MANUAL('Roll the die (the engine has no die with ' + step.sides + ' sides).');
  if (step.n !== undefined) {
    const n = whole(quantity(run, step.n));
    const more = step.more === undefined ? 0 : whole(quantity(run, step.more));
    if (n === null || more === null || n + more > MAX_DICE) return MANUAL('Roll the dice (the engine could not work out how many).');
    const shown = rolled(run, step.sides, n + more);
    const b = run.st.bindings;
    b.rolledEven = { n: shown.filter((x) => x % 2 === 0).length };
    b.rolledOdd = { n: shown.filter((x) => x % 2 !== 0).length };
    // Of the dice rolled now alone: a face the last ones had and these have not was not rolled (CR 706.2).
    for (const name of Object.keys(b)) if (name.startsWith('rolled:')) delete b[name];
    for (let k = 1; k <= Math.max(20, step.sides); k++) { const times = shown.filter((x) => x === k).length; if (times > 0 || k <= 20) b['rolled:' + k] = { n: times }; }
    return 'next';
  }
  // CR 706.1a: one of the numbers from 1 to the number of sides, each as likely as the others.
  const result = rolled(run, step.sides, 1)[0] as number;
  run.st.bindings.rolled = { n: result };
  // "That much", "that many" right after a roll is the result: the number said last.
  run.st.bindings.amount = { n: result };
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
  if (step.commanders) {
    // The greatest first: it is the one taken when nobody answers. With none there it is 0.
    const values = [...new Set(commanderValues(state, run.lib, run.you, true))].sort((a, b) => b - a);
    return chooseValue(run, { op: 'chooseValue', of: 'number', values: values.length > 0 ? values : [0] }, answers);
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
  if (step.of === 'creatureType') {
    const { options, fallback } = typesToOffer(state, run.lib);
    if (!answers) {
      return askFor(run, makePrompt(state, {
        seat: run.you, for: run.obj.id, title: 'choosing for an effect',
        body: { k: 'chooseType', options, free: true, text: 'Choose a creature type (one shown, or type any other).' }, default: { k: 'chooseType', type: fallback },
      }));
    }
    const a = answers[0];
    const type = a && a.k === 'chooseType' && a.type.trim() !== '' ? a.type : fallback;
    rememberType(state, run.obj.id, type);
    say(type);
    return 'next';
  }
  if (step.of === 'color') {
    if (!answers) {
      return askFor(run, makePrompt(state, {
        seat: run.you, for: run.obj.id, title: 'choosing a color', body: { k: 'chooseColor', options: [...COLORS], text: 'Choose a color.' }, default: { k: 'chooseColor', color: 'W' },
      }));
    }
    const a = answers[0];
    const color = a?.k === 'chooseColor' ? a.color : 'W';
    rememberColor(state, run.obj.id, color);
    say(chosenWords({ color }));
    return 'next';
  }
  if (step.of === 'cardName') {
    const { options, fallback } = namesToOffer(state, run.lib, run.you, step.kind);
    if (!answers) {
      return askFor(run, makePrompt(state, {
        seat: run.you, for: run.obj.id, title: 'choosing for an effect',
        body: { k: 'chooseType', options, free: true, text: 'Choose ' + nameKindText(step.kind) + ' (one shown, or type any other).' }, default: { k: 'chooseType', type: fallback },
      }));
    }
    const a = answers[0];
    const name = a && a.k === 'chooseType' && a.type.trim() !== '' ? a.type.trim() : fallback;
    rememberName(state, run.obj.id, name);
    if (step.kind) run.memo.nameKind = step.kind;
    say(name);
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
