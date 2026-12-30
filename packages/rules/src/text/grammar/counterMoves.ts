// Counters that go from one permanent to another as they are (CR 122.5, 122.8), and a choice among the
// permanents the instruction before put counters on.
import type { Ref, StepIR } from '../../ir.js';
import type { P } from './kit.js';
import { alt, lit, map, number, opt, seq, word } from './kit.js';
import { counterKind } from './counterWords.js';
import { filterPhrase } from './filter.js';
import { itRef, objectRef, target } from './target.js';

type Steps = StepIR[];

/**
 * "Put its counters on target creature", "put those counters on ...": as many of each kind as the
 * permanent that left had (CR 122.8; text/settleMore.ts keeps it to an ability about one that left).
 */
const putThose: P<Steps> = alt<P<Steps>[]>(
  // "Put the same number and kind of counters on ~", after an event of counters being put (CR 122.6).
  map(seq(word('put'), lit('the same number and kind of counters on'), alt(target, map(lit('~'), (): Ref => ({ t: 'self' })))), ([, , on]) => (on.t === 'self' || (on.t === 'target' && on.req.what === 'object' && on.req.max === 1) ? [{ op: 'counters', kind: '*', n: 0, on, samePut: true }] : null)),
  map(seq(word('put'), lit("~ 's counters on"), alt(target, itRef)), ([, , on]) =>
  (on.t === 'it' || (on.t === 'target' && on.req.what === 'object' && on.req.max === 1) ? [{ op: 'counters', kind: '*', n: 0, on, like: { t: 'self' } }] : null)), map(seq(word('put'), alt(lit('those counters'), lit('its counters')), word('on'), target), ([, , , on]) =>
  (on.t === 'target' && on.req.what === 'object' && on.req.max === 1 ? [{ op: 'counters', kind: '*', n: 0, on, like: { t: 'it' } }] : null)));

/** "Move any number of counters from target permanent you control onto a second target permanent you control" (CR 122.5, 608.2d). */
const moveAny: P<Steps> = map(seq(lit('move any number of'), opt(counterKind), word('counters'), word('from'), objectRef, word('onto', 'to'), objectRef), ([, kind, , , from, , to]) =>
  (from.t === 'each' || to.t === 'each' ? null : [{ op: 'moveCounters', from, to, ...(kind !== undefined ? { kind } : {}), any: true }]));

/** "Choose any number of permanents you control that had a counter put on them this way" (CR 608.2d): the instructions after it speak of those. */
const chooseAmong: P<Steps> = map(seq(opt(word('then')), lit('choose any number of'), filterPhrase, lit('that had'), alt(lit('a counter'), lit('one or more counters')), lit('put on them this way')), ([, , f]) =>
  (f.plural && f.f.controller === 'you' && (f.f.zone === undefined || f.f.zone === 'battlefield') ? [{ op: 'chooses', who: 'you', filter: f.f, n: 99, upTo: true, among: true }] : null));

/** "Remove up to three counters from target permanent", "remove any number of counters from among permanents on the battlefield" (CR 608.2d). */
const howMany: P<{ n?: number; upTo?: true }> = alt<P<{ n?: number; upTo?: true }>[]>(
  map(lit('any number of'), () => ({})),
  map(seq(lit('up to'), number), ([, n]) => ({ n, upTo: true as const })),
  map(word('a'), () => ({ n: 1 })),
);
const takeSome: P<Steps> = map(
  seq(word('remove'), howMany, opt(counterKind), word('counter', 'counters'), word('from'), alt<P<Ref>[]>(
    map(seq(word('among'), filterPhrase), ([, f]) => (f.plural && (f.f.zone === undefined || f.f.zone === 'battlefield') ? { t: 'each' as const, filter: f.f } : null)), objectRef)),
  ([, m, kind, , , from]) => (from.t !== 'each' && from.t !== 'target' ? null
    : from.t === 'target' && (from.req.what !== 'object' || from.req.max !== 1) ? null
      // One counter of one kind is read elsewhere (effect.ts); a number to spread over several is not asked for here.
      : (kind !== undefined && !m.upTo && m.n !== undefined) || (from.t === 'each' && m.n !== undefined) ? null
        : [{ op: 'takeCounters', from, ...(kind !== undefined ? { kind } : {}), ...m }]));

export const counterMoves: P<Steps> = alt(putThose, moveAny, chooseAmong, takeSome);
