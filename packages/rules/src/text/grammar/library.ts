// Looks, reveals, searches and choices without targets (CR 701.20, 701.23, 401, 608.2d):
//  - "look at the top five cards of target opponent's library and put them back in any order",
//    "reveal the top card of your library", "target opponent reveals their hand" (StepIR look);
//  - "reveal cards from the top of your library until you reveal a creature card. Put that card
//    into your hand and the rest on the bottom of your library in a random order" (revealUntil);
//  - the searches thirdPerson.ts does not read: several zones ("your hand, graveyard, and/or
//    library"), "any number of", "reveal and put it", a card put on top after the shuffle, and
//    the cards found put in two places;
//  - an object chosen as the effect resolves, with no target (CR 115.1): "tap up to two
//    creatures", "exile X cards from your graveyard", "choose a creature an opponent controls".
// effect.ts lists libraryClauses among its clauses and libraryAcross among the instructions that
// run over a full stop. Whatever these do not read whole stays unread.
import type { EffectIR, ObjectFilter, PlayerRef, Quantity, StepIR } from '../../ir.js';
import type { Token } from '../lexer.js';
import type { P } from './kit.js';
import { ahead, alt, end, lazy, lit, longest, map, number, opt, punct, seq, word } from './kit.js';
import { effectIf, ifCond } from './condition.js';
import { bareSearch, filterPhrase, sortFilter } from './filter.js';
import { LATER } from './filterMore.js';
import { player } from './player.js';
import { amount, count, equalTo, forEach, quantityPhrase, thatMany, whereX } from './quantity.js';
import { ANY_NUMBER, itRef } from './target.js';
import { castTheirs } from './aside.js';
import { untilLeaves } from './linked.js';
import { together } from './together.js';
import { sharedKeywords } from './sharedKeywords.js';

type Steps = StepIR[];
type Look = Extract<StepIR, { op: 'look' }>;
type Search = Extract<StepIR, { op: 'search' }>;
type Chooses = Extract<StepIR, { op: 'chooses' }>;

// --- whose cards -----------------------------------------------------------------------------

/** Somebody else's library or hand, as the controller looks at it: one player, never a group. */
const theirs = (zone: string): P<PlayerRef> => alt<P<PlayerRef>[]>(
  map(lit("target opponent's " + zone), () => 'targetOpponent' as const),
  map(lit("target player's " + zone), () => 'targetPlayer' as const),
  // (Without the apostrophe: a slip the group makes.)
  map(lit("that (player's|players|opponent's) " + zone), () => 'thatPlayer' as const),
  map(lit("defending player's " + zone), () => 'defendingPlayer' as const),
  map(lit("its controller's " + zone), () => 'controllerOfIt' as const),
  map(lit("its owner's " + zone), () => 'ownerOfIt' as const),
);

/** One player who can be told to look or to reveal. */
const ONE: readonly PlayerRef[] = ['thatPlayer', 'targetPlayer', 'targetOpponent', 'defendingPlayer', 'controllerOfIt', 'ownerOfIt'];

const topN: P<Quantity> = alt<P<Quantity>[]>(
  map(lit('the top card of'), () => 1 as Quantity),
  map(seq(lit('the top'), amount, lit('cards of')), ([, n]) => n),
);

const atRandom: P<Quantity> = alt(map(lit('a card at random'), () => 1 as Quantity), map(seq(amount, lit('cards at random')), ([n]) => n));

/** "... and put them back in any order" (CR 401.4): the player who looked chooses the order. */
const backInAnyOrder = seq(opt(punct(',')), opt(word('and', 'then')), lit('put (them|it) back'), opt(seq(lit('on top'), opt(lit('of (your|their|that) library')))), lit('in any order'));

const fields = (who: PlayerRef, zone: Look['zone'], n: Quantity, more: Pick<Look, 'by' | 'reveal' | 'reorder'>): Look =>
  ({ op: 'look', who, zone, n, ...(more.by ? { by: more.by } : {}), ...(more.reveal ? { reveal: true as const } : {}), ...(more.reorder ? { reorder: true as const } : {}) });

const looks: P<Steps> = alt<P<Steps>[]>(
  // "Look at the top X cards of your library, where X is ..., then put them back in any order."
  map(seq(lit('look at the top x cards of your library'), whereX, backInAnyOrder), ([, n]): Steps => [fields('you', 'library', n, { reorder: true })]),
  // Your own library.
  map(seq(lit('look at'), topN, lit('your library'), opt(backInAnyOrder)), ([, n, , back]): Steps => [fields('you', 'library', n, back ? { reorder: true } : {})]),
  map(seq(word('reveal'), topN, lit('your library'), opt(backInAnyOrder)), ([, n, , back]): Steps => [fields('you', 'library', n, { reveal: true, ...(back ? { reorder: true as const } : {}) })]),
  // Somebody else's, looked at by you (CR 401.2: only an effect lets anyone look).
  map(seq(lit('look at'), topN, theirs('library'), opt(backInAnyOrder)), ([, n, who, back]): Steps => [fields(who, 'library', n, { by: 'you', ...(back ? { reorder: true as const } : {}) })]),
  // Several players' at once, only to exile them face down: who may look at each is then settled (effects/linked.ts).
  map(seq(lit('look at'), topN, alt(map(lit("each player's library"), () => 'eachPlayer' as const), map(lit("each opponent's library"), () => 'eachOpponent' as const)), ahead(seq(punct(','), lit('then exile (those|them)'), opt(word('cards')), lit('face down')))), ([, n, who]): Steps => [fields(who, 'library', n, { by: 'you' })]),
  // "Target player reveals the top card of their library": everyone sees it.
  map(seq(player, word('reveals'), topN, lit('their library')), ([who, , n]): Steps | null => (ONE.includes(who) ? [fields(who, 'library', n, { reveal: true })] : null)),
  // Hands (CR 402.3).
  map(seq(lit('look at'), theirs('hand')), ([, who]): Steps => [fields(who, 'hand', 0, { by: 'you' })]),
  map(seq(lit('look at'), atRandom, word('in'), theirs('hand')), ([, n, , who]): Steps => [{ ...fields(who, 'hand', 0, { by: 'you' }), random: n }]),
  map(seq(player, word('reveals'), lit('their hand')), ([who]): Steps | null => (who === 'you' ? null : [fields(who, 'hand', 0, { reveal: true })])),
  // "Target opponent reveals a card at random from their hand", "reveal a card at random from your hand".
  map(seq(player, word('reveals'), atRandom, lit('from their hand')), ([who, , n]): Steps | null => (ONE.includes(who) ? [{ ...fields(who, 'hand', 0, { reveal: true }), random: n }] : null)),
  map(seq(word('reveal'), atRandom, lit('from your hand')), ([, n]): Steps => [{ ...fields('you', 'hand', 0, { reveal: true }), random: n }]),
  map(lit('reveal your hand'), (): Steps => [fields('you', 'hand', 0, { reveal: true })]),
);

// --- what happens to the card looked at ---------------------------------------------------------

/** "put that card into your graveyard", "put it on the bottom of your library": a card always goes to its owner's (CR 400.3). */
const putAway: P<Steps> = alt<P<Steps>[]>(
  map(seq(word('put'), itRef, lit("into (your|their|its) (graveyard|owner's)"), opt(word('graveyard'))), ([, what]): Steps => [{ op: 'move', what, to: 'graveyard' }]),
  map(lit("put the revealed cards into their owners' graveyards"), (): Steps => [{ op: 'move', what: { t: 'it' }, to: 'graveyard' }]),
  map(seq(word('put'), itRef, lit("into that player's graveyard")), ([, what]): Steps => [{ op: 'move', what, to: 'graveyard' }]),
  map(seq(word('put'), itRef, lit('on the bottom of (your|their|that) library')), ([, what]): Steps => [{ op: 'move', what, to: 'library', pos: 'bottom' }]),
  map(seq(word('put'), itRef, lit("on the bottom of that player's library")), ([, what]): Steps => [{ op: 'move', what, to: 'library', pos: 'bottom' }]),
);

// --- reveal until ------------------------------------------------------------------------------

export const cardOnly = (f: ObjectFilter): ObjectFilter | null => {
  const { zone, ...rest } = f;
  // A card in a library has no controller and is in no other zone.
  if ((zone !== undefined && zone !== 'library') || rest.controller !== undefined) return null;
  return sortFilter(rest);
};
export const stop = alt(seq(punct('.'), opt(word('then'))), seq(punct(','), opt(word('then', 'and'))), word('then', 'and'));
const untilTo: P<{ to: 'hand' | 'battlefield' | 'graveyard'; tapped?: true; attacking?: true; oneEach?: true }> = alt(
  map(lit('into (your|their) hand'), () => ({ to: 'hand' as const })),
  map(lit('into (your|their) graveyard'), () => ({ to: 'graveyard' as const })),
  // "..., one under each opponent's control" (CR 110.2a).
  map(seq(lit('onto the battlefield'), opt(word('tapped')), opt(punct(',')), alt(lit("one under each opponent's control"), lit("each under a different opponent's control"))), ([, tapped]) => ({ to: 'battlefield' as const, ...(tapped ? { tapped: true as const } : {}), oneEach: true as const })),
  map(seq(lit('onto the battlefield'), opt(seq(word('tapped'), opt(lit('and attacking'))))), ([, tapped]) => ({ to: 'battlefield' as const, ...(tapped ? { tapped: true as const, ...(tapped[1] ? { attacking: true as const } : {}) } : {}) })),
);
type Rest = Extract<StepIR, { op: 'revealUntil' }>['rest'];
/** "the rest", "the rest of the revealed cards", "all other cards revealed this way". */
const otherShown = lit('all other cards revealed this way');
const others3 = alt(seq(lit('the rest'), opt(lit('of the revealed cards'))), lit('all other cards revealed this way'));
export const untilRest: P<Rest> = alt<P<Rest>[]>(
  map(seq(opt(word('put', 'puts')), others3, lit('on the bottom of (your|their) library in a random order')), () => 'bottomRandom' as const),
  map(seq(opt(word('put', 'puts')), others3, lit('on the bottom of (your|their) library'), opt(lit('in any order'))), () => 'bottom' as const),
  map(seq(opt(word('put', 'puts')), others3, lit('into (your|their) graveyard')), () => 'graveyard' as const),
  map(seq(word('shuffle', 'shuffles'), others3, lit('into (your|their) library')), () => 'shuffle' as const),
  // They are still in the library: shuffled with it (CR 701.24).
  map(word('shuffle', 'shuffles'), () => 'shuffle' as const),
  map(seq(word('exile', 'exiles'), otherShown), () => 'exile' as const),
);

/** "until you reveal a creature card", "... that many creature cards", "... X creature cards of the chosen type, where X is ...". */
export const untilWhat: P<{ until: ObjectFilter; n?: Quantity }> = longest<P<{ until: ObjectFilter; n?: Quantity }>[]>(
  map(seq(word('a', 'an'), filterPhrase), ([, f]) => { const until = cardOnly(f.f); return until === null || f.plural ? null : { until }; }),
  // "until you reveal a creature card for each wild vote": that many of them.
  map(seq(word('a', 'an'), filterPhrase, lazy(() => forEach)), ([, f, n]) => { const until = cardOnly(f.f); return until === null || f.plural ? null : { until, n }; }),
  // "until you reveal a number of Zombie creature cards equal to the number of Zombies sacrificed this way".
  map(seq(lit('a number of'), filterPhrase, lit('equal to'), lazy(() => quantityPhrase)), ([, f, , n]) => { const until = cardOnly(f.f); return until === null || !f.plural || !JSON.stringify(n).includes('"result"') ? null : { until, n }; }),
  map(seq(alt(thatMany, amount), filterPhrase, opt(whereX)), ([n, f, x]) => {
    const until = cardOnly(f.f);
    const isX = typeof n === 'object' && 'x' in n;
    return until === null || !f.plural || (x !== undefined && !isX) ? null : { until, n: x ?? n };
  }),
);
/** "that card", "those cards", "all creature cards revealed this way": what was revealed for; the description is checked against it. */
const untilThem: P<{ many: boolean; f?: ObjectFilter }> = alt<P<{ many: boolean; f?: ObjectFilter }>[]>(
  map(alt(lit('that card'), word('it')), () => ({ many: false })),
  map(alt(lit('those cards'), word('them')), () => ({ many: true })),
  map(seq(word('that', 'the'), filterPhrase), ([, f]) => { const g = cardOnly(f.f); return g === null || f.plural || Object.keys(g).length === 0 ? null : { many: false, f: g }; }),
  map(seq(word('those'), filterPhrase), ([, f]) => { const g = cardOnly(f.f); return g === null || !f.plural ? null : { many: true, f: g }; }),
  map(seq(word('all'), filterPhrase, lit('revealed this way')), ([, f]) => { const g = cardOnly(f.f); return g === null ? null : { many: true, f: g }; }),
);
type Goes = { them: { many: boolean; f?: ObjectFilter }; to: 'hand' | 'battlefield' | 'graveyard' | 'exile'; tapped?: true; attacking?: true; oneEach?: true };
export const goes: P<Goes> = alt<P<Goes>[]>(
  map(seq(word('put', 'puts'), untilThem, untilTo), ([, them1, to]) => ({ them: them1, ...to })),
  map(seq(word('exile', 'exiles'), untilThem), ([, them1]) => ({ them: them1, to: 'exile' as const })),
);
type RevealUntil = Extract<StepIR, { op: 'revealUntil' }>;
export const untilStep = (who: RevealUntil['who'], u: { until: ObjectFilter; n?: Quantity }, g: { them: { many: boolean; f?: ObjectFilter }; to: RevealUntil['to']; tapped?: true; attacking?: true; oneEach?: true }, rest: Rest): RevealUntil | null => {
  // "Those cards" of several, "that card" of one; "all creature cards" is what was looked for and nothing else.
  if (g.them.many !== (u.n !== undefined) || g.to === rest) return null;
  // "One under each opponent's control": said of several, by you.
  if (g.oneEach && (who !== 'you' || u.n === undefined)) return null;
  if (g.them.f && JSON.stringify(g.them.f) !== JSON.stringify(u.until)) return null;
  return { op: 'revealUntil', who, until: u.until, ...(u.n === undefined ? {} : { n: u.n }), to: g.to, ...(g.tapped ? { tapped: true as const } : {}), ...(g.attacking ? { attacking: true as const } : {}), ...(g.oneEach ? { oneEach: true as const } : {}), rest };
};

/**
 * "Reveal cards from the top of your library until you reveal a land card. Put that card onto the
 * battlefield and the rest into your graveyard." (CR 701.20), and the same told to one other player
 * ("that creature's controller reveals cards from the top of their library until they reveal ...").
 */
const revealUntil: P<Steps> = alt<P<Steps>[]>(
  map(seq(lit('reveal cards from the top of'), alt(lit('your library'), word('it')), lit('until you reveal'), untilWhat, stop, goes, stop, untilRest,
    opt(seq(punct('.'), lit('you may cast'), alt(lit('the exiled card'), lit('that card'), word('it')), lit('without paying its mana cost')))),
  ([, , , u, , g, , rest, cast]): Steps | null => {
    const s = untilStep('you', u, g, rest);
    // A card that stays exiled is spoken of by the sentence after; one exiled for nothing else is left as written.
    if (s === null || (cast !== undefined && (s.to !== 'exile' || s.n !== undefined))) return null;
    return cast ? [s, { op: 'castNow', what: { t: 'it' }, free: true, optional: true }] : [s];
  }),
  // "You may reveal cards ... until you reveal a creature card that shares a creature type with it. Put that card into your hand and the rest ...": what comes next is of what was revealed.
  map(seq(lit('you may reveal cards from the top of your library until you reveal'), untilWhat, punct('.'), goes, stop, untilRest), ([, u, , g, , rest]): Steps | null => {
    const s = untilStep('you', u, g, rest);
    return s === null ? null : [{ op: 'may', who: 'you', body: { steps: [s] } }];
  }),
  // "You may reveal cards from the top of your library until ... . If you do, put that card ..., and shuffle all other cards ...": one yes or no.
  map(seq(lit('you may reveal cards from the top of your library until you reveal'), untilWhat, punct('.'), lit('if you do'), opt(punct(',')), goes, stop, untilRest), ([, u, , , , g, , rest]): Steps | null => {
    const s = untilStep('you', u, g, rest);
    return s === null ? null : [{ op: 'may', who: 'you', body: { steps: [s] } }];
  }),
  // The same offered to the player spoken of.
  map(seq(lit('that player may reveal cards from the top of their library until they reveal'), untilWhat, punct('.'), alt(lit('if they do'), lit('if that player does'), lit('if the first player does')), opt(punct(',')), alt(lit('that player'), word('they')), goes, stop, untilRest),
    ([, u, , , , , g, , rest]): Steps | null => {
      const s = untilStep('thatPlayer', u, g, rest);
      return s === null ? null : [{ op: 'may', who: 'thatPlayer', body: { steps: [s] } }];
    }),
  map(seq(alt(player, map(lit('the player'), () => 'thatPlayer' as const)), lit('reveals cards from the top of their library until they reveal'), untilWhat, stop, opt(alt(lit('the player'), lit('that player'), word('they'))), goes, stop, untilRest),
    ([who, , u, , , g, , rest]): Steps | null => {
      if (!(['controllerOfIt', 'ownerOfIt', 'thatPlayer', 'targetPlayer', 'targetOpponent', 'defendingPlayer'] as readonly string[]).includes(who)) return null;
      const s = untilStep(who, u, g, rest);
      return s === null ? null : [s];
    }),
);

// --- searches ----------------------------------------------------------------------------------

type Zone = NonNullable<Search['zones']>[number];
const zoneWord: P<Zone> = map(word('hand', 'graveyard', 'library'), (w) => w as Zone);
const zoneJoin = alt(seq(opt(punct(',')), word('and/or')), seq(opt(punct(',')), word('and'), punct('/'), word('or')), seq(punct(','), word('and', 'or')), word('and', 'or'), punct(','));
/** "your library", "your hand, graveyard, and/or library", "your library and/or graveyard": undefined is the library alone. */
const searchWhere: P<Zone[] | undefined> = alt<P<Zone[] | undefined>[]>(
  map(seq(word('your'), zoneWord, zoneJoin, zoneWord, opt(seq(zoneJoin, zoneWord))), ([, a, , b, c]): Zone[] | undefined | null => {
    const said = [a, b, ...(c ? [c[1]] : [])];
    if (new Set(said).size !== said.length) return null;
    // One fixed order, so the same words give the same IR.
    return (['hand', 'graveyard', 'library'] as Zone[]).filter((z) => said.includes(z));
  }),
  map(lit('(your|their) library'), () => undefined),
);
export const found: P<{ n: Quantity; anyNumber?: true; upTo?: true }> = alt<P<{ n: Quantity; anyNumber?: true; upTo?: true }>[]>(
  map(lit('any number of'), () => ({ n: 0, anyNumber: true as const })),
  map(seq(lit('up to'), amount), ([, n]) => ({ n, upTo: true as const })),
  map(count, (n) => ({ n })),
);
const them = alt(seq(word('that', 'those'), word('card', 'cards')), word('it', 'them'));
const where: P<{ to: 'hand' | 'battlefield'; tapped?: true }> = alt(
  map(seq(lit('onto the battlefield'), opt(word('tapped'))), ([, tapped]) => ({ to: 'battlefield' as const, ...(tapped ? { tapped: true as const } : {}) })),
  map(lit('into (your|their) hand'), () => ({ to: 'hand' as const })),
);
const comma = opt(punct(','));
const and = opt(word('and', 'then'));
/** "reveal it", "reveal them", and "reveal" with its object left out before "and put it ...". */
const reveals = seq(comma, and, word('reveal', 'reveals'), opt(them));

interface Tail { at?: number; faceDown?: true; attached?: true; under?: true; to: Search['to']; tapped?: true; reveal?: true; split?: NonNullable<Search['split']> }
const tail: P<Tail> = alt<P<Tail>[]>(
  // "put one of them into your hand and the other onto the battlefield tapped".
  map(seq(opt(reveals), comma, and, word('put', 'puts'), word('one'), opt(lit('of them')), where, opt(punct(',')), word('and'), opt(word('put')), opt(word('the')), word('other'), where),
    ([rv, , , , , , first, , , , , , second]): Tail => ({ to: second.to, ...(second.tapped ? { tapped: true as const } : {}), ...(rv ? { reveal: true as const } : {}), split: [{ to: first.to, n: 1, ...(first.tapped ? { tapped: true as const } : {}) }] })),
  map(seq(opt(reveals), comma, and, word('put', 'puts'), them, lit('onto the battlefield attached to ~')), (): Tail => ({ to: 'battlefield', attached: true })),
  // "Put it onto the battlefield tapped under target player's control".
  map(seq(comma, and, word('put'), them, lit('onto the battlefield'), opt(word('tapped')), lit("under target player's control")), ([, , , , , tapped]): Tail => ({ to: 'battlefield', under: true, ...(tapped ? { tapped: true as const } : {}) })),
  map(seq(opt(reveals), comma, and, word('put', 'puts'), them, where),
    ([rv, , , , , w]): Tail => ({ to: w.to, ...(w.tapped ? { tapped: true as const } : {}), ...(rv ? { reveal: true as const } : {}) })),
  // "and put it into your graveyard": there for everyone to see (CR 404.2).
  map(seq(comma, and, word('put', 'puts'), them, lit('into (your|their) graveyard')), (): Tail => ({ to: 'graveyard' })),
  // "then shuffle and put that card on top": back onto the library after the shuffle (CR 701.23, 701.24).
  map(seq(opt(reveals), comma, word('then'), word('shuffle', 'shuffles'), word('and'), word('put', 'puts'), them, alt(map(lit('on top'), () => undefined), map(lit('third from the top'), () => 2)), opt(lit('of (your|their) library')), opt(lit('in any order'))),
    ([rv, , , , , , , at]): Tail => ({ to: 'library', ...(rv ? { reveal: true as const } : {}), ...(at === undefined ? {} : { at }) })),
  map(seq(comma, and, word('exile'), them, ahead(punct(','))), (): Tail => ({ to: 'exile' })),
  // "exile it face down" (CR 406.3).
  map(seq(comma, and, word('exile'), them, lit('face down')), (): Tail => ({ to: 'exile', faceDown: true })),
);

/** One player the engine can find without a target of its own (thirdPerson.ts SEARCHERS). */
const SEARCHERS: readonly PlayerRef[] = ['you', 'thatPlayer', 'controllerOfIt', 'ownerOfIt', 'defendingPlayer', 'targetPlayer', 'targetOpponent'];

/** "cards named ~": other cards with the name of the card itself (ObjectFilter name '~'; CR 201.2). */
const namedSelf = opt(alt(map(lit('named ~'), () => 'same' as const), map(lit('not named ~'), () => 'other' as const)));
/** "that each have different names", "with different names" (CR 201.2a). */
export const differentNames = opt(alt(lit('that each have different names'), lit('with different names')));
/** "that share a land type" (CR 205.3i). */
const shareLand = opt(lit('that share a land type'));

/** "Or a card named Brass Warden": a card of the pool, or one nobody at the table brought, by the capitalised words up to the comma (CR 201.2). */
const orNamed: P<ObjectFilter> = (t, i, c) => {
  // ("or a Desert card": a card of either description.)
  const known = map(seq(lit('or'), word('a', 'an'), filterPhrase), ([, , f]) => (f.plural || !['name', 'subtypes'].includes(Object.keys(f.f).filter((k) => k !== 'zone' || f.f.zone !== 'library').join()) ? null : sortFilter({ ...(f.f.name === undefined ? {} : { name: f.f.name }), ...(f.f.subtypes ? { subtypes: f.f.subtypes } : {}) })))(t, i, c);
  if (known) return known;
  // "... with a mana ability or a basic land card": each a whole description.
  const basic = lit('or a basic land card')(t, i, c);
  if (basic) return { v: { types: ['land'], supertypes: ['basic'] }, i: basic.i };
  const head = lit('or a card named')(t, i, c);
  if (!head) return null;
  const words: string[] = [];
  let at = head.i;
  for (let tk = t[at]; tk?.k === 'word' && /^[A-Z][A-Za-z'-]*$/.test(tk.raw); tk = t[++at]) words.push(tk.raw);
  const stop = t[at];
  return words.length < 2 || stop?.k !== 'punct' || stop.p !== ',' ? null : { v: { name: words.join(' ') }, i: at };
};

/** "Search your library for a Forest card and a Plains card, ...": one card of each, onto the battlefield (CR 701.23a). */
const searchBoth: P<Steps> = map(
  seq(lit('search your library for a'), filterPhrase, lit('and a'), filterPhrase, punct(','), lit('put them onto the battlefield tapped'), punct(','), opt(word('then')), word('shuffle')),
  ([, a, , b]): Steps | null => {
    if (a.plural || b.plural) return null;
    const each: ObjectFilter[] = [];
    for (const { f } of [a, b]) {
      const { zone, controller, ...said } = f;
      if ((zone !== undefined && zone !== 'library') || controller !== undefined) return null;
      each.push(sortFilter(said));
    }
    return [{ op: 'search', who: 'you', filter: { anyOf: each }, oneOf: each, to: 'battlefield', n: 2, tapped: true }];
  },
);

const searches: P<Steps> = map(
  seq(opt(player), word('search', 'searches'), searchWhere, word('for'), found, filterPhrase, namedSelf, opt(orNamed), differentNames, shareLand, opt(together), tail),
  ([p, verb, zones, , n, f, named, either, differ, alike, total, t]): Steps | null => {
    const same = named === 'same' ? named : undefined;
    // Names differ only among several cards.
    if (differ !== undefined && n.n === 1 && !n.anyNumber) return null;
    if (alike !== undefined && (differ !== undefined || (n.n === 1 && !n.anyNumber) || !(f.f.types ?? []).includes('land'))) return null;
    const who = p ?? 'you';
    if (total !== undefined && (who !== 'you' || !n.anyNumber || total.atMost === undefined || total.atMost.by !== undefined || differ !== undefined || alike !== undefined || t.split)) return null;
    if (!SEARCHERS.includes(who) || (who === 'you') !== (verb === 'search')) return null;
    // Only your own cards, and only one place for somebody else's search.
    if (who !== 'you' && (zones !== undefined || t.split || t.at !== undefined || t.faceDown || (t.to === 'library' && t.reveal))) return null;
    const { zone, controller, ...first } = f.f;
    if ((zone !== undefined && zone !== 'library') || controller !== undefined) return null;
    // "A basic land card or a card named ...": one card, of either description.
    let said: ObjectFilter = first;
    if (either !== undefined) {
      if (f.plural || n.n !== 1 || n.anyNumber || named !== undefined) return null;
      said = { anyOf: [first, either] };
    }
    if (same !== undefined && (said.name !== undefined || said.nameIsSelf)) return null;
    const filter: ObjectFilter = same !== undefined ? { ...said, name: '~' } : said;
    if (t.split && n.anyNumber) return null;
    // The cards found go to two places only when exactly two are looked for.
    if (t.split && n.n !== 2) return null;
    return [{
      op: 'search', who, filter: sortFilter(filter), to: t.to, n: n.n, ...(t.reveal ? { reveal: true as const } : {}), ...(t.tapped ? { tapped: true as const } : {}),
      ...(zones ? { zones } : {}), ...(n.anyNumber ? { anyNumber: true as const } : {}), ...(t.split ? { split: t.split } : {}),
      ...(named === 'other' ? { notSelfName: true as const } : {}), ...(differ !== undefined ? { differentNames: true as const } : {}), ...(alike !== undefined ? { shareLandType: true as const } : {}), ...(total?.atMost ? { atMost: { stat: total.atMost.stat, n: total.atMost.n } } : {}),
      ...(t.under ? { underRef: { t: 'target' as const, i: 0, req: { what: 'player' as const, players: 'any' as const, min: 1, max: 1, text: 'target player' } } } : {}),
      ...(t.attached ? { attachTo: { t: 'self' as const } } : {}), ...(t.at === undefined ? {} : { at: t.at }), ...(t.faceDown ? { faceDown: true as const } : {}), ...bareSearch(filter, n.upTo),
    }];
  },
);

/** "If you search your library this way, shuffle": what a search of several zones does by itself (effects/cards.ts). */
export const shuffleIfSearched = seq(alt(lit('if you (search|searched) your library this way'), lit('if you (search|searched) your library')), opt(punct(',')), alt(lit('shuffle your library'), lit('shuffle it'), word('shuffle')));

/** Whether the instructions end in a search of several zones with the library among them: the sentence above then adds nothing. */
export function endsInWideSearch(steps: readonly StepIR[]): boolean {
  const last = steps[steps.length - 1];
  if (!last) return false;
  if (last.op === 'may' && !last.ifYouDo && !last.whenYouDo && !last.ifYouDont) return endsInWideSearch(last.body.steps);
  return last.op === 'search' && last.zones !== undefined && last.zones.includes('library');
}

/**
 * "A; or B": where B ends when the sentence that ends at e is followed by "; or" (a choice between
 * two instructions written without "choose one"), else null. toks[e] is the mark that ends A.
 */
export function orHalves(toks: readonly Token[], e: number, to: number): number | null {
  const mark = toks[e];
  const or = toks[e + 1];
  if (!mark || mark.k !== 'punct' || mark.p !== ';' || !or || or.k !== 'word' || or.w !== 'or') return null;
  for (let i = e + 1; i < to; i++) {
    const tk = toks[i] as Token;
    if (tk.k === 'punct' && (tk.p === '.' || tk.p === ';')) return i;
  }
  return to;
}

// --- choices without targets ---------------------------------------------------------------------

const howMany: P<{ n: Quantity; upTo?: true }> = alt<P<{ n: Quantity; upTo?: true }>[]>(
  map(seq(lit('up to'), amount), ([, n]) => ({ n, upTo: true as const })),
  map(lit('any number of'), () => ({ n: ANY_NUMBER, upTo: true as const })),
  map(count, (n) => ({ n })),
);

/**
 * The choice a description stands for. Your own permanents and the cards of your own hand are
 * chosen as before (the filter without its "you control"); anything else is chosen among the
 * objects of every player the description allows. null for what cannot be chosen from.
 */
function chosen(f: ObjectFilter, n: { n: Quantity; upTo?: true }, zones: readonly string[]): Chooses | null {
  const zone = f.zone ?? 'battlefield';
  if (!zones.includes(zone)) return null;
  const upTo = n.upTo ? { upTo: true as const } : {};
  if (zone === 'hand') {
    if (f.controller !== 'you') return null;
    const { controller: _c, ...filter } = f;
    return { op: 'chooses', who: 'you', filter, n: n.n, ...upTo };
  }
  if (zone === 'battlefield' && f.controller === 'you') {
    const { controller: _c, ...filter } = f;
    return { op: 'chooses', who: 'you', filter, n: n.n, ...upTo };
  }
  if (f.controller === 'defendingPlayer') return null;
  return { op: 'chooses', who: 'you', filter: f, n: n.n, ...upTo, any: true };
}

/**
 * "You may sacrifice one or more Treasures", "... up to three Zombies", "... X Foods": chosen as the effect resolves; none
 * chosen is not having done it (CR 118.12, 701.21a). X is how many (effect.ts tallied).
 */
export const maySacrificeSome: P<Steps> = map(seq(lit('you may sacrifice'), alt<P<Quantity | 'all'>[]>(map(lit('one or more'), () => 'all' as const), map(seq(lit('up to'), number), ([, n]) => n), map(word('x'), (): Quantity => ({ x: true }))), filterPhrase), ([, n, f]): Steps | null => {
  if (!f.plural || (f.f.zone ?? 'battlefield') !== 'battlefield' || (f.f.controller ?? 'you') !== 'you') return null;
  const { controller: _c, ...filter } = f.f;
  return [{ op: 'may', who: 'you', body: { steps: [{ op: 'chooses', who: 'you', filter, n: n === 'all' ? { count: { ...filter, controller: 'you' } } : n, ...(typeof n === 'object' ? {} : { upTo: true as const }) }, { op: 'sacrifice', what: { t: 'it' } }] } }];
});

const chosenVerb: P<Steps> = alt<P<Steps>[]>(
  // "exile up to two cards from a graveyard", "exile a legendary creature you control".
  map(seq(word('exile'), howMany, filterPhrase), ([, n, f]): Steps | null => {
    const c = chosen(f.f, n, ['battlefield', 'graveyard', 'hand']);
    return c === null ? null : [c, { op: 'exile', what: { t: 'it' } }];
  }),
  // "Sacrifice any number of other permanents, then draw that many cards": your own, any of them or none (CR 701.21a).
  map(seq(word('sacrifice'), lit('any number of'), filterPhrase, opt(alt(seq(punct(','), word('then')), punct('.'))), opt(lit('draw that many cards'))), ([, , f, , draw]): Steps | null => {
    if ((f.f.zone ?? 'battlefield') !== 'battlefield' || (f.f.controller ?? 'you') !== 'you') return null;
    const { controller: _c, ...filter } = f.f;
    const steps: Steps = [{ op: 'chooses', who: 'you', filter, n: { count: { ...filter, controller: 'you' } }, upTo: true }, { op: 'sacrifice', what: { t: 'it' } }];
    return draw === undefined ? steps : [...steps, { op: 'draw', who: 'you', n: { result: 'sacrificed' } }];
  }),
  map(seq(word('tap', 'untap', 'destroy'), howMany, filterPhrase), ([verb, n, f]): Steps | null => {
    const c = chosen(f.f, n, ['battlefield']);
    return c === null ? null : [c, { op: verb as 'tap' | 'untap' | 'destroy', what: { t: 'it' } }];
  }),
  // "Return any number of Plains you control to their owner's hand": chosen as the effect resolves (CR 608.2d).
  map(seq(word('return'), lit('any number of'), filterPhrase, alt(lit("to their owner's hand"), lit("to their owners' hands"))), ([, , f]): Steps | null => {
    const c = chosen(f.f, { n: ANY_NUMBER, upTo: true }, ['battlefield']);
    return c === null ? null : [c, { op: 'returnToHand', what: { t: 'it' } }];
  }),
  // "Reveal any number of green cards in your hand" (CR 701.20a).
  map(seq(word('reveal'), howMany, filterPhrase), ([, n, f]): Steps | null => {
    if (f.f.zone !== 'hand') return null;
    const c = chosen(f.f, n, ['hand']);
    return c === null ? null : [c, { op: 'revealCards', what: { t: 'it' } }];
  }),
  // "You may reveal that card and put it into your hand", of the card just looked at, in the words sameWords.ts puts it in (CR 701.20a).
  map(lit('put that card revealed into your hand'), (): Steps => [{ op: 'returnToHand', what: { t: 'it' } }, { op: 'revealCards', what: { t: 'it' } }]),
  // "return a creature card from your graveyard to your hand": chosen as the effect resolves (CR 608.2d).
  map(seq(word('return'), howMany, filterPhrase, lit('to your hand')), ([, n, f]): Steps | null => {
    if (f.f.zone !== 'graveyard' || f.f.controller !== 'you') return null;
    const c = chosen(f.f, n, ['graveyard']);
    return c === null ? null : [c, { op: 'returnToHand', what: { t: 'it' } }];
  }),
  // "That many": as many as the instruction before sacrificed or discarded (settleThatMany.ts).
  // (The total in the order sameWords.ts puts it: "return up to two creature cards with total mana value 4 or less from your graveyard to the battlefield".)
  map(seq(word('return'), alt(howMany, map(thatMany, (n) => ({ n }))), filterPhrase, lit('to the battlefield'), opt(word('tapped')), opt(seq(lit('with total mana value'), number, lit('or less')))), ([, n, f, , tapped, total]): Steps | null => {
    if (f.f.zone !== 'graveyard' || f.f.controller !== 'you' || (total !== undefined && !f.plural)) return null;
    const c = chosen(f.f, n, ['graveyard']);
    return c === null ? null : [total === undefined ? c : { ...c, atMost: { stat: 'manaValue', n: total[1] } } as StepIR, { op: 'move', what: { t: 'it' }, to: 'battlefield', ...(tapped ? { tapped: true as const } : {}) }];
  }),
);

/**
 * "Choose a creature an opponent controls. Destroy it.", "Choose up to two creatures. ...": a
 * sentence of its own, and the next one says "it" or "them". A choice the ability ends on is for
 * something else to speak of later ("when the chosen creature dies"), which nothing remembers:
 * that stays unread.
 */
const choiceFirst: P<Steps> = (t, i, c) => {
  const r = map(seq(opt(word('you')), word('choose'), howMany, filterPhrase), ([, , n, f]): Steps | null => {
    const made = chosen(f.f, n, ['battlefield', 'graveyard', 'hand']);
    return made === null ? null : [made];
  })(t, i, c);
  if (r === null) return null;
  const stopAt = t[r.i];
  return stopAt?.k === 'punct' && stopAt.p === '.' && t.slice(r.i + 1).some((tk) => tk.k === 'word') ? r : null;
};

/** "That player reveals cards from the top of their library until they reveal a land card, then puts those cards into their graveyard": all that were revealed. */
const revealsAway: P<Steps> = map(seq(player, lit('reveals cards from the top of their library until they reveal'), untilWhat, punct(','), lit('then puts'), alt(lit('those cards'), lit('all cards revealed this way'), lit('the revealed cards')), lit('into their graveyard')), ([who, , u]): Steps | null =>
  (who === 'you' || (typeof who === 'string' && who.startsWith('each')) ? null : [{ op: 'revealUntil', who, until: u.until, ...(u.n === undefined ? {} : { n: u.n }), to: 'aside', rest: 'aside' }, { op: 'putRest', to: 'graveyard' }]));

/** For the linked choices and exiles of grammar/linked.ts. */
export { chosen as chosenAmong, howMany as chosenHowMany };

/**
 * "Target opponent reveals their hand. You may exile a nonland card from it.", "... You choose a
 * nonland card from it. Exile that card.": chosen as the effect resolves among the cards shown (CR 608.2d).
 */
/** "That player discards that card", "they discard it": what was just chosen (CR 701.9). */
/** The card just chosen. */
const thatOne = alt(lit('that card'), lit('the chosen card'), word('it'));
const discardsIt = seq(alt(lit('that player discards'), lit('they discard'), lit('the player discards')), alt(lit('that card'), word('it')));
/** "... then discards a card at random": one more, from what is left of the hand. */
const andOneMore = seq(punct(','), lit('then discards a card at random'));

/**
 * "Target player reveals their hand and discards all nonland cards.", "... all cards of that color",
 * "... a creature card at random" (CR 701.9a-b): of the hand everyone then sees.
 */
const showsAndDiscards: P<Steps> = map(seq(player, lit('reveals their hand'), stop, opt(alt(word('they'), lit('that player'))), word('discards', 'discard'), alt<P<{ f: ObjectFilter; random?: true }>[]>(
  map(seq(word('all'), filterPhrase), ([, f]) => { const g = cardOnly(f.f); return g === null || !f.plural ? null : { f: g }; }),
  map(seq(word('a', 'an'), filterPhrase, lit('at random')), ([, f]) => { const g = cardOnly(f.f); return g === null || f.plural ? null : { f: g, random: true as const }; }),
)), ([who, , , , , { f, random }]): Steps | null => (!ONE.includes(who) ? null
  : [fields(who, 'hand', 0, { reveal: true }), { op: 'discard', who, ...(random ? { n: 1, random: true as const } : { n: 0, all: true as const }), ...(Object.keys(f).length > 0 ? { filter: f } : {}) }]));

const ifDone = seq(lit('if you do'), punct(','));
/** "That player exiles that card, then draws a card", in the words it is explained with too. */
const exilesIt = seq(alt(lit('that player exiles'), lit('target opponent exiles'), lit('target player exiles'), lit('they exile')), alt(lit('that card'), word('it')), punct(','), lit('then draws a card'));

/** "If you don't, put two +1/+1 counters on ...": when nothing was chosen to be discarded. */
const elseDone: P<Steps> = map(seq(punct('.'), lit("if you don't"), punct(','), (t, i, c) => LATER.clause?.(t, i, c) ?? null, ahead(alt(punct('.'), end))), ([, , , steps]) => (steps[0]?.op !== 'chooses' && JSON.stringify(steps).includes('"t":"it"') ? null : steps));
const fromShownHand: P<Steps> = map(seq(lazy(() => shownHand), opt(elseDone)), ([steps, other]) => {
  if (other === undefined) return steps;
  const [, picks, last] = steps;
  return picks?.op === 'chooses' && picks.upTo && last?.op === 'discard' ? [...steps, { op: 'if', cond: { c: 'not', cond: { c: 'result', of: 'discarded' } }, then: { steps: other } }] : null;
});
const shownHand: P<Steps> = map(
  seq(looks, stop, alt(map(lit('you may'), () => true), map(opt(word('you')), () => false)), alt<P<{ f: { f: ObjectFilter; plural: boolean }; yard?: true; until?: true; done: 'exile' | 'exileAndDraw' | 'discard' | 'discardTwice' | 'shuffle' | 'third' | 'bottom' | 'top' }>[]>(
    // Exiled by you: a sentence after it is one more instruction, not what becomes of the card.
    map(seq(word('exile'), word('a', 'an'), filterPhrase, lit('from it'), opt(untilLeaves)), ([, , f, , until]) => ({ f, done: 'exile' as const, ...(until === undefined ? {} : { until: true as const }) })),
    map(seq(word('choose'), word('a', 'an'), filterPhrase, lit('from it'), alt(stop, word('and')), word('exile'), alt(lit('that card'), word('it')), opt(untilLeaves)), ([, , f, , , , , until]) => ({ f, done: 'exile' as const, ...(until === undefined ? {} : { until: true as const }) })),
    // "That player shuffles that card into their library", "... puts that card into their library third from the top", "... on the bottom of their library".
    map(seq(word('choose'), word('a', 'an'), filterPhrase, lit('from it'), stop, lit('that player'), alt(
      map(seq(word('shuffles'), thatOne, lit('into their library')), () => 'shuffle' as const),
      map(seq(word('puts'), thatOne, lit('into their library third from the top')), () => 'third' as const),
      map(seq(word('puts'), thatOne, lit('on the bottom of their library')), () => 'bottom' as const),
      map(seq(word('puts'), thatOne, lit('on top of their library')), () => 'top' as const),
      map(seq(word('exiles'), thatOne, ahead(alt(punct('.'), end))), () => 'exile' as const))), ([, , f, , , , done]) => ({ f, done })),
    // "... a nonland card from that player's graveyard or hand and exile it": their graveyard besides (CR 608.2d).
    map(seq(word('choose'), word('a', 'an'), filterPhrase, lit('or hand'), alt(stop, word('and')), word('exile'), alt(lit('that card'), word('it'))), ([, , f]) => {
      const { zone, controller, ...rest } = f.f;
      return zone === 'graveyard' && controller === 'thatPlayer' ? { f: { f: rest, plural: f.plural }, done: 'exile' as const, yard: true as const } : null;
    }),
    map(seq(word('choose'), word('a', 'an'), filterPhrase, lit('from it'), stop, opt(ifDone), alt(map(seq(discardsIt, andOneMore), () => 'discardTwice' as const), map(discardsIt, () => 'discard' as const), map(exilesIt, () => 'exileAndDraw' as const))), ([, , f, , , , done]) => ({ f, done })),
  )),
  ([shown, , may, { f, done, yard, until }]): Steps | null => {
    const hand = shown[0];
    const filter = cardOnly(f.f);
    if (shown.length !== 1 || hand?.op !== 'look' || hand.zone !== 'hand' || f.plural || filter === null) return null;
    const who = hand.who;
    const does: StepIR = done === 'shuffle' ? { op: 'shuffleInto', what: { t: 'it' } } : done === 'third' || done === 'bottom' || done === 'top' ? { op: 'move', what: { t: 'it' }, to: 'library', pos: done === 'third' ? 2 : done }
      : done === 'exile' ? { op: 'exile', what: { t: 'it' }, ...(until ? { until: 'sourceLeaves' as const } : {}) }   // CR 610.3: back to that hand
      : done === 'exileAndDraw' ? { op: 'exile', what: { t: 'it' }, thenDraw: who } : { op: 'discard', who, n: 1, what: { t: 'it' } };
    return [hand, { op: 'chooses', who: 'you', filter, n: 1, ...(may ? { upTo: true as const } : {}), among: true, ...(yard ? { orYard: true as const } : {}) }, does, ...(done === 'discardTwice' ? [{ op: 'discard' as const, who, n: 1, random: true as const }] : [])];
  },
);

/** What else is done with a card of a hand that is seen (CR 608.2d): put onto the battlefield under your control; exiled, where any card of the graveyard will do as well; or the next sentence speaks of it. */
const shownThenMore: P<Steps> = alt<P<Steps>[]>(
  // "... tapped and attacking that player or a planeswalker they control" (CR 508.4).
  map(seq(looks, stop, opt(lit('you may')), word('put'), word('a', 'an'), filterPhrase, lit('from it onto the battlefield under your control tapped and attacking that player'), opt(lit('or a planeswalker they control'))), ([shown, , may, , , f, , walker]) =>
    ofTheHand(shown, f, may !== undefined, [{ op: 'move', what: { t: 'it' }, to: 'battlefield', under: 'you', tapped: true, attacking: true, attackingWho: 'defendingPlayer', ...(walker ? { orTheirs: true as const } : {}) }])),
  map(seq(looks, stop, opt(lit('you may')), word('put'), word('a', 'an'), filterPhrase, lit('from it onto the battlefield under your control')), ([shown, , may, , , f]) =>
    ofTheHand(shown, f, may !== undefined, [{ op: 'move', what: { t: 'it' }, to: 'battlefield', under: 'you' }])),
  map(seq(looks, stop, opt(word('you')), word('choose'), word('a', 'an'), filterPhrase, lit('from it or a card from their graveyard'), stop, lit('exile that card')), ([shown, , , , , f]) =>
    ofTheHand(shown, f, false, [{ op: 'exile', what: { t: 'it' } }], 'any')),
  map(seq(looks, stop, opt(word('you')), word('choose'), word('a', 'an'), filterPhrase, lit('from it'), ahead(seq(stop, lit("search that player's graveyard"), punct(',')))), ([shown, , , , , f]) => ofTheHand(shown, f, false, [])),
);
const ofTheHand = (shown: Steps, f: { f: ObjectFilter; plural: boolean }, may: boolean, then: Steps, yard?: 'any'): Steps | null => {
  const hand = shown[0];
  const filter = cardOnly(f.f);
  return shown.length !== 1 || hand?.op !== 'look' || hand.zone !== 'hand' || f.plural || filter === null ? null
    : [hand, { op: 'chooses', who: 'you', filter, n: 1, ...(may ? { upTo: true as const } : {}), among: true, ...(yard ? { orYard: yard } : {}) }, ...then];
};

/** "Target player reveals three cards from their hand. You choose one of them. That player discards that card" (CR 701.20a): which are shown is theirs to choose, which of those is yours (CR 608.2d). */
const showsSome: P<Steps> = map(seq(player, word('reveals'), alt(
  map(seq(amount, lit('cards from their hand'), opt(whereX)), ([n, , x]): Quantity | null => (x === undefined ? n : typeof n === 'object' && 'x' in n ? x : null)),
  map(seq(alt(lit('a number of cards from their hand'), lit('that many cards from their hand')), opt(equalTo)), ([said, q]): Quantity | null => (q === undefined ? null : said === null ? null : q)),
), alt(stop, word('and')), lit('you choose'), alt(map(word('one'), () => 1), map(word('two'), () => 2)), word('of'), alt(word('them'), lit('those cards')), alt(stop, word('and')), alt(
  map(discardsIt, () => 'discard' as const), map(seq(alt(lit('that player discards'), lit('they discard')), alt(word('them'), lit('those cards'))), () => 'discardAll' as const), map(alt(seq(word('exile'), word('it')), lit('that player exiles it'), lit('that player exiles that card')), () => 'exile' as const))),
([who, , n, , , many, , , , done]): Steps | null => (n === null || !ONE.includes(who) || (many === 2) !== (done === 'discardAll') ? null : [
  { op: 'chooses', who, filter: { zone: 'hand' }, n }, { op: 'revealCards', what: { t: 'it' } }, { op: 'chooses', who: 'you', filter: {}, n: many, among: true },
  done !== 'exile' ? { op: 'discard', who, n: 1, what: { t: 'it' } } : { op: 'exile', what: { t: 'it' } }]));

/** "... and choose two cards from it. That player discards those cards", "... put them on top of that player's library in any order" (CR 401.4, 608.2d): so many of a hand that is seen; as many as there are when it holds fewer (CR 609.3). */
const severalShown: P<Steps> = map(
  seq(looks, stop, opt(word('you')), word('choose'), alt(map(word('a', 'an'), () => ({ n: 1 as Quantity, one: true as const })), map(seq(lit('up to'), amount), ([, n]) => ({ n, upTo: true as const })), map(amount, (n) => ({ n }))), filterPhrase, lit('from it'), opt(whereX), stop, alt(
    map(seq(alt(lit('that player discards'), lit('they discard')), alt(lit('those cards'), word('them'))), () => 'discard' as const),
    map(seq(word('put'), alt(lit('that card'), lit('those cards'), word('it', 'them')), lit("on top of that player's library"), opt(lit('in any order'))), () => 'top' as const),
  )),
  ([shown, , , , many, f, , x, , done]): Steps | null => {
    const hand = shown[0];
    const filter = cardOnly(f.f);
    const one = 'one' in many;
    if (shown.length !== 1 || hand?.op !== 'look' || hand.zone !== 'hand' || filter === null || f.plural === one || (one && done === 'discard')) return null;
    const byX = typeof many.n === 'object' && 'x' in many.n;
    if (x !== undefined && !byX) return null;
    return [hand, { op: 'chooses', who: 'you', filter, n: x ?? many.n, ...('upTo' in many ? { upTo: true as const } : {}), among: true },
      done === 'discard' ? { op: 'discard', who: hand.who, n: 1, what: { t: 'it' } } : { op: 'move', what: { t: 'it' }, to: 'library', pos: 'top' }];
  },
);

/** "If it's a land card, that player discards it.": the card spoken of, if it is in their hand. */
const thenDiscards: P<Steps> = map(seq(lazy(() => effectIf), punct(','), discardsIt), ([cond]): Steps | null => (cond.c === 'is' && cond.what.t === 'it' ? [{ op: 'if', cond, then: { steps: [{ op: 'discard', who: 'thatPlayer', n: 1, what: { t: 'it' } }] } }] : null));

/** Clauses of one sentence (effect.ts clause). */
export const libraryClauses: P<Steps>[] = [showsAndDiscards, looks, putAway, revealsAway, searchBoth, searches, chosenVerb];
/** Instructions that run over a full stop (effect.ts acrossSentences). */
/**
 * "Search your library for a Plains card and reveal it. If an opponent controls more lands than you, you may
 * put that card onto the battlefield tapped. If you don't put the card onto the battlefield, put it into
 * your hand. Then shuffle." (CR 701.23a, 608.2d).
 */
/** "a red or white instant card with mana value 4 or less": what a library can be searched for, or null. */
const cardInLibrary = (f: { f: ObjectFilter; plural: boolean }): ObjectFilter | null => {
  const { zone, controller, ...said } = f.f;
  return f.plural || (zone !== undefined && zone !== 'library') || controller !== undefined ? null : sortFilter(said);
};
/**
 * A card found and cast at once (CR 608.2g, 701.23a):
 *  - "Search your library for an instant card with mana value 4 or less and cast that card without paying
 *    its mana cost. Then shuffle.": it is cast out of the library, and one not cast stays there;
 *  - "Search your library for a card, exile it face down, then shuffle. If ~'s additional cost was paid, you
 *    may cast the exiled card without paying its mana cost if that spell's mana value is 4 or less. Put the
 *    exiled card into your hand if it wasn't cast this way."
 */
export const foundThenCast: P<Steps> = alt<P<Steps>[]>(
  map(seq(lit('search your library for'), word('a', 'an'), filterPhrase, lit('and cast'), alt(lit('that card'), word('it')), lit('without paying its mana cost'), alt(seq(punct('.'), word('then')), seq(opt(punct(',')), word('then'))), word('shuffle')), ([, , f]): Steps | null => {
    const filter = cardInLibrary(f);
    return filter === null ? null : [{ op: 'search', who: 'you', filter, to: 'hand', n: 1, hold: true }, { op: 'castNow', what: { t: 'it' }, free: true, optional: true }, { op: 'shuffle', who: 'you' }];
  }),
  map(seq(lit('search your library for a card'), punct(','), lit('exile it face down'), punct(','), lit('then shuffle'), punct('.'), opt(map(seq(lazy(() => ifCond), punct(',')), ([cond]) => cond)),
    lit("you may cast the exiled card without paying its mana cost if that spell's mana value is"), number, lit('or less'), punct('.'), lit("put the exiled card into your hand if it wasn't cast this way")), ([, , , , , , cond, , n]): Steps => {
    const cast: Steps = [{ op: 'castNow', what: { t: 'it' }, free: true, optional: true, mv: { cmp: '<=', n } }];
    return [{ op: 'search', who: 'you', filter: {}, to: 'exile', n: 1, faceDown: true }, ...(cond ? [{ op: 'if', cond, then: { steps: cast } } as StepIR] : cast), { op: 'putRest', to: 'hand', hits: true, notCast: true }];
  }),
);
/** "... and reveal it. Put it onto the battlefield tapped if it's a land card. Otherwise, put it into your hand. Then shuffle.", also with "you may". */
export const foundThenPut: P<Steps> = map(
  seq(lit('search your library for a'), filterPhrase, opt(punct(',')), opt(word('and')), lit('reveal it'), punct('.'), opt(lit('you may')), word('put'), alt(lit('that card'), word('it')), lit('onto the battlefield'), opt(word('tapped')),
    lazy(() => effectIf), punct('.'), word('otherwise'), punct(','), lit('put'), alt(word('it'), lit('that card')), lit('into your hand'), alt(seq(punct('.'), opt(word('then'))), seq(opt(punct(',')), word('then'))), word('shuffle')),
  ([, f, , , , , may, , , , tapped, cond]): Steps | null => {
    const { zone, controller, ...said } = f.f;
    return f.plural || (zone !== undefined && zone !== 'library') || controller !== undefined ? null
      : [{ op: 'search', who: 'you', filter: sortFilter(said), to: 'hand', n: 1, reveal: true, mayEnter: { cond, ...(tapped ? { tapped: true as const } : {}), ...(may ? {} : { must: true as const }) } }];
  },
);
/** "Search your library for a card. If it's an artifact card, you may put it onto the battlefield. Otherwise, put that card into your hand. Then shuffle." */
const foundThenOr: P<Steps> = map(
  seq(lit('search your library for a'), filterPhrase, punct('.'), lazy(() => effectIf), opt(punct(',')), lit('you may put'), alt(lit('that card'), word('it')), lit('onto the battlefield'), opt(word('tapped')), punct('.'),
    word('otherwise'), punct(','), lit('put'), alt(word('it'), lit('that card')), lit('into your hand'), alt(seq(punct('.'), opt(word('then'))), seq(opt(punct(',')), word('then'))), word('shuffle')),
  ([, f, , cond, , , , , tapped]): Steps | null => {
    const { zone, controller, ...said } = f.f;
    return f.plural || (zone !== undefined && zone !== 'library') || controller !== undefined ? null
      : [{ op: 'search', who: 'you', filter: sortFilter(said), to: 'hand', n: 1, mayEnter: { cond, ...(tapped ? { tapped: true as const } : {}) } }];
  },
);
const foundThenPlaced: P<Steps> = map(
  seq(lit('search your library for a'), filterPhrase, opt(punct(',')), opt(word('and')), lit('reveal it'), punct('.'), opt(map(seq(lazy(() => ifCond), opt(punct(','))), ([cond]) => cond)),
    lit('you may put'), alt(lit('that card'), word('it')), lit('onto the battlefield'), opt(word('tapped')), punct('.'),
    lit("if you don't"), opt(alt(lit('put the card onto the battlefield'), lit('put that card onto the battlefield'), lit('put it onto the battlefield'))), opt(punct(',')),
    lit('put'), alt(word('it'), lit('that card')), lit('into your hand'), alt(seq(punct('.'), opt(word('then'))), seq(opt(punct(',')), word('then'))), word('shuffle')),
  ([, f, , , , , cond, , , , tapped]): Steps | null => {
    const { zone, controller, ...said } = f.f;
    return f.plural || (zone !== undefined && zone !== 'library') || controller !== undefined ? null
      : [{ op: 'search', who: 'you', filter: sortFilter(said), to: 'hand', n: 1, reveal: true, mayEnter: { ...(cond ? { cond } : {}), ...(tapped ? { tapped: true as const } : {}) } }];
  },
);

/**
 * "You may look at the top card of your library. If it shares a creature type with ~, you may reveal it. If you do, ..."
 * (kinship and its like): the card stays where it is. Looking is taken as wanted: nothing speaks of not looking.
 */
const shownIfItFits: P<ObjectFilter> = alt<P<ObjectFilter>[]>(
  map(lit('if it shares a creature type with ~'), () => ({ sharesTypeWith: { t: 'self' as const } })),
  map(seq(lit("if it's"), word('a', 'an'), filterPhrase), ([, , f]) => (f.plural || (f.f.zone !== undefined && f.f.zone !== 'library') || f.f.controller !== undefined ? null : f.f)),
);
const topShown: P<Steps> = map(
  seq(opt(lit('you may')), lit('look at the top card of your library'), punct('.'), shownIfItFits, punct(','), lit('you may reveal it'), punct('.'), lit('if you do'), punct(','), (t: Parameters<P<Steps>>[0], i: number, c: Parameters<P<Steps>>[2]) => LATER.clause?.(t, i, c) ?? null, ahead(alt(punct('.'), end))),
  ([, , , filter, , , , , , steps]): Steps => [{ op: 'dig', who: 'you', n: 1, take: 1, filter, to: 'library', rest: 'top', revealTaken: true }, { op: 'if', cond: { c: 'result', of: 'revealed' }, then: { steps } }]);
/**
 * "Look at the top card of your library. If it's a land card, you may reveal it and put it into your hand. If you don't put
 * the card into your hand, you may put it into your graveyard.": the last sentence is done when the card did not fit, too
 * (CR 608.2c).
 */
const ofTop = alt(word('it'), lit('the card'), lit('that card'));
const topTaken: P<{ body: StepIR[]; said: P<unknown> }> = alt(
  map(seq(lit('reveal it'), word('and'), word('put'), ofTop, lit('into your hand')), () => ({ body: [{ op: 'look', who: 'you', zone: 'library', n: 1, reveal: true }, { op: 'move', what: { t: 'it' }, to: 'hand' }] as StepIR[], said: seq(word('put'), ofTop, lit('into your hand')) })),
  map(seq(word('put'), ofTop, lit('onto the battlefield'), opt(word('tapped'))), ([, , , tapped]) => ({ body: [{ op: 'move', what: { t: 'it' }, to: 'battlefield', ...(tapped ? { tapped: true } : {}) }] as StepIR[], said: seq(word('put'), ofTop, lit('onto the battlefield')) })),
  map(seq(word('cast'), ofTop, lit('without paying its mana cost')), () => ({ body: [{ op: 'castNow', what: { t: 'it' }, free: true }] as StepIR[], said: seq(word('cast'), ofTop) })),
);
export const topOrElse: P<Steps> = (t, i, c) => {
  const head = seq(map(alt(lit('look at'), word('reveal')), (w) => w === 'reveal'), lit('the top card of your library'), punct('.'), shownIfItFits, punct(','), lit('you may'), topTaken, punct('.'), lit("if you don't"))(t, i, c);
  if (!head) return null;
  const [reveal, , , filter, , , { body, said }] = head.v;
  const tail = seq(opt(said), punct(','), opt(lit('you may')), word('put'), ofTop, alt(map(lit('into your graveyard'), () => false), map(lit('on the bottom of your library'), () => true)), ahead(alt(punct('.'), end)))(t, head.i, c);
  if (!tail) return null;
  const put: StepIR = tail.v[5] ? { op: 'move', what: { t: 'it' }, to: 'library', pos: 'bottom' } : { op: 'move', what: { t: 'it' }, to: 'graveyard' };
  const other: EffectIR = { steps: [tail.v[2] ? { op: 'may', who: 'you', body: { steps: [put] } } : put] };
  return { i: tail.i, v: [{ op: 'look', who: 'you', zone: 'library', n: 1, ...(reveal ? { reveal: true as const } : {}) },
    { op: 'if', cond: { c: 'is', what: { t: 'it' }, filter }, then: { steps: [{ op: 'may', who: 'you', body: { steps: body }, ifYouDont: other }] }, otherwise: other }] };
};
/** "You may look at the top four cards of your library. If you do, reveal up to one land card from among them, then put that card on top of your library and the rest on the bottom in a random order": not looking leaves them where they are. */
const oneBackOnTop: P<Steps> = map(
  seq(lit('you may look at the top'), amount, lit('cards of your library'), punct('.'), lit('if you do'), punct(','), lit('reveal up to one'), filterPhrase, lit('from among them'), punct(','), opt(word('then')),
    lit('put that card on top of your library and the rest on the bottom'), opt(lit('of your library')), alt(map(lit('in a random order'), () => ({ random: true as const })), map(lit('in any order'), () => ({ order: true as const })))),
  ([, n, , , , , , f, , , , , , how]): Steps | null => ((f.f.zone !== undefined && f.f.zone !== 'library') || f.f.controller !== undefined ? null
    : [{ op: 'may', who: 'you', body: { steps: [{ op: 'dig', who: 'you', n, take: 1, filter: f.f, to: 'library', rest: 'bottom', revealTaken: true, ...how }] } }]));
export const libraryAcross: P<Steps> = alt(topShown, oneBackOnTop, sharedKeywords, lazy(() => castTheirs), revealUntil, showsAndDiscards, thenDiscards, fromShownHand, shownThenMore, showsSome, severalShown, choiceFirst, foundThenPlaced, foundThenOr);
