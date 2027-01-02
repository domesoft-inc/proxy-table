// "Becomes", "loses all abilities", base power and toughness, switching them (CR 613.1d-f, 613.4):
// one instruction makes one continuous effect for each characteristic it changes, each in its own
// layer, all with the same objects and the same duration (CR 611.2a, 611.2c). layers.ts applies them.
import { noteBend } from '../bends.js';
import { emit } from '../events.js';
import { chars } from '../characteristics.js';
import { removeFromCombat } from '../combat.js';
import { makePrompt } from '../agenda.js';
import { typeWord } from '../chosen.js';
import { typesToOffer } from '../enterChoice.js';
import { BASIC_LAND_MANA } from '../ir.js';
import type { BecomeMod } from '../ir.js';
import type { Answer, Prompt } from '../prompts.js';
import type { Color } from '@proxytable/shared';
import type { Modification } from '../state.js';
import { COLORS, getObject } from '../state.js';
import type { Out, Run, StepOf } from './context.js';
import { MANUAL, addEffect, askFor, objectsOf, quantity } from './context.js';
import { began, noteHere } from './results.js';

export function become(run: Run, step: StepOf<'become'>, answers: Answer[] | null = null): Out {
  const { state, lib, memo } = run;
  const all = objectsOf(run, step.what);
  // A spell only changes color here ("target spell becomes white", CR 105.3); layers.ts and zones.ts follow it to the permanent it becomes.
  const colorOnly = step.mods.every((m) => m.modify.k === 'setColors' || m.modify.k === 'addColors');
  const ids = all.filter((id) => { const o = getObject(state, id); return o.zone === 'battlefield' || (colorOnly && o.zone === 'stack' && o.stack?.kind === 'spell'); });
  if (step.earthbend) noteBend(state, run.you, 'earth');
  if (step.crew) for (const id of ids) emit(state, 'public', { k: 'crewed', obj: id, n: run.st.paid.tapped.length });
  // A spell that "becomes" anything else (CR 611.2c: the permanent it becomes too) is not followed.
  if (ids.length < all.length && all.some((id) => getObject(state, id).zone === 'stack')) return MANUAL('Change the spell as the text says: the engine only changes permanents.');
  const asked = ids.length === 0 ? undefined : step.mods.find((m) => m.choice)?.choice;
  const { fallback, prompt } = asked ? askWhich(run, asked) : { fallback: '', prompt: null };
  if (prompt && !answers) return askFor(run, prompt);
  const a = answers?.[0];
  // "The color or colors of your choice" (CR 105.3): at least one.
  const some = asked?.some ? (a?.k === 'modes' && a.modes.length > 0 ? a.modes : [0]).map((i) => COLORS[i] as Color) : null;
  const picked = a?.k === 'chooseColor' ? a.color : a?.k === 'chooseType' && a.type.trim() !== '' && a.type.trim().toLowerCase() !== asked?.other?.toLowerCase() ? a.type : fallback;
  if (asked) emit(state, 'public', { k: 'choice', seat: run.you, text: some ? some.map((c) => COLOR_NAMES[c]).join(' and ') : asked.k === 'color' ? COLOR_NAMES[picked as Color] : picked });
  // CR 608.2h: a number the text counts is worked out once, as the instruction runs.
  const mods: { layer: (typeof step.mods)[number]['layer']; modify: Modification; own?: true }[] = [];
  for (const m of step.mods) {
    let modify = m.modify;
    if (m.choice && modify.k === 'setColors') modify = { ...modify, colors: some ?? [picked as Color] };
    else if (m.choice && (modify.k === 'setTypes' || modify.k === 'addTypes')) modify = { ...modify, subtypes: [m.choice.k === 'creatureType' ? typeWord(picked) : picked] };
    // "Each equal to its mana value" is the affected permanent's own, not that of the source: worked out below for each of them.
    const own = modify.k === 'setPT' && JSON.stringify(modify.power) === '{"stat":"manaValue","of":{"t":"self"}}';
    if (!own && (modify.k === 'setPT' || modify.k === 'addPT')) {
      const p = modify.power === null ? null : quantity(run, modify.power);
      const t = modify.toughness === null ? null : quantity(run, modify.toughness);
      if ((modify.power !== null && p === null) || (modify.toughness !== null && t === null)) return MANUAL('Change the power and toughness (the engine could not work out the amount).');
      modify = modify.k === 'setPT' ? { k: 'setPT', power: p, toughness: t } : { k: 'addPT', power: p ?? 0, toughness: t ?? 0 };
    }
    mods.push({ layer: m.layer, modify, ...(own ? { own } : {}) });
  }
  const were = new Set(ids.filter((id) => chars(state, lib, id).types.includes('creature')));
  // The parts take rising timestamps in the order written: they are in different layers, or the
  // text's own order is the one meant ("loses all abilities and has flying").
  for (const m of mods) {
    // The counters it has now go on counting: each permanent has its own (state.ts noIncrease).
    if (m.modify.k === 'noIncrease') for (const id of ids) addEffect(run, m.layer, [id], { k: 'noIncrease', counters: { ...getObject(state, id).counters } }, step.dur);
    else if (m.own && m.modify.k === 'setPT') {
      // What it is now and stays, whatever its mana value becomes (CR 611.2d, 608.2h).
      for (const id of ids) { const n = chars(state, lib, id).manaValue; addEffect(run, m.layer, [id], { k: 'setPT', power: n, toughness: m.modify.toughness === null ? null : n }, step.dur); }
    } else addEffect(run, m.layer, ids, m.modify, step.dur);
  }
  began(run, 'becameCreature');
  for (const id of ids) if (!were.has(id) && chars(state, lib, id).types.includes('creature')) noteHere(run, 'becameCreature', id);
  // CR 506.4: a permanent that stops being a creature is removed from combat.
  if (state.turn.combat) for (const id of ids) if (!chars(state, lib, id).types.includes('creature')) removeFromCombat(state, id);
  memo.them = ids;
  return 'next';
}

/** Said in the log. */
const COLOR_NAMES: Readonly<Record<Color, string>> = { W: 'white', U: 'blue', B: 'black', R: 'red', G: 'green' };

/** The question "which color / creature type / basic land type?" (CR 105.4, 205.3m, 305.6), and what is taken when nobody answers. */
function askWhich(run: Run, choice: NonNullable<BecomeMod['choice']>): { fallback: string; prompt: Prompt } {
  const base = { seat: run.you, for: run.obj.id, title: 'choosing what it becomes' };
  if (choice.some) return { fallback: 'W', prompt: makePrompt(run.state, { ...base, body: { k: 'modes', min: 1, max: COLORS.length, texts: COLORS.map((c) => 'It is ' + COLOR_NAMES[c] + '.') }, default: { k: 'modes', modes: [0] } }) };
  if (choice.k === 'color') return { fallback: 'W', prompt: makePrompt(run.state, { ...base, body: { k: 'chooseColor', options: [...COLORS], text: 'Choose the color it becomes.' }, default: { k: 'chooseColor', color: 'W' } }) };
  if (choice.k === 'creatureType') {
    const offered = typesToOffer(run.state, run.lib);
    const options = offered.options.filter((o) => o !== choice.other);
    const fallback = offered.fallback === choice.other ? options[0] ?? 'Human' : offered.fallback;
    return { fallback, prompt: makePrompt(run.state, { ...base, body: { k: 'chooseType', options, free: true, text: 'Choose the creature type it becomes (one shown, or type any other' + (choice.other ? ' but ' + choice.other : '') + ').' }, default: { k: 'chooseType', type: fallback } }) };
  }
  const options = choice.from ?? Object.keys(BASIC_LAND_MANA);
  const fallback = options[0] as string;
  return { fallback, prompt: makePrompt(run.state, { ...base, body: { k: 'chooseType', options, free: false, text: 'Choose the basic land type it becomes.' }, default: { k: 'chooseType', type: fallback } }) };
}
