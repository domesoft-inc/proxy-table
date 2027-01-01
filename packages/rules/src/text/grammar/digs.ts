// "Look at the top five cards of your library. You may reveal ... from among them and put ... into your
// hand. Put the rest on the bottom ..." (CR 701.20, 608.2d) in every wording the short readings of effect.ts
// (dig, digAmong) leave out; what is looked at and put back on top, or only shown, is library.ts:
//  - how many are looked at: "that many cards from the top of your library", "the top X cards ..., where X is ...";
//  - how many may be taken: "up to two of them", "any number of", "each of those cards";
//  - which: "a Knight, Aura, or legendary artifact card", "a creature card and/or a land card" (StepIR dig oneOf);
//  - a second sentence for the rest, "then shuffle", and another number on a condition ("If this spell was
//    kicked, put two of those cards into your hand instead.").
// Each is read whole, to what becomes of the last card, or not at all.
import type { ConditionIR, ObjectFilter, Quantity, Ref, StepIR } from '../../ir.js';
import type { Token } from '../lexer.js';
import { ifCond } from './condition.js';
import { filterPhrase, sortFilter } from './filter.js';
import { alt, lazy, lit, map, not, opt, punct, seq, word, type P } from './kit.js';
import { amount, thatMany, whereX } from './quantity.js';

type Dig = Extract<StepIR, { op: 'dig' }>;
type Kind = { f: ObjectFilter; plural: boolean };

const bare = (f: ObjectFilter): ObjectFilter | null => {
  const { zone: _zone, ...rest } = f;
  return rest.controller !== undefined || rest.linkedTo !== undefined || Object.keys(rest).length === 0 ? null : sortFilter(rest);
};

/** "land or legendary Turtle card", "Knight, Aura, Equipment, or legendary artifact card": each word group is a kind of its own, said of a card. */
const unlikeOf = (nouns: readonly [string, string]): P<Kind> => (t, i, c) => {
  let end = i;
  while (end < i + 16 && t[end] && !(t[end]?.k === 'word' && nouns.includes((t[end] as { w: string }).w))) {
    const tk = t[end] as Token;
    if (tk.k === 'punct' && tk.p !== ',') return null;
    end += 1;
  }
  const noun = t[end];
  if (noun?.k !== 'word' || !nouns.includes(noun.w)) return null;
  const items: Token[][] = [[]];
  for (const tk of t.slice(i, end)) {
    if ((tk.k === 'punct' && tk.p === ',') || (tk.k === 'word' && tk.w === 'or')) { if ((items[items.length - 1] as Token[]).length > 0) items.push([]); } else (items[items.length - 1] as Token[]).push(tk);
  }
  if (items.length < 2 || items.some((x) => x.length === 0)) return null;
  const anyOf: ObjectFilter[] = [];
  for (const item of items) {
    const r = filterPhrase([...item, noun], 0, c);
    const f = r && r.i === item.length + 1 && r.v.plural === (noun.w === nouns[1]) ? bare(r.v.f) : null;
    if (!f) return null;
    anyOf.push(f);
  }
  return { v: { f: { anyOf }, plural: noun.w === nouns[1] }, i: end + 1 };
};
const unlikeKinds = unlikeOf(['card', 'cards']);
/** "Vehicle or artifact creature spell": the same, said of a spell. */
export const unlikeSpells: P<ObjectFilter> = map(unlikeOf(['spell', 'spells']), (k) => k.f);

const among = alt(lit('from among them'), lit('from among those cards'), lit('from among the revealed cards'), lit('revealed this way'));
/** A description that goes right up to "from among them". */
const kind: P<Kind> = (t, i, c) => {
  for (const p of [map(filterPhrase, (k) => { const f = bare(k.f); return f && { f, plural: k.plural }; }), unlikeKinds]) {
    const r = p(t, i, c);
    if (r && among(t, r.i, c)) return r;
  }
  return null;
};

const andOr = alt(seq(punct(','), opt(alt(seq(word('and'), punct('/'), word('or')), word('and')))), seq(word('and'), punct('/'), word('or')));
/** "a creature card and/or a land card", "an Angel card, a Demon card, and/or a Dragon card": up to one of each. */
export const oneOfEach: P<ObjectFilter[]> = (t, i, c) => {
  const item = map(seq(word('a', 'an'), filterPhrase), ([, k]) => (k.plural ? null : bare(k.f)));
  const out: ObjectFilter[] = [];
  let at = i;
  let last = false;
  for (;;) {
    const r = item(t, at, c);
    if (!r) return null;
    out.push(r.v);
    at = r.i;
    const sep = andOr(t, at, c);
    if (!sep) return out.length > 1 && last ? { v: out, i: at } : null;
    last = t.slice(at, sep.i).some((x) => x.k === 'word' && x.w === 'or');
    at = sep.i;
  }
};

type To = 'hand' | 'battlefield' | 'graveyard' | 'library' | 'exile';
type Rest = { rest: Dig['rest']; random?: true; order?: true; shuffle?: true };
/** What is taken, before it is known how many cards are looked at: all, any number, or a number of them. */
interface Take { /** "You may put two of them": two or none (CR 608.2d). */ whole?: true; /** Several on top of the library, "in any order". */ ordered?: true; take: Quantity | 'any' | 'every'; filter?: ObjectFilter; oneOf?: ObjectFilter[]; to: To; tapped?: true; attacking?: true | 'thatPlayer'; shown?: true; must?: true;
  /** "with mana value X or less from among them, where X is ...": said after what is taken (CR 107.3c). */
  x?: Quantity }

const next = alt(seq(punct('.'), opt(word('then'))), seq(punct(','), opt(word('then', 'and'))), word('then', 'and'));
const topCards: P<Quantity> = alt(map(lit('the top card of your library'), () => 1 as Quantity), map(seq(lit('the top'), amount, lit('cards of your library')), ([, n]) => n), map(seq(thatMany, lit('cards from the top of your library')), ([n]) => n));
/** The cards looked at; x: what the sentence says X is, in what is taken too. */
interface Head { n: Quantity; reveal: boolean; x?: Quantity }
const head: P<Head> = map(seq(alt(map(lit('look at'), () => false), map(word('reveal'), () => true)), topCards, opt(seq(opt(punct(',')), whereX))), ([reveal, n, x]) =>
  (x === undefined ? { n, reveal } : typeof n === 'object' && 'x' in n ? { n, reveal, x: x[1] } : null));

const ofThose = alt(lit('of them'), lit('of those cards'), lit('of the revealed cards'));
type Where = Pick<Take, 'to' | 'tapped' | 'attacking'>;
const to: P<Where> = alt<P<Where>[]>(
  map(lit('into your hand'), () => ({ to: 'hand' as const })),
  map(lit('into your graveyard'), () => ({ to: 'graveyard' as const })),
  map(seq(opt(word('back')), lit('on top of your library'), opt(lit('in any order'))), ([, , ordered]) => ({ to: 'library' as const, ...(ordered ? { ordered: true as const } : {}) })),
  map(seq(lit('onto the battlefield'), opt(seq(word('tapped'), opt(alt(map(lit('and attacking that player'), () => 'thatPlayer' as const), map(lit('and attacking'), () => true as const)))))), ([, how]) => ({ to: 'battlefield' as const, ...(how ? { tapped: true as const } : {}), ...(how?.[1] ? { attacking: how[1] } : {}) })),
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
  ([mayTake, , { n, upTo }, t]): Take => ({ take: n, ...(mayTake || upTo ? { filter: {} } : {}), ...(mayTake && !upTo && n !== 1 && n !== 'every' ? { whole: true as const } : {}), ...t }),
);

type Kinds = Pick<Take, 'take' | 'filter' | 'oneOf'>;
const kinds: P<Kinds> = alt<P<Kinds>[]>(
  map(oneOfEach, (oneOf) => ({ take: oneOf.length, filter: { anyOf: oneOf }, oneOf })),
  // "A Bear creature card or a Forest card": one card, of either kind.
  map(seq(word('a', 'an'), filterPhrase, word('or'), word('a', 'an'), kind), ([, a, , , b]) => { const f = bare(a.f); return a.plural || b.plural || !f ? null : { take: 1, filter: { anyOf: [f, b.f] } }; }),
  map(seq(word('a', 'an'), kind), ([, k]) => (k.plural ? null : { take: 1, filter: k.f })),
  map(seq(lit('up to'), amount, kind), ([, n, k]) => (k.plural === (n === 1) ? null : { take: n, filter: k.f })),
  map(seq(lit('any number of'), kind), ([, k]) => (k.plural ? { take: 'any' as const, filter: k.f } : null)),
);

const withX = (x: Quantity | undefined): { x?: Quantity } => (x === undefined ? {} : { x });
/** "You may reveal up to two artifact cards from among them and put them into your hand", "you may put a land card from among them onto the battlefield tapped". */
const described: P<Take> = alt<P<Take>[]>(
  map(seq(may, word('reveal'), kinds, among, opt(whereX), opt(alt(punct(','), punct('.'))), opt(word('and', 'then')), word('put'), alt(word('it', 'them'), lit('that card'), lit('those cards'), lit('the revealed cards')), to, opt(whereX)),
    // (Without "you may" one of them would have to be shown, and nobody could tell that it was there.)
    ([mayTake, , k, , x, , , , , t, y]): Take | null => ((!mayTake && (k.take === 1 || k.oneOf)) || (x !== undefined && y !== undefined) ? null : { ...k, ...t, shown: true, ...withX(x ?? y) })),
  // "You may exile a nonland card from among them": face up, and what follows says what may be done with it.
  // "For each card type, you may put a card of that type from among the revealed cards into your hand" (CR 205.2a).
  map(seq(lit('for each card type'), punct(','), lit('you may put a card of that type'), among, lit('into your hand')), (): Take => {
    const each = (['artifact', 'battle', 'creature', 'enchantment', 'instant', 'kindred', 'land', 'planeswalker', 'sorcery'] as const).map((x): ObjectFilter => ({ types: [x] }));
    return { take: each.length, filter: { anyOf: each }, oneOf: each, to: 'hand' };
  }),
  map(seq(lit('you may exile'), kinds, among), ([, k]): Take | null => (k.take === 1 && !k.oneOf ? { ...k, to: 'exile' } : null)),
  map(seq(may, word('put'), kinds, among, to, opt(whereX)), ([mayTake, , k, , t, x]): Take | null => ({ ...k, ...t, ...withX(x), ...(mayTake || (k.take !== 1 && !k.oneOf) ? {} : { must: true as const }) })),
);

const how: P<Pick<Rest, 'random' | 'order'>> = map(opt(alt(map(lit('in any order'), () => 'order' as const), map(lit('in a random order'), () => 'random' as const))), (o) => (o === undefined ? {} : { [o]: true as const }));
const theRest = seq(opt(word('put')), alt(lit('the rest'), lit('the other'), lit('the others')), opt(alt(lit('of the cards'), lit('of the revealed cards'), lit('of those cards'))));
const rest: P<Rest> = alt<P<Rest>[]>(
  map(seq(theRest, alt(lit('on the bottom'), lit('at the bottom')), opt(lit('of your library')), how), ([, , , o]) => ({ rest: 'bottom' as const, ...o })),
  map(seq(theRest, opt(word('back')), lit('on top of your library'), opt(lit('in any order'))), ([, , , order]) => ({ rest: 'top' as const, ...(order ? { order: true as const } : {}) })),
  map(seq(theRest, lit('into your graveyard')), () => ({ rest: 'graveyard' as const })),
  map(seq(theRest, lit('into your hand')), () => ({ rest: 'hand' as const })),
  map(alt(lit('exile the rest'), lit('the rest into exile')), () => ({ rest: 'exile' as const })),
);
const shuffled: P<Rest> = map(seq(word('shuffle'), opt(seq(lit('the rest'), lit('into your library')))), () => ({ rest: 'top' as const, shuffle: true as const }));

function made(h: Head, t: Take, r: Rest): Dig | null {
  // Several cards on top of the library would lie in an order nobody was asked for (CR 401.4).
  // One kind of card that must be taken: only told from cards everybody sees. Cards already where they go are not moved.
  if ((t.must && (!h.reveal || t.oneOf)) || t.to === r.rest || (t.to === 'library' && (r.rest === 'top' || (t.take !== 1 && !(t.ordered && r.rest === 'graveyard')))) || (t.oneOf && h.n === 1)) return null;
  const { shuffle: _s, ...where } = r;
  return {
    op: 'dig', who: 'you', n: h.n, take: t.take === 'any' || t.take === 'every' ? h.n : t.take, to: t.to, ...where, ...(t.filter ? { filter: t.filter } : {}), ...(t.oneOf ? { oneOf: t.oneOf } : {}), ...(t.tapped ? { tapped: true as const } : {}), ...(t.attacking ? { attacking: t.attacking } : {}),
    ...(h.reveal ? { reveal: true as const } : t.shown ? { revealTaken: true as const } : {}), ...(t.must ? { must: true as const } : {}), ...(t.whole ? { whole: true as const } : {}),
  };
}

/**
 * "Look at the top four cards of target opponent's library. Exile one of them face down and put the rest on the bottom
 * of that library in a random order", "look at the top two cards of target player's library. Put one of them into their
 * graveyard": a library somebody else looks at (StepIR dig of). And "exile one of those cards (face down) and put the
 * rest ..." of your own. What follows says what may be done with the exiled card (casts.ts).
 */
const whoseLibrary: P<Ref | undefined> = alt<P<Ref | undefined>[]>(
  map(word('your'), () => undefined),
  map(lit("that player's"), (): Ref => ({ t: 'player', p: 'thatPlayer' })),
  map(lit("target opponent's"), (): Ref => ({ t: 'target', i: 0, req: { what: 'player', players: 'opponent', min: 1, max: 1, text: 'target opponent' } })),
  map(lit("target player's"), (): Ref => ({ t: 'target', i: 0, req: { what: 'player', players: 'any', min: 1, max: 1, text: 'target player' } })),
);
const its = alt(lit("that player's"), word('that', 'their', 'the'));
const yard = seq(word('into'), alt(word('their', 'your'), lit("that player's")), word('graveyard'));
const pileOf = seq(opt(word('put')), alt(lit('the rest'), lit('the other'), lit('the others')));
const restTheirs: P<Rest & { mine?: boolean }> = alt<P<Rest & { mine?: boolean }>[]>(
  map(seq(pileOf, lit('on the bottom'), opt(map(seq(word('of'), alt(map(word('your'), () => true), map(its, () => false)), word('library')), ([, m]) => m)), how), ([, , mine, o]) => ({ rest: 'bottom' as const, ...o, ...(mine === undefined ? {} : { mine }) })),
  map(seq(pileOf, opt(word('back')), lit('on top'), opt(map(seq(word('of'), alt(map(word('your'), () => true), map(its, () => false)), word('library')), ([, m]) => m)), opt(lit('in any order'))), ([, , , mine, order]) => ({ rest: 'top' as const, ...(order ? { order: true as const } : {}), ...(mine === undefined ? {} : { mine }) })),
  map(seq(pileOf, lit('back in any order')), () => ({ rest: 'top' as const, order: true as const })),
  map(seq(pileOf, yard), () => ({ rest: 'graveyard' as const })),
);
const takeTheirs: P<{ n: Quantity | 'any'; to: 'exile' | 'graveyard' | 'library'; faceDown?: true }> = map(
  seq(may, word('exile', 'put'), alt<P<Quantity | 'any'>[]>(map(lit('any number'), () => 'any' as const), one), opt(ofThose), opt(alt(map(lit('face down'), () => 'faceDown' as const), map(yard, () => 'yard' as const)))),
  ([mayTake, verb, n, , how1]) => (mayTake || (verb === 'put') !== (how1 === 'yard') ? null : { n, to: verb === 'exile' ? 'exile' as const : 'graveyard' as const, ...(how1 === 'faceDown' ? { faceDown: true as const } : {}) }));
const theirTop: P<{ n: Quantity; of: Ref | undefined; x?: Quantity }> = map(seq(lit('look at the top'), amount, word('cards'), word('of'), whoseLibrary, word('library'), opt(seq(opt(punct(',')), whereX))),
  ([, n, , , of, , x]) => (x === undefined ? { n, of } : typeof n === 'object' && 'x' in n ? { n, of, x: x[1] } : null));
export const digOf = (defineX: (steps: StepIR[], q: Quantity) => StepIR[]): P<StepIR[]> => map(seq(theirTop, next, takeTheirs, opt(map(seq(next, restTheirs), ([, r]) => r))), ([h, , t, left]): StepIR[] | null => {
  const r = left ?? { rest: 'top' as const };
  // Your own library: only what is exiled from it is new here, and "that library" is said of another player's.
  if ((h.of === undefined && (t.to !== 'exile' || r.mine === false)) || (h.of !== undefined && r.mine === true) || t.to === r.rest) return null;
  const { mine: _m, ...where } = r;
  const step: Dig = { op: 'dig', who: 'you', n: h.n, take: t.n === 'any' ? h.n : t.n, to: t.to, ...where, ...(t.n === 'any' ? { filter: {} } : {}), ...(t.faceDown ? { faceDown: true as const } : {}), ...(h.of ? { of: h.of } : {}) };
  return h.x === undefined ? [step] : defineX([step], h.x);
});

/** "Put any number of them on the bottom of that library in any order and the rest on top in any order": said of those that stay on top, which is the same choice. */
const sunk: P<Quantity | 'any'> = map(seq(word('put'), alt<P<Quantity | 'any'>[]>(map(lit('any number'), () => 'any' as const), one), ofThose, lit('on the bottom of'), its, word('library'), opt(lit('in any order')), next, restTheirs),
  ([, n, , , , , , , r]) => (r.rest === 'top' && r.mine !== true ? n : null));
export const sinkOf: P<StepIR[]> = map(seq(theirTop, next, sunk), ([h, , n]): StepIR[] | null => {
  if (h.of === undefined || h.x !== undefined || (n !== 'any' && (typeof n !== 'number' || typeof h.n !== 'number' || n >= h.n))) return null;
  return [{ op: 'dig', who: 'you', n: h.n, take: n === 'any' ? h.n : (h.n as number) - (n as number), to: 'library', rest: 'bottom', order: true, ...(n === 'any' ? { filter: {} } : {}), of: h.of }];
});

const either = alt(described, some);
/** defineX: puts what X is where it is spoken of (effect.ts). */
const stepsOf = (defineX: (steps: StepIR[], q: Quantity) => StepIR[]) => (h: Head, t: Take, r: Rest, other?: { cond: ConditionIR; t: Take }): StepIR[] | null => {
  // An X in what is taken ("with mana value X or less") that nothing says the number of.
  const ofHead = typeof h.n === 'object' && 'x' in h.n;
  if (t.x !== undefined && (ofHead || other || t.filter?.manaValueX === undefined)) return null;
  if (t.x === undefined && /"(?:x|manaValueX)"/.test(JSON.stringify([t, other?.t])) && !ofHead) return null;
  const s = made(h, t, r);
  const o = other ? made(h, other.t, r) : null;
  if (s === null || (other && o === null)) return null;
  const all: StepIR[] = [other && o ? { op: 'if', cond: other.cond, then: { steps: [o] }, otherwise: { steps: [s] } } : s];
  if (r.shuffle) all.push({ op: 'shuffle', who: 'you' });
  const x = h.x ?? t.x;
  return x === undefined ? all : defineX(all, x);
};
/** "If this spell was kicked, put two of those cards into your hand instead", "put two of them into your hand instead of one if ...". */
const instead: P<{ cond: ConditionIR; t: Take }> = alt<P<{ cond: ConditionIR; t: Take }>[]>(
  map(seq(lazy(() => ifCond), opt(punct(',')), opt(word('instead')), either, opt(word('instead')), opt(lit('of one'))), ([cond, , before, t, after]) => ((before === undefined) === (after === undefined) ? null : { cond, t })),
  map(seq(either, word('instead'), opt(lit('of one')), lazy(() => ifCond)), ([t, , , cond]) => ({ cond, t })),
);

export function digs(defineX: (steps: StepIR[], q: Quantity) => StepIR[]): P<StepIR[]> {
  const steps = stepsOf(defineX);
  return alt<P<StepIR[]>[]>(
    // "Put one of them into your hand. If ..., put two of them into your hand instead. Put the rest ..."
    map(seq(head, next, either, next, instead, next, alt(rest, shuffled)), ([h, , t, , o, , r]) => steps(h, t, r, o)),
    // "Put one of them into your hand and the rest .... If ..., put two of them into your hand instead of one."
    map(seq(head, next, either, next, rest, punct('.'), instead), ([h, , t, , r, , o]) => steps(h, t, r, o)),
    // "If ..., put two of those cards into your hand. Otherwise, put one of them into your hand. Then put the rest ..."
    map(seq(head, next, lazy(() => ifCond), opt(punct(',')), either, punct('.'), word('otherwise'), opt(punct(',')), either, next, rest), ([h, , cond, , o, , , , t, , r]) => steps(h, t, r, { cond, t: o })),
    map(seq(head, next, either, next, alt(rest, shuffled)), ([h, , t, , r]) => steps(h, t, r)),
    // "You may look at the top four cards of your library. If you do, ..."
    map(seq(lit('you may'), head, next, lit('if you do'), opt(punct(',')), either, next, rest), ([, h, , , , t, , r]) => { const s = steps(h, t, r); return s && [{ op: 'may', who: 'you', body: { steps: s } }]; }),
    // "Put one of them into your graveyard.": the others stay where they are.
    map(seq(head, next, some), ([h, , t]) => (t.to === 'graveyard' ? steps(h, t, { rest: 'top' }) : null)),
  );
}
