// Instructions one to five spells print: several creatures that each deal their damage, two targets of one player of whom that player
// gives up one, all combat phases of a turn skipped, life as much as the target has of something.
import type { ObjectFilter, PlayerRef, Quantity, Ref, StepIR } from '../../ir.js';
import { SAID_BEFORE, SAME_AIM } from '../../ir.js';
import type { P } from './kit.js';
import { ahead, alt, end, lazy, lit, map, mapAt, number, opt, punct, seq, word } from './kit.js';
import { filterPhrase, sortFilter } from './filter.js';
import { counterKind } from './counterWords.js';
import { duration } from './duration.js';
import { amount, quantityPhrase } from './quantity.js';
import { target, targetReq } from './target.js';
import { tokenPhrase } from './token.js';

const theirPower: Quantity = { stat: 'power', of: { t: 'it' } };
const hits = (from: Ref, to: Ref, more = {}): StepIR => ({ op: 'damage', n: theirPower, from, to, ...more });

/** "Up to two target creatures you control each deal damage equal to their power to another target creature" (CR 120.1, 608.2c): each its own, at the same time. */
const eachDeals: P<StepIR[]> = alt<P<StepIR[]>[]>(
  // "They each deal damage ...": of the several targets of the instruction before.
  map(seq(alt(word('they'), lit('those creatures')), lit('each deal damage equal to their power to'), alt(lazy(() => target), map(lit('~'), (): Ref => ({ t: 'self' })))), ([, , to]) => [hits({ t: 'it' }, to, { fromAll: true })]),
  map(seq(alt(lit('each of those creatures'), lit('each of them')), lit('deals damage equal to its power to ~')), () => [hits({ t: 'it' }, { t: 'self' }, { fromAll: true })]),
  map(seq(lazy(() => targetReq), lit('each deal damage equal to their power to'), lazy(() => target)), ([req, , to]) => (req.what !== 'object' || req.max < 2 ? null : [hits({ t: 'target', i: 0, req }, to)])),
  map(seq(lazy(() => target), word('and'), lazy(() => target), lit('each deal damage equal to their power to'), lazy(() => target)), ([a, , b, , to]) =>
    [hits(a, to, { withNext: true }), hits(b, to.t === 'target' ? { ...to, i: SAID_BEFORE } : to)]),
);

/** "Choose two target creatures controlled by the same player. That player sacrifices one of them. Return the other to its owner's hand" (CR 701.21a): the other is the one not chosen. */
export const oneOfTwo: P<StepIR[]> = map(seq(word('choose'), lazy(() => targetReq), punct('.'), alt(lit('that player'), lit('their controller')), opt(lit('chooses and')), lit('sacrifices one of'), alt(word('them'), lit('those creatures')), opt(lit('of their choice')),
  opt(map(seq(punct('.'), alt<P<(other: Ref) => StepIR>[]>(
    map(lit("return the other to its owner's hand"), () => (other) => ({ op: 'returnToHand', what: other })),
    map(lit('put a -1/-1 counter on the other'), () => (other) => ({ op: 'counters', kind: '-1/-1', n: 1, on: other })),
  )), ([, then]) => then))), ([, req, , , , , , , then]) => {
  if (req.what !== 'object' || req.max !== 2 || req.min !== 2 || req.equal?.stat !== 'controller') return null;
  const both: Extract<Ref, { t: 'target' }> = { t: 'target', i: 0, req };
  return [{ op: 'aim', what: both }, { op: 'chooses', who: 'controllerOfIt', filter: {}, n: 1, among: true }, { op: 'sacrifice', what: { t: 'it' }, byController: true }, ...(then ? [then({ ...both, i: SAME_AIM, unpicked: true as const })] : [])];
});

/** "Choose three target permanents. Destroy one of them at random", "Choose two target creatures .... Exile one of those creatures and put two +1/+1 counters on the other" (CR 608.2d): the other is the one not chosen. */
export const oneOfSeveral: P<StepIR[]> = map(seq(word('choose'), lazy(() => targetReq), punct('.'), word('destroy', 'exile'), lit('one of'), alt(word('them'), lit('those (creatures|permanents|lands|artifacts)')), opt(lit('at random')),
  opt(map(seq(alt(word('and'), punct('.')), word('put'), amount, lit('+1/+1 counters on the other')), ([, , n]) => n))), ([, req, , verb, , , random, more]) => {
  if (req.what !== 'object' || req.max < 2 || req.max > 9 || req.min !== req.max || (more !== undefined && req.max !== 2)) return null;
  const all: Extract<Ref, { t: 'target' }> = { t: 'target', i: 0, req };
  return [{ op: 'aim', what: all }, { op: 'chooses', who: 'you', filter: {}, n: 1, among: true, ...(random ? { random: true as const } : {}) }, { op: verb as 'destroy' | 'exile', what: { t: 'it' } },
    ...(more === undefined ? [] : [{ op: 'counters' as const, kind: '+1/+1', n: more, on: { ...all, i: SAME_AIM, unpicked: true as const } }])];
});

/** The Clockwork creatures (StepIR windUp). */
export const windsUp: P<StepIR[]> = map(seq(lit('put up to'), amount, counterKind, lit('counters on ~'), punct('.'), lit("this ability can't cause the total number of"), counterKind, lit('counters on ~ to be greater than'), number), ([, n, kind, , , , same, , total]) =>
  (kind !== same ? null : [{ op: 'windUp', kind, n, total }]));

/** "Target player skips all combat phases of their next turn" (CR 500.11, 614.10). */
const noCombats: P<StepIR[]> = mapAt(seq(lit('target'), word('player', 'opponent'), lit('skips all combat phases of their next turn')), ([, who]) =>
  [{ op: 'skip', who: 'targetPlayer', whoRef: { t: 'target', i: 0, req: { what: 'player', players: who === 'opponent' ? 'opponent' : 'any', min: 1, max: 1, text: 'target ' + who } }, unit: 'combat', allOfTurn: true }]);

/** "Target player loses life equal to the damage already dealt to that player this turn" (CR 120.3). */
const asMuchAgain: P<StepIR[]> = map(seq(lit('target'), word('player', 'opponent'), lit('loses life equal to the damage'), opt(word('already')), lit('dealt to'), alt(lit('that player'), word('them')), lit('this turn')), ([, who]) => {
  const whoRef: Ref = { t: 'target', i: 0, req: { what: 'player', players: who === 'opponent' ? 'opponent' : 'any', min: 1, max: 1, text: 'target ' + who } };
  return [{ op: 'loseLife', who: 'targetPlayer', whoRef, n: { damageTaken: whoRef } }];
});

/** "Each player creates a 1/1 green Cat creature token for each untapped Forest they control" (CR 101.4, 111.2): each by what is theirs. */
const eachCreates: P<StepIR[]> = map(seq(alt(map(lit('each player'), () => 'eachPlayer' as const), map(lit('each opponent'), () => 'eachOpponent' as const)), word('creates'), lazy(() => tokenPhrase), lit('they control')), ([who, , r]) => {
  const { spec, n: many, ...rest } = r;
  const n = typeof many === 'object' && 'count' in many && many.of === undefined && many.count.controller === undefined ? { count: sortFilter({ ...many.count, controller: 'thatPlayer' as const }) } : null;
  return n === null || Object.keys(rest).length > 0 || spec.copyOf ? null
    : [{ op: 'eachDoes', who, body: { steps: [{ op: 'token', spec, n, under: 'thatPlayer' }] } }];
});

/** "Destroy target creature and all Equipment attached to it", "return target creature you control and all Auras you control attached to it to their owner's hand" (CR 301.5, 303.4): what is attached is found as it is carried out (CR 608.2c), and all goes at once. */
const withAttached: P<StepIR[]> = map(seq(word('destroy', 'exile', 'return'), lazy(() => target), word('and'), word('all', 'each'), filterPhrase, opt(seq(lit('attached to'), alt(word('it', 'them'), lit('that creature'), lit('that permanent'), lit('those creatures')))),
  opt(lit("to their owner's hand")), opt(lit("to their owners' hands"))), ([verb, to, , how, f, after, one, many]) => {
  const { attachedTo, ...rest } = f.f;
  const home = one !== undefined || many !== undefined;
  if (to.t !== 'target' || to.req.what !== 'object' || (rest.subtypes?.join() !== 'Equipment' && f.plural !== (how === 'all')) || (after === undefined) !== (attachedTo === 'it' || attachedTo === 'that') || (verb === 'return') !== home || (rest.zone ?? 'battlefield') !== 'battlefield') return null;
  const what: Ref = { t: 'several', of: [{ ...to, i: SAME_AIM }, { t: 'each', filter: sortFilter({ ...rest, attachedTo: 'that' }) }] };
  return [{ op: 'aim', what: to }, { op: verb === 'return' ? 'returnToHand' as const : verb as 'destroy' | 'exile', what }];
});

/** "Return the top creature card of your graveyard to your hand" (StepIR edgeCard). The ends of a zone without a description are zoneMove.ts's. */
const edges: P<StepIR[]> = map(seq(word('return', 'put'), lit('the top'), filterPhrase, lit('of your graveyard'), alt(map(lit('to your hand'), () => 'hand' as const), map(alt(lit('to the battlefield'), lit('onto the battlefield')), () => 'battlefield' as const))), ([, , f, , to]): StepIR[] | null => {
  const { zone: _z, ...filter } = f.f;
  return f.plural || filter.controller !== undefined || Object.keys(filter).length === 0 ? null : [{ op: 'edgeCard', who: 'you', filter, to }];
});
/** "Choose two cards in your hand and discard the rest" (CR 701.9): as many are discarded as there are more. */
const keepSome: P<StepIR[]> = map(seq(word('choose'), amount, lit('cards in your hand'), opt(punct(',')), opt(word('then')), opt(word('and')), lit('discard the rest')), ([, n]): StepIR[] => [{ op: 'discard', who: 'you', n: { minus: [{ cards: 'hand', of: 'you' }, n] } }]);
/** "This creature's controller sacrifices it" (CR 701.21a): whoever that is as it is done. */
const itsOwnEnd: P<StepIR[]> = map(seq(lit("~ 's controller sacrifices"), alt(word('it'), lit('~')), ahead(alt(punct('.'), end))), (): StepIR[] => [{ op: 'sacrifice', what: { t: 'self' }, byController: true }]);
/** "Each opponent exiles half the cards in their library, rounded up" (CR 107.1a). */
const halfGone: P<StepIR[]> = map(seq(lit('each'), word('player', 'opponent'), lit('exiles half'), alt(lit('the cards in their library'), lit('their library')), punct(','), word('rounded'), word('up', 'down')), ([, w, , , , , way]): StepIR[] =>
  [{ op: 'eachDoes', who: w === 'player' ? 'eachPlayer' : 'eachOpponent', body: { steps: [{ op: 'impulse', who: 'you', n: { half: { cards: 'library', of: 'thatPlayer' }, ...(way === 'up' ? { up: true as const } : {}) }, of: { t: 'player', p: 'thatPlayer' }, dur: 'untilEOT', now: true }] } }]);
/** "~'s base power becomes equal to target creature's power" (CR 613.4b): the number it is as this is done. */
const asStrong: P<StepIR[]> = map(seq(lit("~ 's base power becomes equal to"), lit("target creature's power"), opt(duration)), ([, , dur]): StepIR[] => {
  const of: Ref = { t: 'target', i: 0, req: { what: 'object', filter: { types: ['creature'] }, min: 1, max: 1, text: 'target creature' } };
  return [{ op: 'aim', what: of }, { op: 'become', what: { t: 'self' }, mods: [{ layer: '7b', modify: { k: 'setPT', power: { stat: 'power', of: { t: 'it' } }, toughness: null } }], dur: dur ?? 'permanent' }];
});

/** "Exile its controller's graveyard": of who controls, or last controlled, what was just spoken of (CR 608.2h). */
const exilesYard: P<StepIR[]> = map(lit("exile its controller's graveyard"), () => [{ op: 'exile', what: { t: 'each', filter: { controller: 'controllerOfIt', zone: 'graveyard' } } }]);

/** "Create a black Spirit creature token. Its power is equal to that creature's power and its toughness is equal to that creature's toughness", as sameWordsSpells.ts says it (CR 111.4, 608.2h): the numbers are what they are, or last were, as the token is made. */
const likeIt: P<StepIR[]> = map(seq(word('create'), lazy(() => tokenPhrase), lit("with power and toughness equal to that creature's")), ([, r]) => {
  const { spec, n, ...rest } = r;
  return n !== 1 || Object.keys(rest).length > 0 || spec.copyOf || spec.predefined ? null
    : [{ op: 'token', n, spec: { ...spec, power: { stat: 'power', of: { t: 'it' } }, toughness: { stat: 'toughness', of: { t: 'it' } } } }];
});

const exchanges: P<StepIR[]> = map(seq(lit('exchange your'), word('hand', 'graveyard'), word('and'), word('graveyard', 'library')), ([, a, , b]) => (a === b ? null : [{ op: 'exchangeZones', zones: [a as 'hand' | 'graveyard', b as 'graveyard' | 'library'] }]));

/** "Target player loses all unspent mana", "each player ..." (CR 106.4). */
const drained: P<StepIR[]> = map(seq(alt<P<{ who: PlayerRef; whoRef?: Ref }>[]>(
  map(target, (r) => (r.t === 'target' && r.req.what === 'player' && r.req.max === 1 ? { who: r.req.players === 'opponent' ? 'targetOpponent' as const : 'targetPlayer' as const, whoRef: r } : null)),
  map(lit('each player'), () => ({ who: 'eachPlayer' as const })), map(lit('that player'), () => ({ who: 'thatPlayer' as const }))), lit('loses all unspent mana')), ([who]) => [{ op: 'loseMana', ...who }]);

/** "This turn, each creature you control enters with an additional +1/+1 counter on it" (CR 611.2c, 614.1c). */
const moreThisTurn: P<StepIR[]> = map(seq(lit('this turn'), punct(','), lit('each creature you control enters with an additional'), counterKind, lit('counter on it')), ([, , , kind]) =>
  [{ op: 'replace', rep: { event: 'enter', match: { what: { types: ['creature'], controller: 'you' } }, apply: { k: 'entersWithCounters', kind, n: 1 } }, dur: 'untilEOT' }]);
/** "Attach target Aura attached to a creature to another creature" (CR 701.3, 303.4): where it goes is chosen as it is done, among those it may enchant. */
const reattaches: P<StepIR[]> = map(seq(lit('attach target aura attached to a'), word('creature', 'land', 'permanent'), lit('to another'), word('creature', 'land', 'permanent')), ([, was, , to]) => (was !== to ? null : [
  { op: 'attach', what: { t: 'target', i: 0, req: { what: 'object', filter: { subtypes: ['Aura'], trait: { on: was as 'creature' | 'land' | 'permanent' } }, min: 1, max: 1, text: 'target Aura attached to a ' + was } }, to: { t: 'each', filter: was === 'permanent' ? {} : { types: [was as 'creature' | 'land'] } }, pick: 'to', elsewhere: true }]));

/** "Draw three cards, then discard one of them", "Draw a card and reveal it. If it isn't a land card, discard it" (CR 608.2c): one of the cards just drawn, and no other. */
export const drawnOnes: P<StepIR[]> = alt<P<StepIR[]>[]>(
  map(seq(word('draw'), amount, word('cards'), punct(','), lit('then discard one of them')), ([, n]): StepIR[] => [
    { op: 'draw', who: 'you', n, note: true }, { op: 'chooses', who: 'you', filter: {}, n: 1, among: true }, { op: 'discard', who: 'you', n: 1, what: { t: 'it' } }]),
  map(seq(lit('draw a card and reveal it'), punct('.'), lit("if it isn't a"), filterPhrase, punct(','), lit('discard it')), ([, , , f]): StepIR[] | null => {
    const { zone: _z, ...filter } = f.f;
    return f.plural || filter.controller !== undefined ? null : [{ op: 'draw', who: 'you', n: 1, note: true }, { op: 'revealCards', what: { t: 'it' } },
      { op: 'if', cond: { c: 'not', cond: { c: 'is', what: { t: 'it' }, filter } }, then: { steps: [{ op: 'discard', who: 'you', n: 1, what: { t: 'it' } }] } }];
  }),
);
/** "Shuffle up to four cards from your graveyard into your library": chosen as it is done, no targets (CR 608.2d, 701.24). */
const yardBack: P<StepIR[]> = map(seq(opt(word('you')), word('shuffle'), alt(map(seq(lit('up to'), amount), ([, n]) => ({ n, upTo: true as const })), map(amount, (n) => ({ n }))), word('card', 'cards'), lit('from your graveyard into your library')), ([, , k]) =>
  [{ op: 'chooses', who: 'you', filter: { zone: 'graveyard', controller: 'you' }, ...k }, { op: 'shuffleInto', what: { t: 'it' } }]);
/** "Starting with you, each player may put a permanent card from their hand onto the battlefield. Repeat this process until no one puts a card onto the battlefield" (CR 608.2c). */
export const inTurnsPut: P<StepIR[]> = map(seq(lit('starting with you'), punct(','), lit('each player may put'), word('a', 'an'), filterPhrase, lit('from their hand onto the battlefield'),
  opt(seq(punct('.'), lit('repeat this process until no one puts a card onto the battlefield')))), ([, , , , f, , more]) => {
  if (f.plural || (f.f.zone !== undefined && f.f.zone !== 'hand' && f.f.zone !== 'battlefield') || f.f.controller !== undefined) return null;
  const turns: StepIR = { op: 'eachDoes', who: 'eachPlayer', order: 'youFirst', body: { steps: putsOne('thatPlayer', f.f) } };
  return more === undefined ? [turns] : [turns, { op: 'if', cond: { c: 'result', of: 'entered' }, then: { steps: [{ op: 'again' }] } }];
});
/** "Its controller may put a creature card from their hand onto the battlefield": of a spell countered or a permanent destroyed just before. */
const theirsPuts: P<StepIR[]> = map(seq(alt(map(lit('its controller'), () => 'controllerOfIt' as const), map(seq(lit("~ 's"), word('owner')), () => 'sourceOwner' as const)), lit('may put'), word('a', 'an'), filterPhrase, lit('from their hand onto the battlefield')), ([who, , , f]) =>
  (f.plural || f.f.controller !== undefined ? null : putsOne(who, f.f)));
const putsOne = (who: PlayerRef, { zone: _z, ...f }: ObjectFilter): StepIR[] => [{ op: 'chooses', who, filter: sortFilter({ ...f, zone: 'hand' }), n: 1, upTo: true }, { op: 'move', what: { t: 'it' }, to: 'battlefield', under: 'owner' }];

/** "Shuffle a card from your hand into your library" (CR 701.24). */
const shuffledIn: P<StepIR[]> = map(lit('shuffle a card from your hand into your library'), () => [{ op: 'chooses', who: 'you', filter: { zone: 'hand' }, n: 1 }, { op: 'shuffleInto', what: { t: 'it' } }]);
const everyTop: P<StepIR[]> = map(lit("look at the top card of each player's library"), () => [{ op: 'look', who: 'eachPlayer', zone: 'library', n: 1, by: 'you' }]);

/** "For each card less than two a player draws this way, that player gains 2 life": of each player what is short of it (CR 121.1, 608.2h). */
const drewLess: P<StepIR[]> = map(seq(lit('for each card less than'), number, lit('a player draws this way'), punct(','), lit('that player gains'), number, word('life')), ([, n, , , , life]) =>
  [{ op: 'eachDoes', who: 'eachPlayer', body: { steps: [{ op: 'gainLife', who: 'thatPlayer', n: { times: life, of: { minus: [n, { result: 'drawn', filter: { controller: 'thatPlayer' } }] } } }] } }]);

/** "Return a number of cards from your graveyard to your hand equal to the number of cards discarded this way": chosen as it is done (CR 608.2d). */
const asManyBack: P<StepIR[]> = map(seq(lit('return a number of'), filterPhrase, lit('to your hand equal to'), quantityPhrase), ([, f, , n]): StepIR[] | null =>
  (!f.plural || f.f.zone !== 'graveyard' || f.f.controller !== 'you' ? null : [{ op: 'chooses', who: 'you', filter: f.f, n, any: true }, { op: 'returnToHand', what: { t: 'it' } }]));
/** "~ deals damage to each creature and each player equal to the number of ...": one amount, dealt to all at once (CR 120.1). */
const dealsAll: P<StepIR[]> = map(seq(lit('~ deals damage to each creature and each player equal to'), quantityPhrase), ([, n]): StepIR[] =>
  [{ op: 'damage', n, to: { t: 'each', filter: { types: ['creature'] } }, withNext: true }, { op: 'damage', n, to: { t: 'player', p: 'eachPlayer' } }]);

export const tailSpells: P<StepIR[]>[] = [drewLess, asManyBack, dealsAll, withAttached, edges, keepSome, itsOwnEnd, halfGone, asStrong, yardBack, theirsPuts, moreThisTurn, reattaches, drained, exilesYard, likeIt, exchanges, shuffledIn, everyTop, eachCreates, eachDeals, noCombats, asMuchAgain];
