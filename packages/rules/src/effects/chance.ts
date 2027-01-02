// Dice and values chosen as an effect resolves (CR 706, 608.2d). Every roll comes from the seeded
// generator in the state (rng.ts) and is an event everyone sees; what the card does with the
// result or with the choice is the "if" instructions that follow (the 'rolled' and 'chosenValue' bindings).
import type { Color } from '@proxytable/shared';
import { makePrompt } from '../agenda.js';
import { namesToOffer, rememberColor, rememberName, rememberType, rememberWord, typesToOffer } from '../enterChoice.js';
import { nameKindText } from '../text/grammar/searchTheirs.js';
import { chosenWords, typeWord } from '../chosen.js';
import { allChars } from '../characteristics.js';
import { COLORS, hasSubtype, isPlaying } from '../state.js';
import type { Derived, Seat } from '../state.js';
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
export function rollDice(run: Run, sides: number, n: number, by = 0, best = false): number[] {
  const { state } = run;
  const kept = Array.from({ length: n }, () => nextInt(state, sides) + 1);
  if (n > 0) for (const { rule, src } of ruleBoard(state, run.lib).mods) {
    if (rule.k !== 'extraDie' || src.controller !== run.you) continue;
    kept.push(nextInt(state, sides) + 1);
    const lowest = Math.min(...kept);
    kept.splice(kept.lastIndexOf(lowest), 1);
    emit(state, 'public', { k: 'note', text: src.name + ': one more die is rolled, and a ' + lowest + ' is ignored.' });
  }
  // "Ignore the lower roll": that one never happened (CR 706.6).
  if (best && kept.length > 1) {
    const top = Math.max(...kept);
    emit(state, 'public', { k: 'note', text: 'Rolled ' + kept.join(' and ') + ': the ' + top + ' counts.' });
    kept.splice(0, kept.length, top);
  }
  // CR 706.2: the result is what the die shows with what is added to it or taken from it.
  if (by !== 0) {
    emit(state, 'public', { k: 'note', text: 'The die shows ' + kept.join(', ') + '; ' + (by > 0 ? by + ' is added.' : -by + ' is subtracted.') });
    for (const [k, x] of kept.entries()) kept[k] = x + by;
  }
  for (const result of kept) emit(state, 'public', { k: 'roll', seat: run.you, sides, result, ...(by !== 0 ? { natural: result - by } : {}) });
  return kept;
}

/** "Each player chooses a creature type", "a color", in turn order and for all to see (CR 101.4); then the objects those choices single out are "it" (StepIR eachNames). */
export function eachNames(run: Run, step: StepOf<'eachNames'>, answers: Answer[] | null): Out {
  const { state, lib } = run;
  const types = typesToOffer(state, lib);
  // One after the other, each choice told before the next player is asked: they may go by it (CR 101.4).
  const kept = (run.memo.scr ?? { seats: players(run, 'eachPlayer'), said: [] }) as { seats: Seat[]; said: [Seat, string][] };
  const said = [...kept.said];
  let left = [...kept.seats];
  const asked = left[0];
  if (answers && asked !== undefined) {
    const a = answers[0];
    left = left.slice(1);
    // One who left the game meanwhile chose nothing (CR 800.4a).
    if (isPlaying(state, asked)) {
      const word = a?.k === 'chooseColor' ? a.color : a?.k === 'chooseType' && a.type.trim() !== '' ? typeWord(a.type) : step.of === 'color' ? 'W' : types.fallback;
      said.push([asked, word]);
      emit(state, 'public', { k: 'choice', seat: asked, text: step.of === 'color' ? chosenWords({ color: word as Color }) : word });
    }
  }
  left = left.filter((seat) => isPlaying(state, seat));
  const seat = left[0];
  if (seat !== undefined) {
    run.memo.scr = { seats: left, said };
    return askFor(run, makePrompt(state, {
      seat, for: run.obj.id, ...(step.of === 'color'
        ? { title: 'choosing a color', body: { k: 'chooseColor' as const, options: [...COLORS], text: 'Choose a color.' }, default: { k: 'chooseColor' as const, color: 'W' as const } }
        : { title: 'choosing a creature type', body: { k: 'chooseType' as const, options: types.options, free: true, text: 'Choose a creature type (one shown, or type any other).' }, default: { k: 'chooseType' as const, type: types.fallback } }),
    }));
  }
  const ofThem = (d: Derived): boolean => said.some(([, type]) => hasSubtype(d, type));
  run.memo.them = (step.take === 'cardsOfThem' ? allChars(state, lib, 'graveyard').filter((d) => d.types.includes('creature') && ofThem(d))
    : step.take === 'creaturesOfNone' ? allChars(state, lib, 'battlefield').filter((d) => d.types.includes('creature') && !ofThem(d))
      : allChars(state, lib, 'battlefield').filter((d) => d.colors.length > 0 && !(d.colors.length === 1 && d.colors[0] === said.find(([who]) => who === d.controller)?.[1]))).map((d) => d.id);
  return 'next';
}

export function roll(run: Run, step: StepOf<'roll'>, answers: Answer[] | null = null): Out {
  const { state } = run;
  const settle = (result: number): 'next' => {
    run.st.bindings.rolled = { n: result };
    // "The result is greater than the damage dealt": what "that much" was before.
    if (run.st.bindings.amount && JSON.stringify(run.memo.q).includes('"beforeRoll"')) run.st.bindings.beforeRoll = run.st.bindings.amount;
    // "That much", "that many" right after a roll is the result: the number said last.
    run.st.bindings.amount = { n: result };
    return 'next';
  };
  if (!Number.isInteger(step.sides) || step.sides < 1 || step.sides > MAX_SIDES) return MANUAL('Roll the die (the engine has no die with ' + step.sides + ' sides).');
  if (step.keep === 'choose') {
    // "Roll two d8 and choose one result" (CR 706.2, 608.2d): both are rolled in front of everyone, then one is picked.
    const had = run.memo.scr as { dice?: number[] } | null;
    const dice = Array.isArray(had?.dice) ? had.dice : rollDice(run, step.sides, 2);
    const [a = 1, b = 1] = dice;
    if (!answers && a !== b) {
      run.memo.scr = { dice };
      return askFor(run, makePrompt(state, {
        seat: run.you, for: run.obj.id, title: 'choosing one of two results',
        body: { k: 'modes', min: 1, max: 1, texts: dice.map((d, i) => d + ' (the other result is ' + dice[1 - i] + ')') }, default: { k: 'modes', modes: [0] },
      }));
    }
    const second = answers?.[0]?.k === 'modes' && answers[0].modes[0] === 1;
    run.memo.scr = null;
    run.st.bindings.rolledOther = { n: second ? a : b };
    if (a !== b) emit(state, 'public', { k: 'choice', seat: run.you, text: String(second ? b : a) });
    return settle(second ? b : a);
  }
  const [plus, minus] = [step.add, step.subtract].map((q) => (q === undefined ? 0 : whole(quantity(run, q))));
  if (plus === null || minus === null || plus === undefined || minus === undefined) return MANUAL('Roll the die (the engine could not work out what is added to it).');
  if (step.n !== undefined && step.keep === undefined) {
    const n = whole(quantity(run, step.n));
    const more = step.more === undefined ? 0 : whole(quantity(run, step.more));
    if (n === null || more === null || n + more > MAX_DICE) return MANUAL('Roll the dice (the engine could not work out how many).');
    const shown = rollDice(run, step.sides, n + more);
    const b = run.st.bindings;
    if (step.total) settle(shown.reduce((a, x) => a + x, 0));
    b.rolledEven = { n: shown.filter((x) => x % 2 === 0).length };
    b.rolledKinds = { n: new Set(shown).size };
    b.rolledOdd = { n: shown.filter((x) => x % 2 !== 0).length };
    // Of the dice rolled now alone: a face the last ones had and these have not was not rolled (CR 706.2).
    for (const name of Object.keys(b)) if (name.startsWith('rolled:')) delete b[name];
    for (let k = 1; k <= Math.max(20, step.sides); k++) { const times = shown.filter((x) => x === k).length; if (times > 0 || k <= 20) b['rolled:' + k] = { n: times }; }
    return 'next';
  }
  // CR 706.1a: one of the numbers from 1 to the number of sides, each as likely as the others.
  return settle(rollDice(run, step.sides, step.keep === 'higher' ? 2 : 1, plus - minus, step.keep === 'higher')[0] as number);
}

/**
 * "Choose a number from 1 to 10", "choose 8 or 24", "choose Blood, Food, or Treasure" (CR 608.2d):
 * the controller chooses as the instruction runs, in front of everyone. With one thing to choose
 * nobody is asked.
 */
export function chooseValue(run: Run, step: StepOf<'chooseValue'>, answers: Answer[] | null): Out {
  const { state } = run;
  const say = (text: string, seat = run.you): void => { emit(state, 'public', { k: 'choice', seat, text }); };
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
  if (step.of === 'creatureType' && step.land) {
    const options = step.options ?? [];
    if (!answers) {
      return askFor(run, makePrompt(state, {
        seat: run.you, for: run.obj.id, title: 'choosing for an effect',
        body: { k: 'chooseType', options: [...options], free: false, text: 'Choose a ' + (step.land === 'basic' ? 'basic ' : '') + 'land type.' }, default: { k: 'chooseType', type: options[0] as string },
      }));
    }
    const a = answers[0];
    const type = a?.k === 'chooseType' && options.includes(a.type) ? a.type : options[0] as string;
    rememberType(state, run.obj.id, type);
    say(type);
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
    // "Target player chooses a card name": that player is asked.
    const chooser = step.who === undefined ? run.you : players(run, step.who)[0];
    if (chooser === undefined) return 'next';
    const { options, fallback } = namesToOffer(state, run.lib, chooser, step.kind);
    if (!answers) {
      return askFor(run, makePrompt(state, {
        seat: chooser, for: run.obj.id, title: 'choosing for an effect',
        body: { k: 'chooseType', options, free: true, text: 'Choose ' + nameKindText(step.kind) + ' (one shown, or type any other).' }, default: { k: 'chooseType', type: fallback },
      }));
    }
    const a = answers[0];
    const name = a && a.k === 'chooseType' && a.type.trim() !== '' ? a.type.trim() : fallback;
    rememberName(state, run.obj.id, name);
    if (step.kept && run.self !== null) rememberName(state, run.self, name);
    if (step.kind) run.memo.nameKind = step.kind;
    say(name, chooser);
    return 'next';
  }
  const options = step.of === 'number' ? (step.values ?? []).map(String) : step.options ?? [];
  if (options.length === 0) return MANUAL('Make the choice the card asks for (the engine could not tell among what).');
  if (step.random && step.of === 'number') {
    const n = step.values?.[nextInt(state, options.length)] ?? 0;
    run.st.bindings.chosenValue = { n };
    run.st.bindings.amount = { n };
    say(String(n));
    return 'next';
  }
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
