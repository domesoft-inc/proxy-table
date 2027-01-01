// Voting (CR 701.38): each player votes once (more often where a rule says so, CR 701.38d: the votes one
// after the other, before the next player's), in turn order from the player who controls the effect,
// for one of the words the card lists or for an object it describes. A secret vote is asked of
// everybody at once, in private, and nothing is said of it until every vote is in.
import { makePrompt } from '../agenda.js';
import { allChars, chars } from '../characteristics.js';
import { emit } from '../events.js';
import type { StepIR } from '../ir.js';
import { matchesObjectFilter } from '../layers.js';
import type { Answer, Prompt } from '../prompts.js';
import type { ObjId, Seat } from '../state.js';
import { ruleBoard } from '../rules.js';
import { apnapOrder } from '../state.js';
import { orList } from '../text/explainChance.js';
import { seatWord } from '../turnOrder.js';
import type { Out, Run, StepOf } from './context.js';
import { inWords } from './choices.js';
import { MANUAL, SAID, askFor, chosenOf, filterEnv } from './context.js';

/** The names of the bindings a vote leaves (ir.ts StepIR vote). */
export const votesFor = (option: string): string => 'votes:' + option;
export const votesAgainst = (option: string): string => 'against:' + option;
export const VOTES_CAST = 'votesCast';
/** What a player says who may vote again and does not. */
export const NO_MORE_VOTES = 'no more votes';
const PERMANENT_TYPES = ['artifact', 'battle', 'creature', 'enchantment', 'land', 'planeswalker'] as const;

/** Turn order from this player (CR 701.38a, 103.1). */
function from(run: Run, first: Seat): Seat[] {
  const order = apnapOrder(run.state);
  const at = order.indexOf(first);
  return at < 0 ? order : [...order.slice(at), ...order.slice(0, at)];
}

/** The question for a vote for a player. Who votes once more may as well vote for the same one. */
const playerVote = (seat: Seat, options: Seat[], then: string, again: string) => ({
  body: { k: 'choosePlayer' as const, options, text: again + 'Vote for a player.' + then }, default: { k: 'choosePlayer' as const, seat: options[0] ?? seat },
});

/** The same of who need not vote again: the players by their seats, and none of them. */
const playerOrNone = (seat: Seat, options: Seat[], then: string, again: string) => ({
  body: { k: 'chooseType' as const, options: [...options.map(seatWord), NO_MORE_VOTES], free: false as const, text: again + 'Vote for a player.' + then }, default: { k: 'chooseType' as const, type: seatWord(options[0] ?? seat) },
});

/** The votes so far, each with the player who cast it, who is being asked, and which of those need not vote: a player, and what gives another vote, may leave the game meanwhile. */
interface Ballot { cast: [Seat, string | null][]; asked: Seat[]; may: Seat[] }

export function vote(run: Run, step: StepOf<'vote'>, answers: Answer[] | null): Out {
  const { state, lib, memo } = run;
  const seats = from(run, run.you);
  const { options, filter } = step;
  const people = step.players === undefined ? null : seats.map(String);
  const things = people ?? (filter === undefined ? [] : allChars(state, lib, filter.zone ?? 'battlefield').filter((d) => matchesObjectFilter(state, filter, d, run.you, run.self, filterEnv(run))).map((d) => d.id));
  if (options === undefined ? filter === undefined && people === null : options.length === 0) return MANUAL('Each player votes (the engine could not tell for what).');
  /** One vote each: an option, an object, or null for none. */
  const scr = (memo.scr ?? null) as Ballot | null;
  const cast: [Seat, string | null][] = scr ? [...scr.cast] : [];
  const choices: readonly string[] = options ?? things;
  // What comes of it is the rest of the effect, whose "you" is the player who controls it (CR 701.38a).
  const rest = memo.q.slice(1).filter((s): s is StepIR => !s.op.startsWith('_'));
  const then = (seat: Seat): string => (rest.length === 0 ? '' : ' Then' + (seat === run.you ? '' : ' ("you" is ' + seatWord(run.you) + ')') + ': ' + inWords(run, { steps: rest }).replace(/\.$/, '') + '.');
  // Another vote for each rule that gives this player one (CR 701.38d); those that need not be used come last.
  const more = ruleBoard(state, lib).mods.flatMap((m) => (m.rule.k === 'extraVote' ? [{ seat: m.src.controller, may: m.rule.may === true }] : []));
  const votesOf = (seat: Seat): boolean[] => [false, ...more.filter((m) => m.seat === seat).map((m) => m.may).sort((a, b) => Number(a) - Number(b))];
  const mayPass = (seat: Seat): boolean => votesOf(seat)[cast.filter(([by]) => by === seat).length] === true;
  const wants = (seat: Seat): boolean => cast.filter(([by]) => by === seat).length < votesOf(seat).length;
  const again = (seat: Seat): string => (!cast.some(([by]) => by === seat) ? '' : mayPass(seat) ? 'You may vote once more. ' : 'Your next vote. ');
  const prompt = (seat: Seat): Prompt => makePrompt(state, {
    seat, for: run.obj.id, title: 'voting', ...(step.secret ? { private: true } : {}),
    ...(people && mayPass(seat) ? playerOrNone(seat, people.filter((p) => step.players !== 'another' || p !== String(seat)).map(Number), then(seat), again(seat)) : people ? playerVote(seat, people.filter((p) => step.players !== 'another' || p !== String(seat)).map(Number), then(seat), again(seat)) : options ? { body: { k: 'chooseType' as const, options: [...options, ...(mayPass(seat) ? [NO_MORE_VOTES] : [])], free: false as const, text: again(seat) + 'Vote for ' + orList(options) + '.' + then(seat) }, default: { k: 'chooseType' as const, type: options[0] as string } }
      : { body: { k: 'chooseObjects' as const, from: things, min: step.upTo || mayPass(seat) ? 0 : 1, max: 1, text: again(seat) + (step.upTo || mayPass(seat) ? 'Vote for one of these, or for none.' : 'Vote for one of these.') + then(seat) }, default: { k: 'chooseObjects' as const, objs: step.upTo ? [] : things.slice(0, 1) } }),
  });
  // An answer is read as the question that was asked, whatever has changed since.
  const said = (a: Answer | undefined, seat: Seat): string | null => {
    const could = scr?.may.includes(seat) === true;
    if (people) { const open = people.filter((p) => step.players !== 'another' || p !== String(seat)); if (could && a?.k === 'chooseType') return open.find((x) => seatWord(Number(x)) === a.type) ?? null; const p = a?.k === 'choosePlayer' ? String(a.seat) : ''; return open.includes(p) ? p : open[0] ?? null; }
    const v = a?.k === 'chooseType' ? a.type : chosenOf(a ? [a] : null, 0)[0] ?? null;
    return v !== null && choices.includes(v) ? v : step.upTo || could ? null : choices[0] ?? null;
  };
  const say = (seat: Seat, v: string | null): void => {
    const name = v === null ? 'nothing' : people ? seatWord(Number(v)) : options ? v : chars(state, lib, v).name || 'a face-down permanent';
    emit(state, 'public', { k: 'choice', seat, text: 'to vote for ' + name });
  };
  if (choices.length > 0) {
    if (step.secret) {
      // Nobody sees a vote before all of them are in: one group of private questions (CR 101.4a).
      if (answers) scr?.asked.forEach((seat, i) => { if (!seats.includes(seat)) return; const v = said(answers[i], seat); cast.push([seat, v]); });
      // Those with another vote are asked again, still before anything is shown.
      const left = answers ? seats.filter(wants) : seats;
      if (left.length > 0) { memo.scr = { cast, asked: left, may: left.filter(mayPass) }; return askFor(run, left.map(prompt), 'parallel'); }
      for (const [seat, v] of cast) say(seat, v);
    } else {
      const seat = scr?.asked[0];
      // Whoever was asked and has left the game since votes for nothing (CR 800.4a).
      if (answers && seat !== undefined && seats.includes(seat)) { const v = said(answers[0], seat); cast.push([seat, v]); say(seat, v); }
      const next = seats.find(wants);
      if (next !== undefined) { memo.scr = { cast, asked: [next], may: [next].filter(mayPass) }; return askFor(run, prompt(next)); }
    }
  }
  const votes = cast.map(([, v]) => v);
  emit(state, 'public', { k: 'did', act: 'finishVoting', seat: run.you, votes: cast.flatMap(([seat, v]): [Seat, string][] => (v === null ? [] : [[seat, v]])) });
  const count = (v: string): number => votes.filter((x) => x === v).length;
  run.st.bindings[VOTES_CAST] = { n: votes.filter((v) => v !== null).length };
  // How many each player or thing got; how often each player voted for each word (Quantity said).
  for (const k of Object.keys(run.st.bindings)) if (k.startsWith(SAID)) delete run.st.bindings[k];
  if (!options) for (const v of things) run.st.bindings[SAID + v] = { n: count(v) };
  else for (const seat of seats) for (const o of options) run.st.bindings[SAID + seat + ':' + o] = { n: cast.filter(([by, v]) => by === seat && v === o).length };
  if (people) return 'next';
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
