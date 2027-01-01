// Keyword actions that ask somebody something, and what goes with them:
//  - "the Ring tempts you", "your Ring-bearer" (CR 701.54; ring.ts);
//  - "incubate 3", "incubate X" (CR 701.53): an Incubator token that enters with that many +1/+1 counters;
//  - "you may reselect which player or permanent ... is attacking" (CR 508.7; effects/reselect.ts);
//  - "that creature's controller sacrifices it" (CR 701.21a).
// "Faces a villainous choice" (CR 701.55) is read by effect.ts, which reads its two options.
import type { ObjectFilter, PlayerRef, Quantity, Ref, StepIR } from '../../ir.js';
import type { Token } from '../lexer.js';
import type { P } from './kit.js';
import { alt, lit, map, not, number, opt, punct, seq, word } from './kit.js';
import { amount } from './quantity.js';
import { itRef, target } from './target.js';

type Steps = StepIR[];

export const RING_BEARER_YOURS: ObjectFilter = { controller: 'you', designation: 'ringBearer' };

const ringTempts: P<Steps> = map(lit('the ring tempts you'), (): Steps => [{ op: 'ringTempts' }]);

const incubator = (n: Quantity, under?: PlayerRef): Steps => [
  { op: 'token', spec: { colors: [], supertypes: [], types: ['artifact'], subtypes: ['Incubator'], abilities: [], predefined: 'Incubator' }, n: 1, enters: { kind: '+1/+1', n }, ...(under ? { under } : {}) },
];
/** More times than any card says are not written out: a short text with a huge number in it would fill the memory of who reads it. */
const MOST_TIMES = 20;
const incubate: P<Steps> = alt(
  map(seq(word('incubate'), amount, opt(alt(map(word('twice'), () => 2), map(seq(number, word('times')), ([n]) => n)))), ([, n, times = 1]): Steps | null => (times > MOST_TIMES ? null : Array.from({ length: times }, () => incubator(n)).flat())),
  // "Exile target nonland permanent. Its controller incubates X, where X is its mana value": that player creates it (CR 701.53a).
  map(seq(lit('its controller incubates'), alt(map(seq(word('x'), punct(','), lit('where x is its mana value')), (): Quantity => ({ stat: 'manaValue', of: { t: 'it' } })), map(seq(amount, not(punct(','))), ([n]) => n))), ([, n]) => incubator(n, 'controllerOfIt')),
);

/** "Incubate X twice, where X is its mana value": one X for both (CR 608.2h), as it was for the first; "it" is the first Incubator by the second. */
export const sameIncubated = (steps: readonly StepIR[]): StepIR[] => steps.map((s, i) => {
  const before = steps[i - 1];
  const words = JSON.stringify(s);
  if (s.op !== 'token' || s.spec.predefined !== 'Incubator' || !words.includes('"stat":') || JSON.stringify(before) !== words) return s;
  return JSON.parse(words, (_k, v: unknown) => {
    const q = v as { stat?: string; of?: { t?: string } } | null;
    return typeof q === 'object' && q !== null && q.stat !== undefined && q.of?.t === 'it' ? { ...q, again: true } : v;
  }) as StepIR;
});

/** "Its controller sacrifices it", "that creature's controller sacrifices it": its controller, whoever that is (CR 701.21a). */
const theirSacrifice: P<Steps> = alt(
  map(seq(word('that'), word("creature's", "permanent's"), lit('controller sacrifices it')), ([, w]): Steps => [{ op: 'sacrifice', what: { t: 'it', noun: w === "creature's" ? 'creature' : 'permanent' }, byController: true }]),
  map(lit('its controller sacrifices it'), (): Steps => [{ op: 'sacrifice', what: { t: 'it' }, byController: true }]),
);

export const temptingClauses: P<Steps>[] = [ringTempts, incubate, theirSacrifice];

const whichPlayer = seq(lit('you may reselect which player'), alt(lit('or permanent'), lit('or planeswalker'), seq(punct(','), lit('planeswalker'), punct(','), lit('or battle'))));
const attackers: P<Ref> = map(target, (r) => (r.t === 'target' && r.req.what === 'object' && r.req.filter?.attacking === true ? r : null));

/** Tried before "you may": the choice is one question, and going on as before is one of its answers. */
export const reselects: P<Steps> = map(seq(whichPlayer, alt(attackers, itRef), lit('is attacking')), ([, what]): Steps => [{ op: 'reselect', what }]);

/** "Choose up to two target attacking creatures. For each of them, you may reselect ... that creature is attacking." */
export const reselectsEach: P<Steps> = map(seq(word('choose'), attackers, punct('.'), opt(seq(lit('for each of them'), punct(','))), whichPlayer, alt(lit('that creature'), word('it')), lit('is attacking')),
  ([, what]): Steps => [{ op: 'reselect', what }]);

/** "They sacrifice a creature" as words about "that player" (CR 701.55a): the verb after each "they" gets its ending. */
export function saidOfThatPlayer(toks: readonly Token[]): Token[] {
  const out: Token[] = [];
  for (let i = 0; i < toks.length; i++) {
    const tk = toks[i] as Token;
    if (tk.k !== 'word' || tk.w !== 'they') { out.push(tk); continue; }
    out.push({ ...tk, w: 'that', raw: 'that' }, { ...tk, w: 'player', raw: 'player' });
    const verb = toks[i + 1];
    if (verb?.k !== 'word') continue;
    // ("They scry" becomes "that player scries".)
    const w = /(?:s|ch|sh|x)$/.test(verb.w) ? verb.w : /[^aeiou]y$/.test(verb.w) ? verb.w.slice(0, -1) + 'ies' : verb.w + 's';
    out.push({ ...verb, w, raw: w });
    i++;
  }
  return out;
}
