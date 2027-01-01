// Instructions of several sentences one or two cards print, read whole: what an opponent picks or separates, a card for each that is kept
// or lost unless somebody pays, and cards that have the name of something.
import type { ObjectFilter, PileFate, Ref, StepIR } from '../../ir.js';
import { SAME_AIM } from '../../ir.js';
import type { P } from './kit.js';
import { alt, lazy, lit, map, number, opt, punct, seq, word } from './kit.js';
import { filterPhrase, sortFilter } from './filter.js';
import { cardOnly } from './library.js';
import { condition } from './condition.js';
import { target } from './target.js';

type Steps = StepIR[];
const IT: Ref = { t: 'it' };
/** What was exiled, as it last was where it came from. */
const GONE: Ref = { t: 'result', of: 'exiled' };
const ASIDE: Ref = { t: 'aside' };
const dot = seq(punct('.'), opt(word('then')), opt(punct(',')));
const onePlayer: P<{ who: 'targetPlayer' | 'targetOpponent' }> = alt(map(lit('target player'), () => ({ who: 'targetPlayer' as const })), map(lit('target opponent'), () => ({ who: 'targetOpponent' as const })));
/** The same target said again. */
const same = (r: Ref): Ref => ({ ...r, i: SAME_AIM } as Ref);
const aFoe: StepIR = { op: 'choosePlayer', from: 'opponent' };
const turnedUp = (n: number): StepIR => ({ op: 'look', who: 'you', zone: 'library', n, reveal: true });
const top = (verb: string): P<number> => map(seq(lit(verb + ' the top'), number, lit('cards of your library')), ([, n]) => n);
const kindOfCard: P<ObjectFilter> = map(seq(word('a', 'an'), filterPhrase), ([, f]) => (f.plural ? null : cardOnly(f.f)));

// --- an opponent chooses, or makes the piles ---
/** "Reveal the top five cards of your library and separate them into two piles. An opponent chooses one of those piles. Put a card from the chosen pile into your hand, then put all other cards revealed this way on the bottom of your library in any order." */
const oneOfPile: P<Steps> = map(seq(top('reveal'), lit('and separate them into two piles'), dot, lit('an opponent chooses one of those piles'), dot, lit('put a card from the chosen pile into your hand'), punct(','), lit('then put all other cards revealed this way on the bottom of your library in any order')), ([n]): Steps =>
  [turnedUp(n), aFoe, { op: 'piles', maker: 'you', who: 'thatPlayer', one: 'stays', other: 'stays' }, { op: 'chooses', who: 'you', filter: {}, n: 1, among: true }, { op: 'move', what: IT, to: 'hand' }, { op: 'putRest', to: 'bottom' }]);
/** "Exile the top five cards of your library. An opponent separates those cards into two piles. You may play lands and cast spells from one of those piles. If you cast a spell this way, you cast it without paying its mana cost" (CR 608.2g). */
const playsPile: P<Steps> = map(seq(top('exile'), dot, lit('an opponent separates those cards into two piles'), dot, lit('you may play lands and cast spells from one of those piles'), dot, lit('if you cast a spell this way , you cast it without paying its mana cost')), ([n]): Steps =>
  [{ op: 'impulse', who: 'you', n, dur: 'untilEOT', now: true }, aFoe, { op: 'piles', one: 'stays', other: 'stays' }, { op: 'castNow', what: IT, play: true, free: true, optional: true, any: true }]);
/** "Exile up to five target creature cards from graveyards. An opponent separates those cards into two piles. Put all cards from the pile of your choice onto the battlefield under your control and the rest into their owners' graveyards." */
const raisesPile: P<Steps> = map(seq(word('exile'), lazy(() => target), dot, lit('an opponent separates those cards into two piles'), dot, lit("put all cards from the pile of your choice onto the battlefield under your control and the rest into their owners' graveyards")), ([, what]): Steps | null =>
  (what.t !== 'target' || what.req.filter?.zone !== 'graveyard' ? null : [{ op: 'exile', what }, aFoe, { op: 'piles', one: 'battlefield', other: 'graveyard' }]));
const ownKinds: P<Steps> = map(seq(lit('reveal the cards in your library'), dot, lit('an opponent chooses from among them a creature card , a land card , and a noncreature , nonland card'), dot, opt(word('you')), lit('put the chosen cards into your hand'), dot, word('shuffle')), (): Steps => {
  const pick = (filter: ObjectFilter, plus: boolean): StepIR => ({ op: 'chooses', who: 'thatPlayer', filter, n: 1, aside: true, ...(plus ? { plus: true as const } : {}) });
  return [{ op: 'look', who: 'you', zone: 'library', n: { cards: 'library', of: 'you' }, reveal: true }, aFoe, pick({ types: ['creature'] }, false), pick({ types: ['land'] }, true), pick({ not: { types: ['creature', 'land'] } }, true), { op: 'move', what: IT, to: 'hand' }, { op: 'shuffle', who: 'you' }];
});
/** "Starting with the next opponent in turn order, each opponent chooses a different nonland card from among them. Put the chosen cards into your hand and the rest on the bottom of your library in a random order." */
const eachPicks: P<Steps> = map(seq(top('reveal'), dot, lit('starting with the next opponent in turn order , each opponent chooses a different'), filterPhrase, lit('from among them'), dot, lit('put the chosen cards into your hand and the rest on the bottom of your library in a random order')), ([n, , , f]): Steps | null => {
  const filter = f.plural ? null : cardOnly(f.f);
  return filter === null ? null : [turnedUp(n), { op: 'eachDoes', who: 'eachOpponent', order: 'youLast', body: { steps: [{ op: 'chooses', who: 'thatPlayer', filter, n: 1, aside: true }, { op: 'move', what: IT, to: 'hand' }] } }, { op: 'putRest', to: 'bottomRandom' }];
});
/** "An opponent exiles a nonland card from among them, then you put the rest into your hand. That opponent may cast the exiled card without paying its mana cost" (CR 608.2g). */
const foeCasts: P<Steps> = map(seq(top('reveal'), dot, lit('an opponent exiles'), kindOfCard, lit('from among them , then you put the rest into your hand'), dot, lit('that opponent may cast the exiled card without paying its mana cost')), ([n, , , filter]): Steps =>
  [turnedUp(n), aFoe, { op: 'chooses', who: 'thatPlayer', filter, n: 1, aside: true }, { op: 'exile', what: IT }, { op: 'putRest', to: 'hand' }, { op: 'castNow', what: { t: 'result', of: 'exiled' }, by: 'thatPlayer', free: true, optional: true }]);
/** "Choose up to four target cards in your graveyard. If ..., return those cards to your hand. Otherwise, an opponent chooses two of them. Leave the chosen cards in your graveyard and put the rest into your hand." */
const leavesTwo: P<Steps> = map(seq(word('choose'), lazy(() => target), dot, word('if'), lazy(() => condition), punct(','), lit('return those cards to your hand'), dot, lit('otherwise , an opponent chooses'), number, lit('of them'), dot, lit('leave the chosen cards in your graveyard and put the rest into your hand')), ([, what, , , cond, , , , , n]): Steps | null =>
  (what.t !== 'target' || what.req.filter?.zone !== 'graveyard' || what.req.filter.controller !== 'you' ? null
    : [{ op: 'aim', what }, { op: 'if', cond, then: { steps: [{ op: 'returnToHand', what: same(what) }] }, otherwise: { steps: [aFoe, { op: 'piles', who: 'thatPlayer', of: same(what), pick: { n }, one: 'stays', other: 'hand' }] } }]));
/** "Choose up to two target creature cards in your graveyard. An opponent chooses one of them. Return that card to your hand. Return the other to the battlefield under your control. It gains haste. Exile it at the beginning of the next end step." */
const oneEach: P<Steps> = map(seq(word('choose'), lazy(() => target), dot, lit('an opponent chooses one of them'), dot, lit('return that card to your hand'), dot, lit('return the other to the battlefield under your control'), dot, lit('it gains haste'), dot, lit('exile it at the beginning of the next end step')), ([, what]): Steps | null =>
  (what.t !== 'target' || what.req.filter?.zone !== 'graveyard' || what.req.filter.controller !== 'you' ? null
    : [{ op: 'aim', what }, aFoe, { op: 'piles', who: 'thatPlayer', of: same(what), pick: { n: 1 }, one: 'hand', other: 'battlefield', others: 'it' }, { op: 'grant', what: IT, abilities: [{ kind: 'keyword', kw: 'haste', conf: 'understood', span: { line: 0, from: 0, to: 0, text: 'haste' } }], dur: 'permanent' },
      { op: 'delayed', when: { ev: 'step', step: 'end', whose: 'each' }, body: { steps: [{ op: 'exile', what: IT }] } }]));
/** "Choose two target creatures controlled by the same opponent. That player chooses one of those creatures. ~ deals 5 damage to that creature, and the other can't block this turn." */
const oneHurt: P<Steps> = map(seq(word('choose'), lazy(() => target), dot, lit('that player chooses one of those creatures'), dot, lit('~ deals'), number, lit("damage to that creature , and the other can't block this turn")), ([, what, , , , , n]): Steps | null =>
  (what.t !== 'target' || what.req.equal?.stat !== 'controller' || what.req.filter?.controller !== 'opponent' ? null
    : [{ op: 'aim', what }, { op: 'piles', who: 'controllerOfIt', of: same(what), pick: { n: 1 }, one: 'stays', other: 'stays', others: 'aside' }, { op: 'damage', n, to: IT }, { op: 'rule', what: ASIDE, rule: 'cantBlock', dur: 'untilEOT' }]));
/** "Look at the top ten cards of your library, exile up to two creature cards from among them, then shuffle. Target opponent may choose one of the exiled cards and put it onto the battlefield under their control. Put the rest onto the battlefield under your control." */
const giftOfTwo: P<Steps> = map(seq(top('look at'), punct(','), lit('exile up to'), number, filterPhrase, lit('from among them , then shuffle'), dot, lit('target opponent may choose one of the exiled cards and put it onto the battlefield under their control'), dot, lit('put the rest onto the battlefield under your control')), ([n, , , take, f]): Steps | null => {
  const filter = f.plural ? cardOnly(f.f) : null;
  return filter === null ? null : [{ op: 'dig', who: 'you', n, take, filter, to: 'exile', rest: 'top' }, { op: 'shuffle', who: 'you' },
    { op: 'eachDoes', who: 'targetOpponent', body: { steps: [{ op: 'chooses', who: 'thatPlayer', filter: {}, n: 1, upTo: true, among: true }, { op: 'move', what: IT, to: 'battlefield', under: 'thatPlayer' }] } },
    { op: 'move', what: { t: 'result', of: 'exiled' }, to: 'battlefield', under: 'you' }];
});
/** "Search your library for up to three monocolored cards with different names and exile them. An opponent chooses one of those cards. Shuffle that card into your library. You may cast the other cards without paying their mana costs" (CR 608.2g). */
const castsOthers: P<Steps> = map(seq(lit('search your library for up to'), number, filterPhrase, lit('with different names and exile them'), dot, lit('an opponent chooses one of those cards'), dot, lit('shuffle that card into your library'), dot, lit('you may cast the other cards without paying their mana costs')), ([, n, f]): Steps | null => {
  const filter = f.plural ? cardOnly(f.f) : null;
  return filter === null ? null : [{ op: 'search', who: 'you', filter, to: 'exile', n, reveal: true, differentNames: true, hold: true }, { op: 'exile', what: IT }, aFoe, { op: 'piles', who: 'thatPlayer', pick: { n: 1 }, one: 'library', other: 'stays', others: 'aside' }, { op: 'shuffle', who: 'you' }, { op: 'castNow', what: ASIDE, free: true, optional: true, any: true }];
});

// --- each card kept or lost for a price ---
const fate: P<PileFate> = alt<P<PileFate>[]>(map(lit('into your hand'), () => 'hand' as const), map(lit('into your graveyard'), () => 'graveyard' as const));
/** "For each of those cards, put that card into your hand unless any opponent pays 3 life. Then exile the rest"; "... into your graveyard unless you pay 2 life. Then put the rest into your hand": one card after the other (CR 118.12a). */
const pricedCards: P<Steps> = map(seq(alt(map(top('reveal'), (n) => ({ n, open: true })), map(top('look at'), (n) => ({ n, open: false }))), dot, lit('for each'), alt(lit('of those cards'), word('card')), punct(','), lit('put that card'), fate, word('unless'),
  alt(map(lit('any opponent pays'), () => 'eachOpponent' as const), map(lit('you pay'), () => 'you' as const)), number, word('life'), dot, alt(map(lit('exile the rest'), () => 'exile' as const), map(lit('put the rest into your hand'), () => 'hand' as const))),
  ([{ n, open }, , , , , , to, , who, life, , , rest]): Steps | null => (to === rest || (who !== 'you' && !open) ? null : [
    { op: 'look', who: 'you', zone: 'library', n, ...(open ? { reveal: true as const } : {}) },
    { op: 'eachOne', what: ASIDE, body: { steps: [{ op: 'pay', who, cost: { parts: [{ k: 'life', n: life }] }, otherwise: { steps: [{ op: 'move', what: IT, to: to as 'hand' }] } }] } },
    rest === 'hand' ? { op: 'putRest', to: 'hand' } : { op: 'exile', what: ASIDE }]));
/** "For each blue instant card revealed this way, that player discards that card unless they pay 4 life." */
const pricedHand: P<Steps> = map(seq(onePlayer, lit('reveals their hand'), dot, lit('for each'), filterPhrase, lit('revealed this way , that player discards that card unless they pay'), number, word('life')), ([who, , , , f, , n]): Steps | null => {
  const filter = f.plural ? null : cardOnly(f.f);
  return filter === null ? null : [{ op: 'look', ...who, zone: 'hand', n: 0, reveal: true }, { op: 'eachDoes', who: who.who, body: { steps: [{ op: 'eachOne', what: { t: 'each', filter: sortFilter({ ...filter, zone: 'hand', controller: 'thatPlayer' }) },
    body: { steps: [{ op: 'pay', who: 'thatPlayer', cost: { parts: [{ k: 'life', n }] }, otherwise: { steps: [{ op: 'discard', who: 'thatPlayer', n: 1, what: IT }] } }] } }] } }];
});
/** "For each card drawn this way, discard a card unless you sacrifice a permanent" (CR 118.12a). */
const pricedDraws: P<Steps> = map(seq(lit('for each card drawn this way , discard a card unless you sacrifice'), word('a', 'an'), filterPhrase), ([, , f]): Steps | null =>
  (f.plural || (f.f.zone ?? 'battlefield') !== 'battlefield' || (f.f.controller ?? 'you') !== 'you' ? null
    : [{ op: 'process', times: { result: 'drawn' }, body: { steps: [{ op: 'pay', who: 'you', cost: { parts: [{ k: 'sacrifice', n: 1, what: { t: 'choose', filter: f.f } }] }, otherwise: { steps: [{ op: 'discard', who: 'you', n: 1 }] } }] } }]));

// --- the name of something (CR 201.2a) ---
const aPermanent: ObjectFilter = { trait: { nameWith: {} } };
/** "Reveal a card in your hand, then put that card onto the battlefield if it has the same name as a permanent." */
const namedLikeOne: P<Steps> = map(lit('reveal a card in your hand , then put that card onto the battlefield if it has the same name as a permanent'), (): Steps =>
  [{ op: 'chooses', who: 'you', filter: { zone: 'hand' }, n: 1 }, { op: 'revealCards', what: IT }, { op: 'if', cond: { c: 'is', what: IT, filter: aPermanent }, then: { steps: [{ op: 'move', what: IT, to: 'battlefield', under: 'you' }] } }]);
/** "You may put one of those cards onto the battlefield if it has the same name as a permanent. Put the rest on the bottom of your library in any order." */
const namedOnTop: P<Steps> = map(seq(top('look at'), dot, lit('you may put one of those cards onto the battlefield if it has the same name as a permanent'), dot, lit('put the rest on the bottom of your library in'), word('any', 'a'), opt(word('random')), word('order')), ([n, , , , , how]): Steps =>
  [{ op: 'dig', who: 'you', n, take: 1, filter: aPermanent, to: 'battlefield', rest: 'bottom', ...(how === 'a' ? { random: true as const } : { order: true as const }) }]);
/** "Target player reveals their hand. That player discards all nonland cards with the same name as another card in their hand." */
const doubles: P<Steps> = map(seq(onePlayer, lit('reveals their hand'), dot, lit('that player discards all'), filterPhrase, lit('with the same name as another card in their hand')), ([who, , , , f]): Steps | null => {
  const filter = f.plural ? cardOnly(f.f) : null;
  return filter === null || filter.trait ? null : [{ op: 'look', ...who, zone: 'hand', n: 0, reveal: true }, { op: 'discard', who: who.who, n: 0, all: true, filter: { ...filter, trait: { nameWith: { zone: 'hand', owner: 'thatPlayer' } } } }];
});
/** "Exile target creature. If that creature was a God, its controller reveals their hand and exiles all cards from it with the same name as that creature" (CR 608.2h). */
const nameInHand: P<Steps> = map(seq(word('exile'), lazy(() => target), dot, lit('if that creature was'), word('a', 'an'), filterPhrase, punct(','), lit('its controller reveals their hand and exiles all cards from it with the same name as that creature')), ([, what, , , , f]): Steps | null =>
  (what.t !== 'target' || what.req.what !== 'object' || what.req.max !== 1 || what.req.filter?.zone !== undefined || f.plural ? null : [{ op: 'exile', what }, { op: 'if', cond: { c: 'result', of: 'exiled', filter: f.f, was: true }, then: { steps: [{ op: 'eachDoes', who: 'controllerOfIt', body: { steps: [
    { op: 'look', who: 'thatPlayer', zone: 'hand', n: 0, reveal: true }, { op: 'exile', what: { t: 'each', filter: { zone: 'hand', controller: 'thatPlayer', sharesNameWith: GONE } } }] } }] } }]));
/** "Exile target creature an opponent controls with mana value 2 or less and all other creatures that player controls with the same name as that creature. Then that player reveals their hand and exiles all cards with that name from their hand and graveyard." */
const nameEverywhere: P<Steps> = map(seq(word('exile'), lazy(() => target), lit('and all other creatures that player controls with the same name as that creature'), dot, lit('that player reveals their hand and exiles all cards with that name from their hand and graveyard')), ([, what]): Steps | null => {
  if (what.t !== 'target' || what.req.what !== 'object' || what.req.max !== 1 || what.req.min !== 1 || what.req.filter?.zone !== undefined) return null;
  const all = (zone: 'hand' | 'graveyard'): Ref => ({ t: 'each', filter: { zone, controller: 'thatPlayer', sharesNameWith: GONE } });
  return [{ op: 'exile', what: { ...what, alike: { types: ['creature'] }, theirs: true } }, { op: 'eachDoes', who: 'controllerOfIt', body: { steps: [{ op: 'look', who: 'thatPlayer', zone: 'hand', n: 0, reveal: true }, { op: 'exile', what: { t: 'several', of: [all('hand'), all('graveyard')] } }] } }];
});

// --- hands shown ---
/** "Target player reveals two cards at random from their hand, then discards each nonland card revealed this way." */
const shownAndLost: P<Steps> = map(seq(onePlayer, word('reveals'), number, lit('cards at random from their hand , then discards each'), filterPhrase, lit('revealed this way')), ([who, , n, , f]): Steps | null => {
  const filter = f.plural ? null : cardOnly(f.f);
  return filter === null ? null : [{ op: 'look', ...who, zone: 'hand', n: 0, random: n, reveal: true }, { op: 'chooses', who: 'you', filter, n: 99, among: true }, { op: 'discard', who: who.who, n: 1, what: IT }];
});
/** "Discard any number of cards. Target player reveals their hand, then you choose a nonland card from it for each card discarded this way. That player discards those cards." */
const asManyOfTheirs: P<Steps> = map(seq(lit('discard any number of cards'), dot, onePlayer, lit('reveals their hand , then you choose'), kindOfCard, lit('from it for each card discarded this way'), dot, lit('that player discards those cards')), ([, , who, , filter]): Steps =>
  [{ op: 'discard', who: 'you', n: 99, upTo: true }, { op: 'look', ...who, zone: 'hand', n: 0, reveal: true }, { op: 'chooses', who: 'you', filter, n: { result: 'discarded' }, among: true }, { op: 'discard', who: who.who, n: 1, what: IT }]);
/** "Target opponent reveals their hand. You may copy an instant or sorcery card in it. If you do, you may cast the copy without paying its mana cost" (CR 707.12). */
const castsTheirs: P<Steps> = map(seq(onePlayer, lit('reveals their hand'), dot, lit('you may copy'), kindOfCard, lit('in it'), dot, lit('if you do , you may cast the copy without paying its mana cost')), ([who, , , , only]): Steps =>
  [{ op: 'look', ...who, zone: 'hand', n: 0, reveal: true }, { op: 'castNow', what: IT, copy: true, free: true, optional: true, only }]);
/** "If an instant card or a card with flash is exiled this way, they lose 1 life. Otherwise, you lose 1 life." */
const trapFound: P<Steps> = map(seq(lit('if an instant card or a card with flash is exiled this way , they lose'), number, lit('life'), dot, lit('otherwise , you lose'), number, word('life')), ([, a, , , , b]): Steps =>
  [{ op: 'if', cond: { c: 'result', of: 'exiled', filter: { anyOf: [{ types: ['instant'] }, { keyword: 'flash' }] } }, then: { steps: [{ op: 'loseLife', who: 'thatPlayer', n: a }] }, otherwise: { steps: [{ op: 'loseLife', who: 'you', n: b }] } }]);
/** "You may put a card that has an Adventure that player owns from exile into that player's graveyard" (CR 608.2d). */
const tripEnds: P<Steps> = map(lit("you may put a card that has an adventure that player owns from exile into that player's graveyard"), (): Steps =>
  [{ op: 'chooses', who: 'you', filter: { zone: 'exile', owner: 'thatPlayer', trait: { adventure: true } }, n: 1, upTo: true, any: true }, { op: 'move', what: IT, to: 'graveyard' }]);
/** "You choose an artifact or creature card from it, then choose an artifact or creature card from their graveyard. Exile the chosen cards." */
const handThenYard: P<Steps> = map(seq(lit('you choose'), kindOfCard, lit('from it'), punct(','), lit('then choose'), kindOfCard, lit('from their graveyard'), dot, lit('exile the chosen cards')), ([, a, , , , b]): Steps =>
  [{ op: 'chooses', who: 'you', filter: a, n: 1, among: true }, { op: 'chooses', who: 'you', filter: sortFilter({ ...b, zone: 'graveyard', controller: 'thatPlayer' }), n: 1, any: true, plus: true }, { op: 'exile', what: IT }]);
/** "Any opponent may have you put that card into your hand. If no player does, you draw three cards": the first who agrees ends it (CR 101.4). */
const letsYou: P<Steps> = map(seq(lit('any opponent may have you put that card into your hand'), dot, lit('if no (player|one|opponent) does'), punct(','), opt(word('you')), word('draw'), number, lit('(card|cards)')), ([, , , , , , n]): Steps =>
  [{ op: 'pay', who: 'eachOpponent', cost: { parts: [] }, then: { steps: [{ op: 'move', what: IT, to: 'hand' }] }, otherwise: { steps: [{ op: 'draw', who: 'you', n }] } }]);

/** Those that run over a full stop (effect.ts acrossSentences). */
export const wholeAcross: P<Steps> = alt<P<Steps>[]>(oneOfPile, playsPile, raisesPile, ownKinds, eachPicks, foeCasts, leavesTwo, oneEach, oneHurt, giftOfTwo, castsOthers, pricedCards, pricedHand, pricedDraws,
  namedLikeOne, namedOnTop, doubles, nameInHand, nameEverywhere, shownAndLost, asManyOfTheirs, castsTheirs, trapFound, tripEnds, handThenYard, letsYou);
