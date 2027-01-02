// Zone changes an effect makes (CR 400.7, 110.2): back to a hand, onto the battlefield from a
// graveyard, exile or a hand, and onto or under a library. How a permanent arrives is said after
// "the battlefield", in any order: tapped, transformed, attacking, and under whose control.
import type { ObjectFilter, PlayerRef, Ref, StepIR } from '../../ir.js';
import { SAME_AIM } from '../../ir.js';
import type { P } from './kit.js';
import { ahead, alt, lazy, lit, many, map, number, opt, punct, seq, word } from './kit.js';
import { filterPhrase, sortFilter } from './filter.js';
import { amount, count, forEach } from './quantity.js';
import { counterKind } from './counterWords.js';
import { objectRef, target, severalTargets } from './target.js';
import { ORDINAL_WORDS } from './vocab.js';

type Steps = StepIR[];
type Move = Extract<StepIR, { op: 'move' }>;
type How = Pick<Move, 'tapped' | 'transformed' | 'flipped' | 'attacking' | 'attackingWho' | 'under' | 'counters' | 'countersIf' | 'entersWith' | 'attachTo'>;

const howPart: P<How> = alt<P<How>[]>(
  // CR 508.4: put onto the battlefield attacking, it was never declared as an attacker.
  map(lit('tapped and attacking that (player|opponent)'), () => ({ tapped: true as const, attacking: true as const, attackingWho: 'thatPlayer' as const })),
  map(lit('tapped and attacking'), () => ({ tapped: true as const, attacking: true as const })),
  map(lit('tapped and transformed'), () => ({ tapped: true as const, transformed: true as const })),
  map(word('tapped'), () => ({ tapped: true as const })),
  map(word('transformed'), () => ({ transformed: true as const })),
  map(word('flipped'), () => ({ flipped: true as const })),
  map(word('attacking'), () => ({ attacking: true as const })),
  map(lit('under your control'), () => ({ under: 'you' as const })),
  map(alt(lit("under its owner's control"), lit("under their owner's control"), lit("under their owners' control")), () => ({ under: 'owner' as const })),
  // After "choose an opponent": the player chosen (CR 110.2a; settle keeps "that player" to effects that name one).
  map(alt(lit('under their control'), lit("under that player's control"), lit("under that opponent's control")), () => ({ under: 'thatPlayer' as const })),
  // "attached to that creature" (CR 303.4i, 301.5).
  map(seq(lit('attached to'), objectRef), ([, r]) => (r.t === 'each' || r.t === 'several' ? null : { attachTo: r })),
  // "with a flying counter and a first strike counter on it": one of each kind (CR 614.1c).
  map(seq(word('with'), many(map(seq(word('a', 'an'), counterKind, word('counter')), ([, kind]) => kind), alt(seq(punct(','), opt(word('and'))), word('and')), 2), lit('on (it|them)')), ([, kinds]) => (new Set(kinds).size === kinds.length ? { entersWith: kinds.map((kind) => ({ kind, n: 1 })) } : null)),
  // "with a +1/+1 counter on it", "with two charge counters on it" (CR 122.6).
  map(seq(word('with'), count, opt(word('additional')), counterKind, word('counter', 'counters'), lit('on (it|them)'), opt(alt(lit("if it's a creature"), lit('if it is a creature')))), ([, n, , kind, , , only]) => (typeof n === 'number' ? { counters: { kind, n }, ...(only !== undefined ? { countersIf: { types: ['creature' as const] } } : {}) } : null)),
);

/** Everything said about the arrival; saying one thing twice is not read. */
/** "The bottom card of your library", "the top card of your graveyard" (CR 401.1, 404.2). */
const endOf: P<Extract<Ref, { t: 'top' }>> = map(seq(word('the'), word('top', 'bottom'), alt<P<number>[]>(map(word('card'), () => 1), map(seq(number, word('cards')), ([n]) => n)), word('of'),
  alt<P<PlayerRef>[]>(map(word('your'), () => 'you' as const), map(lit("that player's"), () => 'thatPlayer' as const), map(lit("each opponent's"), () => 'eachOpponent' as const)), word('library', 'graveyard')),
([, end, n, , who, zone]) => ((end === 'top' && zone === 'library') ? null : { t: 'top', n, who, ...(end === 'top' ? {} : { end: 'bottom' as const }), ...(zone === 'graveyard' ? { zone: 'graveyard' as const } : {}) }));
/** What is done with them. */
const endMoves: P<Steps> = alt<P<Steps>[]>(
  map(seq(word('exile'), endOf), ([, what]): Steps => [{ op: 'exile', what }]),
  map(seq(word('put'), endOf, lit('into (your|their) graveyard')), ([, what]): Steps | null => (what.zone || what.end !== 'bottom' ? null : [{ op: 'move', what, to: 'graveyard' }])),
  map(seq(word('put'), endOf, lit('on the bottom of your library')), ([, what]): Steps | null => (what.zone !== 'graveyard' || what.who !== 'you' || what.n !== 1 ? null : [{ op: 'move', what, to: 'library', pos: 'bottom' }])),
);

/** Every card of a zone, or those of the opponents. */
const everyones = (zone: 'hand' | 'graveyard', theirs: boolean): Ref => ({ t: 'each', filter: { zone, ...(theirs ? { controller: 'opponent' as const } : {}) } });

export const how: P<How> = map(many(howPart), (parts) => {
  const out: How = {};
  for (const p of parts) {
    for (const key of Object.keys(p) as (keyof How)[]) {
      if (out[key] !== undefined) return null;
      (out as Record<string, unknown>)[key] = p[key];
    }
  }
  return out;
});

/** The fields in one fixed order, so the same words give the same IR. */
export const arrive = (what: Move['what'], h: How): Move => ({
  op: 'move', what, to: 'battlefield',
  ...(h.tapped ? { tapped: true as const } : {}), ...(h.transformed ? { transformed: true as const } : {}), ...(h.flipped ? { flipped: true as const } : {}),
  ...(h.under ? { under: h.under } : {}), ...(h.counters ? { counters: h.counters } : {}), ...(h.countersIf ? { countersIf: h.countersIf } : {}), ...(h.entersWith ? { entersWith: h.entersWith } : {}), ...(h.attacking ? { attacking: true as const } : {}), ...(h.attackingWho ? { attackingWho: h.attackingWho } : {}),
  ...(h.attachTo ? { attachTo: h.attachTo } : {}),
});

const ownersHand = alt(lit("to its owner's hand"), lit("to their owner's hand"), lit("to their owners' hands"), lit('to its owners hand'), lit("to their owner's hands"), lit('to your hand'));

/** "target player's graveyard": every card that player has there, the player being the target (CR 115.1). */
const theirGraveyard: P<Move['what']> = map(alt(
  // "any number of target players' graveyards": none, one or several of them.
  map(lit("any number of target players' graveyards"), () => ({ players: 'any' as const, text: 'any number of target players', min: 0, max: 99 })),
  map(lit("target player's graveyard"), () => ({ players: 'any' as const, text: 'target player' })),
  map(lit("target opponent's graveyard"), () => ({ players: 'opponent' as const, text: 'target opponent' })),
), (who) => ({ t: 'each' as const, filter: { zone: 'graveyard' as const }, of: { t: 'target' as const, i: 0, req: { what: 'player' as const, players: who.players, min: 'min' in who ? who.min : 1, max: 'max' in who ? who.max : 1, text: who.text } } }));

/** Whose hand: the targeted player's, or opponent's. */
const whoseHand: P<'player' | 'opponent'> = alt(map(lit("target player's"), () => 'player' as const), map(lit("target opponent's"), () => 'opponent' as const));

/** The chooser's own is what "chooses" means: the words "you control" are not said twice. */
const theirOwn = ({ controller: _c, ...f }: Extract<Move['what'], { t: 'each' }>['filter']) => f;

/** Whole graveyards with no target: "all graveyards", "each opponent's graveyard", "your graveyard" (CR 404.1). */
const wholeGraveyards: P<Move['what']> = map(alt(
  map(alt(lit('all graveyards'), lit("each player's graveyard")), () => ({})),
  map(alt(lit("each opponent's graveyard"), lit("your opponents' graveyards")), () => ({ controller: 'opponent' as const })),
  map(lit('your graveyard'), () => ({ controller: 'you' as const })),
  // Of the player spoken of before.
  map(lit("that player's graveyard"), () => ({ controller: 'thatPlayer' as const })),
), (whose) => ({ t: 'each' as const, filter: { ...whose, zone: 'graveyard' as const } }));

/** Several targets of which the last says "from your graveyard" and the others are cards: all of them are there. */
function inYourYard(of: readonly Ref[]): Ref[] | null {
  const last = of.at(-1);
  if (last?.t !== 'target' || last.req.filter?.zone !== 'graveyard' || last.req.filter.controller !== 'you') return null;
  const out = of.map((r): Ref | null => {
    if (r === last) return r;
    if (r.t !== 'target' || r.req.filter === undefined || r.req.filter.zone !== undefined || r.req.filter.controller !== undefined || !/\bcards?\b/.test(r.req.text)) return null;
    return { ...r, req: { ...r.req, filter: sortFilter({ ...r.req.filter, zone: 'graveyard', controller: 'you' }), text: r.req.text + ' from your graveyard' } };
  });
  return out.some((r) => r === null) ? null : out as Ref[];
}

/** Target cards of your own graveyard: "your library" is then their owner's (CR 400.3). */
const yourYard = (what: Ref): boolean => what.t === 'target' && what.req.what === 'object' && what.req.filter?.zone === 'graveyard' && what.req.filter.controller === 'you';

/** "Third from the top", as a place in a library counted from 0 (CR 401.7). */
const fromTop: P<number> = map(seq(word(...ORDINAL_WORDS.slice(1)), lit('from the top')), ([w]) => ORDINAL_WORDS.indexOf(w));

export const zoneMoves: P<Steps> = alt<P<Steps>[]>(
  // "Target player puts all the cards from their graveyard on the bottom of their library in a random order" (CR 401.4).
  map(seq(target, word('puts'), alt(lit('all the cards from their graveyard'), lit('all cards from their graveyard'), lit('their graveyard')), lit('on the bottom of their library'), opt(lit('in a random order'))), ([whose, , , , random]): Steps | null =>
    (whose.t !== 'target' || whose.req.what !== 'player' ? null : [{ op: 'move', what: { t: 'each', filter: { zone: 'graveyard' }, of: whose }, to: 'library', pos: 'bottom', ...(random ? { random: true as const } : {}) }])),
  // "Return a creature card at random from your graveyard to your hand" (CR 608.2d): the generator chooses.
  map(seq(word('return'), word('a', 'an'), filterPhrase, lit('at random from your graveyard'), alt(map(lit('to your hand'), () => 'hand' as const), map(seq(lit('to the battlefield'), opt(word('tapped'))), ([, t]) => (t ? 'tapped' as const : 'play' as const)))), ([, , f, , to]): Steps | null =>
    (f.plural || f.f.zone !== undefined || f.f.controller !== undefined ? null : [{ op: 'chooses', who: 'you', filter: sortFilter({ ...f.f, zone: 'graveyard', controller: 'you' }), n: 1, any: true, random: true },
      to === 'hand' ? { op: 'returnToHand', what: { t: 'it' } } : { op: 'move', what: { t: 'it' }, to: 'battlefield', ...(to === 'tapped' ? { tapped: true as const } : {}) }])),
  // "Target player shuffles their graveyard into their library" (CR 701.24).
  map(seq(target, lit('shuffles their graveyard into their library')), ([whose]): Steps | null =>
    (whose.t !== 'target' || whose.req.what !== 'player' || whose.req.max !== 1 ? null : [{ op: 'shuffleInto', what: { t: 'each', filter: { zone: 'graveyard' }, of: whose } }])),
  // "Shuffle all creature cards from target player's graveyard into that player's library".
  map(seq(lit('shuffle all'), filterPhrase, lit("from target player's graveyard into that player's library")), ([, f]): Steps | null => (!f.plural || f.f.zone !== undefined || f.f.controller !== undefined ? null
    : [{ op: 'shuffleInto', what: { t: 'each', filter: sortFilter({ ...f.f, zone: 'graveyard' }), of: { t: 'target', i: 0, req: { what: 'player', players: 'any', min: 1, max: 1, text: 'target player' } } } }])),
  // "Target player shuffles up to three target cards from their graveyard into their library" (CR 601.2c, 701.24d).
  map(seq(target, word('shuffles'), target, lit('from their graveyard into their library')), ([by, , what]): Steps | null => {
    if (by.t !== 'target' || by.req.what !== 'player' || by.req.max !== 1 || what.t !== 'target' || what.req.what !== 'object' || what.req.upTo || what.req.filter?.zone !== undefined || !/\bcards?$/.test(what.req.text)) return null;
    return [{ op: 'shuffleInto', by, what: { ...what, req: { ...what.req, filter: sortFilter({ ...what.req.filter, zone: 'graveyard' }), share: 'owner', shareWithPrevious: true, text: what.req.text + ' from their graveyard' } } }];
  }),
  // "Put target card from a graveyard on your choice of the top or bottom of its owner's library" (CR 401.4, 608.2d).
  map(seq(word('put'), objectRef, lit('on your choice of the top or bottom of its owner\'s library')), ([, what]): Steps | null => (what.t === 'each' || what.t === 'several' || (what.t === 'target' && what.req.max !== 1) ? null : [{ op: 'ownerTucks', what, by: 'you' }])),
  // "Exile a card from your graveyard at random": the generator chooses.
  map(seq(word('exile'), word('a', 'an'), filterPhrase, lit('at random')), ([, , f]): Steps | null =>
    (f.plural || f.f.zone !== 'graveyard' || f.f.controller !== 'you' ? null : [{ op: 'chooses', who: 'you', filter: f.f, n: 1, any: true, random: true }, { op: 'exile', what: { t: 'it' } }])),
  // "Exile all creatures and graveyards": the permanents first; none of them is in a graveyard by then, so the graveyards are what they were.
  map(seq(lit('exile all'), filterPhrase, word('and'), alt(lit('graveyards'), lit('all graveyards'))), ([, f]): Steps | null =>
    (!f.plural || f.f.zone !== undefined || f.f.controller !== undefined ? null : [{ op: 'exile', what: { t: 'each', filter: f.f } }, { op: 'exile', what: { t: 'each', filter: { zone: 'graveyard' } } }])),
  map(seq(word('exile'), opt(lit('all cards from')), wholeGraveyards), ([, , what]): Steps => [{ op: 'exile', what }]),
  map(seq(word('exile'), opt(lit('all cards from')), theirGraveyard), ([, , what]): Steps => [{ op: 'exile', what }]),
  // "Exile all cards from target player's hand and graveyard", "... from all hands and graveyards": everything that is there.
  map(seq(word('exile'), opt(lit('all cards from')), whoseHand, word('hand'), opt(lit('and graveyard'))), ([, , who, , both]): Steps => {
    const whose: Extract<Ref, { t: 'target' }> = { t: 'target', i: 0, req: { what: 'player', players: who === 'opponent' ? 'opponent' : 'any', min: 1, max: 1, text: 'target ' + who } };
    const all = (zone: 'hand' | 'graveyard', of: Ref): Ref => ({ t: 'each', filter: { zone }, of });
    // (Both of this very target, whoever else the spell targets or the event was about.)
    const same: Ref = { ...whose, i: SAME_AIM };
    return both ? [{ op: 'aim', what: whose }, { op: 'exile', what: { t: 'several', of: [all('hand', same), all('graveyard', same)] } }] : [{ op: 'exile', what: all('hand', whose) }];
  }),
  map(seq(word('exile'), opt(lit('all cards from')), alt(map(lit("all opponents'"), () => true), map(lit("your opponents'"), () => true), map(word('all'), () => false)), word('hands'), opt(lit('and graveyards'))), ([, , theirs, , both]): Steps =>
    // (All of them at once: one event for "whenever one or more cards are put into exile".)
    [{ op: 'exile', what: both ? { t: 'several', of: (['hand', 'graveyard'] as const).map((zone) => everyones(zone, theirs)) } : everyones('hand', theirs) }]),
  // "Exile all creature cards from target player's graveyard."
  map(seq(lit('exile all'), filterPhrase, word('from'), theirGraveyard), ([, f, , what]): Steps | null =>
    (!f.plural || f.f.zone !== undefined || f.f.controller !== undefined || what.t !== 'each' ? null : [{ op: 'exile', what: { ...what, filter: sortFilter({ ...f.f, zone: 'graveyard' }) } }])),
  // "Exile all cards from target player's library, then that player shuffles their hand into their library."
  map(seq(word('exile'), opt(lit('all cards from')), alt(map(lit("target player's library"), () => 'any' as const), map(lit("target opponent's library"), () => 'opponent' as const))), ([, , players]): Steps => [{ op: 'exile', what: { t: 'each', filter: { zone: 'library' }, of: { t: 'target', i: 0, req: { what: 'player', players, min: 1, max: 1, text: players === 'any' ? 'target player' : 'target opponent' } } } }]),
  map(lit('that player shuffles their hand into their library'), (): Steps => [{ op: 'move', what: { t: 'each', filter: { zone: 'hand' }, of: { t: 'bound', name: 'player' } }, to: 'library' }, { op: 'shuffle', who: 'thatPlayer' }]),
  // "Put this card from your graveyard into your library third from the top" (CR 113.6m, 401.7).
  map(seq(lit('put ~ from your graveyard'), alt<P<'top' | 'bottom' | number>[]>(map(lit('on top of your library'), () => 'top'), map(lit('on the bottom of your library'), () => 'bottom'), map(lit('into your library second from the top'), () => 1), map(lit('into your library third from the top'), () => 2))),
    ([, pos]): Steps => [{ op: 'move', what: { t: 'self' }, from: 'graveyard', to: 'library', pos }]),
  // "Shuffle a card from your hand into your library" (CR 701.24, 608.2d).
  lazy(() => endMoves),
  map(seq(opt(word('you')), word('shuffle'), opt(lit('up to')), count, lit('cards from your graveyard into your library')), ([, , upTo, n]): Steps => [{ op: 'chooses', who: 'you', filter: { zone: 'graveyard', controller: 'you' }, n, any: true, ...(upTo ? { upTo: true as const } : {}) }, { op: 'move', what: { t: 'it' }, to: 'library' }, { op: 'shuffle', who: 'you' }]),
  // "Shuffle any number of cards from your hand into your library, then draw that many cards".
  map(lit('shuffle any number of cards from your hand into your library , then draw that many cards'), (): Steps => [{ op: 'chooses', who: 'you', filter: { zone: 'hand' }, n: { cards: 'hand', of: 'you' }, upTo: true }, { op: 'move', what: { t: 'it' }, to: 'library', tally: true }, { op: 'shuffle', who: 'you' }, { op: 'draw', who: 'you', n: { result: 'tucked' } }]),
  map(seq(word('shuffle'), count, lit('(card|cards) from your hand into your library')), ([, n]): Steps => [{ op: 'chooses', who: 'you', filter: { zone: 'hand' }, n }, { op: 'move', what: { t: 'it' }, to: 'library' }, { op: 'shuffle', who: 'you' }]),
  map(seq(word('put'), objectRef, alt(lit("into its owner's library"), lit('into your library')), fromTop), ([, what, , pos]): Steps => [{ op: 'move', what, to: 'library', pos }]),
  // A card that calls its creature "she" or "he" reads as "into ~ owner's library" (normalize.ts).
  map(seq(word('put'), objectRef, lit("into its owner's library"), word('fourth', 'fifth', 'sixth', 'seventh'), lit('from the top')), ([, what, , nth]): Steps => [{ op: 'move', what, to: 'library', pos: ['fourth', 'fifth', 'sixth', 'seventh'].indexOf(nth) + 3 }]),
  map(seq(word('put'), objectRef, lit("into ~ owner's library third from the top")), ([, what]): Steps => [{ op: 'move', what: what.t === 'self' ? { t: 'it' } : what, to: 'library', pos: 2 }]),
  map(seq(word('put'), objectRef, lit("into its owner's library beneath the rolled number of cards")), ([, what]): Steps => [{ op: 'move', what, to: 'library', pos: 'rolled' }]),
  map(lit('x is the mana value of that card'), (): Steps => [{ op: 'xOfExiled' }]),
  map(lit("exile the top card of each player's library with a collection counter on it"), (): Steps => [{ op: 'collectTops', counter: 'collection' }]),
  map(seq(lit('otherwise'), punct(','), lit('you may put a face-up exiled card they own into their graveyard')), (): Steps => [{ op: 'exiledToGrave' }]),
  map(seq(word('shuffle'), objectRef, lit("into their owners' libraries")), ([, what]): Steps | null => (what.t !== 'target' || what.req.max < 2 ? null : [{ op: 'shuffleInto', what }])),
  // "When that creature dies this turn, exile its controller's graveyard."
  map(lit("exile its controller's graveyard"), (): Steps => [{ op: 'exile', what: { t: 'each', filter: { zone: 'graveyard' }, of: { t: 'player', p: 'controllerOfIt' } } }]),
  // "Put this card from exile onto the battlefield tapped" (CR 113.6m).
  map(seq(lit('put ~ from exile onto the battlefield'), opt(word('tapped'))), ([, tapped]): Steps => [{ op: 'move', what: { t: 'self' }, from: 'exile', to: 'battlefield', ...(tapped ? { tapped: true as const } : {}) }]),
  map(seq(word('shuffle'), objectRef, lit("into its owner's library")), ([, what]): Steps => [{ op: 'shuffleInto', what }]),
  // "Put your commander into your hand from the command zone" (CR 903.3): with two of them, one is chosen.
  map(lit('put your commander into your hand from the command zone'), (): Steps => [{ op: 'chooses', who: 'you', filter: { commander: true, owner: 'you', zone: 'command' }, n: 1, any: true }, { op: 'returnToHand', what: { t: 'it' } }]),
  // "Each player shuffles their hand and graveyard into their library" (CR 701.24): one shuffle for both.
  map(alt(map(lit('each player shuffles their hand and graveyard into their library'), () => 'eachPlayer' as const), map(alt(lit('shuffle your hand and graveyard into your library'), lit('shuffle your graveyard and hand into your library')), () => 'you' as const)), (who): Steps => [
    ...(['hand', 'graveyard'] as const).map((zone): StepIR => ({ op: 'move', what: { t: 'each', filter: who === 'you' ? { zone, controller: 'you' } : { zone } }, to: 'library' })),
    { op: 'shuffle', who },
  ]),
  map(seq(lit('each player shuffles'), opt(lit('their hand and')), lit('all permanents they own into their library')), ([, hand]): Steps => [
    ...(hand ? [{ op: 'move' as const, what: { t: 'each' as const, filter: { zone: 'hand' as const } }, to: 'library' as const }] : []), { op: 'move', what: { t: 'each', filter: {} }, to: 'library' }, { op: 'shuffle', who: 'eachPlayer' }]),
  // "Shuffle any number of target cards from your graveyard into your library" (CR 701.24): one shuffle for all of them.
  map(seq(word('shuffle'), objectRef, lit('into your library')), ([, what]): Steps | null => (yourYard(what) ? [{ op: 'shuffleInto', what }] : null)),
  // "Shuffle ~ and your graveyard into your library": one shuffle for all of them; ~ goes to its owner's library wherever it is (CR 400.3, 701.24).
  map(seq(lit('shuffle ~ and your graveyard into'), alt(lit('your library'), lit("their owner's library"), lit("their owners' libraries"), lit("its owner's library"))), (): Steps =>
    [{ op: 'shuffleInto', what: { t: 'several', of: [{ t: 'self' }, { t: 'each', filter: { zone: 'graveyard', controller: 'you' } }] } }]),
  // "Shuffle ~ and target creature into their owners' libraries", "put ~ and target creature on top of their owners' libraries, then
  // those players shuffle": each into its own owner's, and each of those is shuffled once (CR 400.3, 701.24).
  map(alt(
    map(seq(lit('shuffle ~ and'), objectRef, lit("into their owners' libraries")), ([, what]) => what),
    map(seq(lit('put ~ and'), objectRef, lit("on top of their owners' libraries"), punct(','), lit('then those players shuffle'), opt(lit('their libraries'))), ([, what]) => what),
  ), (what): Steps | null => {
    // "~ and each creature blocking or blocked by it": by ~, the one thing named before.
    const other: Ref = what.t === 'each' && what.filter.inCombatWith?.t === 'it' ? { ...what, filter: { ...what.filter, inCombatWith: { t: 'self' } } } : what;
    return (what.t === 'target' && what.req.what === 'object') || what.t === 'each' ? [{ op: 'shuffleInto', what: { t: 'several', of: [{ t: 'self' }, other] } }] : null;
  }),
  // "Its owner shuffles their graveyard into their library", of the card the event was about; "each player shuffles ..." (CR 701.24).
  map(seq(alt(map(lit('its owner'), () => 'ownerOfIt' as const), map(lit('each player'), () => 'eachPlayer' as const), map(lit('each opponent'), () => 'eachOpponent' as const)), lit('shuffles their graveyard into their library')), ([p]): Steps =>
    [{ op: 'shuffleInto', what: { t: 'each', filter: { zone: 'graveyard' }, of: { t: 'player', p } } }]),
  // "Shuffle all creature cards from your graveyard into your library".
  map(seq(lit('shuffle all'), filterPhrase, lit('into your library')), ([, f]): Steps | null =>
    (!f.plural || f.f.zone !== 'graveyard' || f.f.controller !== 'you' ? null : [{ op: 'shuffleInto', what: { t: 'each', filter: f.f } }])),
  map(lit('shuffle your graveyard into your library'), (): Steps => [{ op: 'shuffleInto', what: { t: 'each', filter: { zone: 'graveyard', controller: 'you' } } }]),
  map(seq(word('return'), objectRef, ownersHand), ([, what]): Steps => [{ op: 'returnToHand', what }]),
  // Said of a commander, which could be elsewhere: "return target commander you own from the battlefield to your hand".
  map(seq(word('return'), objectRef, lit('from the battlefield'), ownersHand), ([, what]): Steps | null => (what.t === 'target' && what.req.what === 'object' && (what.req.filter?.zone ?? 'battlefield') === 'battlefield' ? [{ op: 'returnToHand', what }] : null)),
  // "Return two target cards from an opponent's graveyard to their hand": the hand of whose graveyard it is (CR 400.3).
  map(seq(word('return'), objectRef, lit('to their hand')), ([, what]): Steps | null => (what.t === 'target' && what.req.filter?.zone === 'graveyard' && what.req.filter.controller === 'opponent' ? [{ op: 'returnToHand', what }] : null)),
  // "Return up to one target instant card and up to one target sorcery card from your graveyard to your hand": where they are is said once (CR 115.1).
  map(seq(word('return'), severalTargets, alt(map(lit('to your hand'), () => 'hand' as const), map(lit('to the battlefield'), () => 'battlefield' as const))), ([, what, to]): Steps | null => {
    const of = what.t === 'several' ? inYourYard(what.of) : null;
    return of === null ? null : to === 'hand' ? [{ op: 'returnToHand', what: { t: 'several', of } }] : [{ op: 'move', what: { t: 'several', of }, to: 'battlefield' }];
  }),
  // "return a land you control to its owner's hand": your own, chosen as it resolves, not a target (CR 608.2d, 115.1).
  // "Return another permanent card from your graveyard to your hand", after some were sacrificed: another than those (settleThisWay below says which).
  map(seq(word('return'), word('another'), filterPhrase, lit('to your hand')), ([, , f]): Steps | null =>
    (f.plural || f.f.zone !== 'graveyard' || f.f.controller !== 'you' ? null : [{ op: 'chooses', who: 'you', filter: sortFilter({ ...f.f, notRef: { t: 'result', of: 'sacrificed' } }), n: 1, any: true }, { op: 'returnToHand', what: { t: 'it' } }])),
  map(seq(word('return'), word('another'), filterPhrase, lit('to the battlefield')), ([, , f]): Steps | null =>
    (f.plural || f.f.zone !== 'graveyard' || f.f.controller !== 'you' ? null : [{ op: 'chooses', who: 'you', filter: sortFilter({ ...f.f, notRef: { t: 'result', of: 'sacrificed' } }), n: 1, any: true }, { op: 'move', what: { t: 'it' }, to: 'battlefield' }])),
  map(seq(word('return'), alt(count, map(word('another'), () => 'another' as const)), filterPhrase, alt(lit("to its owner's hand"), lit("to their owner's hand"), lit("to their owners' hands"))), ([, n, f]): Steps | null =>
    (f.f.controller === 'you' && (f.f.zone === undefined || f.f.zone === 'battlefield') && !f.f.linkedTo ? [{ op: 'chooses', who: 'you', filter: theirOwn(n === 'another' ? sortFilter({ ...f.f, other: true }) : f.f), n: n === 'another' ? 1 : n }, { op: 'returnToHand', what: { t: 'it' } }] : null)),
  // "Put the exiled card into its owner's hand" (CR 607.2a).
  map(seq(word('put'), objectRef, alt(lit("into its owner's hand"), lit("into their owner's hand"), lit('into your hand'))), ([, what]): Steps | null => (what.t === 'linked' ? [{ op: 'returnToHand', what }] : null)),
  // "return it to the battlefield transformed under its owner's control" (CR 712.14a).
  map(seq(word('return'), objectRef, lit('to the battlefield'), how), ([, what, , h]): Steps => [arrive(what, h)]),
  map(seq(word('put'), objectRef, lit('onto the battlefield'), how), ([, what, , h]): Steps => [arrive(what, h)]),
  // "Put a permanent card from your hand onto the battlefield for each free vote": up to that many, since each may be left out.
  map(seq(word('put'), word('a', 'an'), filterPhrase, lit('onto the battlefield'), how, lazy(() => forEach)), ([, , f, , h, n]): Steps | null => {
    if (f.f.zone !== 'hand' || f.f.controller !== 'you' || f.plural) return null;
    const { controller: _c, ...filter } = f.f;
    return [{ op: 'chooses', who: 'you', filter, n, upTo: true }, arrive({ t: 'it' }, h)];
  }),
  // "put any number of creature cards from your hand onto the battlefield": as many as there are (99).
  map(seq(word('put'), lit('any number of'), filterPhrase, lit('onto the battlefield'), how), ([, , f, , h]): Steps | null => {
    if (f.f.zone !== 'hand' || f.f.controller !== 'you') return null;
    const { controller: _c, ...filter } = f.f;
    return [{ op: 'chooses', who: 'you', filter, n: 99, upTo: true }, arrive({ t: 'it' }, h)];
  }),
  // "put a land card from your hand onto the battlefield": chosen as the effect resolves, not a
  // target (CR 608.2d, 115.1). Only from the zones of the player the effect speaks to.
  map(seq(word('put'), count, filterPhrase, lit('onto the battlefield'), how), ([, n, f, , h]): Steps | null => {
    // From your graveyard, or your cards in exile: out in the open, chosen the same way.
    if ((f.f.zone === 'graveyard' || f.f.zone === 'exile') && f.f.controller === 'you' && !f.f.linkedTo) return [{ op: 'chooses', who: 'you', filter: f.f, n, any: true }, arrive({ t: 'it' }, h)];
    if (f.f.zone !== 'hand' || f.f.controller !== 'you') return null;
    const { controller: _c, ...filter } = f.f;
    return [{ op: 'chooses', who: 'you', filter, n }, arrive({ t: 'it' }, h)];
  }),
  // "put a red creature card or an artifact creature card from your hand onto the battlefield": one card of either kind.
  map(seq(word('put'), word('a', 'an'), filterPhrase, word('or'), word('a', 'an'), filterPhrase, lit('onto the battlefield'), how), ([, , a, , , b, , h]): Steps | null => {
    if (a.plural || b.plural || b.f.zone !== 'hand' || b.f.controller !== 'you' || a.f.zone !== undefined && a.f.zone !== 'hand' || a.f.controller !== undefined) return null;
    const [{ zone: _a, ...one }, { zone: _b, controller: _c, ...other }] = [a.f, b.f];
    return [{ op: 'chooses', who: 'you', filter: { anyOf: [one, other], zone: 'hand' }, n: 1 }, arrive({ t: 'it' }, h)];
  }),
  // "put a creature card and/or a land card from your hand onto the battlefield": up to one of each, chosen in turn and put there together (CR 608.2d, 608.2f).
  map(seq(word('put'), word('a', 'an'), filterPhrase, word('and'), punct('/'), word('or'), word('a', 'an'), filterPhrase, lit('onto the battlefield'), how), ([, , a, , , , , b, , h]): Steps | null => {
    if (a.plural || b.plural || b.f.zone !== 'hand' || b.f.controller !== 'you' || (a.f.zone !== undefined && a.f.zone !== 'hand') || (a.f.controller !== undefined && a.f.controller !== 'you')) return null;
    const one = (f: ObjectFilter): ObjectFilter => { const { controller: _c, ...rest } = f; return { ...rest, zone: 'hand' }; };
    return [{ op: 'chooses', who: 'you', filter: one(a.f), n: 1, upTo: true }, { op: 'chooses', who: 'you', filter: one(b.f), n: 1, upTo: true, plus: true }, arrive({ t: 'it' }, h)];
  }),
  // "put a land card from your hand or graveyard onto the battlefield tapped".
  // "put up to X land cards from your hand and/or graveyard onto the battlefield tapped": fewer may be chosen, from either or both.
  map(seq(word('put'), lit('up to'), amount, filterPhrase, word('and'), punct('/'), lit('or graveyard onto the battlefield'), how), ([, , n, { f, plural }, , , , h]): Steps | null => {
    if (!plural || f.zone !== 'hand' || f.controller !== 'you') return null;
    const { controller: _c, ...filter } = f;
    return [{ op: 'chooses', who: 'you', filter, n, upTo: true, orYard: true }, arrive({ t: 'it' }, h)];
  }),
  map(seq(word('put'), word('a', 'an'), filterPhrase, lit('or graveyard onto the battlefield'), how), ([, , { f, plural }, , h]): Steps | null => {
    if (plural || f.zone !== 'hand' || f.controller !== 'you') return null;
    const { controller: _c, ...filter } = f;
    return [{ op: 'chooses', who: 'you', filter, n: 1, orYard: true }, arrive({ t: 'it' }, h)];
  }),
  // "Put up to three land cards from your hand onto the battlefield": fewer, or none, may be chosen (CR 608.2d).
  map(seq(word('put'), lit('up to'), amount, filterPhrase, lit('onto the battlefield'), how), ([, , n, f, , h]): Steps | null => {
    if (f.f.zone !== 'hand' || f.f.controller !== 'you') return null;
    const { controller: _c, ...filter } = f.f;
    return [{ op: 'chooses', who: 'you', filter, n, upTo: true }, arrive({ t: 'it' }, h)];
  }),
  // "Put a land card from a graveyard onto the battlefield under your control": one graveyard, anybody's (CR 608.2d, 404.2).
  map(seq(word('put'), word('a', 'an'), filterPhrase, lit('onto the battlefield'), how), ([, , f, , h]): Steps | null =>
    (f.f.zone === 'graveyard' && (f.f.controller === undefined || f.f.controller === 'thatPlayer') && !f.plural && h.under === 'you' && !f.f.linkedTo ? [{ op: 'chooses', who: 'you', filter: f.f, n: 1, any: true }, arrive({ t: 'it' }, h)] : null)),
  // "Put any number of cards from your hand on the bottom of your library, then draw that many cards plus one" (CR 608.2d, 401.4).
  map(seq(lit('put any number of cards from your hand on the bottom of your library'), punct(','), lit('then draw that many cards'), opt(lit('plus one'))), ([, , , plus]): Steps => [
    { op: 'chooses', who: 'you', filter: { zone: 'hand' }, n: { cards: 'hand', of: 'you' }, upTo: true }, { op: 'move', what: { t: 'it' }, to: 'library', pos: 'bottom', tally: true },
    { op: 'draw', who: 'you', n: plus ? { minus: [{ result: 'tucked' }, -1] } : { result: 'tucked' } }]),
  // "put two cards from your hand on top of your library in any order" (CR 401.4): the last one chosen ends up on top.
  map(seq(word('put'), count, filterPhrase, alt(map(lit('on top of your library'), () => 'top' as const), map(lit('on the bottom of your library'), () => 'bottom' as const)), opt(lit('in any order'))), ([, n, f, pos]): Steps | null => {
    // "Put an artifact card from your graveyard on top of your library": chosen as this happens, no target (CR 608.2d, 115.1).
    if (f.f.zone === 'graveyard' && f.f.controller === 'you' && !f.f.linkedTo) return [{ op: 'chooses', who: 'you', filter: f.f, n, any: true }, { op: 'move', what: { t: 'it' }, to: 'library', pos }];
    if (f.f.zone !== 'hand' || f.f.controller !== 'you') return null;
    const { controller: _c, ...filter } = f.f;
    return [{ op: 'chooses', who: 'you', filter, n }, { op: 'move', what: { t: 'it' }, to: 'library', pos }];
  }),
  // "Put this card from your graveyard on top of your library": only from there (CR 400.7).
  map(seq(lit('put ~ from your graveyard on'), alt(map(lit('top of'), () => 'top' as const), map(lit('the bottom of'), () => 'bottom' as const)), lit('your library')), ([, pos]): Steps => [{ op: 'move', what: { t: 'self' }, to: 'library', pos, from: 'graveyard' }]),
  // "Put a creature you control on top of its owner's library": one of yours, chosen as this happens (CR 608.2d).
  map(seq(word('put'), word('a', 'an'), filterPhrase, alt(map(lit("on top of its owner's library"), () => 'top' as const), map(lit("on the bottom of its owner's library"), () => 'bottom' as const))), ([, , f, pos]): Steps | null =>
    (f.plural || f.f.controller !== 'you' || (f.f.zone ?? 'battlefield') !== 'battlefield' ? null : [{ op: 'chooses', who: 'you', filter: f.f, n: 1, any: true }, { op: 'move', what: { t: 'it' }, to: 'library', pos }])),
  // "Put your commander into your hand from the command zone" (CR 903.6): which one is chosen when there are two.
  map(lit('put your commander into your hand from the command zone'), (): Steps => [{ op: 'chooses', who: 'you', filter: { commander: true, owner: 'you', zone: 'command' }, n: 1, any: true }, { op: 'move', what: { t: 'it' }, to: 'hand' }]),
  map(seq(word('put'), objectRef, lit('into your hand')), ([, what]): Steps => [{ op: 'returnToHand', what }]),
  // CR 401.4: of several, whoever owns them says how they lie, whether "in any order" is written or not (effects/tuck.ts).
  map(seq(word('put'), objectRef, alt(map(lit('on top of'), () => 'top' as const), map(lit('on the bottom of'), () => 'bottom' as const)), alt(map(lit('your library'), () => 'your' as const), map(alt(lit("its owner's library"), lit("their owner's library"), lit("their owners' libraries")), () => 'owner' as const)), opt(alt(map(lit('in a random order'), () => 'random' as const), map(lit('in any order'), () => 'any' as const)))), ([, what, pos, whose, how]): Steps | null =>
    (whose === 'your' && !yourYard(what) ? null : [{ op: 'move', what, to: 'library', pos, ...(how === 'random' ? { random: true as const } : {}) }])),
);
