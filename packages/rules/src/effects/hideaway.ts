// Hideaway (CR 702.75a): as its permanent enters, the player looks at the top cards of their
// library, exiles one face down and puts the rest on the bottom in a random order. The card is
// linked to the permanent (linked.ts, CR 607.2a), whose other ability speaks of "the exiled card",
// and may be looked at by whoever controls that permanent (view.ts canSee).
import { makePrompt } from '../agenda.js';
import { noteHidden, noteLinks } from '../linked.js';
import type { Answer } from '../prompts.js';
import type { Out, Run, StepOf } from './context.js';
import { MANUAL, askFor, chosenOf, moveAll, quantity, showTo, topOf, whole } from './context.js';
import { sourceHere } from './linked.js';
import { randomizeBottom } from './looks.js';
import { moveNoted } from './results.js';

export function hideaway(run: Run, step: StepOf<'hideaway'>, answers: Answer[] | null): Out {
  const { state, memo } = run;
  const seat = run.you;
  const n = whole(quantity(run, step.n));
  if (n === null) return MANUAL('Look at the top cards of your library, exile one face down and put the rest on the bottom in a random order.');
  const top = topOf(state, seat, n);
  memo.them = [];
  if (top.length === 0) return 'next';
  if (!answers) {
    showTo(state, top, [seat]);
    return askFor(run, makePrompt(state, {
      seat, for: run.self ?? run.obj.id, title: 'choosing a card to hide away', private: true,
      body: { k: 'chooseObjects', from: top, min: 1, max: 1, text: 'Choose a card to exile face down. The rest go on the bottom of your library in a random order.' },
      default: { k: 'chooseObjects', objs: top.slice(0, 1) },
    }));
  }
  const card = chosenOf(answers, 0).find((id) => top.includes(id)) ?? (top[0] as string);
  const away = moveNoted(run, 'exiled', [card], 'exile', 'effect', { faceDown: true });
  // A permanent that has left meanwhile exiles the card all the same, and nothing speaks of it any more (CR 603.10a, 400.7).
  const source = sourceHere(run);
  if (source !== null && noteLinks(state, source, 'exiled', away)) noteHidden(state, source, away);
  const under = moveAll(run, top.filter((id) => id !== card), 'library', 'effect', { pos: 'bottom' });
  randomizeBottom(state, seat, under);
  memo.them = away;
  return 'next';
}
