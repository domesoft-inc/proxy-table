// Words for the instructions, amounts and conditions about dice, coins, random picks, chosen values
// and divided amounts, as grammar/chance.ts and grammar/chanceWords.ts read them back. explain.ts
// asks here first.
import { nameKindText } from './grammar/searchTheirs.js';
import type { ConditionIR, Duration, ObjectFilter, PlayerRef, Quantity, Ref, StepIR } from '../ir.js';
import { KEYWORDS } from '../keywords.js';
import { AGAINST, VOTES, VOTES_CAST } from './grammar/voting.js';
import { CHOSEN_VALUE, CLASH_WON, FLIPS_WON, HEADS_UP, ROLLED, ROLLED_OTHER } from './grammar/chanceWords.js';

const ORDINALS = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth'];
export const orList = (items: readonly string[]): string =>
  (items.length <= 1 ? items[0] ?? '' : items.length === 2 ? items[0] + ' or ' + items[1] : items.slice(0, -1).join(', ') + ', or ' + items[items.length - 1]);

/** "A +1/+1 counter or two charge counters": the kinds to choose from, each with how many of it. */
export const counterChoices = (kinds: readonly string[], amounts: readonly number[] | undefined, amount: (n: number) => string): string =>
  orList(kinds.map((k, i) => (amounts?.[i] === 1 ? (/^[aeiou]/.test(k) ? 'an ' : 'a ') + k + ' counter' : amount(amounts?.[i] ?? 1) + ' ' + k + ' counters')));

/** "the result", "the chosen number": a number an earlier instruction of the effect made; null for any other amount. */
export function chanceQuantity(q: Quantity): string | null {
  if (typeof q !== 'object' || !('bound' in q)) return null;
  if (q.bound.startsWith(VOTES)) return 'the number of ' + q.bound.slice(VOTES.length) + ' votes';
  return q.bound === ROLLED ? 'the result' : q.bound === ROLLED_OTHER ? 'the other result' : q.bound === CHOSEN_VALUE ? 'the chosen number' : q.bound === HEADS_UP ? 'the number of coins that came up heads' : q.bound === FLIPS_WON ? 'the number of flips you won' : q.bound === 'flipsLost' ? 'the number of flips you lost' : q.bound === 'rolledKinds' ? 'the number of different results' : q.bound === 'rolledEven' ? 'the number of even results' : q.bound === 'rolledOdd' ? 'the number of odd results' : null;
}

/** "chose the highest number", "received no votes": of one player, after such a choice or vote; null for anything else. */
export function secretCondition(c: ConditionIR): string | null {
  const not = c.c === 'not';
  const k = c.c === 'not' ? c.cond : c;
  if (k.c !== 'compare' || typeof k.a !== 'object' || !('said' in k.a) || k.a.said !== 'thatPlayer') return null;
  if (typeof k.b === 'object' && 'said' in k.b) return (not ? "didn't choose" : 'chose') + ' the ' + (k.b.said === 'most' ? 'highest' : 'lowest') + ' number';
  if (not) return null;
  if (k.a.option !== undefined) return 'voted for ' + k.a.option;
  return k.a.votes ? (k.b === 0 ? 'received no votes' : 'received one or more votes') : null;
}

/** What was chosen in secret, or the votes a player or a thing got (StepIR secretly, vote). */
export function saidText(q: Extract<Quantity, { said: unknown }>): string {
  if (q.option !== undefined) return 'the number of ' + q.option + ' votes ' + (q.said === 'you' ? 'you' : 'that player') + ' cast';
  return q.said === 'most' ? 'the highest number chosen' : q.said === 'least' ? 'the lowest number chosen' : q.votes ? 'the number of votes ' + (q.said === 'you' ? 'you' : q.said === 'it' ? 'it' : 'that player') + ' received' : 'the number ' + (q.said === 'you' ? 'you' : 'that player') + ' chose';
}

/** "2 ... for each flip you won": the amount said before the thing counted, and the words after it. */
export function chanceEach(q: Quantity): { n: string; tail: string } | null {
  if (typeof q !== 'object') return null;
  if ('bound' in q && q.bound.startsWith(VOTES)) return { n: '1', tail: ' for each ' + q.bound.slice(VOTES.length) + ' vote' };
  if ('times' in q && typeof q.of === 'object' && 'bound' in q.of && q.of.bound.startsWith(VOTES) && q.times > 0) return { n: String(q.times), tail: ' for each ' + q.of.bound.slice(VOTES.length) + ' vote' };
  if ('bound' in q && (q.bound === 'rolledEven' || q.bound === 'rolledOdd')) return { n: '1', tail: ' for each ' + (q.bound === 'rolledEven' ? 'even' : 'odd') + ' result' };
  if ('bound' in q && q.bound === 'flipsLost') return { n: '1', tail: ' for each flip you lost' };
  if ('bound' in q && q.bound === 'rolledKinds') return { n: '1', tail: ' for each different result' };
  if ('bound' in q && q.bound === HEADS_UP) return { n: '1', tail: ' for each coin that came up heads' };
  if ('bound' in q && q.bound === FLIPS_WON) return { n: '1', tail: ' for each flip you won' };
  if ('times' in q && typeof q.of === 'object' && 'bound' in q.of && q.of.bound === FLIPS_WON && q.times > 0) return { n: String(q.times), tail: ' for each flip you won' };
  return null;
}

/** "the result is 13 or less", "the result equals the chosen number", "you chose the second": null for any other condition. */
export function chanceCondition(c: ConditionIR): string | null {
  if (c.c !== 'compare' || typeof c.a !== 'object' || !('bound' in c.a)) return null;
  if (c.a.bound === VOTES_CAST) return 'nothing got votes';
  if (c.a.bound.startsWith(VOTES_CAST + ':')) return 'no ' + c.a.bound.slice(VOTES_CAST.length + 1) + ' got votes';
  if (c.a.bound.startsWith(VOTES) && typeof c.b === 'object' && 'bound' in c.b && c.b.bound.startsWith(AGAINST)) return c.a.bound.slice(VOTES.length) + ' gets more votes' + (c.cmp === '>=' ? ' or the vote is tied' : '');
  if (c.a.bound === CLASH_WON) return 'you win';
  if (c.a.bound === HEADS_UP && typeof c.b === 'number') return c.cmp === '=' ? c.b + ' coins came up heads' : c.b + ' or more coins came up heads';
  if (c.a.bound === FLIPS_WON && c.cmp === '>=' && typeof c.b === 'number') return 'you won ' + c.b + ' or more flips';
  const face = /^rolled:(\d+)$/.exec(c.a.bound);
  if (face) return 'you rolled ' + face[1] + ' ' + (c.cmp === '=' ? 'exactly ' + String(c.b) + ' times' : String(c.b) + ' times or more');
  const tail = c.cmp === '=' ? '' : c.cmp === '<=' ? ' or less' : c.cmp === '>=' ? ' or greater' : null;
  if (c.a.bound === ROLLED) {
    if (typeof c.b === 'number') return tail !== null ? 'the result is ' + c.b + tail : 'the result is ' + (c.cmp === '>' ? 'greater than ' : c.cmp === '<' ? 'less than ' : 'not ') + c.b;
    return chanceQuantity(c.b) !== null && c.cmp === '=' ? 'the result equals ' + chanceQuantity(c.b) : null;
  }
  if (c.a.bound === CHOSEN_VALUE && typeof c.b === 'number' && c.cmp === '=') return 'you chose the ' + (ORDINALS[c.b] ?? c.b + 1 + 'th');
  return null;
}

/** What explain.ts lends: its own words for references, amounts, durations and players. */
export interface ChanceWords {
  ref: (r: Ref) => string;
  filter: (f: ObjectFilter) => string;
  amount: (q: Quantity) => string;
  /** What follows an amount: " for each Soldier you control". */
  each: (q: Quantity) => string;
  dur: (d: Duration) => string;
  who: (p: PlayerRef, verb: string, third: string) => string;
}

/** The instruction in words, or null when it is none of this file's. */
export function chanceStep(s: StepIR, w: ChanceWords): string | null {
  switch (s.op) {
    case 'roll': if (s.more !== undefined) return 'roll a d' + s.sides + ' plus an additional d' + s.sides + w.each(s.more);
      if (s.keep) return 'roll two d' + s.sides + (s.keep === 'choose' ? ' and choose one result' : ' and ignore the lower roll');
      if (s.add !== undefined || s.subtract !== undefined) return 'roll a d' + s.sides + (s.add !== undefined ? ' and add ' + w.amount(s.add) : ' and subtract ' + w.amount(s.subtract ?? 0));
      return s.n === undefined ? 'roll a d' + s.sides : 'roll ' + w.amount(s.n) + ' d' + s.sides + (s.total ? ' and total the results' : '');
    case 'secretly': return (s.whoRef ? 'you and target opponent each secretly choose ' : (s.who === 'eachOpponent' ? 'each opponent ' : 'each player ') + (s.aloud ? '' : 'secretly ') + 'chooses ') + (s.options ? orList(s.options) : 'a number') + ', then those choices are revealed';
    case 'vote': return (s.secret ? 'each player secretly votes for ' : 'starting with you, each player votes for ') + (s.players ? (s.players === 'another' ? 'another player' : 'a player') : s.options ? orList(s.options) : (s.upTo ? 'up to one ' : 'a ') + w.filter(s.filter ?? {})) + (s.secret ? ', then those votes are revealed' : '');
    case 'chooseValue':
      if (s.of === 'cardName') return (s.who === undefined ? 'choose ' : 'that player chooses ') + nameKindText(s.kind);
      if (s.of === 'color') return 'choose a color';
      if (s.land) return 'choose a ' + (s.land === 'basic' ? 'basic ' : '') + 'land type';
      if (s.of === 'creatureType') return 'choose a creature type';
      if (s.commanders) return 'choose a commander you own on the battlefield or in the command zone';
      if (s.of === 'number' && s.values === undefined) return 'choose a number from ' + (s.min ?? 0) + ' to ' + (s.max ?? s.min ?? 0);
      return 'choose ' + orList(s.of === 'number' ? (s.values ?? []).map(String) : s.options ?? []) + (s.random ? ' at random' : '');
    case 'flip': return s.untilLost ? 'flip a coin until you lose a flip' + (s.stop ? ' or choose to stop flipping' : '') + (s.wasted ? '. If you lose a flip, ~ has no effect' : '') : s.n === undefined ? null : s.n === 2 ? 'flip a coin twice' : 'flip a coin ' + w.amount(s.n) + ' times';
    case 'discard': return s.random && !s.filter ? w.who(s.who, 'discard', 'discards') + ' ' + (s.n === 1 ? 'a card' : w.amount(s.n) + ' cards') + ' at random' : null;
    case 'grant': {
      if (!s.oneOf) return null;
      // "From colorless or from the color of your choice".
      { const [also, ...colors] = s.abilities;
        if (colors.length === 5 && also?.kind === 'keyword' && also.kw === 'protection' && colors.every((a) => a.kind === 'keyword' && a.kw === 'protection' && a.filter?.colors?.length === 1)) return w.ref(s.what) + ' gains protection from ' + (also.filter?.colorless ? 'colorless' : 'artifacts') + ' or from the color of your choice' + w.dur(s.dur); }
      if (s.abilities.length === 5 && s.abilities.every((a) => a.kind === 'keyword' && a.kw === 'protection' && a.filter?.colors?.length === 1)) return w.ref(s.what) + ' gains protection from the color of ' + (s.chooser ? "its controller's" : 'your') + ' choice' + w.dur(s.dur);
      const names = s.abilities.map((a) => (a.kind !== 'keyword' ? a.span.text : KEYWORDS[a.kw].name.toLowerCase() + (a.kw === 'protection' && a.filter?.colors?.length === 1 ? ' from ' + { W: 'white', U: 'blue', B: 'black', R: 'red', G: 'green' }[a.filter.colors[0]!] : '')));
      return w.ref(s.what) + ' gains your choice of ' + orList(names) + w.dur(s.dur);
    }
    case 'counters':
      if (s.divide) return 'distribute ' + (s.upTo ? 'up to ' : '') + w.amount(s.n) + ' ' + s.kind + ' counters among ' + w.ref(s.on);
      if (s.kinds && s.amounts) return 'put your choice of ' + counterChoices(s.kinds, s.amounts, w.amount) + ' on ' + w.ref(s.on);
      if (s.kinds) return 'put your choice of ' + (/^[aeiou]/.test(s.kinds[0] ?? '') ? 'an ' : 'a ') + orList(s.kinds) + ' counter on ' + w.ref(s.on);
      return null;
    case 'damage': return s.divide ? (s.from ? w.ref(s.from) : '~') + ' deals ' + w.amount(s.n) + ' damage divided as you choose among ' + w.ref(s.to) : null;
    default: return null;
  }
}

/** "For each player who chose fame": the choice by its name, where the instruction knows only which of them it was. */
export const choiceNamed = (said: string, options: readonly string[]): string =>
  said.replace(/ of whom this is true: for that player, the number that player chose is equal to (\d+),/g, (all: string, n: string) => (options[Number(n)] === undefined ? all : ' who chose ' + (options[Number(n)] as string) + ','));
