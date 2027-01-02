// Choices made in secret and shown together (CR 101.4a, 608.2d): "each player secretly chooses a number, then
// those numbers are revealed". Everybody is asked at once, in private; nothing is said of an answer until all are in.
import { makePrompt } from '../agenda.js';
import { emit } from '../events.js';
import type { Answer, Prompt } from '../prompts.js';
import type { Seat } from '../state.js';
import { isPlaying } from '../state.js';
import { choiceNamed, orList } from '../text/explainChance.js';
import { inWords } from './choices.js';
import type { Out, Run, StepOf } from './context.js';
import { MANUAL, SAID, askFor, players } from './context.js';
import type { StepIR } from '../ir.js';

/** The highest number a player may name where the card sets no limit: more than any life total has use for. */
const HIGHEST = 9999;

/** What a choice counts as: of "1, 2, or 3" the number itself; anything else its place among the words of the card. */
const numbers = (options: readonly string[]): boolean => options.every((o) => /^\d+$/.test(o));
const worth = (options: readonly string[], k: number): number => (numbers(options) ? Number(options[k]) : k);

export function secretly(run: Run, step: StepOf<'secretly'>, answers: Answer[] | null): Out {
  const { state, memo } = run;
  const { options, number } = step;
  if (number === undefined && (options === undefined || options.length === 0)) return MANUAL('Each player chooses in secret (the engine could not tell among what).');
  const named = step.whoRef ? players(run, 'targetPlayer', step.whoRef) : [];
  const seats = [...new Set([...players(run, step.who), ...named])].filter((s) => isPlaying(state, s));
  const min = number?.min ?? 0;
  const max = number?.max ?? HIGHEST;
  const rest = memo.q.slice(1).filter((s): s is StepIR => !s.op.startsWith('_'));
  const then = rest.length === 0 ? '' : ' Then: ' + choiceNamed(inWords(run, { steps: rest }), options && !numbers(options) ? options : []).replace(/\.$/, '') + '.';
  const ask = (seat: Seat): Prompt => makePrompt(state, {
    seat, for: run.obj.id, title: 'choosing in secret', private: true,
    ...(options ? { body: { k: 'chooseType' as const, options: [...options], free: false as const, text: 'Choose ' + orList(options) + ' in secret.' + then }, default: { k: 'chooseType' as const, type: options[0] as string } }
      : { body: { k: 'chooseNumber' as const, min, max, text: 'Choose a number in secret.' + then }, default: { k: 'chooseNumber' as const, n: min } }),
  });
  if (step.aloud && options) {
    // One after the other in turn order, each answer told before the next is asked (CR 101.4). Who was asked is kept
    // and not counted: whoever leaves meanwhile chooses nothing, and no answer becomes another player's (CR 800.4a).
    const had = memo.scr as { told: Seat[]; now: Seat } | null;
    // (Not where the open question is put again, by a fix: what the others said before it stands.)
    if (!had) for (const k of Object.keys(run.st.bindings)) if (k.startsWith(SAID)) delete run.st.bindings[k];
    const told = had ? [...had.told] : [];
    if (answers && had) {
      told.push(had.now);
      if (seats.includes(had.now)) {
        const a = answers[0];
        const n = Math.max(0, a?.k === 'chooseType' ? options.indexOf(a.type) : 0);
        run.st.bindings[SAID + had.now] = { n: worth(options, n) };
        emit(state, 'public', { k: 'choice', seat: had.now, text: options[n] as string });
      }
    }
    const seat = seats.find((s) => !told.includes(s));
    if (seat === undefined) { memo.scr = null; return 'next'; }
    memo.scr = { told, now: seat };
    return askFor(run, makePrompt(state, { seat, for: run.obj.id, title: 'choosing one of two', body: { k: 'chooseType', options: [...options], free: false, text: 'Choose ' + orList(options) + '.' + then }, default: { k: 'chooseType', type: options[0] as string } }));
  }
  if (!answers) {
    if (seats.length === 0) return 'next';
    memo.scr = { asked: seats };
    return askFor(run, seats.map(ask), 'parallel');
  }
  for (const k of Object.keys(run.st.bindings)) if (k.startsWith(SAID)) delete run.st.bindings[k];
  const asked = (memo.scr as { asked: Seat[] } | null)?.asked ?? seats;
  asked.forEach((seat, i) => {
    // Whoever has left the game since has chosen nothing (CR 800.4a).
    if (!isPlaying(state, seat)) return;
    const a = answers[i];
    const n = options ? Math.max(0, a?.k === 'chooseType' ? options.indexOf(a.type) : 0) : Math.max(min, Math.min(max, a?.k === 'chooseNumber' ? Math.floor(a.n) : min));
    run.st.bindings[SAID + seat] = { n: options ? worth(options, n) : n };
    emit(state, 'public', { k: 'choice', seat, text: options ? options[n] as string : String(n) });
  });
  return 'next';
}
