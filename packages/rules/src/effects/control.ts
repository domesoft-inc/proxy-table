// Control of permanents changed by a resolving effect (CR 613.1b, 701.12): "gain control of",
// "target opponent gains control of", "exchange control of". What follows from the change (out
// of combat, summoning sick, the event) is control.ts.
import { makePrompt } from '../agenda.js';
import { chars, controllerOf } from '../characteristics.js';
import { giveControl, mayTake } from '../control.js';
import type { ControlChange } from '../control.js';
import { emit } from '../events.js';
import type { Answer } from '../prompts.js';
import { getObject, isPlaying, opponentsOf, type ObjId, type Seat } from '../state.js';
import type { Out, Run, StepOf } from './context.js';
import { askFor, durationOf, objectsOf, players, sourceOver, counterOf, tiedDur } from './context.js';

/** Whose each object is, as said so far. */
export type Shared = Record<ObjId, Seat>;
/**
 * "For each of those permanents, choose a different opponent", "one under each opponent's control" (CR 608.2d, 110.2a): the
 * controller of the effect says whose each is, one after another; with one opponent left there is nothing to ask. Once every
 * opponent has one, what is left over has nobody. so: what was said before, which the caller keeps while ask waits.
 */
export function oneForEach(run: Run, ids: readonly ObjId[], so: Shared, answers: Answer[] | null): { of: Shared; ask?: Out } {
  const { state, lib } = run;
  const of: Shared = Object.fromEntries(Object.entries(so).filter(([id]) => ids.includes(id)));
  let said = answers?.[0]?.k === 'choosePlayer' ? answers[0].seat : undefined;
  for (const id of ids) {
    if (of[id] !== undefined) continue;
    const options = opponentsOf(state, run.you).filter((s) => !Object.values(of).includes(s));
    const [first] = options;
    if (first === undefined) break;
    if (options.length > 1 && said === undefined) {
      return { of, ask: askFor(run, makePrompt(state, {
        seat: run.you, for: id, title: 'choosing an opponent for each',
        body: { k: 'choosePlayer', options, text: 'Which opponent gets ' + chars(state, lib, id).name + '?' }, default: { k: 'choosePlayer', seat: first },
      })) };
    }
    of[id] = said !== undefined && options.includes(said) ? said : first;
    said = undefined;
  }
  return { of };
}
/** What oneForEach had worked out, from where the instruction kept it. */
export const sharedSoFar = (scr: unknown): Shared => (typeof scr === 'object' && scr !== null && 'share' in scr ? scr.share as Shared : {});

/**
 * "Gain control of target creature [for a while]"; with who, that player gains control instead
 * ("target opponent gains control of it"). Layer 2, with the timestamp of now (CR 613.7b).
 */
export function control(run: Run, step: StepOf<'control'>, answers: Answer[] | null): Out {
  const { state, lib, memo } = run;
  // "That creature's controller gains control of ~": of the creature just spoken of, before ~ is what "it" means (CR 608.2c).
  const taker = step.who === undefined ? run.you : players(run, step.who, step.whoRef)[0];
  const named = objectsOf(run, step.what);
  const ids = named.filter((id) => getObject(state, id).zone === 'battlefield');
  memo.them = ids;
  // "Gain control of target spell": it is that player's from then on, and a permanent it becomes enters under their control (CR 112.2, 608.3).
  const spell = named.map((id) => getObject(state, id)).find((o) => o.zone === 'stack' && o.stack?.kind === 'spell');
  if (spell && step.dur === 'permanent' && !step.toOwner) {
    const seat = taker;
    memo.them = [spell.id];
    if (seat !== undefined && seat !== spell.controller) {
      const from = spell.controller;
      spell.controller = seat;
      emit(state, 'public', { k: 'control', obj: spell.id, from, to: seat });
    }
    return 'next';
  }
  if (step.toOwner) {
    const home = ids.map((id) => getObject(state, id)).filter((o) => controllerOf(state, lib, o) !== o.owner && isPlaying(state, o.owner) && mayTake(state, lib, o, o.owner)).map((o): ControlChange => ({ obj: o.id, to: o.owner }));
    if (home.length > 0) giveControl(state, lib, home, { source: run.self, controller: run.you, duration: 'permanent' });
    return 'next';
  }
  if (step.oneEach) {
    const { of, ask } = oneForEach(run, ids, sharedSoFar(memo.scr), answers);
    if (ask !== undefined) { memo.scr = { share: of }; return ask; }
    const given = ids.filter((id) => of[id] !== undefined && controllerOf(state, lib, getObject(state, id)) !== of[id] && mayTake(state, lib, getObject(state, id), of[id] as Seat)).map((id): ControlChange => ({ obj: id, to: of[id] as Seat }));
    if (given.length > 0) giveControl(state, lib, given, { source: run.self, controller: run.you, duration: 'permanent' });
    return 'next';
  }
  const to = taker;
  // Nobody to give it to (the player left, or was a target that is no longer legal, CR 608.2b).
  if (to === undefined && !step.toOwner) return 'next';
  // CR 611.2b: "until ~ leaves the battlefield" and "for as long as you control ~" do nothing when
  // that time is already over as the effect would begin: it neither starts nor lasts forever.
  const tied = tiedDur(step.dur);
  if (tied) {
    if (sourceOver(run, step.dur)) {
      if (ids.length > 0) emit(state, 'public', { k: 'note', text: 'Control does not change: what the effect lasts for is already gone.' });
      return 'next';
    }
  }
  const changes: ControlChange[] = [];
  for (const id of ids) {
    const o = getObject(state, id);
    const seat = step.toOwner ? o.owner : to as Seat;
    if (!step.toOwner && controllerOf(state, lib, o) === seat) continue;   // "owners gain control" lasts past a temporary effect
    if (!mayTake(state, lib, o, seat)) continue;   // CR 101.2: "opponents can't gain control of permanents you own"
    changes.push({ obj: id, to: seat });
  }
  if (changes.length > 0) giveControl(state, lib, changes, { source: run.self, controller: run.you, duration: durationOf(run, step.dur), ...tied, ...(counterOf(step.dur) === undefined ? {} : { whileCounter: counterOf(step.dur) as string }) });
  // "When they do": only of what really changed hands (CR 603.12).
  if (memo.q[1]?.op === '_reflexive') memo.them = changes.map((x) => x.obj);
  return 'next';
}

/**
 * "Exchange control of A and B" (CR 701.12): both or nothing. Nothing when one of the two is no
 * longer there or no longer a legal target (CR 701.12a, 608.2b), when one player controls both
 * (CR 701.12b), or when a rule stops one of the two players from gaining control (CR 101.2).
 * Otherwise each gains control of the other's permanent at the same time, for the rest of the game.
 */
export function exchangeControl(run: Run, step: StepOf<'exchangeControl'>): Out {
  const { state, lib, memo } = run;
  const here = (ids: string[]): string[] => ids.filter((id) => getObject(state, id).zone === 'battlefield');
  const first = here(objectsOf(run, step.a));
  if (step.all && step.b !== undefined) {
    const theirs = here(objectsOf(run, step.b));
    const foe = players(run, 'thatPlayer')[0];
    if (foe === undefined) { memo.them = []; return 'next'; }
    const changes = [...first.map((obj) => ({ obj, to: foe })), ...theirs.map((obj) => ({ obj, to: run.you }))].filter(({ obj, to }) => mayTake(state, lib, getObject(state, obj), to));
    giveControl(state, lib, changes, { source: run.self, controller: run.you, duration: step.all });
    memo.them = [...first, ...theirs];
    return 'next';
  }
  // "Exchange control of ~ and that spell" (CR 701.12, 112.2): the spell, and the permanent it becomes, are the other's from then on.
  const spell = step.b === undefined ? undefined : objectsOf(run, step.b).map((id) => getObject(state, id)).find((o) => o.zone === 'stack' && o.stack?.kind === 'spell');
  const mine = spell && first.length === 1 ? getObject(state, first[0] as string) : undefined;
  if (spell && mine && !step.then) {
    const [from, to] = [spell.controller, controllerOf(state, lib, mine)];
    if (from === to || !mayTake(state, lib, mine, from) || !mayTake(state, lib, spell, to)) { memo.them = []; return step.otherwise ? step.otherwise.steps : 'next'; }
    spell.controller = to;
    emit(state, 'public', { k: 'control', obj: spell.id, from, to });
    giveControl(state, lib, [{ obj: mine.id, to: from }], { source: run.self, controller: run.you, duration: 'permanent' });
    memo.them = [spell.id];
    return 'next';
  }
  const both = step.b === undefined ? first : [...first, ...here(objectsOf(run, step.b))];
  const wanted = step.b === undefined ? first.length === 2 : first.length === 1 && both.length === 2;
  const [a, b] = both;
  const nothing = (why: string): Out => {
    emit(state, 'public', { k: 'note', text: 'No control is exchanged: ' + why + '.' });
    memo.them = [];
    return step.otherwise ? step.otherwise.steps : 'next';
  };
  if (!wanted || a === undefined || b === undefined || a === b) return nothing('the two permanents are not both there');
  const oa = getObject(state, a);
  const ob = getObject(state, b);
  const ca = controllerOf(state, lib, oa);
  const cb = controllerOf(state, lib, ob);
  if (ca === cb) return nothing('one player controls both');
  if (!mayTake(state, lib, oa, cb) || !mayTake(state, lib, ob, ca)) return nothing('a rule stops one of the players from gaining control');
  giveControl(state, lib, [{ obj: a, to: cb }, { obj: b, to: ca }], { source: run.self, controller: run.you, duration: 'permanent' });
  if (step.then) { memo.them = [b]; return step.then.steps; }
  memo.them = [a, b];
  return 'next';
}
