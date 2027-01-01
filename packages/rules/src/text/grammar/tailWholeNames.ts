// Whole instructions one to three spells print about cards with the same name as another (CR 201.2), cards of a library put onto the
// battlefield face down (CR 701.40, 701.58), and what somebody else does with the cards they reveal.
import type { NamesOf, ObjectFilter, Quantity, Ref, StepIR } from '../../ir.js';
import { SAME_AIM } from '../../ir.js';
import type { P } from './kit.js';
import { alt, lazy, lit, many, map, number, opt, punct, seq, word } from './kit.js';
import { filterPhrase, sortFilter } from './filter.js';
import { cardOnly } from './library.js';
import { clause } from './effect.js';
import { condition } from './condition.js';
import { target } from './target.js';

type Steps = StepIR[];
type Aimed = Extract<Ref, { t: 'target' }>;
const IT: Ref = { t: 'it' };
const ASIDE: Ref = { t: 'aside' };
const GONE: Ref = { t: 'result', of: 'exiled' };
/** The same target said again. */
const same = (r: Aimed): Ref => ({ ...r, i: SAME_AIM });
const dot = seq(punct('.'), opt(word('then')), opt(punct(',')));
const comma = seq(opt(punct(',')), opt(word('and', 'then')));
const one: P<Aimed> = map(lazy(() => target), (r) => (r.t === 'target' && r.req.what === 'object' && r.req.max === 1 && r.req.min === 1 ? r : null));
const who: P<'targetPlayer' | 'targetOpponent'> = alt(map(lit('target player'), () => 'targetPlayer' as const), map(lit('target opponent'), () => 'targetOpponent' as const));
const order = alt(map(lit('in any order'), () => 'bottom' as const), map(lit('in a random order'), () => 'bottomRandom' as const));
const restUnder = map(seq(lit('the rest on the bottom of your library'), order), ([, to]): StepIR => ({ op: 'putRest', to }));
const oneCard: P<ObjectFilter> = map(seq(word('a', 'an'), filterPhrase), ([, f]) => (f.plural ? null : cardOnly(f.f)));
/** "A creature card with the same name as that creature": what else it is. */
const oneTwin: P<ObjectFilter> = map(oneCard, ({ sharesNameWith, ...f }) => (sharesNameWith?.t === 'it' ? f : null));
const ofThem = alt(lit('of them'), lit('of those cards'));
const thatShuffles = seq(opt(punct('.')), comma, lit('that player shuffles'));

// --- with the same name ---
const wholeDeck = { zones: ['graveyard', 'hand', 'library'] as ('graveyard' | 'hand' | 'library')[] };
/** "For each card exiled this way, search that player's graveyard, hand, and library for any number of cards with the same name as that card and exile them. Then that player shuffles": one search for all the names (CR 701.23h). */
const restOfThem: P<StepIR> = map(seq(lit("for each card exiled this way , search that player's"), alt(map(lit('graveyard , hand , and library for any number of'), () => ({ ...wholeDeck, anyNumber: true as const })), map(lit('library for all'), () => ({ all: true as const }))), lit('cards with the same name as that card and exile them'), thatShuffles), ([, how]): StepIR =>
  ({ op: 'searchTheirs', who: 'thatPlayer', filter: {}, n: 0, ...how, to: 'exile', namesOf: { of: GONE } }));
const handAndRest: P<Steps> = map(seq(who, lit('reveals their hand'), dot, lit('you choose up to x'), filterPhrase, lit('from it and exile them'), dot, restOfThem), ([p, , , , f, , , rest]): Steps | null => {
  const filter = f.plural ? cardOnly(f.f) : null;
  return filter === null ? null : [{ op: 'look', who: p, zone: 'hand', n: 0, reveal: true }, { op: 'chooses', who: 'you', filter, n: { x: true }, upTo: true, among: true }, { op: 'exile', what: IT }, { ...rest, who: p } as StepIR];
});
/** "Exile all cards from target player's graveyard other than basic land cards." */
const yardAndRest: P<Steps> = map(seq(lit('exile all cards from'), alt(map(lit("target player's"), () => 'targetPlayer' as const), map(lit("target opponent's"), () => 'targetOpponent' as const)), lit('graveyard other than'), filterPhrase, dot, restOfThem), ([, p, , f, , rest]): Steps | null => {
  const not = f.plural ? cardOnly(f.f) : null;
  return not === null ? null : [{ op: 'exile', what: { t: 'each', filter: { not, zone: 'graveyard' }, of: { t: 'target', i: 0, req: { what: 'player', players: p === 'targetPlayer' ? 'any' : 'opponent', min: 1, max: 1, text: p === 'targetPlayer' ? 'target player' : 'target opponent' } } } }, rest];
});
/** "Choose a card name other than a basic land card name. Search target opponent's ... That player shuffles, then creates a 2/2 black Zombie creature token for each card exiled from their hand this way." */
const zombieEach: P<Steps> = map(seq(lit("choose a card name other than a basic land card name"), dot, lit("search target opponent's graveyard , hand , and library for any number of cards with that name and exile them"), thatShuffles, punct(','), lit('then creates a 2/2 black zombie creature token for each card exiled from their hand this way')), (): Steps =>
  [{ op: 'chooseValue', of: 'cardName', kind: { not: { allTypes: ['land'], supertypes: ['basic'] } } }, { op: 'searchTheirs', who: 'targetOpponent', filter: { chosenName: true }, n: 0, anyNumber: true, to: 'exile', draws: 'zombies', ...wholeDeck }]);
const each = (of: Ref): { n: 0; anyNumber: true; namesOf: NamesOf } => ({ n: 0, anyNumber: true, namesOf: { of, each: true } });
const onto = seq(dot, lit('put those cards onto the battlefield'));
const twins: P<Steps> = alt<P<Steps>[]>(
  // "For each creature you control, you may search your library for a creature card with the same name as that creature."
  map(seq(lit('for each'), filterPhrase, punct(','), lit('you may search your library for'), oneTwin, onto, comma, word('shuffle')), ([, f, , , card]): Steps | null =>
    (f.plural || f.f.controller !== 'you' ? null : [{ op: 'may', who: 'you', body: { steps: [{ op: 'search', who: 'you', filter: card, to: 'battlefield', ...each({ t: 'each', filter: f.f }) }, { op: 'shuffle', who: 'you' }] } }])),
  // "Choose five permanents you control. For each of those permanents, you may search ... Put those cards onto the battlefield tapped, then shuffle."
  map(seq(word('choose'), number, filterPhrase, dot, lit('for each of those permanents , you may search your library for a card with the same name as that permanent'), onto, opt(word('tapped')), comma, word('shuffle')), ([, n, f, , , , tapped]): Steps | null =>
    (!f.plural || f.f.controller !== 'you' ? null : [{ op: 'chooses', who: 'you', filter: f.f, n, any: true }, { op: 'may', who: 'you', body: { steps: [{ op: 'search', who: 'you', filter: {}, to: 'battlefield', ...(tapped ? { tapped: true as const } : {}), ...each(IT) }, { op: 'shuffle', who: 'you' }] } }])),
  // "For each tapped nonland permanent target opponent controls, search that player's library for a card with the same name as that permanent. Put those cards onto the battlefield under your control, ..."
  map(seq(lit('for each'), filterPhrase, lit("target opponent controls , search that player's library for a card with the same name as that permanent"), onto, lit('under your control'), thatShuffles), ([, f]): Steps | null =>
    (f.plural || f.f.controller !== undefined ? null : [{ op: 'searchTheirs', who: 'targetOpponent', filter: {}, to: 'battlefield', ...each({ t: 'each', filter: { ...f.f, controller: 'thatPlayer' } }) }])),
);
/** "Search your library and graveyard for a basic land card and a card named Brass Warden, reveal them, put them into your hand, then shuffle": both zones are searched (CR 701.23). */
const severalFrom: P<Steps> = map(seq(lit('search your library and graveyard for'), oneCard, many(map(seq(punct(','), oneCard), ([, f]) => f)), opt(punct(',')), word('and'), oneCard, alt(punct(','), punct('.')), word('reveal'), alt(lit('them'), lit('those cards')), comma, lit('put them into your hand'), comma, word('shuffle')), ([, a, more, , , z]): Steps | null => {
  const oneOf = [a, ...more, z];
  return oneOf.some((f) => Object.keys(f).length === 0) ? null : [{ op: 'search', who: 'you', filter: { anyOf: oneOf }, oneOf, to: 'hand', n: oneOf.length, reveal: true, zones: ['graveyard', 'library'] }, { op: 'shuffle', who: 'you' }];
});

// --- put onto the battlefield face down ---
const deed = alt(map(word('manifest'), () => ({ manifest: true as const })), map(word('cloak'), () => ({})));
const lookAt: P<StepIR> = map(seq(lit('look at the top'), number, lit('cards of your library')), ([, n]): StepIR => ({ op: 'look', who: 'you', zone: 'library', n }));
const faceDown: P<Steps> = alt<P<Steps>[]>(
  // "Look at the top five cards of your library, cloak two of them, and put the rest on the bottom of your library in a random order."
  map(seq(lookAt, alt(dot, comma), deed, number, ofThem, comma, word('put'), alt(restUnder, map(lit('the rest into your graveyard'), (): StepIR => ({ op: 'putRest', to: 'graveyard' })))), ([look, , does, n, , , , rest]): Steps =>
    [look, { op: 'chooses', who: 'you', filter: {}, n, aside: true }, { op: 'cloak', who: 'you', ...does, what: IT }, rest]),
  // "... Manifest one of those cards, then put the other on the top or bottom of your library": left on top, or not.
  map(seq(lookAt, dot, deed, word('one'), ofThem, comma, lit('put the other on the top or bottom of your library')), ([look, , does]): Steps | null =>
    (look.op !== 'look' || look.n !== 2 ? null : [look, { op: 'chooses', who: 'you', filter: {}, n: 1, aside: true }, { op: 'cloak', who: 'you', ...does, what: IT }, { op: 'may', who: 'you', body: { steps: [{ op: 'putRest', to: 'bottom' }] } }])),
);

// --- what somebody else does with cards ---
/** "Target player reveals their hand and the top card of their library. You choose a card revealed this way. That player puts the chosen card on the bottom of their library." */
const handAndTop: P<Steps> = map(seq(who, lit('reveals their hand and the top card of their library'), dot, lit('you choose a card revealed this way'), dot, lit('that player puts the chosen card on the bottom of their library')), ([p]): Steps =>
  [{ op: 'look', who: p, zone: 'library', n: 1, reveal: true }, { op: 'look', who: p, zone: 'hand', n: 0, reveal: true, plus: true }, { op: 'chooses', who: 'you', filter: {}, n: 1, among: true }, { op: 'move', what: IT, to: 'library', pos: 'bottom' }]);
/** "Look at the top three cards of target opponent's library, then put them back in any order. That player looks at the top three cards of your library, then puts them back in any order." */
const eachOther: P<Steps> = map(seq(lit('look at the top'), number, lit("cards of target opponent's library , then put them back in any order"), dot, lit('that player looks at the top'), number, lit('cards of your library , then puts them back in any order')), ([, n, , , , m]): Steps =>
  [{ op: 'look', who: 'targetOpponent', zone: 'library', n, by: 'you', reorder: true }, { op: 'look', who: 'you', zone: 'library', n: m, by: 'targetOpponent', reorder: true }]);
/** "Choose target player. Return half the creatures they control to their owner's hand, rounded up": you choose which (CR 608.2d). */
const halfBack: P<Steps> = map(seq(word('choose'), who, dot, lit('return half the'), filterPhrase, lit("they control to their owner's hand , rounded up")), ([, p, , , f]): Steps | null => {
  const filter = { ...f.f, controller: 'thatPlayer' as const };
  return !f.plural || f.f.controller !== undefined ? null
    : [{ op: 'eachDoes', who: p, body: { steps: [{ op: 'chooses', who: 'you', filter, n: { half: { count: filter }, up: true }, any: true }, { op: 'returnToHand', what: IT }] } }];
});
/** "Counter target instant or sorcery spell. Its controller reveals cards from the top of their library until they reveal an instant or sorcery card. That player may cast that card without paying its mana cost. Then the player shuffles" (CR 608.2g). */
const castsNext: P<Steps> = map(seq(word('counter'), one, dot, lit('its controller reveals cards from the top of their library until they reveal'), oneCard, dot, lit('that player may cast that card without paying its mana cost'), dot, lit('(the|that) player shuffles')), ([, what, , , until]): Steps | null =>
  (what.req.filter?.zone !== 'stack' ? null : [{ op: 'counter', what }, { op: 'eachDoes', who: 'controllerOfIt', body: { steps: [{ op: 'revealUntil', who: 'thatPlayer', until, to: 'aside', rest: 'aside' }, { op: 'castNow', what: IT, by: 'thatPlayer', free: true, optional: true }, { op: 'shuffle', who: 'thatPlayer' }] } }]));
/** "Target permanent's controller sacrifices it. If the player does, they reveal cards from the top of their library until they reveal a permanent card that shares a card type with the sacrificed permanent, put that card onto the battlefield, then shuffle." */
const wovenAnew: P<Steps> = map(seq(lit("target permanent's controller sacrifices it"), dot, lit('if (the|that) player does , they reveal cards from the top of their library until they reveal a permanent card that shares a card type with the sacrificed permanent , put that card onto the battlefield , then shuffle')), (): Steps => [
  { op: 'sacrifice', what: { t: 'target', i: 0, req: { what: 'object', filter: { zone: 'battlefield' }, min: 1, max: 1, text: 'target permanent' } }, byController: true },
  { op: 'if', cond: { c: 'result', of: 'sacrificed' }, then: { steps: [{ op: 'revealUntil', who: 'controllerOfIt', until: { not: { types: ['instant', 'sorcery'] }, sharesTypeWith: IT, cardTypes: true }, to: 'battlefield', rest: 'shuffle' }] } }]);
/** "Return target permanent card in an opponent's graveyard to the battlefield under their control. When that permanent enters, return up to one target permanent card with equal or lesser mana value from your graveyard to the battlefield" (CR 603.12). */
const oneForOne: P<Steps> = map(seq(word('return'), one, lit('to the battlefield under their control'), dot, lit("when that permanent enters , return up to one target permanent card with equal or lesser mana value from your graveyard to the battlefield")), ([, what]): Steps | null =>
  (what.req.filter?.zone !== 'graveyard' ? null : [{ op: 'may', who: 'you', must: true, body: { steps: [{ op: 'move', what, to: 'battlefield', under: 'owner' }] }, whenYouDo: { steps: [{ op: 'move', to: 'battlefield', under: 'you',
    what: { t: 'target', i: 0, req: { what: 'object', filter: sortFilter({ not: { types: ['instant', 'sorcery'] }, controller: 'you', zone: 'graveyard', manaValueVs: { cmp: '<=', n: { stat: 'manaValue', of: IT } } }), min: 0, max: 1, text: 'up to one target permanent card with equal or lesser mana value from your graveyard' } } }] } }]));
/** "Look at the top X cards of your library, where X is the excess damage dealt this way. You may exile one of those cards. Put the rest on the bottom of your library in a random order. You may play the exiled card this turn" (CR 120.10). */
const spoils: P<Steps> = map(seq(lit('~ deals'), number, lit('damage to'), one, dot, lit('look at the top x cards of your library , where x is the excess damage dealt this way'), dot, lit('you may exile one'), ofThem, dot, word('put'), restUnder, dot, lit('you may play the exiled card this turn')), ([, n, , to, , , , , , , , rest]): Steps =>
  [{ op: 'damage', n, to }, { op: 'look', who: 'you', zone: 'library', n: { result: 'excess' } as Quantity }, { op: 'chooses', who: 'you', filter: {}, n: 1, upTo: true, aside: true }, { op: 'exile', what: IT }, { op: 'mayCast', what: GONE, dur: 'untilEOT', play: true }, rest]);
/** "Reveal cards from the top of your library until you reveal a nonland card. Put the revealed cards on the bottom of your library in a random order. When you reveal a nonland card this way, ~ deals damage equal to that card's mana value to any target" (CR 603.12). */
const blast: P<Steps> = map(seq(lit('reveal cards from the top of your library until you reveal'), oneCard, dot, lit('put the revealed cards on the bottom of your library in a random order'), dot, lit('when you reveal'), oneCard, lit("this way , ~ deals damage equal to that card's mana value to any target")), ([, until, , , , , again]): Steps | null =>
  (JSON.stringify(until) !== JSON.stringify(again) ? null : [{ op: 'may', who: 'you', must: true, body: { steps: [{ op: 'revealUntil', who: 'you', until, to: 'aside', rest: 'aside' }, { op: 'putRest', to: 'bottomRandom', itHit: true }] }, whenYouDo: { steps: [{ op: 'damage', n: { stat: 'manaValue', of: IT }, to: { t: 'target', i: 0, req: { what: 'any', min: 1, max: 1, text: 'any target' } } }] } }]));
/** "Exile the top X cards of your library. You may cast an instant or sorcery spell with mana value X or less from among them without paying its mana cost. Then put the exiled instant and sorcery cards that weren't cast this way into your hand and the rest on the bottom ..." */
const vortex: P<Steps> = map(seq(lit('exile the top x cards of your library'), dot, lit('you may cast an instant or sorcery spell with mana value x or less from among them without paying its mana cost'), dot, lit("put the exiled instant and sorcery cards that weren't cast this way into your hand and"), restUnder), ([, , , , , rest]): Steps => {
  const only: ObjectFilter = { types: ['instant', 'sorcery'] };
  return [{ op: 'impulse', who: 'you', n: { x: true }, dur: 'untilEOT', now: true }, { op: 'castNow', what: ASIDE, free: true, optional: true, only, mv: { cmp: '<=', n: { x: true } } },
    { op: 'chooses', who: 'you', filter: only, n: 99, aside: true }, { op: 'move', what: IT, to: 'hand' }, rest];
});
/** "At the beginning of the next combat phase this turn, target creature you control deals damage equal to its power to ..." (CR 603.7). */
const nextCombat: P<Steps> = map(seq(lit('at the beginning of the next combat phase this turn'), punct(','), lazy(() => clause)), ([, , steps]): Steps => [{ op: 'delayed', when: { ev: 'step', step: 'beginCombat', whose: 'each' }, body: { steps }, dur: 'untilEOT', once: true }]);

/** "Gain control of target creature until end of turn. If you control a Villain with greater mana value than that creature, gain control of that creature until the end of your next turn instead." */
const holdsLonger: P<Steps> = map(seq(lit('gain control of'), one, lit('until end of turn'), dot, word('if'), lazy(() => condition), punct(','), lit('gain control of that creature until the end of your next turn instead')), ([, what, , , , cond]): Steps =>
  [{ op: 'aim', what }, { op: 'if', cond, then: { steps: [{ op: 'control', what: same(what), dur: 'untilEndOfYourNextTurn' }] }, otherwise: { steps: [{ op: 'control', what: same(what), dur: 'untilEOT' }] } }]);

/** Those that run over a full stop, and single ones (effect.ts acrossSentences). */
export const wholeNames: P<Steps> = alt<P<Steps>[]>(handAndRest, yardAndRest, zombieEach, twins, severalFrom, faceDown, handAndTop, eachOther, halfBack, castsNext, wovenAnew, oneForOne, spoils, blast, vortex, holdsLonger);
/** Single instructions, also inside others (effect.ts). */
export const nameClauses: P<Steps>[] = [
  nextCombat,
  // "Exile a number of cards from the top of your library equal to its power."
  map(lit('exile a number of cards from the top of your library equal to its power'), (): Steps => [{ op: 'exile', what: { t: 'top', n: { stat: 'power', of: IT }, who: 'you' } }]),
  map(lit('choose a card exiled this way'), (): Steps => [{ op: 'chooses', who: 'you', filter: {}, n: 1, outOf: GONE }]),
];
