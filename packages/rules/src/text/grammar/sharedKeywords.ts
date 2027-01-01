// "Creatures you control gain flying until end of turn if a creature you control has flying. The same is
// true for first strike, landwalk, and protection": abilities handed on by kind. Of landwalk and
// protection each one there is is handed on with its own quality (CR 702.14a, 702.16a); two of the same
// kind with different qualities are two abilities.
import type { KeywordId, ObjectFilter, Ref, SharedKind, StepIR } from '../../ir.js';
import { filterPhrase } from './filter.js';
import type { P } from './kit.js';
import { alt, lit, many, map, opt, punct, seq, word } from './kit.js';
import { objectRef } from './target.js';
import { keywordName, PLAIN_KEYWORDS } from './vocab.js';

export const sharedKind: P<SharedKind> = alt<P<SharedKind>[]>(
  map(word('landwalk'), () => 'landwalk' as const),
  map(word('protection'), () => 'protection' as const),
  map(keywordName, (k: KeywordId) => (PLAIN_KEYWORDS.has(k) ? k : null)),
);
/** "flying", "flying and trample", "flying, first strike, and trample". */
const kinds: P<SharedKind[]> = map(seq(sharedKind, many(map(seq(alt(seq(punct(','), word('and')), punct(','), word('and')), sharedKind), ([, k]) => k))), ([k, rest]) => [k, ...rest]);

const has: P<{ among: ObjectFilter; kind: SharedKind }> = alt<P<{ among: ObjectFilter; kind: SharedKind }>[]>(
  map(seq(lit('if a'), filterPhrase, word('has'), sharedKind), ([, f, , k]) => (f.plural || f.f.controller !== 'you' ? null : { among: f.f, kind: k })),
  map(seq(lit('if you control a creature with'), sharedKind), ([, k]) => ({ among: { types: ['creature'], controller: 'you' }, kind: k })),
);

/** The two sentences, read together. Whom it is given to are permanents already spoken of or described, never a target. */
export const sharedKeywords: P<StepIR[]> = map(
  seq(objectRef, word('gain', 'gains'), sharedKind, lit('until end of turn'), opt(punct(',')), has, opt(map(seq(punct('.'), lit('the same is true for'), kinds), ([, , k]) => k))),
  ([what, , first, , , cond, rest]): StepIR[] | null => {
    const all = [first, ...(rest ?? [])];
    if (cond.kind !== first || new Set(all).size !== all.length || (what as Ref).t === 'target') return null;
    return [{ op: 'shareKeywords', what, among: cond.among, kinds: all, dur: 'untilEOT' }];
  },
);
