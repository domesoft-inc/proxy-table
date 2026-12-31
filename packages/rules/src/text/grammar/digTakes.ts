// "Look at the top four cards of your library. Put two of those cards into your hand and the rest into
// your graveyard." (CR 701.20, 608.2d) in the words effect.ts dig and digAmong and digs.ts do not read: how many
// may be taken ("up to two of them", "any number of", "a creature card and/or a land card"), how many
// cards are looked at ("where X is ..."), a second sentence for the rest, and another number on a
// condition ("If this spell was kicked, put two of those cards into your hand instead."). Each is
// read whole, to what becomes of the last card, or not at all.
import type { ConditionIR, ObjectFilter, Quantity, StepIR } from '../../ir.js';
import { ifCond } from './condition.js';
import { filterPhrase } from './filter.js';
import { alt, lazy, lit, many, map, not, opt, punct, seq, word, type P } from './kit.js';
import { amount, whereX } from './quantity.js';

type Dig = Extract<StepIR, { op: 'dig' }>;
type To = 'hand' | 'battlefield' | 'graveyard';
type Rest = { rest: Dig['rest']; random?: true; order?: true; shuffle?: true };
/** What is taken, before it is known how many cards are looked at: all, any number, or a number of them. */
interface Take { take: Quantity | 'any' | 'every'; filter?: ObjectFilter; oneOf?: ObjectFilter[]; to: To; tapped?: true; shown?: true; must?: true }

const next = alt(seq(punct('.'), opt(word('then'))), seq(punct(','), opt(word('then', 'and'))), word('then', 'and'));
const topCards: P<Quantity> = alt(map(lit('the top card of your library'), () => 1 as Quantity), map(seq(lit('the top'), amount, lit('cards of your library')), ([, n]) => n));
const head: P<{ n: Quantity; reveal: boolean }> = map(seq(alt(map(lit('look at'), () => false), map(word('reveal'), () => true)), topCards, opt(seq(opt(punct(',')), whereX))), ([reveal, n, x]) =>
  (x === undefined ? { n, reveal } : typeof n === 'object' && 'x' in n ? { n: x[1], reveal } : null));

const ofThose = alt(lit('of them'), lit('of those cards'), lit('of the revealed cards'));
const to: P<{ to: To; tapped?: true }> = alt<P<{ to: To; tapped?: true }>[]>(
  map(lit('into your hand'), () => ({ to: 'hand' as const })),
  map(lit('into your graveyard'), () => ({ to: 'graveyard' as const })),
  map(seq(lit('onto the battlefield'), opt(word('tapped'))), ([, tapped]) => ({ to: 'battlefield' as const, ...(tapped ? { tapped: true as const } : {}) })),
);
const may: P<boolean> = map(opt(lit('you may')), (m) => m !== undefined);
const one: P<Quantity> = alt(map(word('one'), () => 1 as Quantity), amount);

/** "Put two of those cards", "put up to two of them", "you may put any number of them": whichever cards they are. */
const some: P<Take> = map(
  seq(may, word('put'), alt<P<{ n: Quantity | 'any' | 'every'; upTo: boolean }>[]>(
    map(seq(lit('any number'), ofThose), () => ({ n: 'any' as const, upTo: true })),
    map(alt(lit('each of those cards'), lit('all of them'), lit('all of those cards')), () => ({ n: 'every' as const, upTo: false })),
    map(seq(lit('up to'), one, ofThose), ([, n]) => ({ n, upTo: true })),
    map(seq(one, opt(ofThose), not(filterPhrase)), ([n]) => ({ n, upTo: false })),
  ), to),
  ([mayTake, , { n, upTo }, t]): Take => ({ take: n, ...(mayTake || upTo ? { filter: {} } : {}), ...t }),
);

/** Only what a card in a library has. */
const card: P<{ f: ObjectFilter; plural: boolean }> = map(filterPhrase, ({ f, plural }) => {
  const { zone, ...rest } = f;
  return (zone === undefined || zone === 'library') && rest.controller === undefined && Object.keys(rest).length > 0 ? { f: rest, plural } : null;
});
const oneCard: P<ObjectFilter> = map(seq(word('a', 'an'), card), ([, c]) => (c.plural ? null : c.f));
type Kinds = Pick<Take, 'take' | 'filter' | 'oneOf'> & { all?: true };
const kinds: P<Kinds> = alt<P<Kinds>[]>(
  // "A creature card and/or a land card": one of each at most.
  map(seq(oneCard, many(map(seq(opt(punct(',')), word('and/or', 'and'), opt(seq(punct('/'), word('or'))), oneCard), ([, , , f]) => f), undefined, 1)), ([a, more]) => ({ take: 1 + more.length, filter: { anyOf: [a, ...more] }, oneOf: [a, ...more] })),
  map(oneCard, (filter) => ({ take: 1, filter })),
  map(seq(lit('up to'), amount, card), ([, n, c]) => ({ take: n, filter: c.f })),
  map(seq(lit('any number of'), card), ([, c]) => ({ take: 'any' as const, filter: c.f })),
);
const among = alt(lit('from among them'), lit('from among those cards'), lit('from among the revealed cards'), lit('revealed this way'));

/** "You may reveal up to two artifact cards from among them and put them into your hand", "you may put a land card from among them onto the battlefield tapped". */
const described: P<Take> = alt<P<Take>[]>(
  map(seq(may, word('reveal'), kinds, among, opt(punct(',')), opt(word('and', 'then')), word('put'), alt(word('it', 'them'), lit('that card'), lit('those cards'), lit('the revealed cards')), to),
    // (Without "you may" one of them would have to be shown, and nobody could tell that it was there.)
    ([mayTake, , k, , , , , , t]): Take | null => (!mayTake && (k.take === 1 || k.oneOf) ? null : { ...k, ...t, shown: true })),
  map(seq(may, word('put'), kinds, among, to), ([mayTake, , k, , t]): Take | null => ({ ...k, ...t, ...(mayTake || (k.take !== 1 && !k.oneOf) ? {} : { must: true as const }) })),
);

const how: P<Pick<Rest, 'random' | 'order'>> = map(opt(alt(map(lit('in any order'), () => 'order' as const), map(lit('in a random order'), () => 'random' as const))), (o) => (o === undefined ? {} : { [o]: true as const }));
const theRest = seq(opt(word('put')), alt(lit('the rest'), lit('the other'), lit('the others')), opt(alt(lit('of the cards'), lit('of the revealed cards'), lit('of those cards'))));
const rest: P<Rest> = alt<P<Rest>[]>(
  map(seq(theRest, lit('on the bottom of your library'), how), ([, , o]) => ({ rest: 'bottom' as const, ...o })),
  map(seq(theRest, opt(word('back')), lit('on top of your library'), opt(lit('in any order'))), () => ({ rest: 'top' as const })),
  map(seq(theRest, lit('into your graveyard')), () => ({ rest: 'graveyard' as const })),
  map(seq(theRest, lit('into your hand')), () => ({ rest: 'hand' as const })),
);
const shuffled: P<Rest> = map(word('shuffle'), () => ({ rest: 'top' as const, shuffle: true as const }));

function made(h: { n: Quantity; reveal: boolean }, t: Take, r: Rest): Dig | null {
  // One kind of card that must be taken: only told from cards everybody sees. Cards already where they go are not moved.
  if ((t.must && (!h.reveal || t.oneOf)) || t.to === r.rest || (t.oneOf && h.n === 1)) return null;
  const { shuffle: _s, ...where } = r;
  return {
    op: 'dig', who: 'you', n: h.n, take: t.take === 'any' || t.take === 'every' ? h.n : t.take, to: t.to, ...where, ...(t.filter ? { filter: t.filter } : {}), ...(t.oneOf ? { oneOf: t.oneOf } : {}), ...(t.tapped ? { tapped: true as const } : {}),
    ...(h.reveal ? { reveal: true as const } : t.shown ? { revealTaken: true as const } : {}), ...(t.must ? { must: true as const } : {}),
  };
}

const either = alt(described, some);
const steps = (h: { n: Quantity; reveal: boolean }, t: Take, r: Rest, other?: { cond: ConditionIR; t: Take }): StepIR[] | null => {
  // An X said once more in what is taken ("with mana value X or less"): digs.ts gives both their number.
  if (/"(?:x|manaValueX)"/.test(JSON.stringify([t, other?.t])) && !(typeof h.n === 'object' && 'x' in h.n)) return null;
  const s = made(h, t, r);
  const o = other ? made(h, other.t, r) : null;
  if (s === null || (other && o === null)) return null;
  const all: StepIR[] = [other && o ? { op: 'if', cond: other.cond, then: { steps: [o] }, otherwise: { steps: [s] } } : s];
  return r.shuffle ? [...all, { op: 'shuffle', who: 'you' }] : all;
};
/** "If this spell was kicked, put two of those cards into your hand instead", "put two of them into your hand instead of one if ...". */
const instead: P<{ cond: ConditionIR; t: Take }> = alt<P<{ cond: ConditionIR; t: Take }>[]>(
  map(seq(lazy(() => ifCond), opt(punct(',')), opt(word('instead')), either, opt(word('instead')), opt(lit('of one'))), ([cond, , before, t, after]) => ((before === undefined) === (after === undefined) ? null : { cond, t })),
  map(seq(either, word('instead'), opt(lit('of one')), lazy(() => ifCond)), ([t, , , cond]) => ({ cond, t })),
);

export const digTakes: P<StepIR[]> = alt<P<StepIR[]>[]>(
  // "Put one of them into your hand. If ..., put two of them into your hand instead. Put the rest ..."
  map(seq(head, next, either, next, instead, next, alt(rest, shuffled)), ([h, , t, , o, , r]) => steps(h, t, r, o)),
  // "Put one of them into your hand and the rest .... If ..., put two of them into your hand instead of one."
  map(seq(head, next, either, next, rest, punct('.'), instead), ([h, , t, , r, , o]) => steps(h, t, r, o)),
  // "If ..., put two of those cards into your hand. Otherwise, put one of them into your hand. Then put the rest ..."
  map(seq(head, next, lazy(() => ifCond), opt(punct(',')), either, punct('.'), word('otherwise'), opt(punct(',')), either, next, rest), ([h, , cond, , o, , , , t, , r]) => steps(h, t, r, { cond, t: o })),
  map(seq(head, next, either, next, alt(rest, shuffled)), ([h, , t, , r]) => steps(h, t, r)),
  // "Put one of them into your graveyard.": the others stay where they are.
  map(seq(head, next, some), ([h, , t]) => (t.to === 'graveyard' ? steps(h, t, { rest: 'top' }) : null)),
);
