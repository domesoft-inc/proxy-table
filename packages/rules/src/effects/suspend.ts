// Suspend as instructions (CR 702.62): "exile it with three time counters on it. If it doesn't
// have suspend, it gains suspend", and the cast that suspend's last ability makes. suspend.ts has
// the rest of the mechanic.
import { castNow } from './casts.js';
import { changeCounters } from './counters.js';
import { makePrompt } from '../agenda.js';
import { putCounters } from '../replaceTasks.js';
import { chars, controllerOf } from '../characteristics.js';
import { TIME_LESS_TITLE, TIME_MORE_TITLE } from '../promptTitles.js';
import { countersOn, findObject } from '../state.js';
import type { GameState, ObjId, Seat } from '../state.js';
import type { CardLibrary } from '../library.js';
import { exileWithTime, giveSuspend } from '../suspend.js';
import type { Answer } from '../prompts.js';
import type { Out, Run, StepOf } from './context.js';
import { movedTo } from './context.js';
import { MANUAL, askFor, chosenOf, objectsOf, quantity, whole } from './context.js';

/**
 * The cards named are exiled, each with n time counters (CR 122.1: counters on a card in exile).
 * A token ceases to exist there (CR 111.8) and a commander may go to the command zone instead
 * (CR 903.9b): neither gets counters. gain: a card with no suspend of its own is marked as
 * having it for as long as it stays exiled, so its owner counts down and casts it (CR 702.62a).
 */
export function suspend(run: Run, step: StepOf<'suspend'>): Out {
  const { state, lib, memo } = run;
  const all = step.n === 'itsManaValue' ? 0 : whole(quantity(run, step.n));
  if (all === null) return MANUAL('Exile it with time counters (the engine could not work out how many).');
  const out: ObjId[] = [];
  const named = step.paid ? run.st.paid.exiled.flatMap((id) => movedTo(run, id) ?? []).flatMap((o) => (o.zone === 'exile' ? [o.id] : [])) : objectsOf(run, step.what);
  for (const id of named) {
    const obj = findObject(state, id);
    // "Exile ~ with three time counters on it" on a sorcery: the resolving card itself, so that it is not put into the graveyard after (CR 608.2n). A copy of a spell is no card.
    // Nor is it ever an ability; another spell is exiled as a card or ceases to exist as a copy.
    if (!obj || (obj.zone === 'exile' && step.what.t !== 'it') || (obj.zone === 'stack' && (obj.stack?.kind !== 'spell' || (id === run.obj.id && obj.kind !== 'card')))) continue;
    const n = step.n === 'itsManaValue' ? chars(state, lib, id).manaValue : all;
    const now = exileWithTime(state, lib, id, n, run.you);
    if (!now) continue;
    if (step.gain && now.kind === 'card' && !chars(state, lib, now.id).keywords.includes('suspend')) giveSuspend(now);
    out.push(now.id);
  }
  memo.them = out;
  return 'next';
}

/** A card exiled before gains suspend if it has none; what is not in exile any more (a commander, a token) gains nothing. */
export function gainSuspend(run: Run, step: StepOf<'gainSuspend'>): Out {
  const { state, lib } = run;
  for (const id of objectsOf(run, step.what)) {
    const obj = findObject(state, id);
    if (obj?.zone === 'exile' && obj.kind === 'card' && !obj.status.faceDown && !chars(state, lib, id).keywords.includes('suspend')) giveSuspend(obj);
  }
  return 'next';
}

/** What a player may choose as they time travel (CR 701.56a): the permanents they control and the suspended cards they own (CR 702.62b) that have a time counter. */
export const timeTravelers = (state: GameState, lib: CardLibrary, seat: Seat): ObjId[] => [
  ...state.zones.battlefield.filter((id) => { const o = findObject(state, id); return o !== undefined && countersOn(o, 'time') > 0 && controllerOf(state, lib, o) === seat; }),
  ...state.zones.exile.filter((id) => { const o = findObject(state, id); return o !== undefined && o.owner === seat && countersOn(o, 'time') > 0 && chars(state, lib, id).keywords.includes('suspend'); }),
];

/** CR 701.56a: any number of them each get one more time counter or lose one, all at once. Asked in two questions: what gets one, then what of the rest loses one. */
export function timeTravel(run: Run, step: StepOf<'timeTravel'>, answers: Answer[] | null): Out {
  const { state, lib, memo } = run;
  if (step.n !== undefined) {
    const n = whole(quantity(run, step.n));
    if (n === null) return MANUAL('How many times to time travel is not known here.');
    return Array.from({ length: Math.min(n, 100) }, () => ({ op: 'timeTravel' as const }));
  }
  const ask = (title: string, text: string, from: ObjId[]): Out => askFor(run, [makePrompt(state, {
    seat: run.you, for: run.obj.id, title, body: { k: 'chooseObjects', from, min: 0, max: from.length, text }, default: { k: 'chooseObjects', objs: [] },
  })]);
  const less = (from: ObjId[]): Out => ask(TIME_LESS_TITLE, 'Choose what loses a time counter.', from);
  const scr = memo.scr as { from: ObjId[]; more?: ObjId[] } | undefined;
  if (!answers || !scr) {
    const from = timeTravelers(state, lib, run.you);
    if (from.length === 0) return 'next';
    memo.scr = { from };
    return ask(TIME_MORE_TITLE, 'Choose what gets one more time counter. (What loses one is asked next.)', from);
  }
  const chosen = [...new Set(chosenOf(answers, 0))].filter((id) => scr.from.includes(id));
  if (scr.more === undefined) {
    const rest = scr.from.filter((id) => !chosen.includes(id));
    memo.scr = { from: rest, more: chosen };
    if (rest.length > 0) return less(rest);
  }
  const more = scr.more ?? chosen;
  for (const id of more) if (findObject(state, id)) putCounters(state, lib, id, 'time', 1, run.you);
  if (scr.more !== undefined) for (const id of chosen) if (findObject(state, id)) changeCounters(state, { obj: id }, 'time', -1, run.you);
  return 'next';
}

const CAST: StepOf<'castNow'> = { op: 'castNow', what: { t: 'self' }, free: true, optional: true, as: 'suspend' };

/**
 * CR 702.62a: its owner may cast it without paying its mana cost, and timing does not matter
 * (CR 608.2g). A card that is not cast (its owner would not, no legal target, a rule that forbids)
 * stays exiled with no counters; of a player who gives no answer it is cast. The spell is marked so that a creature gets haste as it enters.
 */
export function castSuspended(run: Run, _step: StepOf<'castSuspended'>, answers: Answer[] | null): Out {
  const { state, memo } = run;
  if (memo.sub === 1) return castNow(run, CAST, answers, true);
  const card = run.self === null ? undefined : findObject(state, run.self);
  // Only from exile: a card that has left it since is another object (CR 400.7).
  if (!card || card.zone !== 'exile') { memo.them = []; return 'next'; }
  return castNow(run, CAST, answers, true);
}
