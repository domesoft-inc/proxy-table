// What each of several players does with something of their own that they choose (CR 101.4,
// 608.2d): "each player returns a creature they control to its owner's hand", "each player puts
// two +1/+1 counters on up to one creature they control", and "each player sacrifices a Food or
// artifact token". The players choose in turn order starting with the active player, each knowing
// what was chosen before them (CR 101.4b); then it happens to everything chosen at once.
// The choice is StepIR chooses told of a group; the instruction after it is about "it".
import type { ObjectFilter, PlayerRef, Ref, StepIR } from '../../ir.js';
import type { CardType } from '../../state.js';
import { putThere } from './filterMore.js';
import type { P } from './kit.js';
import { alt, lit, many, map, number, opt, punct, seq, tok, word } from './kit.js';
import { counterKind } from './counterWords.js';
import { filterPhrase, sortFilter } from './filter.js';
import { player } from './player.js';
import { count } from './quantity.js';
import { CARD_TYPES, subtype } from './vocab.js';

type Steps = StepIR[];

const GROUPS: readonly PlayerRef[] = ['eachPlayer', 'eachOpponent'];
/** Who may be told to choose among their own: a group, or one player an effect can find. */
const TOLD: readonly PlayerRef[] = [...GROUPS, 'targetPlayer', 'targetOpponent', 'thatPlayer'];

/** A filter that says nothing of anybody else's permanents and of no other zone, without its controller; null otherwise. */
function theirOwn(f: ObjectFilter): ObjectFilter | null {
  if (f.controller !== undefined && f.controller !== 'thatPlayer') return null;
  if (f.zone !== undefined && f.zone !== 'battlefield') return null;
  const { controller: _c, zone: _z, ...rest } = f;
  return rest;
}

/** "Each player returns a creature they control to its owner's hand" (CR 101.4): chosen in turn order, returned together. */
const groupReturns: P<Steps> = map(
  seq(alt(map(seq(word('they'), word('return')), () => ['thatPlayer', 'returns'] as const), seq(player, word('returns', 'chooses'))), opt(lit('up to')), count, filterPhrase, opt(lit('they control')), opt(lit('and returns (it|them)')), alt(lit("to its owner's hand"), lit("to their owner's hand"), lit("to their owners' hands"), lit('to their hand'))),
  ([[who, verb], upTo, n, f, , and]): Steps | null => {
    const filter = theirOwn(f.f);
    if ((!GROUPS.includes(who) && who !== 'thatPlayer') || !filter || (verb === 'chooses') !== (and !== undefined)) return null;
    return [{ op: 'chooses', who, filter, n, ...(upTo !== undefined ? { upTo: true as const } : {}) }, { op: 'returnToHand', what: { t: 'it' } }];
  },
);

/** "Each player puts two +1/+1 counters on up to one creature they control": the creature is chosen as the effect resolves, no target (CR 115.1). */
const groupCounters: P<Steps> = map(
  seq(player, word('puts'), count, counterKind, word('counter', 'counters'), word('on'), opt(lit('up to')), alt(map(word('a', 'an', 'one'), () => 1), map(word('two'), () => 2)), filterPhrase, lit('they control')),
  ([who, , n, kind, , , upTo, m, f]): Steps | null => {
    const filter = theirOwn(f.f);
    if (!TOLD.includes(who) || !filter || f.plural !== (m > 1)) return null;
    return [{ op: 'chooses', who, filter, n: m, ...(upTo !== undefined ? { upTo: true as const } : {}) }, { op: 'counters', kind, n, on: { t: 'it' } }];
  },
);

const permanentType: P<CardType> = tok((tk) => (tk.k === 'word' && (tk.w === 'artifact' || tk.w === 'creature' || tk.w === 'enchantment') ? (tk.w as CardType) : null));

/**
 * "sacrifices a Food or artifact token": a subtype or a card type, of tokens ("token" is said of
 * both, as "instant or sorcery spell" is in filter.ts).
 */
const groupSacrificesMixed: P<Steps> = map(
  seq(player, word('sacrifices'), count, subtype, word('or'), permanentType, word('token'), opt(lit('they control'))),
  ([who, , n, sub, , type]): Steps | null => {
    if (sub.plural) return null;
    return [{ op: 'playerSacrifices', who, filter: { token: true, anyOf: [{ subtypes: [sub.subtype] }, { types: [type] }] }, n }];
  },
);

/**
 * "Each player chooses six lands they control, then sacrifices the rest", "each player puts a vow
 * counter on a creature they control and sacrifices the rest" (CR 101.4, 701.21a): the choices are
 * made one after the other, and all the rest is sacrificed at once.
 */
const keepsSome: P<Steps> = map(
  seq(player, alt(map(word('chooses'), () => ''), map(seq(word('puts'), word('a', 'an'), counterKind, lit('counter on')), ([, , kind]) => kind)), opt(lit('up to')), count, filterPhrase, lit('they control'), opt(punct(',')), word('then', 'and'), lit('sacrifices the rest')),
  ([who, kind, upTo, n, f]): Steps | null => {
    const filter = theirOwn(f.f);
    if (!TOLD.includes(who) || !filter || f.plural !== (n !== 1)) return null;
    return [
      { op: 'chooses', who, filter, n, ...(upTo !== undefined ? { upTo: true as const } : {}) },
      ...(kind === '' ? [] : [{ op: 'counters' as const, kind, n: 1, on: { t: 'it' as const } }]),
      { op: 'playerSacrifices', who, filter, n: 0, all: true, rest: true },
    ];
  },
);

/** What each of several players does with what is theirs, one after the other in turn order (CR 101.4): "that player" is each of them in turn. */
const inTurn = (who: PlayerRef, steps: Steps): Steps | null => (who === 'eachPlayer' || who === 'eachOpponent' ? [{ op: 'eachDoes', who, body: { steps } }] : null);
const ofTheirs = (f: ObjectFilter): ObjectFilter => sortFilter({ ...f, controller: 'thatPlayer' as const });
/** "Each player chooses an untapped creature they control, then taps the rest." */
const tapsRest: P<Steps> = map(seq(player, word('chooses'), count, filterPhrase, lit('they control'), opt(punct(',')), lit('then taps the rest')), ([who, , n, f]): Steps | null => {
  const filter = theirOwn(f.f);
  return !filter || f.plural !== (n !== 1) ? null : inTurn(who, [{ op: 'chooses', who: 'thatPlayer', filter, n }, { op: 'tap', what: { t: 'each', filter: sortFilter({ ...ofTheirs(filter), notRef: { t: 'it' } }) } }]);
});
/** "Each player puts a +1/+1 counter on each creature they control." */
const countersOnAll: P<Steps> = map(seq(player, word('puts'), count, counterKind, word('counter', 'counters'), lit('on each'), filterPhrase, lit('they control')), ([who, , n, kind, , , f]): Steps | null => {
  const filter = theirOwn(f.f);
  const steps = !filter || f.plural ? null : inTurn(who, [{ op: 'counters', kind, n, on: { t: 'each', filter: ofTheirs(filter) } }]);
  // X is not counted again for the next player once the creatures of one have grown (CR 608.2h).
  return steps && typeof n !== 'number' ? steps.map((s) => (s.op === 'eachDoes' ? { ...s, fixed: true as const } : s)) : steps;
});
/** "Each player creates a token that's a copy of a creature they control": which one, each says as they do it (CR 608.2d). */
const copiesOwn: P<Steps> = map(seq(player, lit("creates a token that's a copy of"), word('a', 'an'), filterPhrase, lit('they control')), ([who, , , f]): Steps | null => {
  const filter = theirOwn(f.f);
  return !filter || f.plural ? null : inTurn(who, [{ op: 'chooses', who: 'thatPlayer', filter, n: 1 }, { op: 'token', spec: { colors: [], supertypes: [], types: [], subtypes: [], abilities: [], copyOf: { t: 'it' } }, n: 1, under: 'thatPlayer' }]);
});

/** "Each player chooses any number of creatures they control with total power 4 or less, then sacrifices all other creatures they control" (CR 101.4, 608.2d). */
const keepsUnder: P<Steps> = map(
  seq(player, lit('chooses any number of'), filterPhrase, lit('they control with total'), word('power', 'toughness'), number, lit('or less'), opt(punct(',')), lit('then sacrifices all other'), filterPhrase, lit('they control')),
  ([who, , f, , stat, n, , , , rest]): Steps | null => {
    const [mine, others] = [theirOwn(f.f), theirOwn(rest.f)];
    if (!TOLD.includes(who) || !f.plural || !mine || !others || JSON.stringify(mine) !== JSON.stringify(others)) return null;
    return [{ op: 'chooses', who, filter: mine, n: 99, upTo: true, atMost: { stat: stat as 'power' | 'toughness', n } }, { op: 'playerSacrifices', who, filter: mine, n: 0, all: true, rest: true }];
  },
);

/** "Each player may put a land card from their hand onto the battlefield", "each opponent exiles a card from their hand" (CR 101.4a): chosen in private by all of them, then done at once. */
const fromHands: P<Steps> = map(
  seq(player, opt(word('may')), word('put', 'puts', 'exile', 'exiles'), alt(map(lit('any number of'), () => ({ n: 99, upTo: true })), map(seq(lit('up to'), count), ([, n]) => ({ n, upTo: true })), map(count, (n) => ({ n, upTo: false }))), filterPhrase, lit('from their hand'),
    opt(alt(map(lit('onto the battlefield tapped'), () => 'tapped' as const), map(lit('onto the battlefield'), () => 'play' as const), map(lit('on the bottom of their library'), () => 'bottom' as const), map(seq(lit('on top of their library'), opt(lit('in any order'))), () => 'top' as const), map(lit('face down'), () => 'hidden' as const)))),
  ([who, may, verb, many_, f, , said]): Steps | null => {
    // "Exiles a card from their hand face down" (CR 406.3).
    const hidden = said === 'hidden' ? { faceDown: true as const } : {};
    const to = said === 'hidden' ? undefined : said;
    if (said === 'hidden' && !verb.startsWith('exile')) return null;
    if (!TOLD.includes(who) || f.f.zone !== undefined || f.f.controller !== undefined || f.f.other !== undefined || verb.startsWith('exile') !== (to === undefined) || verb.endsWith('s') !== (may === undefined)) return null;
    const filter = sortFilter({ ...f.f, zone: 'hand' });
    const upTo = may !== undefined || many_.upTo;
    // "Each player may put two cards": two or none, which is not "up to two"; whoever has only one may put that one (CR 609.3).
    const whole = may !== undefined && !many_.upTo && many_.n !== 1;
    const it = { t: 'it' as const };
    return [{ op: 'chooses', who, filter, n: many_.n, ...(upTo ? { upTo: true as const } : {}), ...(whole ? { whole: true as const } : {}) },
      to === undefined ? { op: 'exile', what: it, ...hidden } : to === 'bottom' || to === 'top' ? { op: 'move', what: it, to: 'library', pos: to } : { op: 'move', what: it, to: 'battlefield', under: 'owner', ...(to === 'tapped' ? { tapped: true as const } : {}) }];
  },
);

/** "Exile an instant or sorcery card from each graveyard", "exile a card at random from each opponent's graveyard": you choose one of each (CR 608.2d), then all are exiled at once; "each opponent exiles a card from their graveyard": they do. */
const fromYards: P<Steps> = alt<P<Steps>[]>(
  // "For each opponent, choose an artifact or land that player controls": not targets (CR 115.1), one of each player's; "the chosen permanents" are all of them (payments.ts mendOffer).
  map(seq(word('for'), alt(map(lit('each player'), () => 'eachPlayer' as const), map(lit('each opponent'), () => 'eachOpponent' as const)), punct(','), opt(word('you')), word('choose'), word('a', 'an'), filterPhrase, opt(lit('that player controls'))),
    ([, who, , , , , f, said]) => {
      const { controller, ...what } = f.f;
      return f.plural || (what.zone !== undefined && what.zone !== 'battlefield') || (said === undefined && controller !== 'thatPlayer') || (said !== undefined && controller !== undefined) ? null : [{ op: 'chooses', who, filter: sortFilter(what), n: 1, by: 'you' as const }];
    }),
  // "For each player, choose a creature or planeswalker card in that player's graveyard."
  map(seq(word('for'), alt(map(lit('each player'), () => 'eachPlayer' as const), map(lit('each opponent'), () => 'eachOpponent' as const)), punct(','), opt(word('you')), word('choose'), word('a', 'an'), filterPhrase), ([, who, , , , , f]): Steps | null => {
    const { controller, zone, ...what } = f.f;
    return f.plural || zone !== 'graveyard' || controller !== 'thatPlayer' ? null : [{ op: 'chooses', who, filter: sortFilter({ ...what, zone }), n: 1, by: 'you' as const }];
  }),
  map(seq(word('exile'), word('a', 'an'), filterPhrase, opt(lit('at random')), word('from'), alt(map(alt(lit('each graveyard'), lit("each player's graveyard")), () => 'eachPlayer' as const), map(lit("each opponent's graveyard"), () => 'eachOpponent' as const))), ([, , f, random, , who]): Steps | null =>
    (f.plural || f.f.zone !== undefined || f.f.controller !== undefined ? null
      : [{ op: 'chooses', who, filter: sortFilter({ ...f.f, zone: 'graveyard' }), n: 1, ...(random !== undefined ? { random: true as const } : { by: 'you' as const }) }, { op: 'exile', what: { t: 'it' } }])),
  map(seq(player, word('exiles'), count, filterPhrase, lit('from their graveyard')), ([who, , n, f]): Steps | null =>
    (!TOLD.includes(who) || f.plural !== (n !== 1) || f.f.zone !== undefined || f.f.controller !== undefined ? null : [{ op: 'chooses', who, filter: sortFilter({ ...f.f, zone: 'graveyard' }), n }, { op: 'exile', what: { t: 'it' } }])),
);

/** One of a few players, or one: who puts away a whole hand and draws as many, or does something with what is theirs. */
const anyTold: P<PlayerRef> = map(player, (who) => (TOLD.includes(who) || who === 'defendingPlayer' ? who : null));
/** "Shuffle the cards from your hand into your library, then draw that many cards", "that player puts the cards in their hand on the bottom of their library in any order, then draws that many cards" (CR 401.4, 701.24). */
const handAway: P<Steps> = alt<P<Steps>[]>(
  map(seq(word('shuffle'), alt(lit('the cards from your hand'), lit('your hand')), lit('into your library'), punct(','), lit('then draw that many cards')), (): Steps => [{ op: 'wheel', who: 'you', less: 0, away: 'shuffle' }]),
  map(seq(lit('put the cards in your hand on the bottom of your library in any order'), punct(','), lit('then draw that many cards')), (): Steps => [{ op: 'wheel', who: 'you', less: 0, away: 'bottom' }]),
  map(seq(anyTold, word('shuffles'), alt(lit('the cards from their hand'), lit('their hand')), lit('into their library'), punct(','), lit('then draws that many cards')), ([who]): Steps => [{ op: 'wheel', who, less: 0, away: 'shuffle' }]),
  map(seq(anyTold, lit('puts the cards in their hand on the bottom of their library in any order'), punct(','), lit('then draws that many cards')), ([who]): Steps => [{ op: 'wheel', who, less: 0, away: 'bottom' }]),
  map(seq(anyTold, lit('discards any number of cards'), punct(','), lit('then draws that many cards')), ([who]): Steps => [{ op: 'wheel', who, less: 0, any: true }]),
  map(seq(anyTold, word('discards'), alt(lit('all the cards in their hand'), lit('their hand')), punct(','), lit('then draws that many cards')), ([who]): Steps => [{ op: 'wheel', who, less: 0 }]),
);

/**
 * What one player, or each, does with what is theirs, chosen by them as it is carried out and not a
 * target (CR 608.2d, 101.4): "that player untaps a land they control", "defending player exiles two
 * permanents they control", "each player returns a card from their graveyard to their hand".
 */
const withTheirs: P<Steps> = alt<P<Steps>[]>(
  map(seq(anyTold, word('untaps', 'exiles'), count, filterPhrase, lit('they control')), ([who, verb, n, f]): Steps | null => {
    const filter = theirOwn(f.f);
    return !filter || f.plural !== (n !== 1) ? null : [{ op: 'chooses', who, filter, n }, { op: verb === 'untaps' ? 'untap' : 'exile', what: { t: 'it' } }];
  }),
  map(seq(anyTold, word('returns', 'puts'), opt(lit('up to')), count, filterPhrase, lit('from their graveyard'), alt(map(alt(lit('to their hand'), lit('into their hand')), () => 'hand' as const), map(lit('onto the battlefield'), () => 'play' as const), map(lit('to the battlefield'), () => 'play' as const))),
    ([who, , upTo, n, f, , to]): Steps | null => (f.plural !== (n !== 1) || f.f.zone !== undefined || f.f.controller !== undefined || f.f.other !== undefined ? null
      : [{ op: 'chooses', who, filter: sortFilter({ ...f.f, zone: 'graveyard' }), n, ...(upTo !== undefined ? { upTo: true as const } : {}) }, to === 'hand' ? { op: 'returnToHand', what: { t: 'it' } } : { op: 'move', what: { t: 'it' }, to: 'battlefield', under: 'owner' }])),
  // "Each player returns all creature cards from their graveyard to their hand": every graveyard's.
  // "... in their graveyard that were put there from the battlefield this turn" (CR 400.7).
  map(seq(lit('each player returns all'), filterPhrase, lit('(from|in) their graveyard'), opt(putThere), alt(map(lit('to their hand'), () => 'hand' as const), map(lit('to the battlefield'), () => 'play' as const))), ([, f, , there, to]): Steps | null => {
    if (!f.plural || f.f.zone !== undefined || f.f.controller !== undefined || f.f.other !== undefined) return null;
    const what: Ref = { t: 'each', filter: sortFilter({ ...f.f, ...there, zone: 'graveyard' }) };
    return [to === 'hand' ? { op: 'returnToHand', what } : { op: 'move', what, to: 'battlefield', under: 'owner' }];
  }),
);

const oneOfKind: P<CardType> = map(seq(word('a', 'an'), tok((tk) => (tk.k === 'word' && (CARD_TYPES as readonly string[]).includes(tk.w) && tk.w !== 'instant' && tk.w !== 'sorcery' ? (tk.w as CardType) : null))), ([, k]) => k);
const kindsKept: P<CardType[]> = map(seq(oneOfKind, many(map(seq(alt(seq(punct(','), word('and')), punct(','), word('and')), oneOfKind), ([, k]) => k))), ([k, rest]) => [k, ...rest]);

/**
 * "For each player, you choose from among the permanents that player controls an artifact, a
 * creature, ... Then each player sacrifices all other nonland permanents they control", "each player
 * chooses from among the permanents they control ..., then sacrifices the rest" (CR 101.4, 701.21a).
 */
export const keepsOfEachKind: P<Steps> = alt<P<Steps>[]>(
  map(seq(lit('for each player'), punct(','), lit('you choose from among the'), filterPhrase, opt(lit('that player controls')), kindsKept, punct('.'), lit('then each player sacrifices all other'), filterPhrase, lit('they control')),
    ([, , , f, , kinds, , , rest]) => kept(f.f, kinds, rest.f, true)),
  map(seq(player, lit('chooses from among the'), filterPhrase, lit('they control'), kindsKept, opt(punct(',')), lit('then sacrifices the rest')), ([who, , f, , kinds]) => (who === 'eachPlayer' || who === 'eachOpponent' ? kept(f.f, kinds, f.f, false, who) : null)),
);
function kept(among: ObjectFilter, kinds: CardType[], rest: ObjectFilter, mine: boolean, who: 'eachPlayer' | 'eachOpponent' = 'eachPlayer'): Steps | null {
  const [a, b] = [theirOwn(among), theirOwn(rest)];
  if (!a || !b || a.zone !== undefined || new Set(kinds).size !== kinds.length) return null;
  return [{ op: 'chooses', who, filter: a, n: 1, kinds, ...(mine ? { by: 'you' as const } : {}) }, { op: 'playerSacrifices', who, filter: b, n: 0, all: true, rest: true }];
}

/** "Each player exiles all creature cards from their graveyard, then sacrifices all creatures they control, then puts all cards they exiled this way onto the battlefield" (CR 101.4, 608.2c). */
export const exileSacrificeReturn: P<Steps> = map(
  seq(lit('each player exiles all'), filterPhrase, lit('from their graveyard'), punct(','), lit('then sacrifices all'), filterPhrase, lit('they control'), punct(','), lit('then puts all cards they exiled this way onto the battlefield')),
  ([, cards, , , , f]): Steps | null => {
    const filter = theirOwn(f.f);
    if (!cards.plural || !filter || (cards.f.zone !== undefined && cards.f.zone !== 'graveyard') || cards.f.controller !== undefined) return null;
    return [
      { op: 'exile', what: { t: 'each', filter: sortFilter({ ...cards.f, zone: 'graveyard' }) } },
      { op: 'playerSacrifices', who: 'eachPlayer', filter, n: 0, all: true, rest: true },
      { op: 'move', what: { t: 'it' }, to: 'battlefield', from: 'exile', under: 'owner' },
    ];
  },
);

/** "You and defending player each discard a card or sacrifice a permanent", "each player discards a card or sacrifices a permanent" (CR 101.4). */
const givesUp: P<Steps> = alt<P<Steps>[]>(
  map(seq(lit('you and'), player, lit('each discard a card or sacrifice a permanent')), ([, who]): Steps | null => (who === 'you' || GROUPS.includes(who) ? null : [{ op: 'discardOrSacrifice', who, andYou: true }])),
  map(seq(player, lit('discards a card or sacrifices a permanent')), ([who]): Steps | null => (GROUPS.includes(who) ? [{ op: 'discardOrSacrifice', who }] : null)),
);

/** "Each player chooses a creature type. ...", "each player chooses a color. Then ...": the three things cards do with it (CR 101.4). */
export const eachNames: P<Steps> = map(seq(lit('each player chooses a'), alt<P<Steps>[]>(
  map(seq(lit('creature type'), punct('.'), lit('each player returns all creature cards of a type chosen this way from their graveyard to the battlefield')),
    (): Steps => [{ op: 'eachNames', of: 'creatureType', take: 'cardsOfThem' }, { op: 'move', what: { t: 'it' }, to: 'battlefield', under: 'owner' }]),
  map(seq(lit('creature type'), punct('.'), lit("destroy all creatures that aren't of a type chosen this way"), opt(seq(punct('.'), lit("they can't be regenerated")))),
    ([, , , forGood]): Steps => [{ op: 'eachNames', of: 'creatureType', take: 'creaturesOfNone' }, { op: 'destroy', what: { t: 'it' }, ...(forGood !== undefined ? { noRegenerate: true as const } : {}) }]),
  map(seq(lit('color'), punct('.'), lit("then exile each permanent unless it's colorless or it's only the color its controller chose")),
    (): Steps => [{ op: 'eachNames', of: 'color', take: 'notOnlyTheirs' }, { op: 'exile', what: { t: 'it' } }]),
)), ([, steps]) => steps);

export const eachPlayerClauses: P<Steps>[] = [givesUp, handAway, withTheirs, fromHands, fromYards, keepsSome, tapsRest, countersOnAll, copiesOwn, keepsUnder, groupReturns, groupCounters, groupSacrificesMixed];

/**
 * The step whose player a verb without a subject goes on with ("..., then draws a card"): the
 * last one, or the choice before it when the last one is what those players did with what they chose.
 */
export function toldBefore(steps: readonly StepIR[]): StepIR | undefined {
  const last = steps[steps.length - 1];
  const prev = steps[steps.length - 2];
  if (last && prev && prev.op === 'chooses' && prev.who !== 'you' && JSON.stringify(last).includes('"t":"it"')) return prev;
  return last;
}
