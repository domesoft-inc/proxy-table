// Wordings of played cards that stand in no other file: what is turned face down as something, and what follows it.
import type { StepIR } from '../../ir.js';
import type { P } from './kit.js';
import { alt, lazy, lit, map, many, number, opt, punct, seq, tok, word } from './kit.js';
import { objectRef } from './target.js';
import { subtype } from './vocab.js';

type Steps = StepIR[];

const twoTwo = tok((tk) => (tk.k === 'pt' && tk.p === '2' && tk.t === '2' ? true as const : null));
/** "Turn target creature face down. It's a 2/2 Cyberman artifact creature" (CR 708.2a): what it is for as long as it lies face down. */
const downAs: P<Steps> = map(seq(word('turn'), lazy(() => objectRef), lit('face down'), punct('.'), alt(lit("it's a"), lit("they're")), twoTwo, many(subtype, undefined, 1), opt(word('artifact')), word('creature', 'creatures')),
  ([, what, , , , , kinds, artifact]) => (what.t !== 'target' || what.req.what !== 'object' || (what.req.filter?.zone ?? 'battlefield') !== 'battlefield' ? null
    : [{ op: 'turnFace', what, up: false, as: { types: artifact ? ['artifact'] : [], subtypes: kinds.map((k) => k.subtype) } }]));

/** "Copy any number of target instant spells. You may choose new targets for the copies" (CR 707.10c): one at a time, as the copies go on the stack. */
const copiesMany: P<Steps> = map(seq(word('copy'), opt(lit('each of')), lazy(() => objectRef), punct('.'), lit('you may choose new targets for the copies')), ([, , what]) =>
  (what.t !== 'target' || what.req.what !== 'object' || what.req.filter?.zone !== 'stack' || what.req.max < 2 ? null : [{ op: 'eachOne', what, body: { steps: [{ op: 'copySpell', what: { t: 'it' }, newTargets: true }] } }]));
/** "Reveal the top three cards of your library. An opponent separates those cards into two piles. Put one pile into your hand and the other on the bottom of your library in any order" (CR 701.33). */
const pilesToBottom: P<Steps> = map(seq(lit('reveal the top'), number, lit('cards of your library'), punct('.'), lit('an opponent separates those cards into two piles'), punct('.'), lit('put one pile into your hand and the other on the bottom of your library in any order')),
  ([, n]) => [{ op: 'look', who: 'you', zone: 'library', n, reveal: true }, { op: 'choosePlayer', from: 'opponent' }, { op: 'piles', one: 'hand', other: 'bottom' }]);
export const nextClauses: P<Steps>[] = [];
export const nextAcross: P<Steps> = alt(downAs, copiesMany, pilesToBottom);
