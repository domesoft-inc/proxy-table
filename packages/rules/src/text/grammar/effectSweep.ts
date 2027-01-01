// Whole instructions of one or two spells that have nothing else left to read: what becomes of the permanent whose ability is countered, creatures of no common type.
import type { CostIR, ObjectFilter, Ref, StepIR } from '../../ir.js';
import type { P } from './kit.js';
import { alt, lit, map, number, opt, punct, seq, word } from './kit.js';
import { colorWord } from './vocab.js';
import { EXILED_FOR_COST } from '../../ir.js';
import { manaRun } from './cost.js';
import { filterPhrase, sortFilter } from './filter.js';
import { target } from './target.js';

type Steps = StepIR[];
type Aimed = Extract<Ref, { t: 'target' }>;
const dot = punct('.');
const comma = punct(',');
const aimAt = (text: string, filter: ObjectFilter): Aimed => ({ t: 'target', i: 0, req: { what: 'object', filter: sortFilter({ ...filter, zone: 'stack' }), min: 1, max: 1, text } });

const player = (text: string, players: 'any' | 'opponent'): Aimed => ({ t: 'target', i: 0, req: { what: 'player', players, min: 1, max: 1, text } });

/** (The plain one is laterPlayed.ts's.) "Counter target spell or ability an opponent controls that targets a land you control. If a permanent's ability is countered this way, destroy that permanent" (CR 113.7a, 602.5, 701.6a). */
const counterAbility: P<Steps> = alt<P<Steps>[]>(
  map(seq(lit('counter target spell or ability an opponent controls that targets a land you control'), dot, lit("if a permanent's ability is countered this way"), comma, lit('destroy that permanent')), (): Steps =>
    [{ op: 'counter', what: aimAt('target spell or ability an opponent controls that targets a land you control', { controller: 'opponent', onStack: ['spell', 'activated', 'triggered'], targets: { types: ['land'], controller: 'you' } }), source: 'destroy' }]),
  map(seq(lit('counter target activated ability from an artifact'), comma, word('creature'), comma, word('enchantment'), comma, lit('or land'), dot, lit("that permanent's activated abilities can't be activated this turn")), (): Steps =>
    [{ op: 'counter', what: aimAt('target activated ability from an artifact, creature, enchantment, or land', { onStack: ['activated'], fromSource: { types: ['artifact', 'creature', 'enchantment', 'land'] } }), source: 'cantActivate' }]),
  // "... from an artifact source and destroy that artifact if it's on the battlefield".
  map(lit("counter target activated ability from an artifact source and destroy that artifact if it's on the battlefield"), (): Steps =>
    [{ op: 'counter', what: aimAt('target activated ability from an artifact source', { onStack: ['activated'], fromSource: { types: ['artifact'] } }), source: 'destroy' }]),
);

/** "Choose two target creatures that share no creature types. Those creatures fight each other" (CR 701.14a). */
const strangersFight: P<Steps> = map(seq(lit('choose two target creatures that share no creature types'), dot, lit('those creatures fight each other')), (): Steps => [
  { op: 'aim', what: { t: 'target', i: 0, req: { what: 'object', filter: { types: ['creature'] }, min: 2, max: 2, text: 'two target creatures that share no creature types', apartBy: 'creatureType' } } },
  { op: 'fight', a: { t: 'it' }, b: { t: 'it' }, pair: true },
]);

/** "Target player chooses a card in their hand and discards the rest" (CR 701.9b): all but one, of their choice. */
const keepOneCard: P<Steps> = map(lit('target player chooses a card in their hand and discards the rest'), (): Steps =>
  [{ op: 'eachDoes', who: 'targetPlayer', whoRef: player('target player', 'any'), body: { steps: [{ op: 'discard', who: 'thatPlayer', n: { minus: [{ cards: 'hand', of: 'thatPlayer' }, 1] } }] } }]);

/** "~ deals damage to target creature equal to the number of creatures you control in excess of the number of creatures target opponent controls" (CR 107.1b): none when there is no excess. */
const inExcess: P<Steps> = map(seq(lit('~ deals damage to'), target, lit('equal to the number of'), filterPhrase, lit('in excess of the number of'), filterPhrase, lit('target opponent controls')), ([, to, , mine, , theirs]): Steps | null =>
  (!mine.plural || !theirs.plural || mine.f.controller !== 'you' || theirs.f.controller !== undefined ? null
    : [{ op: 'damage', to, n: { minus: [{ count: mine.f }, { count: theirs.f, of: player('target opponent', 'opponent') }] } }]));

/** "For each five counters removed this way, take an extra turn after this one", "draw a card for each five ..." (CR 107.1a): of a cost that took them all, its X. */
const turnPerSo: P<Steps> = map(seq(lit('for each'), number, lit('counters removed this way'), comma, lit('take an extra turn after this one')), ([, parts]): Steps | null =>
  (parts < 2 ? null : [{ op: 'extraTurn', who: 'you', n: { half: { x: true }, parts } }]));

const IT: Ref = { t: 'it' };
const payOrSo = (what: ObjectFilter, who: 'eachPlayer' | 'ownerOfIt', cost: CostIR, otherwise: StepIR): Steps =>
  [{ op: 'eachOne', what: { t: 'each', filter: what }, body: { steps: [{ op: 'pay', who, cost, otherwise: { steps: [otherwise] } }] } }];
/** "For each land, destroy that land unless any player pays 1 life", "for each Spirit, return it to its owner's hand unless that player pays {3}" (CR 118.12a): asked about one after the other, each with a payment of its own. */
const eachUnlessPaid: P<Steps> = alt<P<Steps>[]>(
  map(seq(lit('for each'), filterPhrase, comma, lit('destroy that'), word('land', 'creature', 'artifact', 'enchantment', 'permanent'), lit('unless any player pays'), number, word('life')), ([, f, , , , , n]): Steps | null =>
    (f.plural || (f.f.zone ?? 'battlefield') !== 'battlefield' ? null : payOrSo(f.f, 'eachPlayer', { parts: [{ k: 'life', n }] }, { op: 'destroy', what: IT }))),
  map(seq(lit('for each'), filterPhrase, comma, lit("return it to its owner's hand unless that player pays"), manaRun), ([, f, , , mana]): Steps | null =>
    (f.plural || (f.f.zone ?? 'battlefield') !== 'battlefield' || mana.some((m) => m.kind === 'x') ? null : payOrSo(f.f, 'ownerOfIt', { mana, parts: [] }, { op: 'returnToHand', what: IT }))),
);

/** "Prevent the next 1 damage that would be dealt by ~ this turn" (CR 615.7), "prevent all damage that would be dealt to ~ by target creature this turn" (CR 609.7). */
const preventFrom: P<Steps> = alt<P<Steps>[]>(
  map(seq(lit('prevent the next'), number, lit('damage that would be dealt by ~ this turn')), ([, n]): Steps => [{ op: 'prevent', n, side: 'by', what: { t: 'self' } }]),
  map(seq(lit('prevent all'), opt(word('combat')), lit('damage that would be dealt to ~ by'), target, lit('this turn')), ([, combat, , from]): Steps | null =>
    (from.t !== 'target' || from.req.what !== 'object' || (from.req.filter?.zone ?? 'battlefield') !== 'battlefield' ? null : [{ op: 'prevent', ...(combat ? { combat: true as const } : {}), side: 'to', what: { t: 'self' }, from }])),
);

/** "~ deals half X damage, rounded down, to any target, and half X damage, rounded up, to you" (CR 107.1a): dealt at once. */
const halves: P<Steps> = map(seq(lit('~ deals half x damage'), comma, lit('rounded down'), comma, word('to'), target, comma, lit('and half x damage'), comma, lit('rounded up'), comma, lit('to you')), ([, , , , , to]): Steps =>
  [{ op: 'damage', n: { half: { x: true } }, to, withNext: true }, { op: 'damage', n: { half: { x: true }, up: true }, to: { t: 'player', p: 'you' } }]);

const creatureTarget = (text: string, filter: ObjectFilter = { types: ['creature'] }): Aimed => ({ t: 'target', i: 0, req: { what: 'object', filter, min: 1, max: 1, text } });
/** "Destroy target creature unless its controller pays life equal to its toughness. A creature destroyed this way can't be regenerated" (CR 118.12a, 701.19c). */
const lifeForToughness: P<Steps> = map(seq(lit('destroy target creature unless its controller pays life equal to its'), word('toughness', 'power'), dot, lit("a creature destroyed this way can't be regenerated")), ([, stat]): Steps => [
  { op: 'aim', what: creatureTarget('target creature') },
  { op: 'pay', who: 'controllerOfIt', cost: { parts: [{ k: 'life', n: { stat: stat as 'toughness' | 'power', of: IT } }] }, otherwise: { steps: [{ op: 'regenerate', what: IT, cant: true }, { op: 'destroy', what: IT }] } },
]);

/** "Destroy target nonland permanent if another permanent with the same name is on the battlefield" (CR 201.2a, 608.2c): asked as it resolves. */
const ifNamesake: P<Steps> = map(seq(lit('destroy'), target, lit('if another permanent with the same name is on the battlefield')), ([, what]): Steps | null =>
  (what.t !== 'target' || what.req.what !== 'object' || what.req.max !== 1 || (what.req.filter?.zone ?? 'battlefield') !== 'battlefield' ? null : [{ op: 'aim', what },
    { op: 'if', cond: { c: 'compare', a: { count: { zone: 'battlefield', sharesNameWith: IT, notRef: IT } }, cmp: '>=', b: 1 }, then: { steps: [{ op: 'destroy', what: IT }] } }]));

/** "... equal to the number of red mana symbols in the sacrificed creature's mana cost" (CR 107.4, 608.2h). */
const symbolsGiven: P<Steps> = map(seq(lit('~ deals damage to'), target, lit('equal to the number of'), colorWord, lit("mana symbols in the sacrificed creature's mana cost")), ([, to, , color]): Steps =>
  [{ op: 'damage', to, n: { symbols: color, of: { t: 'bound', name: 'sacrificed' } } }]);

/** "Radiance — Prevent the next 1 damage that would be dealt to target creature and each other creature that shares a color with it this turn" (CR 105.2, 615.7): a shield for each. */
const sharedShields: P<Steps> = map(seq(lit('prevent the next'), number, lit('damage that would be dealt to target creature and each other creature that shares a color with it this turn')), ([, n]): Steps =>
  [{ op: 'prevent', n, side: 'to', what: { ...creatureTarget('target creature'), alike: { types: ['creature'] }, share: 'color' }, apiece: true }]);

/** "Each player shuffles their hand, graveyard, and all permanents they own into their library" (CR 701.24a): all of it at the same time, as one instruction (CR 608.2c). */
const allOfIt: P<Steps> = map(lit('each player shuffles their hand , graveyard , and all permanents they own into their library'), (): Steps => [
  { op: 'move', what: { t: 'several', of: [{ t: 'each', filter: { zone: 'hand' } }, { t: 'each', filter: { zone: 'graveyard' } }, { t: 'each', filter: {} }] }, to: 'library' }, { op: 'shuffle', who: 'eachPlayer' }]);

/** "Return target card from your graveyard to your hand if it shares a card type with the card exiled this way" (CR 205.2a): the card its cost exiled. */
const sharesWithPaid: P<Steps> = map(lit('return target card from your graveyard to your hand if it shares a card type with the card exiled this way'), (): Steps => [
  { op: 'aim', what: creatureTarget('target card from your graveyard', { controller: 'you', zone: 'graveyard' }) },
  { op: 'if', cond: { c: 'is', what: IT, filter: { zone: 'graveyard', sharesTypeWith: { t: 'bound', name: EXILED_FOR_COST }, cardTypes: true } }, then: { steps: [{ op: 'returnToHand', what: IT }] } }]);

/** "Destroy target artifact if its mana value is equal to the amount of unspent mana you have" (CR 106.4, 202.3). */
const byUnspent: P<Steps> = map(seq(lit('destroy'), target, lit('if its mana value is equal to the amount of unspent mana you have')), ([, what]): Steps | null =>
  (what.t !== 'target' || what.req.what !== 'object' || what.req.max !== 1 ? null : [{ op: 'aim', what },
    { op: 'if', cond: { c: 'compare', a: { stat: 'manaValue', of: IT }, cmp: '=', b: { unspentMana: 'you' } }, then: { steps: [{ op: 'destroy', what: IT }] } }]));

/** "Prevent the next 1 damage that would be dealt to any target this turn. If it's a green creature, prevent the next 2 damage instead" (CR 608.2c, 615.7): the one shield for whatever it is, and what is more for such a one. */
const moreForSome: P<Steps> = map(seq(lit('prevent the next'), number, lit('damage that would be dealt to'), target, lit('this turn'), dot, lit("if it's"), word('a', 'an'), filterPhrase, comma, lit('prevent the next'), number, lit('damage instead')), ([, n, , what, , , , , f, , , more]): Steps | null =>
  (what.t !== 'target' || what.req.max !== 1 || more <= n || f.plural || (f.f.zone ?? 'battlefield') !== 'battlefield' ? null : [{ op: 'prevent', n, side: 'to', what },
    { op: 'if', cond: { c: 'is', what: IT, filter: f.f }, then: { steps: [{ op: 'prevent', n: more - n, side: 'to', what: IT }] } }]));

/** "Until end of turn, if you would put one or more +1/+1 counters on a creature you control, put that many plus one +1/+1 counters on it instead" (CR 611.2a, 614.1a). */
const countersForNow: P<Steps> = map(seq(lit('until end of turn'), comma, lit('if you would put one or more +1/+1 counters on a creature you control'), comma, lit('put that many plus one +1/+1 counters on it instead')), (): Steps =>
  [{ op: 'replace', rep: { event: 'counters', match: { what: { types: ['creature'], controller: 'you' }, counter: '+1/+1', by: 'you' }, apply: { k: 'change', by: 1 } }, dur: 'untilEOT' }]);

export const wholeSweep: P<Steps> = alt<P<Steps>[]>(sharesWithPaid, byUnspent, moreForSome, countersForNow, lifeForToughness, ifNamesake, symbolsGiven, sharedShields, allOfIt, eachUnlessPaid, preventFrom, halves, counterAbility, strangersFight, keepOneCard, inExcess, turnPerSo);
