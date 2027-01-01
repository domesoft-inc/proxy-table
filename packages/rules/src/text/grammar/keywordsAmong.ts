// "As long as a card exiled with ~ has protection, equipped creature has protection", "as long as a creature card with
// landwalk is in a graveyard, ~ has landwalk": a keyword handed on by its kind, each with its own quality (CR 702.14a,
// 702.16a), from cards that are not on the battlefield. Said of each keyword on a line of its own (sameWords.ts sameForEach).
import type { ObjectFilter, SharedKind, StaticIR } from '../../ir.js';
import { counterKind } from './counterWords.js';
import { filterPhrase } from './filter.js';
import type { P } from './kit.js';
import { alt, lazy, lit, map, punct, seq, word } from './kit.js';
import { sharedKind } from './sharedKeywords.js';
import { affected } from './static.js';

/** "A card exiled with ~", "an exiled card used to craft it", "an exiled creature card with a blood counter on it". */
const cardThere: P<ObjectFilter> = alt<P<ObjectFilter>[]>(
  map(seq(lit('an exiled creature card with'), word('a', 'an'), counterKind, lit('counter on it')), ([, , kind]) => ({ types: ['creature'], zone: 'exile', counters: { kind } })),
  map(seq(word('a', 'an'), filterPhrase), ([, f]) => (f.plural || f.f.zone !== 'exile' ? null : f.f)),
);
const among: P<{ of: ObjectFilter; kind: SharedKind }> = alt<P<{ of: ObjectFilter; kind: SharedKind }>[]>(
  map(seq(cardThere, word('has'), sharedKind), ([of, , kind]) => ({ of, kind })),
  map(seq(lit('a creature card with'), sharedKind, lit('is in a graveyard')), ([, kind]) => ({ of: { types: ['creature'], zone: 'graveyard' }, kind })),
);
const receives: P<{ who: Extract<StaticIR, { layer: unknown }>['affected']; kind: SharedKind }> = map(seq(lazy(() => affected), word('has', 'have'), sharedKind), ([who, , kind]) => ({ who, kind }));
const both = (a: { of: ObjectFilter; kind: SharedKind }, b: { who: Extract<StaticIR, { layer: unknown }>['affected']; kind: SharedKind }): { mods: StaticIR[] } | null =>
  (a.kind !== b.kind ? null : { mods: [{ layer: '6', affected: b.who, modify: { k: 'addKeywordsOf', of: a.of, kind: a.kind } }] });
export const keywordsAmong: P<{ mods: StaticIR[] }> = alt<P<{ mods: StaticIR[] }>[]>(
  map(seq(lit('as long as'), among, punct(','), receives), ([, a, , b]) => both(a, b)),
  map(seq(receives, lit('as long as'), among), ([b, , a]) => both(a, b)),
);
