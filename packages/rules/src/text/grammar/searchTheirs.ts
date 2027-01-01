// A search through another player's cards (CR 701.23, 701.24), with the shuffle that ends it:
//   "Search target opponent's library for a creature card and put that card onto the battlefield under
//    your control. Then that player shuffles."
//   "Search its controller's graveyard, hand, and library for any number of cards with the same name as
//    that spell and exile them. Then that player shuffles."
//   "Choose a nonland card name. Search target player's graveyard, hand, and library for all cards with
//    that name and exile them. Then that player shuffles."
// A text without the shuffle, or with another end, is not read.
import type { ObjectFilter, PlayerRef, Quantity, StepIR } from '../../ir.js';
import type { P } from './kit.js';
import { alt, lit, map, opt, punct, seq, word } from './kit.js';
import { filterPhrase, sortFilter } from './filter.js';
import { amount, count, whereX } from './quantity.js';
import { objectRef } from './target.js';

type Theirs = Extract<StepIR, { op: 'searchTheirs' }>;

const whose: P<PlayerRef> = alt<P<PlayerRef>[]>(
  map(lit("target player's"), () => 'targetPlayer' as const),
  map(lit("target opponent's"), () => 'targetOpponent' as const),
  map(lit("that player's"), () => 'thatPlayer' as const),
  map(lit("its controller's"), () => 'controllerOfIt' as const),
  map(lit("its owner's"), () => 'ownerOfIt' as const),
);
const zonesSaid: P<Theirs['zones']> = alt<P<Theirs['zones']>[]>(
  map(seq(lit('graveyard'), punct(','), lit('hand'), punct(','), lit('and library')), () => ['graveyard' as const, 'hand' as const, 'library' as const]),
  map(lit('library'), () => undefined),
);
const howMany: P<Pick<Theirs, 'n' | 'all' | 'anyNumber' | 'upTo'>> = alt<P<Pick<Theirs, 'n' | 'all' | 'anyNumber' | 'upTo'>>[]>(
  map(lit('any number of'), () => ({ n: 0, anyNumber: true as const })),
  map(word('all'), () => ({ n: 0, all: true as const })),
  map(seq(lit('up to'), amount), ([, n]: [string, Quantity]) => ({ n, upTo: true as const })),
  map(count, (n) => ({ n })),
);
/** The cards looked for: said of cards alone, never of whose they are or where. */
const cards: P<{ f: ObjectFilter; plural: boolean }> = alt(
  map(filterPhrase, ({ f, plural }) => { const { zone, ...rest } = f; return (zone !== undefined && zone !== 'library') || rest.controller !== undefined || rest.owner !== undefined ? null : { f: rest, plural }; }),
  map(word('card', 'cards'), (w) => ({ f: {}, plural: w === 'cards' })),
);
const sameName = opt(map(seq(lit('with the same name as'), objectRef), ([, r]) => (r.t === 'it' ? r : null)));
const them = alt(seq(word('that', 'those'), word('card', 'cards')), word('it', 'them'));
const goes: P<Pick<Theirs, 'to' | 'tapped' | 'faceDown'>> = map(seq(opt(punct(',')), opt(word('and', 'then')), alt<P<Pick<Theirs, 'to' | 'tapped' | 'faceDown'>>[]>(
  map(seq(word('exile'), them, opt(lit('face down'))), ([, , down]) => ({ to: 'exile' as const, ...(down ? { faceDown: true as const } : {}) })),
  map(seq(word('put'), them, lit('onto the battlefield'), opt(word('tapped')), lit('under your control')), ([, , , tapped]) => ({ to: 'battlefield' as const, ...(tapped ? { tapped: true as const } : {}) })),
  map(seq(word('put'), them, lit('into (their|that) graveyard')), () => ({ to: 'graveyard' as const })),
  map(seq(word('put'), them, lit("into that player's graveyard")), () => ({ to: 'graveyard' as const })),
)), ([, , to]) => to);
const shuffles = seq(alt(punct('.'), punct(',')), opt(word('then')), lit('(that|the) player shuffles'), opt(lit('their library')));
/** "..., then draws a card for each card exiled from their hand this way". */
const draws = seq(opt(punct(',')), alt(word('then'), word('and')), lit('draws a card for each card exiled from their hand this way'));

const search: P<StepIR[]> = map(seq(lit('search'), whose, zonesSaid, word('for'), howMany, cards, sameName, opt(whereX), goes, shuffles, opt(draws)), ([, who, zones, , n, f, same, x, to, , drawn]): StepIR[] | null => {
  if (f.plural !== (n.n !== 1)) return null;
  // "Up to X cards, where X is ...": the X is said there and nowhere else.
  if (x !== undefined && !(typeof n.n === 'object' && 'x' in n.n)) return null;
  if (drawn && (to.to !== 'exile' || !zones)) return null;
  return [{ op: 'searchTheirs', who, filter: sortFilter(f.f), ...n, ...(x !== undefined ? { n: x } : {}), ...to, ...(drawn ? { draws: true as const } : {}), ...(zones ? { zones } : {}), ...(same ? { sameName: same } : {}) }];
});

/** What a card name may have to be a name of, in the words of the cards (CR 201.4a). */
const NAME_KINDS: readonly (readonly [string, ObjectFilter | undefined])[] = [
  ['a card name other than a basic land card name', { not: { allTypes: ['land'], supertypes: ['basic'] } }],
  ['a card name', undefined],
  ['a noncreature, nonland card name', { not: { types: ['creature', 'land'] } }],
  ['a nonbasic land card name', { types: ['land'], not: { supertypes: ['basic'] } }],
  ['a nonland card name', { not: { types: ['land'] } }],
  ['a creature card name', { types: ['creature'] }],
  ['an artifact card name', { types: ['artifact'] }],
  ['a nonartifact, nonland card name', { not: { types: ['artifact', 'land'] } }],
];
export const nameKindText = (kind: ObjectFilter | undefined): string => NAME_KINDS.find(([, f]) => JSON.stringify(f) === JSON.stringify(kind))?.[0] ?? 'a card name';
/** "A nonland card name", in the words of the cards: what it must be a name of; null for other words. */
export const nameKindOf = (words: string): { kind?: ObjectFilter } | null => { const k = NAME_KINDS.find(([w]) => w === words); return k ? (k[1] ? { kind: k[1] } : {}) : null; };
/** Given apart from "no kind", which is undefined: a parser's value is what it read. */
export const nameSaid: P<{ kind?: ObjectFilter }> = alt<P<{ kind?: ObjectFilter }>[]>(...NAME_KINDS.map(([words, kind]) => map(lit(words.replace(',', ' ,')), () => (kind ? { kind } : {}))));
/** "Choose a nonland card name." (CR 201.4), read only before the search that asks for it. */
const nameThenSearch: P<StepIR[]> = map(seq(word('choose'), nameSaid, punct('.'), search), ([, { kind }, , found]): StepIR[] | null =>
  (JSON.stringify(found).includes('"chosenName":true') ? [{ op: 'chooseValue', of: 'cardName', ...(kind ? { kind } : {}) }, ...found] : null));

export const searchTheirs: P<StepIR[]> = alt(nameThenSearch, search);
