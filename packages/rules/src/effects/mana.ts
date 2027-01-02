// Adding mana (CR 106).
import { craftedWith } from '../linked.js';
import { noteBend } from '../bends.js';
import { devotion } from '../statics.js';
import type { Color } from '@proxytable/shared';
import { makePrompt } from '../agenda.js';
import { allChars, chars } from '../characteristics.js';
import { tappedFor } from '../tapMade.js';
import { chosenFor } from '../chosen.js';
import { clone } from '../clone.js';
import { colorsOf, isAmongMana, isLandsMana, landsCouldProduce } from '../couldProduce.js';
import { emit } from '../events.js';
import type { StepIR } from '../ir.js';
import { findDef } from '../library.js';
import { matchesObjectFilter } from '../layers.js';
import { addMana, restrictionWith } from '../mana.js';
import type { Answer } from '../prompts.js';
import type { ManaType } from '../state.js';
import { COLORS, MAX_POOL, turnLog } from '../state.js';
import type { Out, Run } from './context.js';
import { MANUAL, askFor, derivedOf, filterEnv, players, quantity, whole } from './context.js';

// --- mana ------------------------------------------------------------------------------------

export function mana(run: Run, step: Extract<StepIR, { op: 'addMana' }>, answers: Answer[] | null): Out {
  const { state } = run;
  const all = whole(quantity(run, step.n));
  // Each mana is a thing of its own, which every view carries: a pool is only filled so far.
  const n = all === null ? null : Math.min(all, MAX_POOL);
  if (n === null) return MANUAL('Add the mana (the engine could not work out how much).');
  let options: ManaType[][];
  if (step.choices === 'anyColor') options = COLORS.map((c) => [c]);
  else if (step.choices === 'chosenColor') {
    // The colour chosen for the source as it entered (chosen.ts); with none chosen there is no mana to add (CR 106.5).
    const from = chosenFor(state, run.self, run.st.sourceLki);
    const color = (step.noted ? from.noted : from.color) as ManaType | undefined;
    options = [...(step.or ?? []).map((c) => [...c] as ManaType[]), ...(color === undefined ? [] : [[color] as ManaType[]])];
  }
  else if (step.choices === 'devotionColor') options = COLORS.map((c) => Array.from({ length: Math.min(devotion(state, run.lib, run.you, c), MAX_POOL) }, (): ManaType => c)).filter((m) => m.length > 0);
  else if (step.choices === 'commanderIdentity') {
    const colors = new Set<Color>();
    for (const card of Object.values(state.cards)) if (card.commander && card.owner === run.you) for (const c of findDef(run.lib, card.def)?.colorIdentity ?? []) colors.add(c);
    options = COLORS.filter((c) => colors.has(c)).map((c) => [c]);
  } else if (isAmongMana(step.choices) && step.choices.ofIt) options = (derivedOf(run, { t: 'it' })?.colors ?? []).map((m) => [m]);
  else if (isAmongMana(step.choices)) options = colorsOf(state, run.lib, run.you, step.choices, run.self).map((m) => [m]);
  else if (typeof step.choices === 'object' && 'eachColorAmong' in step.choices) {
    const f = step.choices.eachColorAmong;
    const seen = new Set((f.linkedTo !== undefined ? craftedWith(state, run.lib, run.self, f) : allChars(state, run.lib, 'battlefield').filter((d) => matchesObjectFilter(state, f, d, run.you, run.self, filterEnv(run)))).flatMap((d) => d.colors));
    options = seen.size === 0 ? [] : [COLORS.filter((c) => seen.has(c))];
  } else if (isLandsMana(step.choices)) options = landsCouldProduce(state, run.lib, run.you, step.choices).map((m) => [m]);
  else options = step.choices.map((c) => [...c] as ManaType[]);
  // No colour to choose from (CR 106.5) or an amount of nothing: no mana, and that is what the text says.
  if (options.length === 0 || n === 0) return 'next';
  let to = run.you;
  if (step.who) { const whom = players(run, step.who, step.whoRef)[0]; if (whom === undefined) return 'next'; to = whom; }
  // While paying, only the payer's own pool is any use, so there is nothing to ask.
  if (step.toChosen && state.casting === null) {
    const seats = state.players.filter((p) => p.status === 'playing').map((p) => p.seat);
    const a = answers?.[0];
    if (!a) return askFor(run, makePrompt(state, { seat: run.you, for: run.obj.id, title: 'choosing who gets the mana', body: { k: 'choosePlayer', options: seats, text: 'Which player adds the mana?' }, default: { k: 'choosePlayer', seat: run.you } }));
    if (a.k === 'choosePlayer' && seats.includes(a.seat)) to = a.seat;
  }
  const add = (said: ManaType[]): Out => {
    // "It produces three times as much of that mana instead" (CR 106.12b): of a mana ability with {T} in its cost.
    const tapped = run.st.ability?.kind === 'activated' && run.st.ability.mana && run.st.ability.cost.tap;
    // (One sacrificed to pay for it was tapped for it all the same: as it last was, CR 608.2h.)
    const from = !tapped ? null : run.self !== null && state.objects[run.self]?.zone === 'battlefield' ? chars(state, run.lib, run.self) : run.st.sourceLki;
    const ways = from ? tappedFor(state, run.lib, from, said) : [{ made: said }];
    const made = ways.length === 1 ? ways[0]?.made : undefined;
    if (made === undefined) return MANUAL('Add the mana (it is one of several kinds, of your choice).');
    // CR 106.4.
    if (step.firebend) noteBend(state, run.you, 'fire');
    // "If you haven't added mana with this ability this turn" (TurnFactIR addedMana).
    if (run.st.source !== null && run.st.ability?.kind === 'triggered' && JSON.stringify(run.st.ability.ifCond ?? null).includes('"addedMana"')) (turnLog(state).counts ??= {})[run.st.source + ':mana'] = 1;
    addMana(state, to, made.map((type) => ({ type, snow: false, source: run.self, restriction: step.restriction ? clone(restrictionWith(step.restriction, chosenFor(state, run.self, run.st.sourceLki))) : null, ...(step.keep ? { keep: step.keep === 'untilEndOfCombat' ? 'combat' as const : true as const } : {}), ...(step.whenSpent ? { whenSpent: clone(step.whenSpent) } : {}) })));
    emit(state, 'public', { k: 'mana', seat: to, source: run.self, added: made, ...(to === run.you ? {} : { by: run.you }),
      // A mana ability carried out step by step (mana.ts slowMana), with {T} in its cost (CR 106.12).
      ...(run.st.ability?.kind === 'activated' && run.st.ability.mana && run.st.ability.cost.tap ? { tapped: true as const } : {}) });
    return 'next';
  };
  if (step.combination && options.length > 1) {
    // "n mana in any combination of colors": asked colour by colour, how many of what is left;
    // the last colour takes the rest. The default is all of it in the first colour asked.
    // Kept with the total they were picked from: a fix that changes it starts the choice over.
    const kept = Array.isArray(run.memo.scr) ? (run.memo.scr as number[]) : [];
    const stale = kept.length > 0 && kept[0] !== n;
    const picked: number[] = stale ? [] : kept.slice(1);
    const left = (): number => n - picked.reduce((a, b) => a + b, 0);
    if (answers && !stale) {
      const a = answers[0];
      picked.push(a?.k === 'chooseNumber' ? Math.max(0, Math.min(left(), Math.floor(a.n))) : left());
    }
    while (picked.length < options.length - 1 && left() === 0) picked.push(0);
    if (picked.length < options.length - 1) {
      const i = picked.length;
      const sym = (o: ManaType[]): string => o.map((m) => '{' + m + '}').join('');
      const so = picked.flatMap((k, j) => (k > 0 ? [k + ' ' + sym(options[j] as ManaType[])] : []));
      run.memo.scr = [n, ...picked];
      return askFor(run, makePrompt(state, {
        seat: run.you, for: run.obj.id, title: 'choosing which mana to add',
        body: {
          k: 'chooseNumber', min: 0, max: left(),
          text: 'Adding ' + n + ' mana in any combination' + (so.length > 0 ? ' (so far ' + so.join(', ') + ')' : '') + ': how many of the ' + left() + ' left are ' + sym(options[i] as ManaType[]) + '? Next: ' + options.slice(i + 1).map(sym).join(', ') + '.',
        },
        default: { k: 'chooseNumber', n: left() },
      }));
    }
    picked.push(left());
    return add(options.flatMap((o, j) => Array.from({ length: picked[j] ?? 0 }, () => o).flat()));
  }
  let pick = 0;
  if (options.length > 1) {
    if (!answers) {
      return askFor(run, makePrompt(state, {
        seat: step.who === 'targetPlayer' || step.who === 'thatPlayer' ? to : run.you, for: run.obj.id, title: 'choosing which mana to add',   // CR 106.4: whoever adds it says which
        body: { k: 'modes', min: 1, max: 1, texts: options.map((o) => { const one = o.map((m) => '{' + m + '}').join(''); return 'Add ' + (n <= 10 ? one.repeat(n) : one + ' ' + n + ' times'); }) },
        default: { k: 'modes', modes: [0] },
      }));
    }
    const a = answers[0];
    pick = a?.k === 'modes' && a.modes[0] !== undefined && a.modes[0] < options.length ? a.modes[0] : 0;
  }
  return add(Array.from({ length: n }, () => options[pick] as ManaType[]).flat());
}
