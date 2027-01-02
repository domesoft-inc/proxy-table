// Behold (CR 701.4a).
import { makePrompt } from '../agenda.js';
import { allChars, chars } from '../characteristics.js';
import { matchBody } from '../layers.js';
import type { Answer } from '../prompts.js';
import { getObject } from '../state.js';
import type { Out, Run, StepOf } from './context.js';
import { askFor, chosenOf, filterEnv, objectsOf, showTo } from './context.js';
import { began, noteHere } from './results.js';
import { holdsSecret } from '../hidden.js';

/** One permanent of that kind the player controls is chosen, or one such card of their hand is shown to everyone; with neither, nothing was beheld. */
export function behold(run: Run, step: StepOf<'behold'>, answers: Answer[] | null): Out {
  const { state, lib } = run;
  const fits = (id: string): boolean => matchBody(state, step.filter, chars(state, lib, id), run.you, run.self, filterEnv(run));
  const mine = allChars(state, lib, 'battlefield').filter((d) => d.controller === run.you).map((d) => d.id);
  const from = [...mine, ...(state.zones.hand[run.you] ?? [])].filter(fits);
  // What the hand holds is the player's to know (CR 400.2, hidden.ts): asked also when there is one, or none.
  if (!answers && (from.length > 1 || holdsSecret(state, run.you))) {
    return askFor(run, makePrompt(state, {
      seat: run.you, for: run.obj.id, title: 'beholding', private: true,
      body: { k: 'chooseObjects', from, min: Math.min(1, from.length), max: Math.min(1, from.length), text: from.length === 0 ? 'You have nothing of that kind to behold.' : 'Choose a permanent you control, or a card in your hand to reveal.' }, default: { k: 'chooseObjects', objs: from.slice(0, 1) },
    }));
  }
  const picked = chosenOf(answers, 0).find((id) => from.includes(id)) ?? from[0];
  began(run, 'beheld');
  if (picked === undefined) return 'next';
  if (getObject(state, picked).zone === 'hand') showTo(state, [picked], 'all');
  noteHere(run, 'beheld', picked);
  if (!step.keepIt) run.memo.them = [picked];
  return 'next';
}

/** "Reveal any number of green cards in your hand" (CR 701.20a): those chosen are shown to everyone, and counted as "revealed this way". */
export function revealCards(run: Run, step: StepOf<'revealCards'>): Out {
  const ids = objectsOf(run, step.what).filter((id) => getObject(run.state, id).zone === (step.up ? 'exile' : 'hand'));
  if (step.up) for (const id of ids) { const card = getObject(run.state, id); card.status.faceDown = false; delete card.onlyFor; }
  began(run, 'revealed');
  showTo(run.state, ids, 'all');
  for (const id of ids) noteHere(run, 'revealed', id);
  run.memo.them = ids;
  return 'next';
}
