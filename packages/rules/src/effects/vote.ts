// Voting (CR 701.38): each player votes once, in turn order from the player who controls the effect,
// for one of the words the card lists or for an object it describes. A secret vote is asked of
// everybody at once, in private, and nothing is said of it until every vote is in.
import { makePrompt } from '../agenda.js';
import { allChars, chars } from '../characteristics.js';
import { emit } from '../events.js';
import type { StepIR } from '../ir.js';
import { matchesObjectFilter } from '../layers.js';
import type { Answer, Prompt } from '../prompts.js';
import type { ObjId, Seat } from '../state.js';
import { apnapOrder } from '../state.js';
import { orList } from '../text/explainChance.js';
import { seatWord } from '../turnOrder.js';
import type { Out, Run, StepOf } from './context.js';
import { inWords } from './choices.js';
import { MANUAL, askFor, chosenOf, filterEnv } from './context.js';

/** The names of the bindings a vote leaves (ir.ts StepIR vote). */
export const votesFor = (option: string): string => 'votes:' + option;
export const votesAgainst = (option: string): string => 'against:' + option;
export const VOTES_CAST = 'votesCast';
const PERMANENT_TYPES = ['artifact', 'battle', 'creature', 'enchantment', 'land', 'planeswalker'] as const;

/** Turn order from this player (CR 701.38a, 103.1). */
function from(run: Run, first: Seat): Seat[] {
  const order = apnapOrder(run.state);
  const at = order.indexOf(first);
  return at < 0 ? order : [...order.slice(at), ...order.slice(0, at)];
}

/** The votes so far, each with the player who cast it, and who is being asked: a player may leave the game meanwhile. */
interface Ballot { cast: [Seat, string | null][]; asked: Seat[] }

export function vote(run: Run, step: StepOf<'vote'>, answers: Answer[] | null): Out {
  const { state, lib, memo } = run;
  const seats = from(run, run.you);
  const { options, filter } = step;
  const things = filter === undefined ? [] : allChars(state, lib, filter.zone ?? 'battlefield').filter((d) => matchesObjectFilter(state, filter, d, run.you, run.self, filterEnv(run))).map((d) => d.id);
  if (options === undefined ? filter === undefined : options.length === 0) return MANUAL('Each player votes (the engine could not tell for what).');
  /** One vote each: an option, an object, or null for none. */
  const scr = (memo.scr ?? null) as Ballot | null;
  const cast: [Seat, string | null][] = scr ? [...scr.cast] : [];
  const choices: readonly string[] = options ?? things;
  // What comes of it is the rest of the effect, whose "you" is the player who controls it (CR 701.38a).
  const rest = memo.q.slice(1).filter((s): s is StepIR => !s.op.startsWith('_'));
  const then = (seat: Seat): string => (rest.length === 0 ? '' : ' Then' + (seat === run.you ? '' : ' ("you" is ' + seatWord(run.you) + ')') + ': ' + inWords(run, { steps: rest }).replace(/\.$/, '') + '.');
  const prompt = (seat: Seat): Prompt => makePrompt(state, {
    seat, for: run.obj.id, title: 'voting', ...(step.secret ? { private: true } : {}),
    ...(options ? { body: { k: 'chooseType' as const, options: [...options], free: false as const, text: 'Vote for ' + orList(options) + '.' + then(seat) }, default: { k: 'chooseType' as const, type: options[0] as string } }
      : { body: { k: 'chooseObjects' as const, from: things, min: step.upTo ? 0 : 1, max: 1, text: (step.upTo ? 'Vote for one of these, or for none.' : 'Vote for one of these.') + then(seat) }, default: { k: 'chooseObjects' as const, objs: step.upTo ? [] : things.slice(0, 1) } }),
  });
  const said = (a: Answer | undefined): string | null => {
    const v = a?.k === 'chooseType' ? a.type : chosenOf(a ? [a] : null, 0)[0] ?? null;
    return v !== null && choices.includes(v) ? v : step.upTo ? null : choices[0] ?? null;
  };
  const say = (seat: Seat, v: string | null): void => {
    const name = v === null ? 'nothing' : options ? v : chars(state, lib, v).name || 'a face-down permanent';
    emit(state, 'public', { k: 'choice', seat, text: 'votes for ' + name });
  };
  if (choices.length > 0) {
    if (step.secret) {
      // Nobody sees a vote before all of them are in: one group of private questions (CR 101.4a).
      if (!answers) { memo.scr = { cast, asked: seats }; return askFor(run, seats.map(prompt), 'parallel'); }
      scr?.asked.forEach((seat, i) => { if (!seats.includes(seat)) return; const v = said(answers[i]); cast.push([seat, v]); say(seat, v); });
    } else {
      const seat = scr?.asked[0];
      // Whoever was asked and has left the game since votes for nothing (CR 800.4a).
      if (answers && seat !== undefined && seats.includes(seat)) { const v = said(answers[0]); cast.push([seat, v]); say(seat, v); }
      const next = seats.find((s) => !cast.some(([by]) => by === s));
      if (next !== undefined) { memo.scr = { cast, asked: [next] }; return askFor(run, prompt(next)); }
    }
  }
  const votes = cast.map(([, v]) => v);
  const count = (v: string): number => votes.filter((x) => x === v).length;
  run.st.bindings[VOTES_CAST] = { n: votes.filter((v) => v !== null).length };
  // "If no creature got votes": how many went to objects of each type.
  if (!options) for (const type of PERMANENT_TYPES) run.st.bindings[VOTES_CAST + ':' + type] = { n: votes.filter((v) => v !== null && chars(state, lib, v).types.includes(type)).length };
  if (options) {
    for (const o of options) {
      run.st.bindings[votesFor(o)] = { n: count(o) };
      run.st.bindings[votesAgainst(o)] = { n: Math.max(0, ...options.filter((x) => x !== o).map(count)) };
    }
    return 'next';
  }
  const most = Math.max(0, ...things.map(count));
  memo.voted = most === 0 ? [] : things.filter((id: ObjId) => count(id) === most);
  memo.them = [...memo.voted];
  return 'next';
}
