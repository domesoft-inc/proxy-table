// "For each player, choose friend or foe. Each friend ... Each foe ...": the controller says who is who as the
// spell resolves (CR 608.2d), and what is then said of each friend or each foe is done as "each player ..." is,
// by those players alone (context.ts players).
import { makePrompt } from '../agenda.js';
import { FRIEND_TITLE } from '../promptTitles.js';
import type { Answer } from '../prompts.js';
import { seatWord } from '../turnOrder.js';
import type { Out, Run, StepOf } from './context.js';
import { askFor, players } from './context.js';

export function friendOrFoe(run: Run, _step: StepOf<'friendOrFoe'>, answers: Answer[] | null): Out {
  const seats = players(run, 'eachPlayer');
  const a = answers?.[0];
  if (a?.k !== 'modes') {
    return askFor(run, makePrompt(run.state, {
      seat: run.you, for: run.obj.id, title: FRIEND_TITLE,
      body: { k: 'modes', min: 0, max: seats.length, texts: seats.map((s) => seatWord(s) + (s === run.you ? ' (you)' : '') + ' is a friend (not chosen: a foe).') },
      default: { k: 'modes', modes: seats.flatMap((s, i) => (s === run.you ? [i] : [])) },
    }));
  }
  run.st.sides = { friends: seats.filter((_s, i) => a.modes.includes(i)) };
  return 'next';
}

export function side(run: Run, step: StepOf<'side'>): Out {
  if (run.st.sides) run.st.sides = { friends: run.st.sides.friends, ...(step.of ? { now: step.of } : {}) };
  return 'next';
}
