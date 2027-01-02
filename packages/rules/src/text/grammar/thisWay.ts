// "This way": what an earlier instruction of the same effect really did (CR 608.2c). "For each
// creature sacrificed this way", "the life gained this way", "if an artifact was destroyed this
// way", "return a creature card discarded this way to the battlefield". The reader only writes down
// what is said; settleThisWay (after the targets are numbered) keeps a phrase only where exactly one
// earlier instruction can be meant, and leaves the words by hand anywhere else.
import type { AbilityIR, Comparison, ConditionIR, CostIR, EffectIR, ObjectFilter, PlayerRef, Quantity, Ref, ResultAmount, ResultOf, StepIR, TriggerIR } from '../../ir.js';
import { countsMoved } from '../../ir.js';
import type { P } from './kit.js';
import { alt, lazy, lit, map, number, opt, seq, punct, word } from './kit.js';
import { equalTo } from './quantity.js';
import { lex } from '../lexer.js';
import { filterPhrase, sortFilter } from './filter.js';
import { counterKind } from './counterWords.js';

type Steps = StepIR[];

const THIS_WAY = alt(lit('this way'), lit('in this way'));

/** The past participle that says what was done. */
const done: P<ResultOf> = alt<P<ResultOf>[]>(
  map(word('destroyed'), () => 'destroyed' as const), map(word('sacrificed'), () => 'sacrificed' as const),
  map(word('discarded'), () => 'discarded' as const), map(word('countered'), () => 'countered' as const),
  map(word('exiled'), () => 'exiled' as const), map(word('milled'), () => 'milled' as const),
  map(word('revealed'), () => 'revealed' as const),
  // Of permanents: from the battlefield (CR 700.4); a card milled or discarded is said so.
  map(alt(lit('put into a graveyard'), lit('that died')), () => 'died' as const),
  map(word('untapped'), () => 'untapped' as const), map(word('tapped'), () => 'tapped' as const), map(word('goaded'), () => 'goaded' as const),
  map(seq(word('returned'), opt(alt(lit("to its owner's hand"), lit("to their owners' hands"), lit("to their owner's hand"), lit('to your hand')))), () => 'returned' as const),
);

/** What "you" did, in the active voice: "you discarded", "you sacrifice". */
const youDid: P<ResultOf> = alt<P<ResultOf>[]>(
  map(word('discard', 'discarded'), () => 'discarded' as const), map(word('sacrifice', 'sacrificed'), () => 'sacrificed' as const),
  map(word('destroy', 'destroyed'), () => 'destroyed' as const), map(word('exile', 'exiled'), () => 'exiled' as const),
  map(word('counter', 'countered'), () => 'countered' as const), map(word('mill', 'milled'), () => 'milled' as const),
);

/** The thing spoken of: "creature", "nonland cards", or a bare "card", "permanent", "spell" (anything). */
const noun: P<{ f?: ObjectFilter; plural: boolean }> = alt<P<{ f?: ObjectFilter; plural: boolean }>[]>(
  map(filterPhrase, (r) => {
    // As it was (CR 608.2i): the zone a noun implies is no part of it, and whose it was is not asked.
    const { zone: _z, ...rest } = r.f;
    if (rest.controller !== undefined) return null;
    return Object.keys(rest).length === 0 ? { plural: r.plural } : { f: sortFilter(rest), plural: r.plural };
  }),
  map(word('card', 'permanent', 'spell'), () => ({ plural: false })),
  map(word('cards', 'permanents', 'spells'), () => ({ plural: true })),
);
const withFilter = <T extends object>(o: T, f: ObjectFilter | undefined): T & { filter?: ObjectFilter } => (f ? { ...o, filter: f } : o);

/** "creatures you controlled that were destroyed this way": whose they were as it happened (CR 608.2h). */
const whoseWas: P<'you' | 'thatPlayer'> = map(seq(alt(map(word('you'), () => 'you' as const), map(alt(word('they'), lit('that player')), () => 'thatPlayer' as const)), lit('controlled that (was|were)')), ([w]) => w);
const nounWhose: P<{ f?: ObjectFilter; plural: boolean }> = map(seq(noun, opt(whoseWas)), ([n, w]) => (w === undefined ? n : { plural: n.plural, f: sortFilter({ ...(n.f ?? {}), controller: w }) }));

/** "cards they discarded this way", "nonland cards you discarded this way": what that one player did it to (CR 608.2h). */
const theyDid: P<{ f: ObjectFilter; plural: boolean; of: ResultOf }> = map(seq(noun, alt(map(word('you'), () => 'you' as const), map(alt(word('they'), lit('that player')), () => 'thatPlayer' as const)), word('discarded', 'sacrificed'), THIS_WAY), ([n, w, of]) =>
  ({ plural: n.plural, of: of as ResultOf, f: sortFilter({ ...(n.f ?? {}), controller: w }) }));

/** "green card in it", "Forest and green card in it", after "reveals their hand": cards of the hand just revealed (settleThisWay keeps it to that). */
const inThatHand: P<ObjectFilter> = map(seq(noun, opt(seq(word('and'), noun)), alt(lit('in it'), lit('in their hand'), lit("in that player's hand"))), ([a, more]) => {
  if (!a.f || (more !== undefined && !more[1].f)) return null;
  return more === undefined ? a.f : { anyOf: [a.f, more[1].f as ObjectFilter] };
});

/** "creature card put into a graveyard this way", "cards put into their graveyard this way": cards, so milled where the text has a mill before it (settleThisWay), and there. */
type There = { f?: ObjectFilter; plural: boolean; yard: 'a' | 'their' | 'your' };
const milledThere: P<There> = (t, i, c) => {
  const r = noun(t, i, c);
  const last = r && t[r.i - 1];
  const put = r && last?.k === 'word' && (last.w === 'card' || last.w === 'cards') ? putThere(t, r.i, c) : null;
  return r && put ? { v: { ...r.v, yard: put.v }, i: put.i } : null;
};
const putThere: P<There['yard']> = map(seq(lit('put into'), word('a', 'their', 'your'), word('graveyard'), THIS_WAY), ([, whose]) => whose as There['yard']);
/** (Whose graveyard it was is settled once it is known who did it: settleThisWay.) */
const milled = ({ f, yard }: There): Quantity => withFilter({ result: 'milled' as const, inYard: yard === 'your' ? 'yours' as const : yard === 'their' ? 'theirs' as const : true as const }, f);
/** What "you drew": of all the cards drawn your own (CR 121.1). */
const OWN_DRAWS: Quantity = { result: 'drawn', filter: { controller: 'you' } };

/** "for each creature sacrificed this way", "for each counter removed this way": hooked into quantity.ts forEach. */
export const forEachThisWay: P<Quantity> = alt<P<Quantity>[]>(
  map(seq(lit('for each'), milledThere), ([, n]) => (n.plural ? null : milled(n))),
  map(seq(lit('for each'), nounWhose, done, THIS_WAY), ([, n, of]) => (n.plural ? null : withFilter({ result: of }, n.f))),
  map(seq(lit('for each'), theyDid), ([, n]) => (n.plural ? null : { result: n.of, filter: n.f })),
  map(seq(lit('for each'), inThatHand), ([, filter]) => ({ result: 'revealed' as const, filter })),
  map(seq(lit('for each card type among'), noun, done, THIS_WAY), ([, n, of]) => (n.plural ? { ...withFilter({ result: of }, n.f), types: true as const } : null)),
  // "For each card drawn this way", "for each card (you) put into your hand this way", "for each card shuffled into your library this way".
  map(lit('for each card drawn this way'), () => ({ result: 'drawn' as const })),
  map(lit('for each card you drew this way'), () => OWN_DRAWS),
  map(seq(lit('for each'), noun, opt(word('you')), lit('put into your hand'), THIS_WAY), ([, n]) => (n.plural ? null : withFilter({ result: 'returned' as const }, n.f))),
  map(seq(lit('for each'), noun, lit('shuffled into your library'), THIS_WAY), ([, n]) => (n.plural ? null : withFilter({ result: 'tucked' as const }, n.f))),
  map(lit('for each player who drew a card this way'), () => ({ result: 'drew' as const })),
  map(seq(lit('for each'), opt(counterKind), lit('counter removed'), THIS_WAY), ([, kind]) => removedOf(kind)),
  map(seq(lit('for each 1 life'), opt(word('you')), word('gained'), THIS_WAY), () => ({ result: 'lifeGained' as const })),
  map(seq(lit('for each 1 life'), word('lost'), THIS_WAY), () => ({ result: 'lifeLost' as const })),
  map(seq(lit('for each 1 damage dealt'), THIS_WAY), () => ({ result: 'damage' as const })),
  map(seq(lit('for each creature dealt damage'), THIS_WAY), () => ({ result: 'damaged' as const })),
);

/** Placeholders in a filter's name, taken out again by settleThisWay: the one object the instruction before acted on; the delayed "dies this turn". */
export const THAT_ONE = ' that one';
const DIES_THIS_TURN = ' dies this turn';
/** ... and the kind of counter said, which has to be the one kind the removal takes: the engine keeps one number for all kinds. */
const OF_KIND = ' counters of kind ';
const removedOf = (kind: string | undefined): Quantity => ({ result: 'countersRemoved' as const, ...(kind === undefined ? {} : { filter: { name: OF_KIND + kind } }) });
const kindRemoved = (s: StepIR | undefined): string | undefined => (s?.op === 'counters' ? (s.kinds ? undefined : s.kind) : s?.op === 'takeCounters' ? s.kind : undefined);
const statWord: P<'power' | 'toughness' | 'manaValue'> = alt(map(word('power'), () => 'power' as const), map(word('toughness'), () => 'toughness' as const), map(lit('mana value'), () => 'manaValue' as const));
const amountOf = opt(alt(lit('the amount of'), lit('the total'), word('the')));
/** "the discarded card", "the milled card": the one thing the instruction before, or the cost, did that to (CR 608.2h). (What was sacrificed is asked for in quantity.ts, what was exiled in namedTokens.ts.) */
const givenKind: P<'discarded' | 'milled' | 'revealed' | 'beheld'> = map(word('discarded', 'milled', 'revealed', 'beheld'), (w) => w as 'discarded' | 'milled' | 'revealed' | 'beheld');
const givenStat: P<Quantity> = alt<P<Quantity>[]>(
  map(seq(word('the'), givenKind, word("card's"), statWord), ([, of, , by]) => ({ result: of, by, filter: { name: THAT_ONE } })),
  map(seq(word('the'), statWord, lit('of the'), givenKind, word('card')), ([, by, , of]) => ({ result: of, by, filter: { name: THAT_ONE } })),
);
/** "the number of cards discarded this way", "the life gained this way", "the damage dealt this way": hooked into quantity.ts quantityPhrase. */
export const amountThisWay: P<Quantity> = alt<P<Quantity>[]>(
  givenStat,
  map(seq(lit('the number of'), inThatHand), ([, filter]) => ({ result: 'revealed' as const, filter })),
  // "The total mana value of cards milled this way", "the greatest power among creatures sacrificed this way" (CR 608.2h).
  map(seq(opt(word('the')), alt(map(seq(word('total'), statWord, word('of')), ([, s]) => ({ by: s })), map(seq(word('greatest', 'highest'), statWord, word('among')), ([, s]) => ({ by: s, greatest: true as const }))), opt(word('the')), nounWhose, done, THIS_WAY),
    ([, s, , n, of]) => (n.plural ? { ...withFilter({ result: of }, n.f), ...s } : null)),
  // "The greatest number of cards a player discarded this way": of all players the one who discarded most (CR 608.2h).
  map(seq(lit('the greatest number of cards a player discarded'), THIS_WAY), () => ({ result: 'discarded' as const, mostOfOne: true as const })),
  map(lit('the number of cards drawn this way'), () => ({ result: 'drawn' as const })),
  map(lit('the number of cards you drew this way'), () => OWN_DRAWS),
  map(seq(lit('the number of'), noun, opt(word('you')), lit('put into your hand'), THIS_WAY), ([, n]) => (n.plural ? withFilter({ result: 'returned' as const }, n.f) : null)),
  map(seq(lit('the number of'), noun, lit('shuffled into your library'), THIS_WAY), ([, n]) => (n.plural ? withFilter({ result: 'tucked' as const }, n.f) : null)),
  map(seq(lit('the number of'), milledThere), ([, n]) => (n.plural ? milled(n) : null)),
  map(seq(lit('the number of'), theyDid), ([, n]) => (n.plural ? { result: n.of, filter: n.f } : null)),
  map(seq(lit('the number of'), nounWhose, done, THIS_WAY), ([, n, of]) => (n.plural ? withFilter({ result: of }, n.f) : null)),
  map(seq(lit('the number of'), opt(counterKind), lit('counters removed'), THIS_WAY), ([, kind]) => removedOf(kind)),
  map(seq(amountOf, word('life'), opt(word('you')), word('gained'), THIS_WAY), () => ({ result: 'lifeGained' as const })),
  map(seq(amountOf, word('life'), word('lost'), THIS_WAY), () => ({ result: 'lifeLost' as const })),
  map(seq(amountOf, lit('excess damage dealt'), THIS_WAY), () => ({ result: 'excess' as const })),
  map(seq(amountOf, lit('damage dealt'), THIS_WAY), () => ({ result: 'damage' as const })),
);

const isWas = alt(word('is', 'was', 'are', 'were', 'gets', 'got'));
const theOne = alt(
  seq(word('it', '~'), isWas), word("it's"),
  seq(word('that'), word('creature', 'permanent', 'spell', 'card', 'land', 'artifact', 'enchantment', 'planeswalker'), isWas),
  seq(lit('~'), isWas),
);
const orMore: P<[Comparison, number]> = alt(
  map(seq(number, lit('or more')), ([n]) => ['>=', n] as [Comparison, number]),
  map(lit('one or more'), () => ['>=', 1] as [Comparison, number]),
  map(seq(lit('at least'), number), ([, n]) => ['>=', n] as [Comparison, number]),
);
const dealtTo: P<'anOpponent' | 'aPlayer' | 'you'> = alt<P<'anOpponent' | 'aPlayer' | 'you'>[]>(
  map(seq(lit('an opponent'), word('is', 'was')), () => 'anOpponent' as const),
  map(seq(lit('a player'), word('is', 'was')), () => 'aPlayer' as const),
  map(seq(word('you'), word('are', 'were')), () => 'you' as const),
);

/** "If you control a Squirrel or returned a Squirrel card to your hand this way" (CR 608.2c): condition.ts reads it before "you control" alone. */
export const heldOrReturned: P<ConditionIR> = map(seq(lit('you control'), word('a', 'an'), noun, word('or'), word('returned'), word('a', 'an'), noun, lit('to your hand'), THIS_WAY), ([, , held, , , , back]) =>
  (held.f && !held.plural && !back.plural ? { c: 'any' as const, conds: [{ c: 'controls' as const, filter: held.f }, withFilter({ c: 'result' as const, of: 'returned' as const }, back.f)] } : null));

/** What one word after "was" says of it: "legendary", "suspected". */
const ADJECTIVES = ['legendary', 'suspected', 'multicolored', 'colorless', 'nonland', 'white', 'blue', 'black', 'red', 'green', 'tapped', 'snow'];
const adjective: P<ObjectFilter> = (t, i, c) => {
  const tk = t[i];
  if (tk?.k !== 'word' || !ADJECTIVES.includes(tk.w)) return null;
  const said = lex(tk.w + ' permanent');
  const r = noun(said, 0, c);
  return r && r.i === said.length && r.v.f ? { v: r.v.f, i: i + 1 } : null;
};
const comparedTo: P<[Comparison, number]> = map(seq(number, opt(alt(map(lit('or greater'), () => '>=' as const), map(lit('or less'), () => '<=' as const)))), ([n, cmp]) => [cmp ?? '=', n] as [Comparison, number]);
const GIVEN_NOUNS = ['creature', 'card', 'permanent', 'artifact', 'land', 'enchantment', 'token'];
/** "The sacrificed creature was legendary", "the discarded card wasn't a land card", "the sacrificed creature's toughness was 4 or greater": what it was as it was given up (CR 608.2h). */
const givenWas: P<ConditionIR> = alt<P<ConditionIR>[]>(
  map(seq(word('the'), word('sacrificed', 'discarded', 'exiled', 'milled'), word(...GIVEN_NOUNS), word('was', 'is', "wasn't", "isn't"), alt(adjective, map(seq(word('a', 'an'), noun), ([, n]) => (n.plural || !n.f ? null : n.f)))), ([, of, , is, f]): ConditionIR => {
    const cond: ConditionIR = { c: 'result', of: of as ResultOf, filter: { ...f, name: THAT_ONE } };
    return is.endsWith("n't") ? { c: 'not', cond } : cond;
  }),
  map(seq(word('the'), word('sacrificed', 'discarded', 'exiled', 'milled'), word(...GIVEN_NOUNS.map((n) => n + "'s")), statWord, word('was', 'is'), comparedTo), ([, of, , by, , n]): ConditionIR => ({ c: 'result', of: of as ResultOf, filter: { [by]: n, name: THAT_ONE } })),
);

/** "Whenever a creature you control dealt damage this way dies this turn, ...": the same delayed trigger as "if a creature dealt damage this way dies this turn" (CR 603.7), each time one does. */
export const whenDamagedDies: P<ConditionIR> = map(seq(word('when', 'whenever'), word('a'), word('creature', 'permanent'), opt(lit('you control')), lit('dealt damage'), THIS_WAY, lit('dies this turn')), ([, , w, yours]) =>
  ({ c: 'result' as const, of: 'died' as const, filter: { ...(w === 'creature' ? { types: ['creature' as const] } : {}), ...(yours !== undefined ? { controller: 'you' as const } : {}), name: DIES_THIS_TURN } }));

/** Conditions about what the instruction before did; hooked into condition.ts (inside an effect only). */
/** "One or more nonland cards are exiled this way", after "when". */
export const groupThisWay: P<ConditionIR> = map(seq(orMore, noun, isWas, done, THIS_WAY), ([n, nn, , of]) => withFilter({ c: 'result' as const, of, n }, nn.f));

export const conditionThisWay: P<ConditionIR> = alt<P<ConditionIR>[]>(
  // "If a creature dealt damage this way dies this turn, ...": a delayed trigger in the words of a condition (CR 603.7).
  map(seq(word('a', 'that', 'the'), word('creature', 'permanent'), lit('dealt damage'), THIS_WAY, lit('dies this turn')), ([, w]) =>
    ({ c: 'result' as const, of: 'died' as const, filter: { ...(w === 'creature' ? { types: ['creature' as const] } : {}), name: DIES_THIS_TURN } })),
  map(seq(word('a', 'an'), noun, word('dies', 'died'), THIS_WAY), ([, n]) => (n.plural ? null : { c: 'result' as const, of: 'died' as const, filter: sortFilter({ ...(n.f ?? {}), zone: 'battlefield' as const }) })),
  map(seq(alt(word('it'), seq(word('that'), word('creature', 'permanent'))), word('dies', 'died'), THIS_WAY), () => ({ c: 'result' as const, of: 'died' as const, filter: { name: THAT_ONE } })),
  // "If a creature you controlled was destroyed this way": yours as it last was (CR 608.2h).
  map(seq(word('a', 'an'), noun, lit('you controlled'), isWas, done, THIS_WAY), ([, n, , , of]) => (n.plural || n.f?.controller !== undefined ? null : withFilter({ c: 'result' as const, of }, { ...(n.f ?? {}), controller: 'you' }))),
  map(seq(word('a', 'an'), noun, isWas, done, THIS_WAY), ([, n, , of]) => (n.plural ? null : withFilter({ c: 'result' as const, of }, n.f))),
  // "If a creature you controlled was destroyed this way": as it was (CR 608.2h).
  map(seq(word('a', 'an'), noun, lit('you controlled was'), done, THIS_WAY), ([, n, , of]) => (n.plural ? null : { c: 'result' as const, of, filter: sortFilter({ ...(n.f ?? {}), controller: 'you' }) })),
  map(seq(orMore, noun, isWas, done, THIS_WAY), ([n, nn, , of]) => withFilter({ c: 'result' as const, of, n }, nn.f)),
  // "If no life is lost this way", "if no counters were removed this way", "if one or more counters were removed this way" (CR 608.2c).
  map(seq(lit('no life'), isWas, lit('lost this way')), () => ({ c: 'compare' as const, a: { result: 'lifeLost' as const }, cmp: '=' as const, b: 0 })),
  map(seq(alt(map(word('no'), () => 0), map(seq(number, lit('or more')), ([n]) => n)), opt(counterKind), word('counters'), isWas, lit('removed this way')), ([n, kind]) => ({ c: 'compare' as const, a: removedOf(kind), cmp: n === 0 ? '=' as const : '>=' as const, b: n })),
  // "If you put two or more +1/+1 counters on creatures this way".
  map(seq(lit('you put'), number, lit('or more +1/+1 counters on creatures this way')), ([, n]) => ({ c: 'compare' as const, a: { result: 'countersPut' as const }, cmp: '>=' as const, b: n })),
  // "If two cards that share a color were milled this way", "if two or more of those cards have the same name" (said of what was just exiled).
  map(seq(number, opt(lit('or more')), noun, lit('that share'), alt(map(lit('a color'), () => 'color' as const), map(lit('a card type'), () => 'cardType' as const), map(lit('all their card types'), () => 'allCardTypes' as const)), isWas, done, THIS_WAY),
    ([n, , nn, , share, , of]) => (n < 2 || !nn.plural ? null : withFilter({ c: 'result' as const, of, n: ['>=', n] as [Comparison, number], share }, nn.f))),
  map(seq(number, lit('or more of those cards have the same name')), ([n]) => (n < 2 ? null : { c: 'result' as const, of: 'exiled' as const, n: ['>=', n] as [Comparison, number], share: 'name' as const })),
  map(seq(word('no'), noun, isWas, done, THIS_WAY), ([, n, , of]) => ({ c: 'not' as const, cond: withFilter({ c: 'result' as const, of }, n.f) })),
  map(seq(theOne, done, THIS_WAY), ([, of]) => ({ c: 'result' as const, of, filter: { name: THAT_ONE } })),
  // "If you didn't put a card into your hand this way", "if you put a Town card into your hand this way" (effects/cards.ts dig, a move to a hand).
  map(seq(word('you'), alt(map(word('put'), () => true), map(lit("(didn't|don't) put"), () => false)), word('a', 'an'), noun, lit('into your hand'), THIS_WAY), ([, did, , n]) => {
    if (n.plural) return null;
    const put: ConditionIR = withFilter({ c: 'result' as const, of: 'returned' as const }, n.f);
    return did ? put : { c: 'not' as const, cond: put };
  }),
  // "If you put a Cave onto the battlefield this way", "if you didn't put a card onto the battlefield this way".
  map(seq(word('you'), alt(map(word('put'), () => true), map(lit("(didn't|don't) put"), () => false)), word('a', 'an'), noun, lit('onto the battlefield'), THIS_WAY), ([, did, , n]) => {
    if (n.plural) return null;
    const put: ConditionIR = withFilter({ c: 'result' as const, of: 'entered' as const }, n.f);
    return did ? put : { c: 'not' as const, cond: put };
  }),
  // "If another Desert was returned this way": any but the source of the ability.
  map(seq(word('another'), noun, isWas, done, THIS_WAY), ([, n, , of]) => (n.plural ? null : { c: 'result' as const, of, filter: sortFilter({ ...(n.f ?? {}), other: true }) })),
  // "If you return four or more nontoken permanents you control this way": as they last were (CR 608.2h).
  map(seq(lit('you (return|returned)'), orMore, filterPhrase, THIS_WAY), ([, n, { f, plural }]) => {
    const { zone, ...rest } = f;
    return !plural || rest.controller !== 'you' || (zone !== undefined && zone !== 'battlefield') ? null : { c: 'result' as const, of: 'returned' as const, n, filter: sortFilter(rest) };
  }),
  // "When you sacrifice one or more Zombies this way, ..." (effect.ts).
  map(seq(word('you'), youDid, orMore, noun, THIS_WAY), ([, of, n, nn]) => (of !== 'sacrificed' || !nn.plural ? null : { c: 'result' as const, of, n, filter: sortFilter({ ...(nn.f ?? {}), controller: 'you' }) })),
  map(seq(word('you'), youDid, word('a', 'an'), noun, THIS_WAY), ([, of, , n]) => (n.plural ? null
    // What others sacrificed by the same instruction is none of yours (CR 701.21a: a player sacrifices what they control).
    : withFilter({ c: 'result' as const, of }, of === 'sacrificed' ? sortFilter({ ...(n.f ?? {}), controller: 'you' }) : n.f))),
  // "Exile target card from a graveyard. If it was a creature card, ..."; "if the discarded card was a creature card";
  // "if the exiled card's mana value is 4 or greater": what the instruction (or the cost) did it to, as it last was (CR 608.2h).
  map(seq(alt(map(lit('it was'), () => 'exiled' as const), map(seq(lit('the'), word('exiled', 'discarded'), lit('card (is|was)')), ([, w]) => w as 'exiled' | 'discarded')), word('a', 'an'), noun), ([of, , n]) =>
    (n.plural || !n.f ? null : withFilter({ c: 'result' as const, of }, n.f))),
  map(seq(word('the'), map(opt(word('exiled', 'discarded')), (w) => w ?? 'exiled'), lit("card's mana value is"), number, alt(map(lit('or greater'), () => '>=' as const), map(lit('or less'), () => '<=' as const))), ([, of, , n, cmp]) =>
    ({ c: 'result' as const, of: of as 'exiled' | 'discarded', filter: { manaValue: [cmp, n] as [Comparison, number] } })),
  givenWas,
  // "If its mana value was 3 or less", "if that spell's mana value was 2 or less": of the one thing the instruction before destroyed, countered or returned.
  map(seq(alt(word('its'), map(seq(word('that'), alt(word("permanent's", "spell's", "creature's", "card's", "artifact's"))), ([, w]) => w)), lit('mana value was'), number, word('or'), word('less', 'greater')), ([, , n, , way]) =>
    ({ c: 'compare' as const, a: { stat: 'manaValue' as const, of: { t: 'it' as const } }, cmp: way === 'less' ? '<=' as const : '>=' as const, b: n })),
  // "If you don't draw a card this way": none was drawn, for whatever reason (CR 121.1).
  map(seq(lit("you (don't|didn't) draw a card"), THIS_WAY), () => ({ c: 'compare' as const, a: { result: 'drew' as const, filter: { controller: 'you' as const } }, cmp: '=' as const, b: 0 })),
  map(seq(lit("you can't choose"), alt(lit('an opponent'), lit('a player')), THIS_WAY), () => ({ c: 'not' as const, cond: { c: 'playerChosen' as const } })),
  map(seq(lit('excess damage'), word('is', 'was'), word('dealt'), THIS_WAY), () => ({ c: 'compare' as const, a: { result: 'excess' as const }, cmp: '>=' as const, b: 1 })),
  map(seq(dealtTo, word('dealt'), number, lit('or more damage'), THIS_WAY), ([who, , n]) => ({ c: 'dealtThisWay' as const, who, n: ['>=', n] as [Comparison, number] })),
  // "If a player is dealt damage this way", "if a Dinosaur is dealt damage this way" (CR 120.3).
  map(seq(dealtTo, lit('dealt damage'), THIS_WAY), ([who]) => ({ c: 'dealtThisWay' as const, who, n: ['>=', 1] as [Comparison, number] })),
  map(seq(word('a', 'an'), noun, isWas, lit('dealt damage'), THIS_WAY), ([, n]) => (n.plural ? null : withFilter({ c: 'dealtThisWay' as const, who: 'object' as const, n: ['>=', 1] as [Comparison, number] }, n.f))),
  // "If you gained 4 or more life": the amount of the life gain that triggered the ability (CR 119.9); settleThisWay keeps it to such abilities.
  map(seq(lit('you gained'), number, lit('or more life'), opt(THIS_WAY)), ([, n]) => ({ c: 'compare' as const, a: { bound: 'amount' }, cmp: '>=' as const, b: n })),
);

// --- moving what was done something to ---------------------------------------------------------

type Move = Extract<StepIR, { op: 'move' }>;
type Pick = NonNullable<Move['pick']>;
/** How many of them: "a" and "two" are that many chosen, "up to three" at most; "all", "each", "the" or nothing is every one. */
const pick: P<Pick | 'every'> = alt<P<Pick | 'every'>[]>(
  map(seq(lit('up to'), number), ([, n]) => ({ n, upTo: true as const })),
  map(word('a', 'an'), () => ({ n: 1 })),
  map(number, (n) => ({ n })),
  map(opt(word('all', 'each', 'the', 'those')), () => 'every' as const),
);
/** The same thing, and whether the words are of cards ("a creature card", not "a creature"): what left the battlefield is then judged as the card it is now (CR 109.2). */
const nounOrCard: P<{ f?: ObjectFilter; plural: boolean; card: boolean }> = (toks, i, c) => {
  const r = noun(toks, i, c);
  return r && { v: { ...r.v, card: toks.slice(i, r.i).some((t) => t.k === 'word' && /^cards?$/.test(t.w)) }, i: r.i };
};
const LEFT_FIELD: ReadonlySet<ResultOf> = new Set(['died', 'destroyed', 'sacrificed', 'exiled']);
const picked: P<{ ref: Extract<Ref, { t: 'result' }>; pick: Pick | null }> = alt<P<{ ref: Extract<Ref, { t: 'result' }>; pick: Pick | null }>[]>(
  // "A creature card put into your graveyard this way": one you own (CR 404.1).
  map(seq(pick, nounOrCard, lit('put into your graveyard'), THIS_WAY), ([p, n]) =>
    (!n.card ? null : { ref: { t: 'result' as const, of: 'died' as const, ...(n.f ? { only: n.f } : {}), yours: true as const, ...(n.f ? { card: true as const } : {}) }, pick: p === 'every' ? null : p })),
  map(seq(pick, nounOrCard, done, THIS_WAY, opt(alt(lit('from your graveyard'), lit('from (a|their|its) graveyard'), lit("from (its|their) owner's graveyard")))),
  ([p, n, of, , from]) => ({ ref: { t: 'result' as const, of, ...(n.f ? { only: n.f } : {}), ...(from === 'from your graveyard' ? { yours: true as const } : {}), ...(n.card && n.f && LEFT_FIELD.has(of) ? { card: true as const } : {}) }, pick: p === 'every' ? null : p })));
type How = Pick_<Move, 'tapped' | 'under'>;
type Pick_<T, K extends keyof T> = { [P2 in K]?: T[P2] };
const how: P<How> = alt<P<How>[]>(
  map(alt(lit('tapped under your control'), lit('under your control tapped')), () => ({ tapped: true as const, under: 'you' as const })),
  map(lit('under your control'), () => ({ under: 'you' as const })),
  map(alt(lit("under its owner's control"), lit("under their owners' control")), () => ({ under: 'owner' as const })),
  map(word('tapped'), () => ({ tapped: true as const })),
  map(lit(''), () => ({})),
);
const arrive = (r: { ref: Ref; pick: Pick | null }, h: How): Steps => [{ op: 'move', what: r.ref, to: 'battlefield', ...(h.tapped ? { tapped: true as const } : {}), ...(h.under ? { under: h.under } : {}), ...(r.pick ? { pick: r.pick } : {}) }];
const toHand = alt(lit("to its owner's hand"), lit("to their owners' hands"), lit("to their owner's hand"), lit('to your hand'));

/** Which of the cards milled: "a land card", "up to two permanent cards", "any number of legendary cards", "all Elf cards" (no pick). */
const someMilled: P<{ f: ObjectFilter; pick: Pick | null }> = alt<P<{ f: ObjectFilter; pick: Pick | null }>[]>(
  map(seq(lit('up to'), number, filterPhrase), ([, n, f]) => (f.plural !== (n !== 1) || n < 1 ? null : { f: f.f, pick: { n, upTo: true } })),
  map(seq(lit('any number of'), filterPhrase), ([, f]) => (f.plural ? { f: f.f, pick: { n: 99, upTo: true } } : null)),
  map(seq(word('all'), filterPhrase), ([, f]) => (f.plural ? { f: f.f, pick: null } : null)),
  // "A Plains card or a creature card with mana value 3 or less": one of either.
  map(seq(word('a', 'an'), filterPhrase, word('or'), word('a', 'an'), filterPhrase), ([, a, , , b]) => (a.plural || b.plural || [a.f, b.f].some((f) => f.controller !== undefined || (f.zone !== undefined && f.zone !== 'battlefield')) ? null
    : { f: { anyOf: [a.f, b.f].map(({ zone: _z, ...f }) => f) }, pick: { n: 1 } })),
  map(seq(word('a', 'an'), filterPhrase), ([, f]) => (f.plural ? null : { f: f.f, pick: { n: 1 } })),
);
/** "Return up to three creatures sacrificed this way to the battlefield under your control"; hooked into effect.ts clause. */
export const movesThisWay: P<Steps> = alt<P<Steps>[]>(
  // "Put a permanent card from among the cards milled this way into your hand", "return up to two permanent cards from among them
  // to your hand", "put all Elf cards from among them into your hand" (CR 701.17c).
  map(seq(word('put', 'return'), someMilled, alt(lit('from among the cards milled this way'), lit('from among the milled cards'), lit('from among them'), lit('from among those cards'), lit('milled this way'), map(lit('exiled this way'), () => 'exiled' as const)),
    alt<P<{ to: Move['to']; h?: How }>[]>(map(lit('(into|to) your hand'), () => ({ to: 'hand' as const })), map(lit('on top of your library'), () => ({ to: 'library' as const })), map(seq(lit('(onto|to) the battlefield'), how), ([, h]) => ({ to: 'battlefield' as const, h })))), ([, some, from, { to, h }]): Steps | null => {
    const { zone: _z, controller, ...only } = some.f;
    if (controller !== undefined || (to === 'library' && some.pick?.n !== 1)) return null;
    return [{ op: 'move', what: { t: 'result', of: from === 'exiled' ? 'exiled' : 'milled', only: sortFilter(only) }, to, ...(to === 'library' ? { pos: 'top' as const } : {}), ...(h?.tapped ? { tapped: true as const } : {}), ...(h?.under ? { under: h.under } : {}), ...(some.pick ? { pick: some.pick } : {}) }];
  }),
  // "For each creature card exiled this way, you gain 1 life" (CR 608.2c).
  map(seq(forEachThisWay, opt(punct(',')), lit('you gain 1 life')), ([n]): Steps => [{ op: 'gainLife', who: 'you', n }]),
  map(seq(word('return'), picked, lit('to the battlefield'), how), ([, r, , h]) => arrive(r, h)),
  map(seq(lit('return to the battlefield'), how, picked), ([, h, r]) => arrive(r, h)),
  map(seq(word('put'), picked, lit('onto the battlefield'), how), ([, r, , h]) => arrive(r, h)),
  map(seq(word('return'), picked, toHand), ([, r]): Steps => (r.pick ? [{ op: 'move', what: r.ref, to: 'hand', pick: r.pick }] : [{ op: 'returnToHand', what: r.ref }])),
);

/** "Any number of other target players each gain 4 life" (CR 115.1): several players as the targets of one life change. */
export const targetPlayers: P<{ min: number; max: number; other: boolean; text: string }> = map(
  seq(alt(map(lit('any number of'), () => ({ min: 0, max: 99, w: 'any number of' })), map(seq(lit('up to'), number), ([, n]) => ({ min: 0, max: n, w: 'up to ' + n })), map(number, (n) => (n >= 2 ? { min: n, max: n, w: String(n) } : null))),
    opt(word('other')), word('target'), word('players', 'opponents', 'player', 'opponent')),
  ([n, other, , who]) => ((n.max === 1) !== !who.endsWith('s') ? null : { min: n.min, max: n.max, other: other !== undefined || who.startsWith('opponent'), text: n.w + (other ? ' other' : '') + ' target ' + who }));
export const lifeOfTargets: P<Steps> = map(seq(targetPlayers, opt(word('each')), word('gain', 'lose'), number, word('life')), ([t, , verb, n]): Steps => {
  const who: PlayerRef = t.other ? 'targetOpponent' : 'targetPlayer';
  return [{ op: verb === 'gain' ? 'gainLife' : 'loseLife', who, whoRef: { t: 'target', i: 0, req: { what: 'player', players: t.other ? 'opponent' : 'any', min: t.min, max: t.max, text: t.text } }, n }];
});

/** "Any number of target players each draw two cards", "up to two target players each mill three cards" (CR 115.1, 121.2). */
const howManyCards: P<Quantity> = alt<P<Quantity>[]>(map(seq(alt(map(seq(word('a', 'an')), () => 1), number), word('card', 'cards')), ([n]) => n), map(seq(word('cards'), lazy(() => equalTo)), ([, n]) => (/"t":"(?:it|target)"|"thatPlayer"/.test(JSON.stringify(n)) ? null : n)));
export const cardsOfTargets: P<Steps> = map(seq(targetPlayers, opt(word('each')), word('draw', 'mill', 'discard', 'draws', 'mills', 'discards'), howManyCards), ([t, , verb, n]): Steps => {
  const who: PlayerRef = t.other ? 'targetOpponent' : 'targetPlayer';
  return [{ op: verb.replace(/s$/, '') as 'draw' | 'mill' | 'discard', who, whoRef: { t: 'target', i: 0, req: { what: 'player', players: t.other ? 'opponent' : 'any', min: t.min, max: t.max, text: t.text } }, n }];
});

// --- settling ----------------------------------------------------------------------------------

type Kind = ResultOf | ResultAmount | 'dealt';
/** The kinds of result each instruction leaves behind (effects/results.ts). */
function leaves(s: StepIR): Kind[] {
  switch (s.op) {
    case 'destroy': return ['destroyed', 'died'];
    case 'sacrifice': case 'playerSacrifices': return ['sacrificed', 'died'];
    case 'discard': return ['discarded'];
    case 'discardOrSacrifice': return ['discarded', 'sacrificed', 'died'];
    case 'counter': return ['countered'];
    case 'exile': return ['exiled'];
    case 'cloak': return s.dread ? [] : ['entered'];
    case 'exileEach': return s.reveals ? [] : ['exiled'];
    case 'impulse': return !s.faceDown ? ['exiled'] : [];
    case 'searchTheirs': return s.to === 'exile' ? ['exiled'] : [];
    case 'mill': case 'surveil': return ['milled'];
    case 'returnToHand': return ['returned'];
    case 'move': return s.to === 'hand' ? ['returned'] : s.to === 'library' && s.tally ? ['tucked'] : s.to === 'battlefield' ? ['entered'] : s.to === 'graveyard' ? ['buried'] : [];
    case 'tap': return s.orUntap ? ['tapped', 'untapped'] : ['tapped'];
    case 'untap': return ['untapped'];
    case 'goad': return ['goaded'];
    case 'castNow': return ['cast'];
    case 'revealCards': return ['revealed'];
    case 'look': return s.reveal ? ['revealed'] : [];
    case 'dig': return s.to === 'hand' ? ['returned', ...(s.rest === 'graveyard' ? ['milled' as const] : [])] : s.to === 'exile' ? ['exiled'] : s.to === 'library' && s.rest === 'top' ? ['revealed'] : [];
    case 'revealUntil': return [...(s.exiles ? [] : ['revealed' as const]), ...(s.exiles || s.to === 'exile' || s.rest === 'exile' ? ['exiled' as const] : [])];
    case 'gainLife': return ['lifeGained'];
    case 'loseLife': return ['lifeLost'];
    case 'exchangeLife': return s.who === 'you' ? ['lifeLost'] : [];
    case 'takeCounters': return ['countersRemoved'];
    case 'counters': return s.remove ? ['countersRemoved'] : s.divide ? [] : ['countersPut', 'gotCounter'];
    case 'become': return s.mods.some((m) => (m.modify.k === 'addTypes' || m.modify.k === 'setTypes') && m.modify.types?.includes('creature')) ? ['becameCreature'] : [];
    case 'draw': return ['drew', 'drawn'];
    case 'shuffleInto': return ['tucked'];
    case 'damage': return ['damage', 'excess', 'dealt', 'damaged'];
    case 'fight': return s.each ? [] : ['damage', 'excess', 'dealt', 'damaged'];
    default: return [];
  }
}

/** The one object an instruction acts on, when it can be only one (a single target, the source, what it is attached to). */
function singleObject(s: StepIR): boolean {
  // "Mill a card", "target player discards a card": one card of one player.
  if ((s.op === 'mill' || s.op === 'discard' || s.op === 'playerSacrifices') && s.n === 1 && !s.all && !('what' in s)) return ['you', 'targetPlayer', 'targetOpponent', 'thatPlayer'].includes(s.who);
  // "Reveals a card at random from their hand", "reveal the top card of your library": the revealed card.
  if (s.op === 'look') return s.reveal === true && (s.zone === 'hand' ? s.random === 1 : s.n === 1) && ['you', 'targetPlayer', 'targetOpponent', 'thatPlayer', 'defendingPlayer'].includes(s.who);
  const r: Ref | undefined = 'what' in s && s.what !== undefined && typeof s.what === 'object' ? s.what : s.op === 'damage' ? s.to : undefined;
  if (!r || (s.op === 'damage' && s.withNext)) return false;
  return r.t === 'self' || r.t === 'enchanted' || r.t === 'equipped' || (r.t === 'target' && r.req.max === 1 && !r.alike);
}

export interface SettleTools { conditionText: (c: ConditionIR) => string; effectText: (e: EffectIR) => string }
type Body = Pick_<Extract<AbilityIR, { kind: 'activated' }>, 'cost'> & { kind: string; effect?: EffectIR; when?: { ev: string } };

/** Every result a step speaks of in its own words (not in the effects nested in it, nor in abilities it hands out). */
function spoken(v: unknown, out: { node: Record<string, unknown>; kind: Kind; stat?: Record<string, unknown> }[], top = true): void {
  if (typeof v !== 'object' || v === null) return;
  if (Array.isArray(v)) { v.forEach((x) => spoken(x, out, false)); return; }
  const rec = v as Record<string, unknown>;
  if (!top && typeof rec.op === 'string') return;
  if (typeof rec.result === 'string') out.push({ node: rec, kind: rec.result as Kind });
  else if (rec.c === 'result' && typeof rec.of === 'string') out.push({ node: rec, kind: rec.of as Kind });
  else if (rec.c === 'dealtThisWay') out.push({ node: rec, kind: 'dealt' });
  else if (rec.t === 'dealt') out.push({ node: rec, kind: 'dealt' });
  else if (rec.t === 'result' && typeof rec.of === 'string') out.push({ node: rec, kind: rec.of as Kind });
  // "the exiled card's power": a stat of it, which may be of what was paid.
  const of = typeof rec.stat === 'string' ? rec.of as Record<string, unknown> | undefined : undefined;
  if (of?.t === 'result' && of.of === 'exiled') { out.push({ node: of, kind: 'exiled', stat: rec }); return; }
  for (const [k, x] of Object.entries(rec)) {
    if (k === 'abilities' || k === 'then' || k === 'otherwise' || k === 'body' || k === 'ifYouDo' || k === 'whenYouDo' || k === 'ifYouDont' || k === 'win' || k === 'lose' || k === 'modes') continue;
    spoken(x, out, false);
  }
}

/** The kind of payment that does the same to something as an instruction would. */
const PAID_AS: Partial<Record<Kind, CostIR['parts'][number]['k']>> = { discarded: 'discard', sacrificed: 'sacrifice', exiled: 'exile', revealed: 'reveal', beheld: 'reveal', tapped: 'tapOther' };

/** The event that is the same deed. */
const EVENT_DID: Partial<Record<Kind, TriggerIR['ev']>> = { discarded: 'discards', milled: 'mills', sacrificed: 'sacrificed' };
const sameKind = (a: ObjectFilter | undefined, b: ObjectFilter | undefined): boolean => {
  const { zone: _a, ...x } = a ?? {};
  const { zone: _b, ...y } = b ?? {};
  return JSON.stringify(sortFilter(x)) === JSON.stringify(sortFilter(y));
};

const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/** The one part of a cost that takes an announced number of counters off, when nothing else in the cost has an X. */
const isX = (q: Quantity): boolean => typeof q === 'object' && 'x' in q;
const countersPaid = (cost: CostIR | undefined): boolean => {
  const off = cost?.parts.filter((p) => 'n' in p && isX(p.n)) ?? [];
  return off.length === 1 && off[0]?.k === 'removeCounters' && !(cost?.mana ?? []).some((s) => s.kind === 'x');
};
/** "Remove any number of charge counters from ~: It deals that much damage ...": the number announced for the cost, said by the first instruction (CR 601.2b, 608.2c). */
function thatManyRemoved<T extends Body>(body: T): T {
  const [first, ...rest] = body.effect?.steps ?? [];
  if (body.kind !== 'activated' || !first || !countersPaid(body.cost)) return body;
  // "It deals" is then the permanent the counters came off: nothing else was spoken of.
  const { from, ...plain } = first as StepIR & { from?: Ref };
  const words = JSON.stringify(first.op === 'damage' && from?.t === 'it' && !from.noun ? plain : first);
  return words.includes('{"bound":"amount"}') ? { ...body, effect: { steps: [JSON.parse(words.split('{"bound":"amount"}').join('{"x":true}')) as StepIR, ...rest] } } : body;
}

/** "Each opponent loses 1 life and you gain that much life" (extort, CR 702.101a): that much is all the life just lost, not an amount of the event that triggered it. Where "that much" was lost already, both are the same amount. */
function gainsWhatWasLost<T extends Body>(body: T): T {
  if (!body.effect || !JSON.stringify(body.effect).includes('"op":"gainLife"')) return body;
  const lost = (s: unknown): boolean => { const l = s as { op?: string; n?: Quantity } | undefined; return l?.op === 'loseLife' && l.n !== undefined && (typeof l.n === 'number' || isX(l.n)); };
  const walk = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map((x, i) => {
      const gain = x as { op?: string; n?: unknown } | null;
      return gain?.op === 'gainLife' && JSON.stringify(gain.n) === '{"bound":"amount"}' && lost(v[i - 1]) ? { ...gain, n: { result: 'lifeLost' } } : walk(x);
    });
    return typeof v !== 'object' || v === null ? v : Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]));
  };
  return { ...body, effect: walk(body.effect) as EffectIR };
}

/** "That many" where the ability's own cost or the life lost before says how many. */
export const saidByCostOrLoss = <T extends Body>(body: T): T => gainsWhatWasLost(thatManyRemoved(body));

/**
 * Keeps "this way" only where the engine can answer it (CR 608.2c), and leaves the words by hand
 * anywhere else, never guessed:
 *  - an earlier instruction of the same effect did that kind of thing, and it is plain which: one
 *    such instruction since the effect began or since "this way" was last said of that kind (the
 *    latest is meant; after two in a row nobody can say whether one or both are);
 *  - or none did, and the ability's own cost has such a payment ("Discard a card: ... If you
 *    discarded a nonland card this way"): what was paid (CR 601.2h, 602.2b);
 *  - "if it is destroyed this way" needs the instruction to act on one object only;
 *  - after damage, "dies this way" and "is destroyed this way" cannot be true while the effect
 *    resolves (CR 704.3, 120.6): they become a delayed trigger that watches what was dealt damage
 *    until state-based actions are next checked, and "dies this turn" one for the turn (CR 603.7);
 *  - "if you gained 4 or more life" only in an ability that triggers on your gaining life.
 * Runs after the targets are numbered.
 */
export function settleThisWay<T extends Body>(given: T, tools: SettleTools): T {
  const body = saidByCostOrLoss(given);
  if (!body.effect) return body;
  const words = JSON.stringify(body.effect);
  if (!words.includes('"result"') && !words.includes('"dealtThisWay"') && !words.includes('"t":"dealt"') && !words.includes('"bound":"amount"')) return body;
  const cost: CostIR | undefined = body.kind === 'activated' ? body.cost : undefined;
  // "The mana value of the exiled card" in a trigger that exiles nothing itself: of what another ability of the card exiled (CR 607.2a; text/links.ts keeps it to cards where one does).
  const linked = body.kind === 'triggered' && !/exile|"op":"impulse"/i.test(words.replace(/"of":"exiled"|"ownersOfExiled"/g, '')) && !/exile/i.test(JSON.stringify(body.when ?? {}));
  const gainTrigger = body.kind === 'triggered' && body.when?.ev === 'gainsLife';
  /** For each kind: the instructions that did it so far, and how many of them since "this way" was last said of it. */
  type Seen = Map<Kind, { steps: StepIR[]; since: number }>;
  const copy = (s: Seen): Seen => new Map([...s].map(([k, v]) => [k, { steps: [...v.steps], since: v.since }]));
  const merge = (into: Seen, ...from: Seen[]): void => {
    for (const k of new Set(from.flatMap((f) => [...f.keys()]))) {
      const each = from.map((f) => f.get(k) ?? { steps: [], since: 0 });
      into.set(k, { steps: each.reduce((a, b) => (b.steps.length > a.steps.length ? b : a)).steps, since: Math.max(...each.map((x) => x.since)) });
    }
  };
  const eff = (e: EffectIR | undefined, seen: Seen): EffectIR | undefined => (e === undefined ? undefined : { steps: fix(e.steps, seen) });
  const fresh = (e: EffectIR | undefined): EffectIR | undefined => eff(e, new Map());
  const def = <O extends object>(o: O): O => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as O;

  /** Settles one step's own words; null when a phrase cannot be answered. */
  const own = (s: StepIR, seen: Seen): StepIR | null => {
    const found: { node: Record<string, unknown>; kind: Kind; stat?: Record<string, unknown> }[] = [];
    const NESTED = ['then', 'otherwise', 'body', 'ifYouDo', 'whenYouDo', 'ifYouDont', 'win', 'lose', 'modes'];
    const draft = JSON.parse(JSON.stringify(Object.fromEntries(Object.entries(s).filter(([k]) => !NESTED.includes(k))))) as Record<string, unknown>;
    spoken(draft, found);
    if (found.length === 0) return s;
    for (const item of found) {
      // "Cards put into a graveyard this way" with nothing milled: what was sacrificed, destroyed or discarded.
      if (item.kind === 'milled' && item.node.inYard && !seen.has('milled')) { if (item.node.inYard !== 'yours') delete item.node.inYard; item.node.result = item.kind = 'died'; }
      const { node, kind, stat } = item;
      if (linked && node.t === 'result' && kind === 'exiled' && node.only === undefined) { delete node.of; node.t = 'linked'; node.key = 'exiled'; continue; }
      // "If a creature is dealt damage this way, it gets +5/+0": "it" is the one the damage was for, so it must be for one.
      if (node.c === 'dealtThisWay' && s.op === 'if' && /"t":"it"|OfIt"/.test(JSON.stringify([s.then, s.otherwise]))) {
        const by = seen.get('dealt')?.steps.at(-1);
        if (node.who !== 'object' || by?.op !== 'damage' || !(singleObject(by) || by.to.t === 'it')) return null;
      }
      const had = seen.get(kind);
      const before = had && had.since <= 1 ? had.steps.slice(-1) : had ? [...had.steps] : [];
      // "Put into your graveyard", "into their graveyard": whose it was says nothing more where one player did it; of several it is told apart (CR 404.2).
      if (node.inYard === 'yours' || node.inYard === 'theirs') {
        const by = (x: StepIR | undefined): unknown => (x as { who?: unknown } | undefined)?.who;
        const group = (who: unknown): boolean => who === 'eachPlayer' || who === 'eachOpponent';
        if (node.inYard === 'theirs' && before.some((x) => group(by(x))) && (group(by(s)) || by(s) === 'thatPlayer')) return null;
        if (node.inYard === 'theirs' || (kind === 'milled' && before.every((x) => by(x) === 'you'))) node.inYard = true;
      }
      // "Had a +1/+1 counter put on it this way": that kind was put.
      if (node.counter !== undefined && !before.every((x) => x.op === 'counters' && !x.kinds && x.kind === node.counter)) return null;
      // "For each +1/+1 counter removed this way" after all counters were: how many of them were +1/+1 counters nobody has counted.
      const counted = kind === 'countersRemoved' ? (node.filter as ObjectFilter | undefined)?.name?.slice(OF_KIND.length) : undefined;
      if (counted !== undefined) {
        delete node.filter;
        const off = before.length === 1 ? kindRemoved(before[0]) : before.length === 0 ? cost?.parts.find((p) => p.k === 'removeCounters')?.kind : undefined;
        if (off !== counted) return null;
      }
      const f = node.filter as ObjectFilter | undefined;
      // "Died", not "put into a graveyard": said apart only of an instruction that discards too (CR 700.4).
      if (kind === 'died' && f?.zone === 'battlefield' && before[0]?.op !== 'discardOrSacrifice') { const { zone: _z, ...rest } = f; if (Object.keys(rest).length === 0) delete node.filter; else node.filter = rest; }
      const one = f?.name === THAT_ONE;
      if (f?.name === DIES_THIS_TURN) return null;
      if (one) { const { name: _n, ...rest } = f as ObjectFilter; if (Object.keys(rest).length === 0) delete node.filter; else node.filter = rest; }
      if (before.length === 1 && had) {
        if (one && !singleObject(before[0] as StepIR)) return null;
        had.since = 0;
        continue;
      }
      // What was paid as the ability's cost (never for a reference to where the things are now: the cost is long paid).
      const part = PAID_AS[kind];
      if (before.length === 0 && part !== undefined && (node.t === undefined || stat)) {
        // A spell's was paid as it was cast (CR 601.2b): compile.ts keeps this only on a card with that additional cost.
        const paying = cost?.parts.filter((p) => p.k === part) ?? [];
        const single = paying.length === 1 && 'n' in (paying[0] as object) && (paying[0] as { n: unknown }).n === 1;
        // ("Sacrifice ~ and any number of creatures: ... for each creature sacrificed this way": ~ is one of them.)
        const withSelf = paying.length === 2 && paying.some((p) => 'what' in p && p.what.t === 'self');
        if (body.kind === 'spell' || (paying.length === 1 && (single || (!one && !stat))) || (withSelf && !one && !stat)) {
          if (stat) { const by = stat.stat; delete stat.stat; delete stat.of; Object.assign(stat, { result: kind, by, paid: true }); }
          else node.paid = true;
          continue;
        }
      }
      // "Whenever you discard one or more cards, ... for each card discarded this way": of the event itself, as many as there were (CR 603.2c).
      const heard = body.kind === 'triggered' ? body.when as TriggerIR | undefined : undefined;
      if (before.length === 0 && node.result === kind && heard && countsMoved(heard) && !heard.or && EVENT_DID[kind] === heard.ev
        && Object.keys(node).every((k) => k === 'result' || k === 'filter') && sameKind(f, heard.filter)) { delete node.result; delete node.filter; node.bound = 'amount'; continue; }
      // "For each storage counter removed this way" after "Remove any number of storage counters from ~:" is the number announced for the cost (CR 601.2b).
      if (before.length === 0 && kind === 'countersRemoved' && f === undefined && countersPaid(cost)) { delete node.result; node.x = true; continue; }
      return null;
    }
    // The nested effects of the step are put back as they were.
    return { ...s, ...draft } as StepIR;
  };

  const manual = (s: StepIR): StepIR => ({ op: 'manual', text: cap(tools.effectText({ steps: [s] })) });

  let halfway = false;
  const fix = (steps: readonly StepIR[], seen: Seen): StepIR[] => steps.map((s0): StepIR => {
    let s: StepIR = s0;
    if (s.op === 'if') {
      const c = s.cond;
      // "If you gained 4 or more life".
      if (c.c === 'compare' && typeof c.a === 'object' && 'bound' in c.a && c.a.bound === 'amount' && !gainTrigger) s = { ...s, cond: { c: 'manual', text: tools.conditionText(c) } };
      // After damage: a delayed trigger about what was dealt damage (CR 603.7, 704.5g).
      if (c.c === 'result' && (c.of === 'died' || c.of === 'destroyed') && (seen.get(c.of)?.steps ?? []).length === 0) {
        const dmg = seen.get('dealt')?.steps ?? [];
        const turn = c.filter?.name === DIES_THIS_TURN;
        const only = dmg.length === 1 ? dmg[0] : undefined;
        const { name: _n, zone: _z, ...rest } = c.filter ?? {};
        const plain = !c.n && !c.paid && !s.otherwise && !JSON.stringify(s.then).includes('"t":"target"') && !JSON.stringify(s.then).includes('"op":"manual"');
        if (only && only.op === 'damage' && (singleObject(only) || (turn && !only.withNext)) && plain) {
          const then = fresh(s.then) as EffectIR;
          const when = { ev: c.of === 'died' ? 'dies' as const : 'leaves' as const, ...(Object.keys(rest).length > 0 ? { filter: rest } : {}) };
          return { op: 'delayed', when, body: then, watch: 'damaged', dur: turn ? 'untilEOT' : 'check' };
        }
        return { ...s, cond: { c: 'manual', text: tools.conditionText(turn ? { ...c, filter: rest } : c) + (turn ? ' (it dies this turn)' : '') }, then: fresh(s.then) as EffectIR };
      }
      if (c.c === 'result' && c.filter?.name === DIES_THIS_TURN) {
        const { name: _n, ...rest } = c.filter;
        return { ...s, cond: { c: 'manual', text: tools.conditionText({ ...c, filter: rest }) + ' (it dies this turn)' }, then: fresh(s.then) as EffectIR };
      }
    }
    const settled = own(s, seen);
    let out: StepIR;
    if (settled === null) {
      // A condition that cannot be answered is asked; anything else is done by hand.
      if (s.op === 'if') {
        const stripped = JSON.parse(JSON.stringify(s.cond), (k, v: unknown) => {
          if (k !== 'filter' || typeof v !== 'object' || v === null || (v as ObjectFilter).name !== THAT_ONE) return v;
          const { name: _n, ...rest } = v as ObjectFilter;
          return Object.keys(rest).length === 0 ? undefined : rest;
        }) as ConditionIR;
        out = { ...s, cond: { c: 'manual', text: tools.conditionText(stripped) } };
      } else return manual(s);
    } else out = settled;
    switch (out.op) {
      case 'if': {
        const a = copy(seen);
        const b = copy(seen);
        let then = eff(out.then, a) as EffectIR;
        // "If excess damage was dealt this way, create that many ...": that many is the excess.
        const c = out.cond;
        if (c.c === 'compare' && typeof c.a === 'object' && 'result' in c.a) then = JSON.parse(JSON.stringify(then).split('{"bound":"amount"}').join(JSON.stringify(c.a))) as EffectIR;
        out = def({ ...out, then, otherwise: eff(out.otherwise, b) });
        merge(seen, a, b);
        break;
      }
      case 'may': {
        const body2 = eff(out.body, seen) as EffectIR;
        const yes = copy(seen);
        const no = copy(seen);
        out = def({ ...out, body: body2, ifYouDo: eff(out.ifYouDo, yes), whenYouDo: fresh(out.whenYouDo), ifYouDont: eff(out.ifYouDont, no) });
        merge(seen, yes, no);
        break;
      }
      case 'pay': {
        const a = copy(seen);
        const b = copy(seen);
        out = def({ ...out, then: eff(out.then, a), otherwise: eff(out.otherwise, b) });
        merge(seen, a, b);
        break;
      }
      case 'flip': {
        const a = copy(seen);
        const b = copy(seen);
        out = def({ ...out, win: eff(out.win, a), lose: eff(out.lose, b) });
        merge(seen, a, b);
        break;
      }
      case 'modal': {
        const each = out.modes.map(() => copy(seen));
        out = { ...out, modes: out.modes.map((m, i) => eff(m, each[i] as Seen) as EffectIR) };
        merge(seen, ...each);
        break;
      }
      // "Whenever ... this turn, copy the exiled card": the cards are handed on to it (effects/flow.ts delayed).
      case 'delayed': out = { ...out, body: (out.body.steps.every((x) => x.op === 'castNow' && x.copy) ? eff(out.body, copy(seen)) : fresh(out.body)) as EffectIR }; break;
      // Each player's turn is one instruction together (effects/inTurn.ts).
      case 'eachDoes': case 'eachOne': out = { ...out, body: eff(out.body, seen) as EffectIR }; break;
      default:
    }
    // The second half of one damage instruction (withNext) is not another one.
    const second = out.op === 'damage' && halfway;
    if (out.op === 'damage') halfway = out.withNext === true;
    if (second) return out;
    for (const k of leaves(out)) {
      const had = seen.get(k) ?? { steps: [], since: 0 };
      seen.set(k, { steps: [...had.steps, out], since: had.since + 1 });
    }
    return out;
  });
  return { ...body, effect: { steps: fix(body.effect.steps, new Map()) } };
}
