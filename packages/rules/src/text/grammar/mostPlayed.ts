// Wordings of the most played cards that stand in no other file, each read in general (effects/mostPlayed.ts carries out what is new).
import type { AbilityIR, ObjectFilter, PlayerRef, Quantity, Ref, StepIR } from '../../ir.js';
import { CHOSEN_VALUE } from './chanceWords.js';
import { counterKind } from './counterWords.js';
import { filterPhrase, sortFilter } from './filter.js';
import type { P } from './kit.js';
import { alt, lazy, lit, many, map, number, opt, punct, seq, word } from './kit.js';
import { laterAcross } from './laterPlayed.js';
import { quantityPhrase } from './quantity.js';
import { objectRef } from './target.js';
import { subtype } from './vocab.js';

type Steps = StepIR[];
const IT: Ref = { t: 'it' };
/** The binding that keeps what was spoken of while other things are done (StepIR hold). */
export const HELD = 'held';

/** "Choose 1, 2, or 3 at random" (CR 608.2d): the generator picks. */
const atRandom: P<Steps> = map(seq(word('choose'), number, punct(','), many(seq(number, punct(','))), word('or'), number, lit('at random')), ([, a, , more, , z]) => {
  const values = [a, ...more.map((m) => m[0]), z];
  return new Set(values).size !== values.length ? null : [{ op: 'chooseValue', of: 'number', values, random: true }];
});

/**
 * "Its controller mills that many cards, then exiles cards from the top of their library until they exile a nonland card with a
 * different name than that spell. They may cast that card without paying its mana cost. Then they put the exiled cards on the
 * bottom of their library in a random order" (CR 701.17, 608.2g): one player does it all, and the name is the one of what was spoken of first.
 */
const millsThenDigs: P<Steps> = map(seq(lit('its controller mills'), alt(map(lit('that many'), () => 0), number), word('card', 'cards'), punct(','), lit('then exiles cards from the top of their library until they exile a'), lazy(() => filterPhrase), lit('with a different name than that'), word('spell', 'card', 'permanent', 'creature'), punct('.'),
  lit('they may cast that card without paying its mana cost'), punct('.'), opt(word('then')), lit('they put the exiled cards on the bottom of their library in a random order')), ([, n, , , , f]) => {
  if (f.plural || f.f.zone !== undefined || f.f.controller !== undefined) return null;
  const until: ObjectFilter = { ...f.f, not: undefined, anyOf: undefined };
  delete until.not; delete until.anyOf;
  if (Object.keys(until).length > 0 || f.f.anyOf) return null;
  const notNamed: ObjectFilter = { sharesNameWith: { t: 'bound', name: HELD } };
  return [{ op: 'hold', what: IT }, { op: 'eachDoes', who: 'controllerOfIt', body: { steps: [
    { op: 'mill', who: 'thatPlayer', n: n === 0 ? { bound: CHOSEN_VALUE } : n },
    { op: 'revealUntil', who: 'thatPlayer', until: { not: f.f.not ? { anyOf: [f.f.not, notNamed] } : notNamed }, exiles: true, to: 'exile', rest: 'aside' },
    { op: 'castNow', what: IT, free: true, optional: true, by: 'thatPlayer' },
    { op: 'putRest', to: 'bottomRandom', all: true },
  ] } }];
});

/** "Put the exiled cards on the bottom of your library in a random order", all that this effect exiled and is still there. */
const exiledUnder: P<Steps> = map(lit('put the exiled cards on the bottom of your library in a random order'), () => [{ op: 'putRest', to: 'bottomRandom', all: true }]);

/**
 * "Exile the top card of your library. You may put that card into your hand unless it has the same name as another card exiled
 * this way. Repeat this process until you put a card into your hand or you exile two cards with the same name, whichever comes first".
 */
const untilTwoAlike: P<Steps> = map(seq(lit('exile the top card of your library'), punct('.'), lit('you may put that card into your hand unless it has the same name as another card exiled this way'), punct('.'),
  lit('repeat this process until you put a card into your hand or you exile two cards with the same name'), opt(seq(punct(','), lit('whichever comes first')))), () => [{ op: 'exileUntilAlike' }]);

/** "Choose two cards in your hand drawn this turn. For each of those cards, pay 4 life or put the card on top of your library" (CR 119.4, 608.2d). */
const drawnPaidFor: P<Steps> = map(seq(word('choose'), number, lit('cards in your hand drawn this turn'), punct('.'), lit('for each of those cards'), punct(','), word('pay'), number, lit('life or put the card on top of your library')), ([, n, , , , , , life]) => [
  { op: 'chooses', who: 'you', filter: { zone: 'hand', diedThisTurn: 'drawn' }, n },
  { op: 'keptForLife', what: IT, life },
]);

/** "You may cast the discarded card without paying its mana cost" (CR 608.2g). */
const castDiscarded: P<Steps> = map(seq(opt(lit('you may')), lit('cast the discarded card without paying its mana cost')), ([may]) => [{ op: 'castNow', what: { t: 'result', of: 'discarded' }, free: true, ...(may ? { optional: true as const } : {}) }]);

/** "You may cast the copies": of everything the source has exiled, this effect's own card with it (CR 607.2a, 707.12). */
const copiesOfExiled: P<Steps> = map(seq(opt(word('then')), lit('copy each card exiled with ~'), punct('.'), lit('you may cast'), alt(lit('the copies'), lit('any number of the copies')), lit('without paying their mana costs')), () =>
  [{ op: 'castNow', what: { t: 'linked', key: 'exiled', all: true }, any: true, copy: true, free: true, optional: true }]);

const ONE = { what: 'object' as const, min: 1, max: 1 };
/** "Choose target artifact a player controls and target artifact card in that player's graveyard. If both targets are still legal as this ability resolves, that player simultaneously sacrifices the artifact and returns the artifact card to the battlefield" (CR 601.2c, 608.2b). */
const tradeWithYard: P<Steps> = map(seq(lit('choose target'), filterPhrase, lit('a player controls and target'), filterPhrase, punct('.'), lit('if both targets are still legal as this ability resolves'), punct(','),
  lit('that player simultaneously sacrifices the'), word('artifact', 'creature', 'enchantment', 'land', 'permanent'), lit('and returns the'), word('artifact', 'creature', 'enchantment', 'land', 'permanent'), lit('card to the battlefield')), ([, a, , b]) =>
  (a.plural || b.plural || a.f.controller !== undefined || b.f.controller !== 'thatPlayer' || (a.f.zone ?? 'battlefield') !== 'battlefield' || b.f.zone !== 'graveyard' ? null : [{ op: 'tradeWithYard',
    out: { t: 'target', i: 0, req: { ...ONE, filter: a.f, text: 'target ' + kindWord(a.f) } },
    in: { t: 'target', i: 1, req: { ...ONE, filter: (({ controller: _c, ...f }) => f)(b.f), share: 'yardOf', shareWithPrevious: true, text: 'target ' + kindWord(b.f) + " card in that player's graveyard" } } }]));
const kindWord = (f: ObjectFilter): string => f.types?.[0] ?? 'permanent';

/** "[You may] put any number of land cards that player owns from exile onto the battlefield under your control" (CR 608.2d). */
const takesExiled: P<Steps> = map(seq(opt(lit('you may')), lit('put any number of'), filterPhrase, alt(map(lit('that player owns'), () => 'thatPlayer' as const), map(lit('you own'), () => 'you' as const)), lit('from exile onto the battlefield under your control')), ([, , f, whose]) =>
  (!f.plural || f.f.controller !== undefined || f.f.zone === 'graveyard' ? null : [{ op: 'takeFromExile', whose, filter: sortFilter({ ...f.f, zone: 'exile' }) }]));

/** "If you cast a spell this way, pay life equal to its mana value rather than pay its mana cost" (CR 118.9), after a leave to play cards: text/grammar/effect.ts adds it to that. */
export const lifeForSpell = seq(lit('if you cast a spell this way'), punct(','), opt(word('you')), lit('pay life equal to its mana value rather than'), word('pay', 'paying'), lit('its mana cost'));

/** "That creature" after "exchange control of ~ and target creature. If you do, ..." is what you were given, and that is "it" there (effects/control.ts). */
export const receivedIt = (steps: Steps): Steps => JSON.parse(JSON.stringify(steps).replace(/,"noun":"(?:creature|permanent|artifact|land)"/g, '')) as Steps;

/** "Exchange control of ~ and target creature. If you don't or can't make an exchange, ..." (CR 701.12a). */
export const exchangeAnd = (clause: P<Steps>): P<Steps> => {
  const inner: P<Steps> = map(seq(clause, many(seq(alt(seq(punct(','), opt(word('then', 'and'))), word('and')), clause))), ([a, more]) => [...a, ...more.flatMap((m) => m[1])]);
  return map(seq(lit('exchange control of ~ and'), objectRef, punct('.'), lit("if you don't or can't make an exchange"), punct(','), inner, opt(seq(punct('.'), lit('this ability still resolves if its target becomes illegal')))), ([, b, , , , then, still]) => {
    if (b.t !== 'target' || b.req.what !== 'object' || b.req.max !== 1 || then.some((x) => x.op === 'manual')) return null;
    if (JSON.stringify(then).includes('"t":"target"')) return null;
    return [{ op: 'exchangeControl', a: { t: 'self' }, b, otherwise: { steps: then }, ...(still ? { still: true as const } : {}) }];
  });
};

/** "For as long as that land has a blight counter on it, it loses all land types and abilities and has '{T}: Add {C}.'" (CR 305.7, 611.2b, 613.1). */
export const blighted = (granted: P<unknown>): P<Steps> => map(seq(lit('for as long as that land has'), word('a', 'an'), counterKind, lit('counter on it'), punct(','), lit('it loses all land types and abilities and has'), granted), ([, , kind, , , , abilities]) =>
  [{ op: 'become', what: { t: 'it', noun: 'land' }, dur: `whileCounter:${kind}`, mods: [
    { layer: '4', modify: { k: 'setTypes', supertypes: null, types: null, subtypes: [], landTypes: true } },
    { layer: '6', modify: { k: 'removeAbilities', which: 'all' } },
    { layer: '6', modify: { k: 'addAbilities', abilities: abilities as AbilityIR[] } },
  ] }]);

/**
 * "Copy it. You may choose new targets for the copy. If it's a permanent spell, the copy gains haste and "..."" (CR 707.2, 707.10f): a
 * copy of a permanent spell is made with what it gains, so that the token has it; any other copy is made as it is.
 */
export const copyGains = (granted: P<unknown>): P<Steps> => map(seq(word('copy'), alt(word('it'), lit('that spell')), punct('.'), opt(seq(lit('you may choose new targets for the copy'), punct('.'))), lit("if it's a permanent spell"), punct(','), lit('the copy gains'), granted), ([, , , fresh, , , , abilities]) => {
  const copy = { op: 'copySpell' as const, what: IT, ...(fresh ? { newTargets: true as const } : {}) };
  return [{ op: 'if', cond: { c: 'is', what: IT, filter: { not: { types: ['instant', 'sorcery'] } } }, then: { steps: [{ ...copy, except: [{ k: 'addAbilities', abilities: abilities as AbilityIR[] }] }] }, otherwise: { steps: [copy] } }];
});

/** "Each opponent can't block with more than one creature this combat" (CR 509.1b). */
const fewBlockers: P<Steps> = map(seq(alt(map(lit('each opponent'), () => 'eachOpponent' as const), map(lit('each player'), () => 'eachPlayer' as const)), lit("can't block with more than"), number, word('creature', 'creatures'), alt(map(lit('this combat'), () => 'untilEndOfCombat' as const), map(lit('this turn'), () => 'untilEOT' as const))), ([who, , n, , dur]) =>
  [{ op: 'playerRule', who, rule: { k: 'playerCant', who, what: 'blockMany', limitPerTurn: n }, dur }]);

/** "Choose another target player. ~ deals damage equal to that spell's mana value to the chosen player": another than the one the event is about (CR 115.1). */
const anotherPlayerHit: P<Steps> = map(seq(lit('choose another target player'), punct('.'), lit('~ deals'), alt(map(seq(lit('damage equal to'), quantityPhrase), ([, q]) => q), map(seq(number, word('damage')), ([n]): Quantity => n)), lit('to'), alt(lit('the chosen player'), lit('that player'))), ([, , , n]) =>
  [{ op: 'damage', n, to: { t: 'target', i: 0, req: { what: 'player', players: 'any', notOfEvent: true, min: 1, max: 1, text: 'another target player' } } }]);

/** "For each opponent who does, you gain protection from that player until your next turn" (CR 702.16k): an opponent did when a creature of theirs got the counters. */
const protectedFromEach: P<Steps> = map(seq(lit('for each opponent who does'), punct(','), lit('you gain protection from that player until your next turn')), (): Steps =>
  [{ op: 'if', cond: { c: 'is', what: { t: 'it' }, filter: { types: ['creature'], controller: 'opponent' } }, then: { steps: [{ op: 'playerRule', who: 'you', rule: { k: 'playerCant', who: 'you', what: 'protected', filter: { controller: 'thatPlayer' } }, dur: 'untilYourNextTurn' }] } }]);

/** "Goad each creature that had counters put on it this way"; "If a player does, creatures that player controls can't attack you or planeswalkers you control until your next turn": done for each player in turn, after "each player may put counters on a creature they control". */
export const afterTheirCounters: P<Steps> = alt<P<Steps>[]>(
  protectedFromEach,
  map(alt(lit('goad each creature that had counters put on it this way'), lit('goad each of those creatures')), (): Steps => [{ op: 'goad', what: { t: 'it' } }]),
  map(seq(lit('if a player does'), punct(','), lit("creatures that player controls can't attack you or planeswalkers you control until your next turn")), (): Steps =>
    [{ op: 'if', cond: { c: 'is', what: { t: 'it' }, filter: { types: ['creature'] } }, then: { steps: [{ op: 'combatRule', what: { t: 'each', filter: { types: ['creature'], controller: 'thatPlayer' } }, rule: { k: 'cantAttackYou', walkers: true }, dur: 'untilYourNextTurn' }] } }]),
);
/** Adds them to that; null when what comes before is not that. */
export const withTheirCounters = (last: StepIR, more: Steps): StepIR | null => {
  const may = last.op === 'eachDoes' && last.body.steps.length === 1 ? last.body.steps[0] : undefined;
  if (last.op !== 'eachDoes' || may?.op !== 'may' || may.ifYouDo || may.ifYouDont || may.whenYouDo || may.body.steps.length !== 2 || may.body.steps[0]?.op !== 'chooses' || may.body.steps[1]?.op !== 'counters') return null;
  return { ...last, body: { steps: [{ ...may, body: { steps: [...may.body.steps, ...more] } }] } };
};

/** "You may return it to the battlefield face down under its owner's control. It's a Forest land" (CR 708.2a): what it is for as long as it lies face down. */
const returnsDown: P<Steps> = map(seq(opt(lit('you may')), lit("return it to the battlefield face down under its owner's control"), opt(seq(punct('.'), lit("it's a"), subtype, word('land')))), ([may, , as]): Steps => {
  const move: StepIR = { op: 'move', what: IT, to: 'battlefield', under: 'owner', faceDown: as ? { noCreature: true, types: ['land'], subtypes: [as[2].subtype] } : true };
  return may ? [{ op: 'may', who: 'you', body: { steps: [move] } }] : [move];
});
/** "The next time target creature adapts this turn, it adapts as though it had no +1/+1 counters on it" (CR 701.46). */
const adaptsAgain: P<Steps> = map(seq(lit('the next time'), lazy(() => objectRef), lit('adapts this turn'), punct(','), lit('it adapts as though it had no'), counterKind, lit('counters on it')), ([, what]): Steps => [{ op: 'adaptsFresh', what }]);
const notesMana: P<Steps> = map(lit('note the type of mana spent to pay this activation cost'), (): Steps => [{ op: 'noteMana' }]);
/** "As many times as you choose, you may exile the top card of your library. If the total mana value of the cards exiled this way is 13 or less, you may cast any number of spells from among those cards without paying their mana costs." */
const pushLuck: P<Steps> = map(seq(lit('as many times as you choose'), punct(','), lit('you may exile the top card of your library'), punct('.'), lit('if the total mana value of the cards exiled this way is'), number, lit('or less'), punct(','),
  lit('you may cast any number of spells from among'), alt(lit('those cards'), lit('them')), lit('without paying their mana costs')), ([, , , , , max]) => [{ op: 'exileUpToTotal', max }, { op: 'castNow', what: { t: 'aside' }, free: true, optional: true, any: true }]);
/** "Move any number of counters from among creatures you control onto that creature" (CR 122.5). */
const movedFromAmong: P<Steps> = map(seq(lit('move any number of'), opt(counterKind), word('counters'), lit('from among'), filterPhrase, word('onto'), objectRef), ([, kind, , , f, , to]) => (!f.plural || (f.f.zone ?? 'battlefield') !== 'battlefield' || to.t === 'each' || to.t === 'several' ? null
  : [{ op: 'moveCounters', from: { t: 'each', filter: f.f }, to, ...(kind === undefined ? {} : { kind }), any: true }]));
/** "Look at the top seven cards of your library. Then you may sacrifice a creature. If you do, you may put a creature card with mana value X or less from among those cards onto the battlefield, where X is 1 plus the sacrificed creature's mana value. Put the rest on the bottom of your library in a random order." */
const looksThenGivesUp: P<Steps> = map(seq(lit('look at the top'), number, lit('cards of your library'), punct('.'), lit('then you may sacrifice'), word('a', 'an'), filterPhrase, punct('.'), lit('if you do'), punct(','), lit('you may put'), word('a', 'an'), filterPhrase,
  lit('from among'), alt(lit('those cards'), word('them')), lit('onto the battlefield'), punct(','), lit('where X is'), number, lit("plus the sacrificed creature's mana value"), punct('.'), lit('put the rest on the bottom of your library in a random order')),
  ([, n, , , , , given, , , , , , f, , , , , , more]) => {
    if (given.plural || given.f.zone !== undefined || f.plural || f.f.zone !== undefined || f.f.manaValueX !== '<=') return null;
    const { manaValueX: _x, ...kind } = f.f;
    const under = { to: 'battlefield' as const, rest: 'bottom' as const, random: true as const };
    const dig: StepIR = { op: 'dig', who: 'you', n, take: 1, filter: sortFilter({ ...kind, manaValueVs: { cmp: '<=', n: { minus: [{ stat: 'manaValue', of: { t: 'bound', name: 'sacrificed' } }, -more] } } }), ...under };
    return [{ op: 'look', who: 'you', zone: 'library', n }, { op: 'may', who: 'you', body: { steps: [{ op: 'playerSacrifices', who: 'you', filter: given.f, n: 1 }] }, ifYouDo: { steps: [dig] }, ifYouDont: { steps: [{ op: 'dig', who: 'you', n, take: 0, ...under }] } }];
  });
/** "If that player lost less than 8 life this turn, they lose life equal to the difference" (CR 608.2h). */
const upToLost: P<Steps> = map(seq(lit('if that player lost less than'), number, lit('life this turn'), punct(','), lit('they lose life equal to the difference')), ([, n]) => {
  const lost: Quantity = { happened: 'lifeLost', who: 'thatPlayer' };
  return [{ op: 'if', cond: { c: 'compare', a: lost, cmp: '<', b: n }, then: { steps: [{ op: 'loseLife', who: 'thatPlayer', n: { minus: [n, lost] } }] } }];
});
/** "Until your next turn, each creature attacks each combat if able and attacks a player other than you if able" (CR 508.1d). */
const sentAway: P<Steps> = map(seq(lit('until your next turn'), punct(','), objectRef, lit('(attacks|attack) each combat if able and (attacks|attack) a player other than you if able')), ([, , what]) => (what.t !== 'each' ? null : [{ op: 'rule', what, rule: 'mustAttack', dur: 'untilYourNextTurn', elsewhere: true }]));
/** "Remove a lore counter from each of any number of Sagas you control": chosen as it is done (CR 608.2d). */
const offSome: P<Steps> = map(seq(lit('remove a'), counterKind, lit('counter from each of any number of'), filterPhrase), ([, kind, , f]) => (!f.plural || f.f.controller !== 'you' || f.f.zone !== undefined ? null
  : [{ op: 'chooses', who: 'you', filter: f.f, n: 99, upTo: true }, { op: 'counters', kind, n: 1, on: IT, remove: true }]));
/** "Each player returns all creature cards from their graveyard that weren't put there this way to the battlefield": of what was sacrificed just before (CR 608.2c). */
const returnsOld: P<Steps> = map(seq(opt(word('then')), lit('each player returns all'), filterPhrase, opt(lit('from their graveyard')), lit("that weren't put there this way to the battlefield")), ([, , f, yard]) => (!f.plural || (f.f.zone !== 'graveyard') === (yard === undefined) ? null
  : [{ op: 'move', what: { t: 'each', filter: sortFilter({ ...(({ controller: _c, ...x }) => x)(f.f), zone: 'graveyard', notRef: { t: 'result', of: 'sacrificed' } }) }, to: 'battlefield', under: 'owner' }]));
export const mostClauses: P<Steps>[] = [lazy(() => movedFromAmong), lazy(() => upToLost), lazy(() => sentAway), lazy(() => offSome), lazy(() => returnsOld), lazy(() => ontoAnother), adaptsAgain, notesMana,map(lit('double the value of x'), (): Steps => [{ op: 'doubleX', what: IT }]), atRandom, exiledUnder, castDiscarded, takesExiled, fewBlockers];
/**
 * "Each opponent exiles cards from the top of their library until they exile an instant or sorcery card, then shuffles the rest into
 * their library. You may cast up to X instant and/or sorcery spells from among cards exiled this way without paying their mana costs" (CR 608.2g).
 */
const fromEachLibrary: P<Steps> = map(seq(alt(map(lit('each opponent'), () => 'eachOpponent' as const), map(lit('each player'), () => 'eachPlayer' as const)), lit('exiles cards from the top of their library until they exile'), word('a', 'an'), lazy(() => filterPhrase),
  opt(seq(punct(','), lit('then shuffles the rest into their library'))), punct('.'), lit('you may cast'), alt(map(lit('any number of'), () => null), map(seq(lit('up to'), alt(number, map(word('x'), (): Quantity => ({ x: true })))), ([, n]) => n)),
  alt(map(lit('instant and / or sorcery spells'), (): ObjectFilter => ({ types: ['instant', 'sorcery'] })), map(word('spells'), (): ObjectFilter => ({}))), lit('from among'), alt(lit('those cards'), lit('(the|those) cards exiled this way'), lit('cards exiled this way'), lit('the exiled cards')), lit('without paying their mana costs')),
([who, , , f, rest, , , n, only]) => {
  if (f.plural || f.f.controller !== undefined || f.f.zone !== undefined) return null;
  return [
    { op: 'eachDoes', who, body: { steps: [{ op: 'revealUntil', who: 'thatPlayer', until: f.f, exiles: true, to: 'exile', rest: rest ? 'shuffle' : 'aside' }] } },
    { op: 'castNow', what: { t: 'result', of: 'exiled' }, free: true, optional: true, any: true, ...(n === null ? {} : typeof n === 'number' ? { max: n } : { maxOf: n }), ...(Object.keys(only).length > 0 ? { only } : {}) },
  ];
});
/** "Look at that player's hand. You may cast a spell from among those cards without paying its mana cost" (CR 608.2g, 400.2): the cards are seen while this resolves, by who looks. */
const castFromHand: P<Steps> = map(seq(lit('look at'), alt<P<{ who: PlayerRef }>[]>(map(lit("that player 's hand"), () => ({ who: 'thatPlayer' })), map(lit("that player's hand"), () => ({ who: 'thatPlayer' })), map(lit("target opponent's hand"), () => ({ who: 'targetOpponent' })), map(lit("target player's hand"), () => ({ who: 'targetPlayer' }))), punct('.'),
  lit('you may cast'), word('a', 'an'), lazy(() => filterPhrase), lit('from among'), alt(word('them'), lit('those cards')), lit('without paying its mana cost')), ([, { who }, , , , f]) => {
  const { zone, ...only } = f.f;
  if (f.plural || zone !== 'stack' || only.controller !== undefined || only.onStack !== undefined) return null;
  return [{ op: 'look', who, zone: 'hand', n: 0, by: 'you' }, { op: 'castNow', what: { t: 'aside' }, free: true, optional: true, ...(Object.keys(only).length > 0 ? { only: sortFilter(only) } : {}) }];
});
/**
 * "Search your library for an artifact card. If that card's mana value is less than or equal to the sacrificed artifact's mana value, put it
 * onto the battlefield. If it's greater, you may pay {X}, where X is the difference. If you do, put it onto the battlefield. If you don't, put
 * it into its owner's graveyard. Then shuffle" (CR 701.23, 608.2h): the card is shown, and lies in the library until it is weighed.
 */
const searchedAndWeighed: P<Steps> = map(seq(lit('search your library for'), word('a', 'an'), filterPhrase, punct('.'), lit("if that card's mana value is less than or equal to the sacrificed (artifact's|creature's|permanent's) mana value"), punct(','), lit('put it onto the battlefield'), punct('.'),
  lit("if it's greater"), punct(','), lit('you may pay {x}'), punct(','), lit('where x is the difference'), punct('.'), lit('if you do'), punct(','), lit('put it onto the battlefield'), punct('.'),
  lit("if you don't"), punct(','), lit("put it into its owner's graveyard"), punct('.'), lit('then shuffle')), ([, , f]) => {
  const { zone: _z, ...kind } = f.f;
  if (f.plural || f.f.controller !== undefined) return null;
  const cost = (of: Ref): Quantity => ({ stat: 'manaValue', of });
  const gone: Ref = { t: 'bound', name: 'sacrificed' };
  const put = (to: 'battlefield' | 'graveyard'): StepIR => ({ op: 'move', what: IT, to });
  return [
    { op: 'search', who: 'you', filter: sortFilter(kind), to: 'hand', n: 1, hold: true },
    { op: 'if', cond: { c: 'is', what: IT, filter: { zone: 'library' } }, then: { steps: [
      { op: 'if', cond: { c: 'compare', a: cost(IT), cmp: '<=', b: cost(gone) }, then: { steps: [put('battlefield')] }, otherwise: { steps: [
        { op: 'pay', who: 'you', cost: { mana: [{ kind: 'x' }], parts: [] }, x: { minus: [cost(IT), cost(gone)] }, then: { steps: [put('battlefield')] }, otherwise: { steps: [put('graveyard')] } }] } }] } },
    { op: 'shuffle', who: 'you' },
  ];
});
/** "If a permanent you control would be put into a graveyard from the battlefield this turn, exile it instead. Return it to the battlefield under its owner's control at the beginning of the next end step" (CR 614.1a, 603.7). */
const exiledForNow: P<Steps> = map(seq(word('if'), word('a', 'an'), filterPhrase, lit('would be put into a graveyard from the battlefield this turn'), punct(','), lit('exile it instead'), punct('.'), lit("return it to the battlefield under its owner's control at the beginning of the next end step")), ([, , f]) =>
  (f.plural || (f.f.zone ?? 'battlefield') !== 'battlefield' ? null : [{ op: 'replace', rep: { event: 'zoneChange', match: { what: sortFilter({ ...f.f, zone: 'battlefield' }), from: ['battlefield'], to: ['graveyard'] }, apply: { k: 'moveInstead', to: 'exile', back: true } }, dur: 'untilEOT' }]));

/** "Attach ~ to another one of your opponents chosen at random" (CR 701.3): said after a sentence about the player it is on. */
const ontoAnother: P<Steps> = map(seq(lit('attach ~ to another'), alt(lit('one of your opponents'), lit('opponent')), lit('chosen at random')), () =>
  [{ op: 'choosePlayer', from: 'opponent', random: true, another: true }, { op: 'attach', what: { t: 'self' }, to: { t: 'player', p: 'thatPlayer' } }]);

/** "For each opponent, you may cast up to one target instant or sorcery card from that player's graveyard without paying its mana cost" (CR 115.1, 608.2g). */
const castOfEach: P<Steps> = map(seq(lit('for each opponent'), punct(','), lit('you may cast up to one target'), filterPhrase, lit('without paying its mana cost'), opt(seq(punct('.'), lit('if a spell cast this way would be put into a graveyard'), punct(','), lit('exile it instead')))), ([, , , f, , exile]): Steps | null =>
  (f.plural || f.f.zone !== 'graveyard' || f.f.controller !== 'thatPlayer' ? null : [{ op: 'castNow', what: { t: 'target', i: 0, req: { what: 'object', filter: { ...f.f, controller: 'opponent' }, min: 0, max: 1, onePer: 'opponent', text: 'up to one target ' + (f.f.types ?? ['card']).join(' or ') + (f.f.types ? ' card' : '') + " from that player's graveyard (for each opponent)" } }, any: true, optional: true, free: true, ...(exile ? { exile: true as const } : {}) }]));
export const mostAcross: P<Steps> = alt(laterAcross, looksThenGivesUp, pushLuck, searchedAndWeighed, exiledForNow, castOfEach, returnsDown, fromEachLibrary, castFromHand,millsThenDigs, untilTwoAlike, drawnPaidFor, copiesOfExiled, tradeWithYard, anotherPlayerHit);
