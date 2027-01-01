// What a condition says of another player, or of one of several ("more creatures than you", "that
// player has more cards in hand than you"): shared by condition.ts and quantity.ts, and in a file of
// its own so that neither has to be loaded before the other.
import type { Comparison, ConditionIR, ObjectFilter, Quantity } from '../../ir.js';
import type { P } from './kit.js';
import { saidInSecret } from './secretly.js';
import { alt, lazy, lit, many, map, number, opt, seq, word } from './kit.js';
import { filterPhrase, sortFilter } from './filter.js';

export const withoutZone = (f: ObjectFilter): ObjectFilter => { const { zone: _z, ...rest } = f; return sortFilter(rest); };

export type Others = Extract<ConditionIR, { c: 'forPlayer' }>['who'];
/** The player or players a condition compares with or looks at. */
export const others: P<Others> = alt<P<Others>[]>(
  map(alt(lit('each opponent'), lit('each other player')), () => 'eachOpponent' as const),
  map(alt(lit('an opponent'), lit('any opponent')), () => 'anOpponent' as const),
  map(seq(opt(word('the')), lit('defending player')), () => 'defendingPlayer' as const),
  map(lit('each player'), () => 'eachPlayer' as const),
  map(alt(lit('a player'), lit('any player')), () => 'aPlayer' as const),
  map(lit('that player'), () => 'thatPlayer' as const),
  map(lit("(enchanted|equipped) creature's controller"), () => 'attachedController' as const),
);
export const moreFewer: P<'>' | '<'> = alt(map(word('more'), () => '>' as const), map(word('fewer', 'less'), () => '<' as const));
const orBeyond: P<Comparison> = alt<P<Comparison>[]>(map(lit('or more'), () => '>=' as const), map(alt(lit('or fewer'), lit('or less')), () => '<=' as const));
/** The permanents both sides are counted by: no controller of their own, on the battlefield. */
export const counted: P<ObjectFilter> = map(filterPhrase, (f) => (!f.plural || f.f.controller !== undefined || (f.f.zone !== undefined && f.f.zone !== 'battlefield') ? null : withoutZone(f.f)));
export const versus = (who: Others, f: ObjectFilter, cmp: '>' | '<'): ConditionIR => ({
  c: 'forPlayer', who,
  cond: { c: 'compare', a: { count: sortFilter({ ...f, controller: 'you' }) }, cmp, b: { count: sortFilter({ ...f, controller: 'thatPlayer' }) } },
});

/** What players are compared by, written of 'thatPlayer': "more life", "more cards in hand", "more creatures". */
const compared: P<Quantity> = alt<P<Quantity>[]>(
  map(seq(lit('(has|have) more'), alt(map(word('life'), () => ({ lifeOf: 'thatPlayer' as const })), map(lit('cards in hand'), () => ({ cards: 'hand' as const, of: 'thatPlayer' as const })))), ([, q]) => q),
  map(seq(lit('(controls|control) more'), counted), ([, f]) => ({ count: sortFilter({ ...f, controller: 'thatPlayer' }) })),
);

/** That so many of them entered under that player's control this turn. */
const entered = (f: ObjectFilter, n: number): ConditionIR => ({ c: 'compare', a: { turned: 'entered', filter: withoutZone(f), who: 'thatPlayer' }, cmp: '>=', b: n });
/**
 * What is said of one player of several, as a condition about 'thatPlayer': "(an opponent who) controls
 * more creatures than you", "has more cards in hand than you", "lost 4 or more life this turn".
 */
export const saidOfPlayer: P<ConditionIR> = alt<P<ConditionIR>[]>(
  lazy(() => saidInSecret),
  map(seq(word('has', 'have'), number, lit('or more poison counters')), ([, n]) => ({ c: 'compare' as const, a: { poison: 'thatPlayer' as const }, cmp: '>=' as const, b: n })),
  // "has more life than each other player": more than any of them, so a tie is not enough (CR 107.1).
  map(seq(compared, lit('than each other player')), ([a]) => ({ c: 'compare' as const, a, cmp: '>' as const, b: { othersMost: a } })),
  // "Has at least two more cards in hand than you do", "has at least two fewer creature cards in their graveyard than you do".
  map(seq(lit('has at least'), number, lit('more cards in hand than you do')), ([, n]) => ({ c: 'compare' as const, a: { minus: [{ cards: 'hand' as const, of: 'thatPlayer' as const }, { cards: 'hand' as const, of: 'you' as const }] as [Quantity, Quantity] }, cmp: '>=' as const, b: n })),
  map(seq(lit('has at least'), number, word('fewer'), filterPhrase, lit('in their graveyard than you do')), ([, n, , f]) => (!f.plural || f.f.controller !== undefined || f.f.zone !== undefined && f.f.zone !== 'battlefield' ? null
    : { c: 'compare' as const, a: { minus: [{ count: sortFilter({ ...f.f, zone: 'graveyard' as const, controller: 'you' as const }) }, { count: sortFilter({ ...f.f, zone: 'graveyard' as const, controller: 'thatPlayer' as const }) }] as [Quantity, Quantity] }, cmp: '>=' as const, b: n })),
  map(seq(word('controls', 'control'), moreFewer, counted, lit('than you'), opt(word('do'))), ([, cmp, f]) => (versus('thatPlayer', f, cmp === '>' ? '<' : '>') as Extract<ConditionIR, { c: 'forPlayer' }>).cond),
  // "Each player who controls the most creatures": everyone tied for it (CR 608.2h).
  map(seq(lit('controls the most'), filterPhrase), ([, f]) => (!f.plural || f.f.controller !== undefined || withoutZone(f.f).zone !== undefined ? null
    : { c: 'compare' as const, a: { count: sortFilter({ ...withoutZone(f.f), controller: 'thatPlayer' as const }) }, cmp: '>=' as const, b: { mostOfOpponent: withoutZone(f.f), all: true as const } })),
  map(seq(word('controls', 'control'), word('a', 'an'), filterPhrase), ([, , f]) => (f.plural || f.f.controller !== undefined ? null : { c: 'controls' as const, filter: sortFilter({ ...withoutZone(f.f), controller: 'thatPlayer' }) })),
  map(seq(alt(lit("doesn't control"), lit("don't control")), word('a', 'an'), filterPhrase), ([, , f]) => (f.plural || f.f.controller !== undefined ? null
    : { c: 'compare' as const, a: { count: sortFilter({ ...withoutZone(f.f), controller: 'thatPlayer' as const }) }, cmp: '<=' as const, b: 0 })),
  // "Has at least two more cards in hand than you", "has at least two fewer creature cards in their graveyard than you".
  map(seq(word('has', 'have'), lit('at least'), number, lit('more cards in hand than you'), opt(word('do'))), ([, , n]) =>
    ({ c: 'compare' as const, a: { cards: 'hand' as const, of: 'thatPlayer' as const }, cmp: '>=' as const, b: { minus: [{ cards: 'hand' as const, of: 'you' as const }, 0 - n] as [Quantity, Quantity] } })),
  map(seq(word('has', 'have'), lit('at least'), number, lit('fewer creature cards in their graveyard than you'), opt(word('do'))), ([, , n]) => {
    const of = (controller: 'you' | 'thatPlayer'): Quantity => ({ count: sortFilter({ types: ['creature'], zone: 'graveyard', controller }) });
    return { c: 'compare' as const, a: of('thatPlayer'), cmp: '<=' as const, b: { minus: [of('you'), n] as [Quantity, Quantity] } };
  }),
  // "controls two or more basic lands".
  map(seq(word('controls', 'control'), number, orBeyond, filterPhrase), ([, n, cmp, f]) => (!f.plural || f.f.controller !== undefined ? null : { c: 'compare' as const, a: { count: sortFilter({ ...withoutZone(f.f), controller: 'thatPlayer' as const }) }, cmp, b: n })),
  // "have exactly three or exactly four cards in hand".
  map(seq(word('has', 'have'), many(map(seq(word('exactly'), number), ([, n]) => n), word('or'), 1), lit('cards in hand')), ([, ns]) => {
    const is = ns.map((n) => ({ c: 'compare' as const, a: { cards: 'hand' as const, of: 'thatPlayer' as const }, cmp: '=' as const, b: n }));
    return is.length === 1 ? is[0] as ConditionIR : { c: 'any' as const, conds: is };
  }),
  map(seq(word('has', 'have'), moreFewer, lit('cards in hand than you'), opt(word('do'))), ([, cmp]) =>
    ({ c: 'compare' as const, a: { cards: 'hand' as const, of: 'you' as const }, cmp: cmp === '>' ? '<' as const : '>' as const, b: { cards: 'hand' as const, of: 'thatPlayer' as const } })),
  map(seq(word('has', 'have'), moreFewer, lit('life than you'), opt(word('do'))), ([, cmp]) =>
    ({ c: 'compare' as const, a: { lifeOf: 'you' as const }, cmp: cmp === '>' ? '<' as const : '>' as const, b: { lifeOf: 'thatPlayer' as const } })),
  map(seq(word('has', 'have'), number, orBeyond, lit('cards in hand')), ([, n, cmp]) => ({ c: 'compare' as const, a: { cards: 'hand' as const, of: 'thatPlayer' as const }, cmp, b: n })),
  map(seq(word('has', 'have'), number, orBeyond, lit('poison counters')), ([, n, cmp]) => ({ c: 'compare' as const, a: { poisonOf: 'thatPlayer' as const }, cmp, b: n })),
  map(lit('(has|have) no cards in hand'), () => ({ c: 'compare' as const, a: { cards: 'hand' as const, of: 'thatPlayer' as const }, cmp: '<=' as const, b: 0 })),
  map(seq(word('has', 'have'), number, orBeyond, word('life')), ([, n, cmp]) => ({ c: 'compare' as const, a: { lifeOf: 'thatPlayer' as const }, cmp, b: n })),
  map(seq(word('drew'), number, lit('or more cards this turn')), ([, n]) => ({ c: 'happened' as const, what: 'cardDrawn' as const, who: 'thatPlayer' as const, n: ['>=', n] as [Comparison, number] })),
  map(lit('discarded a card this turn'), () => ({ c: 'happened' as const, what: 'cardDiscarded' as const, who: 'thatPlayer' as const })),
  map(seq(word('had'), number, lit('or more'), filterPhrase, lit('enter'), opt(lit('the battlefield')), lit('under their control this turn')), ([, n, , f]) => (f.plural && f.f.controller === undefined ? entered(f.f, n) : null)),
  // "If that player had another land enter under their control this turn", as a land enters: that one and another (CR 603.6a).
  map(seq(lit('had another land enter'), opt(lit('the battlefield')), lit('under their control this turn')), () => entered({ types: ['land'] }, 2)),
  map(seq(alt(lit("didn't cast"), lit('did not cast')), word('a', 'an'), filterPhrase, lit('this turn')), ([, , f]) => (f.plural || f.f.zone !== 'stack' || f.f.controller !== undefined ? null
    : { c: 'compare' as const, a: { turned: 'cast' as const, filter: withoutZone(f.f), who: 'thatPlayer' as const }, cmp: '<=' as const, b: 0 })),
  map(seq(word('lost'), opt(seq(number, lit('or more'))), lit('life this turn')), ([, n]) => ({ c: 'happened' as const, what: 'lifeLost' as const, who: 'thatPlayer' as const, ...(n ? { n: ['>=', n[0]] as [Comparison, number] } : {}) })),
);
