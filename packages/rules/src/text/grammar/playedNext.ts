// Wordings of played cards that stand in no other file: what is turned face down as something, and what follows it.
import type { StepIR } from '../../ir.js';
import type { P } from './kit.js';
import { alt, lazy, lit, map, many, opt, punct, seq, tok, word } from './kit.js';
import { objectRef } from './target.js';
import { subtype } from './vocab.js';

type Steps = StepIR[];

const twoTwo = tok((tk) => (tk.k === 'pt' && tk.p === '2' && tk.t === '2' ? true as const : null));
/** "Turn target creature face down. It's a 2/2 Cyberman artifact creature" (CR 708.2a): what it is for as long as it lies face down. */
const downAs: P<Steps> = map(seq(word('turn'), lazy(() => objectRef), lit('face down'), punct('.'), alt(lit("it's a"), lit("they're")), twoTwo, many(subtype, undefined, 1), opt(word('artifact')), word('creature', 'creatures')),
  ([, what, , , , , kinds, artifact]) => (what.t !== 'target' || what.req.what !== 'object' || (what.req.filter?.zone ?? 'battlefield') !== 'battlefield' ? null
    : [{ op: 'turnFace', what, up: false, as: { types: artifact ? ['artifact'] : [], subtypes: kinds.map((k) => k.subtype) } }]));

export const nextClauses: P<Steps>[] = [];
export const nextAcross: P<Steps> = alt(downAs);
