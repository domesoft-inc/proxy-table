// Counters a permanent enters with, said of more than one kind (CR 614.1c, 122.6): "a +1/+1 counter, a
// flying counter, and a shield counter on it", "a +1/+1 counter on it plus an additional +1/+1 counter on it
// for each other creature you control", "your choice of a deathtouch counter or a lifelink counter on it".
import type { ObjectFilter, Quantity, ReplacementIR } from '../../ir.js';
import type { P } from './kit.js';
import { alt, lazy, lit, many, map, number, opt, punct, seq, word } from './kit.js';
import { counterKind } from './counterWords.js';
import { filterPhrase } from './filter.js';
import { forEach } from './quantity.js';
import { subtype } from './vocab.js';
import { staticAmount } from './staticMore.js';

const entersWith = (kind: string, n: Quantity, choice?: string[]): ReplacementIR => ({ event: 'enter', match: { what: 'self' }, apply: { k: 'entersWithCounters', kind, n, ...(choice ? { choice } : {}) } });

const some: P<{ kind: string; n: number }> = alt<P<{ kind: string; n: number }>[]>(
  map(seq(word('a', 'an'), counterKind, word('counter')), ([, kind]) => ({ kind, n: 1 })),
  map(seq(number, counterKind, word('counter', 'counters')), ([n, kind]) => (n > 0 ? { kind, n } : null)),
);
/** "Beast card", "Bird and/or Soldier card". */
const cardSaid: P<ObjectFilter> = alt<P<ObjectFilter>[]>(
  map(seq(subtype, word('and'), punct('/'), word('or'), subtype, word('card')), ([a, , , , b]) => ({ subtypes: [a.subtype, b.subtype] })),
  map(filterPhrase, ({ f, plural }) => { const { zone: _z, ...rest } = f; return plural ? null : rest; }),
);
const between = alt(seq(punct(','), opt(word('and'))), word('and'));
const either = alt(seq(punct(','), opt(word('or'))), word('or'));
const listed = alt(seq(punct(','), opt(word('and', 'or'))), word('and', 'or'));
/** A kind of counter named in a list, where no "counter" follows it: "+1/+1", "first strike", "vigilance". */
const ofList: P<string> = alt<P<string>[]>(map(lit('first strike'), () => 'first strike'), map(lit('double strike'), () => 'double strike'), counterKind);
const distinct = (kinds: string[]): boolean => kinds.length > 1 && new Set(kinds).size === kinds.length;

/** "As ~ enters, (you may) sacrifice any number of lands. It enters with three times that many +1/+1 counters on it" (CR 614.12). */
const sacrificesFor: P<ReplacementIR[]> = map(seq(lit('as ~ enters'), punct(','), opt(lit('you may')), lit('sacrifice any number of'), filterPhrase, punct('.'), word('it', '~'), lit('enters with'),
  opt(alt(map(word('twice'), () => 2), map(seq(number, word('times')), ([n]) => n))), lit('that many +1/+1 counters on it')), ([, , , , f, , , , times]): ReplacementIR[] | null =>
  (!f.plural || f.f.controller !== undefined || (f.f.zone !== undefined && f.f.zone !== 'battlefield') ? null : [{ event: 'enter', match: { what: 'self' }, apply: { k: 'sacrificesForCounters', filter: f.f, each: times ?? 1 } }]));

/** Cards of a hand: "Beast card", "Bird and/or Soldier card"; no permanent, and nothing that has to be looked up elsewhere. */
const cardInHand = (f: ObjectFilter): ObjectFilter | null => (Object.keys(f).every((k) => ['types', 'subtypes', 'supertypes', 'colors', 'anyOf'].includes(k)) && Object.keys(f).length > 0 ? f : null);
const forShown = (shown: ObjectFilter | null, n: number): ReplacementIR[] | null =>
  (shown === null || n < 1 ? null : [{ event: 'enter', match: { what: 'self' }, apply: { k: 'entersWithCounters', kind: '+1/+1', n, revealed: shown } }]);
const revealsFor: P<ReplacementIR[]> = alt<P<ReplacementIR[]>[]>(
  // Amplify (CR 702.38a).
  map(seq(lit('as ~ enters'), punct(','), word('put'), alt(map(word('a'), () => 1), number), lit('+1/+1'), word('counter', 'counters'), lit('on it for each'), cardSaid, lit('you reveal in your hand')),
    ([, , , n, , , , f]) => forShown(cardInHand(f), n)),
  // "As ~ enters, you may reveal any number of other artifact cards from your hand. ~ enters with a +1/+1 counter on it for each card revealed this way."
  // (It is on the battlefield, so every card in the hand is another one.)
  map(seq(lit('as ~ enters'), punct(','), lit('you may reveal any number of'), opt(word('other')), filterPhrase, punct('.'), lit('~ enters with a +1/+1 counter on it for each card revealed this way')), ([, , , , { f, plural }]) => {
    const { zone, controller, ...rest } = f;
    return plural && zone === 'hand' && controller === 'you' ? forShown(cardInHand(rest), 1) : null;
  }),
);

export const enterCounters: P<ReplacementIR[]> = alt<P<ReplacementIR[]>[]>(
  revealsFor,
  sacrificesFor,
  map(seq(lit('~ enters with'), many(some, between, 2), lit('on it')), ([, list]) => (distinct(list.map((x) => x.kind)) ? list.map((x) => entersWith(x.kind, x.n)) : null)),
  map(seq(lit('~ enters with a'), counterKind, lit('counter on it plus an additional'), counterKind, lit('counter on it'), lazy(() => forEach)), ([, one, , more, , each]) =>
    (staticAmount(each) ? [entersWith(one, 1), entersWith(more, each)] : null)),
  // "... a +1/+1 counter on it for each other red creature you control and a +1/+1 counter on it for each other green creature you control".
  map(seq(lit('~ enters with'), many(map(seq(word('a'), counterKind, lit('counter on it'), lazy(() => forEach)), ([, kind, , each]) => (staticAmount(each) ? { kind, each } : null)), word('and'), 2)), ([, list]) => list.map((x) => entersWith(x.kind, x.each))),
  map(seq(lit('~ enters with your choice of'), alt<P<string[]>[]>(
    many(map(seq(word('a', 'an'), counterKind, word('counter')), ([, kind]) => kind), either, 2),
    // "a +1/+1, first strike, or vigilance counter"
    map(seq(word('a', 'an'), many(ofList, either, 2), word('counter')), ([, kinds]) => kinds),
  ), lit('on it')), ([, kinds]) => (distinct(kinds) ? [entersWith(kinds[0] as string, 1, kinds)] : null)),
  map(seq(lit('~ enters with your choice of'), number, lit('different counters on it from among'), many(ofList, listed, 2)), ([, n, , kinds]) =>
    (distinct(kinds) && n > 0 && n < kinds.length ? [entersWith(kinds[0] as string, n, kinds)] : null)),
);
