// "The owner of target permanent shuffles it into their library" (CR 701.24, 400.3).
import type { StepIR } from '../ir.js';
import type { Seat } from '../state.js';
import { chars } from '../characteristics.js';
import * as zones from '../zones.js';
import type { Out, Run, StepOf } from './context.js';
import { IT_OWNER, askFor, moveAll, objectsAfterCost, objectsOf, onBattlefield, playersOfRef, withoutObject } from './context.js';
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
export function ownerTucks(run: Run, step: StepOf<'ownerTucks'>, answers: Answer[] | null): Out {
  const { state, lib, memo } = run;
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
