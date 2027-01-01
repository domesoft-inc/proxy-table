// Conditions one to five cards ask, and instructions that hang on what their own target is ("counter target spell if no mana was spent to cast it").
import type { ConditionIR, ObjectFilter, Quantity, Ref, StepIR } from '../../ir.js';
import type { P } from './kit.js';
import { alt, lazy, lit, map, number, opt, seq, word } from './kit.js';
import { filterPhrase, sortFilter } from './filter.js';
import { targetReq } from './target.js';
import { THAT_ONE } from './thisWay.js';
import { colorWord } from './vocab.js';

const atLeast = (a: Quantity, b: Quantity): ConditionIR => ({ c: 'compare', a, cmp: '>=', b });
/** A kind of permanents, anybody's; null when the words are of another zone. */
const onBoard = (f: ObjectFilter): ObjectFilter | null => (f.zone !== undefined && f.zone !== 'battlefield' ? null : sortFilter({ ...f, zone: 'battlefield' }));

/** "There's another creature on the battlefield", "an enchantment is on the battlefield". */
const somewhere: P<ConditionIR> = alt<P<ConditionIR>[]>(
  map(seq(alt(lit("there's"), lit('there is')), alt(word('a', 'an'), word('another')), filterPhrase, opt(lit('on the battlefield'))), ([, a, f, there]) => {
    const of = f.plural || (there === undefined && f.f.zone !== 'battlefield') ? null : onBoard(a === 'another' ? { ...f.f, other: true } : f.f);
    return of && atLeast({ count: of }, 1);
  }),
  map(seq(word('a', 'an'), filterPhrase, alt(lit('is on the battlefield'))), ([, f]) => { const of = f.plural ? null : onBoard(f.f); return of && atLeast({ count: of }, 1); }),
);

const BASICS = ['Plains', 'Island', 'Swamp', 'Mountain', 'Forest'] as const;
/** One land may be of several types, one creature of several colors (CR 305.6, 105.2). */
const eachBasic: ConditionIR = { c: 'all', conds: BASICS.map((t): ConditionIR => ({ c: 'controls', filter: { types: ['land'], subtypes: [t] } })) };
const creatureOfEachColor: ConditionIR = { c: 'all', conds: (['W', 'U', 'B', 'R', 'G'] as const).map((color): ConditionIR => ({ c: 'controls', filter: { types: ['creature'], colors: [color] } })) };

/** Cards in exile: whose they are is who owns them (CR 109.5). */
const ownsInExile: P<ConditionIR> = map(seq(alt(map(lit('an opponent owns'), () => 'opponent' as const), map(lit('you own'), () => 'you' as const)), alt(map(seq(word('a'), word('card'), lit('in exile'), opt(lit('that has an adventure'))), ([, , , adv]): ObjectFilter => (adv ? { trait: { adventure: true } } : {})))), ([controller, f]) =>
  atLeast({ count: sortFilter({ ...f, zone: 'exile', controller }) }, 1));

/** Of the player ~ attacks (CR 508.5). */
const ofDefending: P<ConditionIR> = alt<P<ConditionIR>[]>(
  map(lit('defending player is the monarch'), () => ({ c: 'forPlayer' as const, who: 'defendingPlayer' as const, cond: { c: 'playerIs' as const, as: 'monarch' as const } })),
  map(seq(lit('defending player controls the most'), filterPhrase, lit('or is tied for the most')), ([, f]) => {
    const mine: Quantity = { count: { ...f.f, controller: 'thatPlayer' } };
    return !f.plural || f.f.controller !== undefined ? null : { c: 'forPlayer' as const, who: 'defendingPlayer' as const, cond: atLeast(mine, { othersMost: mine }) };
  }),
);

/** Those that begin as "you control a creature" does: read before it (condition.ts). */
export const tailHeld: P<ConditionIR> = alt<P<ConditionIR>[]>(
  map(seq(lit('you control a land of each basic land type'), opt(lit('and a creature of each color'))), ([, also]) => (also ? { c: 'all' as const, conds: [eachBasic, creatureOfEachColor] } : eachBasic)),
  map(lit('you control a creature of each color'), () => creatureOfEachColor),
  map(seq(lit('you control'), alt(map(seq(lit('at least'), number), ([, n]) => n), map(seq(number, opt(lit('or more'))), ([n]) => n)), filterPhrase, lit('that share a creature type')), ([, n, f]) =>
    (f.plural && f.f.controller === undefined ? atLeast({ mostOfOneType: { ...f.f, controller: 'you' } }, n) : null)),
);

export const tailConditions: P<ConditionIR> = alt<P<ConditionIR>[]>(
  somewhere, ownsInExile, ofDefending,
  map(lit("it's your end step"), () => ({ c: 'endStep' as const, whose: 'your' as const })),
  // "Whenever you play a land or cast a spell, if it shares a card type with the exiled card" (CR 607.2a).
  map(lit('it shares a card type with the exiled card'), () => ({ c: 'is' as const, what: { t: 'it' as const }, filter: { typeOfExiled: true as const } })),
  map(lit('an opponent is poisoned'), () => ({ c: 'opponentPoisoned' as const, poison: 1 })),   // CR 122.1f
  map(seq(lit('there are'), number, lit('or more different kinds of counters among'), filterPhrase), ([, n, , f]) => { const of = f.plural ? onBoard(f.f) : null; return of && atLeast({ countersAmong: of, kind: '**' }, n); }),
  map(seq(lit('there are'), number, lit('or more card types among cards exiled with ~')), ([, n]) => atLeast({ kindsAmong: { linkedTo: 'exiled', zone: 'exile' }, kind: 'cardType' }, n)),
  map(seq(number, lit('or more creatures are blocking'), alt(lit('~'), word('it'))), ([n]) => atLeast({ count: { types: ['creature'], blocking: true, inCombatWith: { t: 'self' } } }, n)),
  map(seq(alt(lit('that player has exactly'), lit('they have exactly')), number, word('life')), ([, n]) => ({ c: 'compare' as const, a: { lifeOf: 'thatPlayer' as const }, cmp: '=' as const, b: n })),
  map(seq(alt(lit("you've cast another"), lit('you have cast another')), colorWord, lit('spell this turn')), ([, color]) => atLeast({ turned: 'cast', filter: { colors: [color] }, who: 'you', butIt: 'self' }, 1)),
  map(seq(alt(lit("you've cast another"), lit('you have cast another')), filterPhrase, lit('this turn')), ([, { f: { zone, ...f }, plural }]) =>
    (plural || f.controller !== undefined || (zone !== undefined && zone !== 'stack') ? null : atLeast({ turned: 'cast', filter: f, who: 'you', butIt: 'self' }, 1))),
);

/** What is asked of the target itself; it is that reference, chosen once (CR 115.1, 608.2c). */
const ofTarget: P<(it: Ref) => ConditionIR> = alt<P<(it: Ref) => ConditionIR>[]>(
  map(lit('no mana was spent to cast it'), () => (what) => ({ c: 'is', what, filter: { noManaSpent: true } })),
  // (Asked as the instruction is carried out: as the target is chosen nothing has been discarded yet, CR 601.2c, 601.2h.)
  map(lit("it has the same mana value as the discarded card"), () => (what) => ({ c: 'is', what, filter: { manaValueVs: { cmp: '=', n: { result: 'discarded', by: 'manaValue', filter: { name: THAT_ONE } } } } })),
  map(seq(lit('it shares a color with a'), filterPhrase), ([, f]) => (f.plural || (f.f.zone ?? 'battlefield') !== 'battlefield' ? null : (what) => ({ c: 'is', what, filter: { trait: { colorWith: f.f } } }))),
  map(seq(lit('it has the'), word('greatest', 'least'), word('power'), lit('or is tied for'), word('greatest', 'least'), word('power'), lit('among creatures on the battlefield')), ([, a, , , b]) => (a !== b ? null : (what) =>
    ({ c: 'is', what, filter: { trait: { most: { stat: 'power', ...(a === 'least' ? { least: true } : {}) } } } }))),
  map(seq(lit('you control more'), filterPhrase, alt(lit("than that spell's controller"), lit("than that creature's controller"), lit('than its controller'))), ([, f]) => (!f.plural || f.f.controller !== undefined ? null : (of) =>
    ({ c: 'compare', a: { count: { ...f.f, controller: 'you' } }, cmp: '>', b: { count: f.f, of } }))),
);

const verb: P<(what: Ref) => StepIR> = alt<P<(what: Ref) => StepIR>[]>(
  map(word('counter'), () => (what) => ({ op: 'counter', what })), map(word('destroy'), () => (what) => ({ op: 'destroy', what })), map(word('exile'), () => (what) => ({ op: 'exile', what })),
);

export const tailClauses: P<StepIR[]>[] = [
  map(seq(verb, targetReq, word('if'), lazy(() => ofTarget)), ([act, req, , cond]) => {
    const it: Ref = { t: 'it' };
    // Aimed at first, so that it is one target however often it is spoken of.
    return req.max !== 1 ? null : [{ op: 'aim', what: { t: 'target', i: 0, req } }, { op: 'if', cond: cond(it), then: { steps: [act(it)] } }];
  }),
];
