// "Choose a creature that player controls ... sacrifices all creatures not chosen" and "chooses a
// permanent they control of each permanent type and sacrifices the rest" (CR 701.21): one choice
// per player and kind, then everything that was not chosen goes at once (CR 608.2f).
import { makePrompt } from '../agenda.js';
import { allChars } from '../characteristics.js';
import type { StepIR } from '../ir.js';
import { cantBeMadeToSacrifice } from '../playerRules.js';
import type { Answer } from '../prompts.js';
import type { ObjId, Seat } from '../state.js';
import { apnapOrder, opponentsOf } from '../state.js';
import type { Out, Run } from './context.js';
import { askFor, chosenOf } from './context.js';
import { moveNoted } from './results.js';

/** CR 110.4: the permanent types. */
const PERMANENT_TYPES = ['artifact', 'battle', 'creature', 'enchantment', 'land', 'planeswalker'] as const;

export function keepOnly(run: Run, step: Extract<StepIR, { op: 'keepOnly' }>, answers: Answer[] | null): Out {
  const { state, lib, memo } = run;
  const seats: Seat[] = apnapOrder(state).filter((s) => step.who === 'eachPlayer' || opponentsOf(state, run.you).includes(s));
  const kinds: readonly string[] = step.kinds === 'permanentTypes' ? PERMANENT_TYPES : ['creature'];
  const theirs = (seat: Seat) => allChars(state, lib, 'battlefield').filter((d) => d.controller === seat);
  const asks = seats.flatMap((seat) => kinds.map((kind) => ({ seat, kind, from: theirs(seat).filter((d) => (d.types as readonly string[]).includes(kind)).map((d) => d.id) })));
  const kept = (Array.isArray(memo.scr) ? [...(memo.scr as ObjId[][])] : []);
  if (answers) {
    const a = asks[kept.length];
    const picked = a ? chosenOf(answers, 0).filter((id) => a.from.includes(id)).slice(0, 1) : [];
    // One of each kind must be chosen where there is one (CR 608.2d).
    kept.push(a && picked.length === 0 ? a.from.slice(0, 1) : picked);
  }
  for (;;) {
    const a = asks[kept.length];
    if (!a) break;
    if (a.from.length <= 1) { kept.push(a.from); continue; }
    memo.scr = kept;
    return askFor(run, makePrompt(state, {
      seat: step.chooser === 'you' ? run.you : a.seat, for: run.obj.id, title: 'choosing what is kept',
      body: { k: 'chooseObjects', from: a.from, min: 1, max: 1, text: 'Choose the ' + a.kind + ' to keep.' },
      default: { k: 'chooseObjects', objs: a.from.slice(0, 1) },
    }));
  }
  const safe = new Set(kept.flat());
  // What is not of a kind that is chosen from stays; only creatures go where only creatures are chosen.
  const gone = seats.flatMap((seat) => theirs(seat).filter((d) => !safe.has(d.id) && (step.kinds === 'permanentTypes' || d.types.includes('creature')) && !cantBeMadeToSacrifice(state, lib, d.id)).map((d) => d.id));
  memo.them = moveNoted(run, 'sacrificed', gone, 'graveyard', 'sacrifice');
  return 'next';
}
