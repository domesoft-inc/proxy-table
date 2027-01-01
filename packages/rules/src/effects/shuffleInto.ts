// "The owner of target permanent shuffles it into their library" (CR 701.24, 400.3).
import type { StepIR } from '../ir.js';
import type { ObjId, Seat } from '../state.js';
import { apnapOrder, getObject } from '../state.js';
import { tuckBoth } from './tuck.js';
import { chars } from '../characteristics.js';
import * as zones from '../zones.js';
import type { Out, Run, StepOf } from './context.js';
import { IT_OWNER, askFor, chosenOf, moveAll, objectsAfterCost, objectsOf, onBattlefield, playersOfRef, withoutObject } from './context.js';
import { moveNoted } from './results.js';
import { makePrompt } from '../agenda.js';
import type { Answer } from '../prompts.js';

export function shuffleInto(run: Run, step: Extract<StepIR, { op: 'shuffleInto' }>): Out {
  const { state, lib, memo } = run;
  if (step.by) {
    // The player does this, or nobody does when they are no legal target any more (CR 608.2b).
    const seat = playersOfRef(run, step.by)[0];
    if (seat === undefined) return 'next';
    moveNoted(run, 'tucked', objectsOf(run, step.what), 'library', 'effect');
    const then = { op: '_shuffleLibraries' as const, seats: [seat] };
    return state.pending ? [then] : shuffleLibraries(run, then);
  }
  const ids = objectsAfterCost(run, step.what);
  // A graveyard shuffled into its library, or "any number of target cards" from it: the shuffle happens even when nothing
  // was there or none was chosen (CR 701.24c, 701.24d).
  const from = step.what.t === 'each' ? step.what.filter : step.what.t === 'target' && step.what.req.what === 'object' ? step.what.req.filter : undefined;
  // Of several players: also the one whose graveyard is empty.
  const theirs = from?.zone !== 'graveyard' ? [] : from.controller === 'you' ? [run.you] : step.what.t === 'each' && step.what.of?.t === 'player' ? playersOfRef(run, step.what.of) : [];
  if (ids.length === 0) return theirs.length > 0 ? shuffleLibraries(run, { op: '_shuffleLibraries', seats: theirs }) : 'next';
  const owners: Seat[] = [...theirs];
  for (const id of ids) {
    const was = chars(state, lib, id);
    if (!owners.includes(was.owner)) owners.push(was.owner);
    // "Its owner" from here on is this permanent's, whatever becomes of it: a shuffled card is a new
    // object (CR 400.7) and a token is gone (CR 111.7).
    run.st.bindings[IT_OWNER] = { player: was.owner };
  }
  const there = onBattlefield(state, ids);
  // ("The number of cards shuffled into your library this way", CR 608.2c.)
  moveNoted(run, 'tucked', ids, 'library', 'effect');
  // Shuffled away: no object is "it" now, but "its controller" is still who last controlled it (CR 608.2h).
  memo.them = there;
  // A move that waits on a choice (a commander's owner saying whether it goes to the command zone
  // instead, CR 903.9b): the library is shuffled once that is settled, so that a card which does go
  // there is shuffled in with the rest. The instructions after this one wait with it.
  if (state.pending) return [{ op: '_shuffleLibraries', seats: owners }];
  return shuffleLibraries(run, { op: '_shuffleLibraries', seats: owners });
}

/** "Its owner puts it on their choice of the top or bottom of their library" (CR 401.4, 608.2d): asked in front of everyone, then moved. */
/** "For each attacking creature, its owner puts it on their choice of the top or bottom": each owner in turn order says which of theirs go on top and in what order, then which lie below; all of them go at once (CR 101.4, 401.4). */
function eachOwnerTucks(run: Run, step: StepOf<'ownerTucks'>, answers: Answer[] | null): Out {
  const { state, memo } = run;
  // Who is asked and who has answered is kept, and not counted: whoever leaves meanwhile chooses nothing, and nobody is passed over (CR 800.4a).
  const kept = memo.scr as { seat: Seat; part: 'top' | 'bottom'; done: Seat[]; top: ObjId[]; bottom: ObjId[] } | null;
  const now = { done: [...(kept?.done ?? [])], top: [...(kept?.top ?? [])], bottom: [...(kept?.bottom ?? [])] };
  const all = objectsOf(run, step.what);
  const ofOwner = (seat: Seat): ObjId[] => all.filter((id) => getObject(state, id).owner === seat);
  const seats = apnapOrder(state).filter((s) => ofOwner(s).length > 0);
  let asked = kept !== null && seats.includes(kept.seat) ? kept.seat : undefined;
  let part = asked === undefined || kept === null ? 'top' as const : kept.part;
  let given = asked === undefined ? null : answers;
  for (;;) {
    const seat = asked ?? seats.find((s) => !now.done.includes(s));
    if (seat === undefined) break;
    asked = seat;
    const from = ofOwner(seat).filter((id) => !now.top.includes(id));
    if (!given) {
      if (part === 'bottom' && from.length < 2) { now.bottom.push(...from); now.done.push(seat); asked = undefined; part = 'top'; continue; }
      memo.scr = { seat, part, ...now };
      return askFor(run, makePrompt(state, {
        seat, for: run.obj.id, title: 'putting cards into their library', private: true,
        body: { k: 'chooseObjects', from, min: part === 'top' ? 0 : from.length, max: from.length, text: part === 'top' ? 'Choose those that go on top of your library, the one to lie on top first. The others go on the bottom.' : 'Choose the order in which these lie on the bottom of your library, the lowest last.' },
        default: { k: 'chooseObjects', objs: part === 'top' ? [] : from },
      }));
    }
    const said = [...new Set(chosenOf(given, 0))].filter((id) => from.includes(id));
    given = null;
    if (part === 'top') { now.top.push(...said); part = 'bottom'; } else { now.bottom.push(...said, ...from.filter((id) => !said.includes(id))); now.done.push(seat); asked = undefined; part = 'top'; }
  }
  const there = onBattlefield(state, all);
  memo.them = [...tuckBoth(run, now), ...withoutObject(state, there)];
  return 'next';
}

export function ownerTucks(run: Run, step: StepOf<'ownerTucks'>, answers: Answer[] | null): Out {
  const { state, lib, memo } = run;
  if (step.what.t === 'each') return eachOwnerTucks(run, step, answers);
  const id = objectsOf(run, step.what)[0];
  if (id === undefined) return 'next';
  const { owner } = chars(state, lib, id);
  if (!answers) return askFor(run, makePrompt(state, {
    seat: step.by === 'you' ? run.you : owner, for: run.obj.id, title: step.by === 'you' ? 'putting a card into a library' : 'putting a card into your library',
    body: { k: 'modes', min: 1, max: 1, texts: step.by === 'you' ? ["Put it on the top of its owner's library.", "Put it on the bottom of its owner's library."] : [step.second ? 'Put it into your library second from the top.' : 'Put it on the top of your library.', 'Put it on the bottom of your library.'] }, default: { k: 'modes', modes: [0] },
  }));
  run.st.bindings[IT_OWNER] = { player: owner };
  const a = answers[0];
  const there = onBattlefield(state, [id]);
  memo.them = moveAll(run, [id], 'library', 'effect', { pos: a?.k === 'modes' && a.modes[0] === 1 ? 'bottom' : step.second ? 1 : 'top' });
  memo.them.push(...withoutObject(state, there));
  return 'next';
}

/** CR 701.24c: each library is shuffled even if nothing reached it. */
export function shuffleLibraries(run: Run, step: StepOf<'_shuffleLibraries'>): Out {
  for (const seat of step.seats) zones.shuffleLibrary(run.state, run.lib, seat);
  return 'next';
}
