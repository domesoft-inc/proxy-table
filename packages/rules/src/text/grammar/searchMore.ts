// More searches through your own library (CR 701.23), whose card or cards may be put somewhere in the
// sentence after:
//   "Search your library for an Island card, a Swamp card, and a Mountain card. Reveal those cards, put
//    them into your hand, then shuffle."                                   one card of each (StepIR search oneOf)
//   "Search your library for a basic land card or a Desert card, put it onto the battlefield, then shuffle."
//   "Search your library for a creature card with mana value X or less, where X is 2 plus the sacrificed
//    creature's mana value. Put that card onto the battlefield, then shuffle."
//   "Search your library for a card with the same name as target nontoken creature, ..."  (CR 201.2)
//   "Search your library for two cards. Put one into your hand and the other into your graveyard."
//   "Search your library for up to that many land cards", "... for three cards, exile them, ...".
// The shuffle is an instruction of its own, as with every search.
import type { ObjectFilter, Quantity, Ref, StepIR } from '../../ir.js';
import type { P } from './kit.js';
import { alt, lit, many, map, number, opt, punct, seq, word } from './kit.js';
import { bareSearch, filterPhrase, sortFilter } from './filter.js';
import { amount, count, thatMany, whereX } from './quantity.js';
import { objectRef } from './target.js';

type Search = Extract<StepIR, { op: 'search' }>;
interface What { filter: ObjectFilter; n: Quantity; anyNumber?: true; upTo?: true; oneOf?: ObjectFilter[]; fixed?: true }

/** What a card in a library can be known by: nobody controls it, and it is neither tapped nor fighting (CR 109.2, 110.5). */
const PRINTED: ReadonlySet<string> = new Set(['types', 'subtypes', 'allTypes', 'allSubtypes', 'supertypes', 'colors', 'colorless', 'colorCount', 'not', 'anyOf', 'name', 'keyword', 'power', 'toughness', 'manaValue', 'manaValueX', 'manaValueVs']);
const ofACard = (f: ObjectFilter): boolean => Object.keys(f).every((k) => PRINTED.has(k)) && (f.not === undefined || ofACard(f.not)) && (f.anyOf ?? []).every(ofACard);
const card: P<{ f: ObjectFilter; plural: boolean }> = map(filterPhrase, ({ f, plural }) => {
  const { zone, ...rest } = f;
  return (zone !== undefined && zone !== 'library') || !ofACard(rest) ? null : { f: sortFilter(rest), plural };
});
const oneCard: P<ObjectFilter> = map(seq(word('a', 'an'), card), ([, c]) => (c.plural ? null : c.f));
const listed = alt(seq(opt(punct(',')), word('and'), punct('/'), word('or')), seq(opt(punct(',')), word('and')), punct(','));
const what: P<What> = alt<P<What>[]>(
  // "A snow permanent card, a legendary card, or a Saga card": one, of any of them.
  map(seq(oneCard, many(map(seq(punct(','), oneCard), ([, f]) => f)), opt(punct(',')), word('or'), oneCard), ([a, more, , , z]): What | null => {
    const each = [a, ...more, z];
    return more.length === 0 || each.some((f) => Object.keys(f).length === 0 || f.anyOf !== undefined || f.manaValueX !== undefined) ? null : { filter: { anyOf: each }, n: 1 };
  }),
  map(seq(oneCard, many(map(seq(listed, oneCard), ([, f]) => f))), ([a, more]): What | null => {
    if (more.length === 0) return null;
    const each = [a, ...more];
    return each.some((f) => Object.keys(f).length === 0) ? null : { filter: { anyOf: each }, n: each.length, oneOf: each, fixed: true };
  }),
  // One card, of either description.
  map(seq(oneCard, word('or'), oneCard), ([a, , b]): What | null =>
    ([a, b].some((f) => Object.keys(f).length === 0 || f.anyOf !== undefined || f.manaValueX !== undefined) ? null : { filter: { anyOf: [a, b] }, n: 1 })),
  map(seq(lit('any number of'), card), ([, c]): What | null => (c.plural ? { filter: c.f, n: 0, anyNumber: true } : null)),
  map(seq(opt(lit('up to')), alt(thatMany, amount, count), card), ([up, n, c]): What | null => (c.plural === (n !== 1) ? { filter: c.f, n, ...(up ? { upTo: true as const } : {}) } : null)),
);
const sameName: P<Ref> = map(seq(lit('with the same name as'), objectRef), ([, r]) =>
  (r.t === 'it' || (r.t === 'target' && r.req.what === 'object' && r.req.max === 1 && !r.alike) ? r : null));

const them = alt(seq(word('that', 'those'), word('card', 'cards')), word('it', 'them'));
const link = seq(opt(alt(punct(','), punct('.'))), opt(word('and', 'then')));
type Place = { to: 'hand' | 'battlefield' | 'graveyard'; tapped?: true };
const place: P<Place> = alt<P<Place>[]>(
  map(seq(lit('onto the battlefield'), opt(word('tapped'))), ([, tapped]) => ({ to: 'battlefield' as const, ...(tapped ? { tapped: true as const } : {}) })),
  map(lit('into your hand'), () => ({ to: 'hand' as const })),
  map(lit('into your graveyard'), () => ({ to: 'graveyard' as const })),
);
type End = Pick<Search, 'to' | 'tapped' | 'counters'> & { first?: Place & { n: number }; rest?: 'one' | 'all' };
const end: P<End> = alt<P<End>[]>(
  map(seq(word('exile'), them), () => ({ to: 'exile' as const })),
  map(seq(word('put'), them, lit('onto the battlefield with an additional +1/+1 counter on it')), () => ({ to: 'battlefield' as const, counters: { '+1/+1': 1 } })),
  map(seq(word('put'), them, place), ([, , p]) => p),
  map(seq(word('put'), number, opt(lit('of them')), place, opt(punct(',')), word('and'), opt(word('put')), alt(map(lit('the other'), () => 'one' as const), map(lit('the rest'), () => 'all' as const)), place),
    ([, n, , p, , , , rest, q]) => ({ ...q, first: { ...p, n }, rest })),
);

export const searchMore: P<StepIR[]> = map(
  seq(lit('search your library for'), what, opt(sameName), opt(whereX), opt(seq(link, word('reveal'), them)), link, end),
  ([, w, same, x, shown, , e]): StepIR[] | null => {
    let { filter, n } = w;
    if (x !== undefined) {
      // "Up to X cards", "with mana value X or less": the X is the one said here (CR 107.3), and it stands somewhere.
      const { manaValueX, ...rest } = filter;
      const counted = typeof n === 'object' && 'x' in n;
      if (!counted && manaValueX === undefined) return null;
      if (counted) n = x;
      if (manaValueX !== undefined) filter = sortFilter({ ...rest, manaValueVs: { cmp: manaValueX, n: x } });
    }
    const { first, rest, ...goes } = e;
    if (e.counters && (n !== 1 || w.anyNumber)) return null;
    if (first && (w.oneOf || same || typeof n !== 'number' || w.anyNumber || first.n >= n || (rest === 'one' && first.n + 1 !== n))) return null;
    return [{
      op: 'search', who: 'you', filter, to: goes.to, n, ...(shown ? { reveal: true as const } : {}), ...(goes.tapped ? { tapped: true as const } : {}),
      ...(w.anyNumber ? { anyNumber: true as const } : {}), ...(first ? { split: [first] } : {}), ...(w.oneOf ? { oneOf: w.oneOf } : {}),
      ...(same ? { sameName: same } : {}), ...(goes.counters ? { counters: goes.counters } : {}), ...bareSearch(filter, w.upTo),
    }];
  },
);

/** The same with its shuffle, where the cards are put somewhere in the sentence after (effect.ts acrossSentences). */
const withShuffle: P<StepIR[]> = map(seq(searchMore, opt(seq(link, word('shuffle'), opt(lit('your library'))))), ([steps, shuffled]): StepIR[] =>
  (shuffled ? [...steps, { op: 'shuffle', who: 'you' }] : steps));
export const searchMoreAcross: P<StepIR[]> = (t, i, c) => {
  const r = withShuffle(t, i, c);
  return r && t.slice(i, r.i).some((tk) => tk.k === 'punct' && tk.p === '.') ? r : null;
};
