// Instructions one or two cards print, mostly of triggered abilities: each player's top card, a payment of either of two
// things, counters gathered onto one permanent, one of two cards turned up, what stays tapped.
import type { ObjectFilter, Ref, StepIR } from '../../ir.js';
import type { P } from './kit.js';
import { alt, lit, map, number, opt, punct, seq, word } from './kit.js';
import { cost } from './cost.js';
import { counterKind } from './counterWords.js';
import { filterPhrase, sortFilter } from './filter.js';
import { eitherPay } from './offers.js';

const IT: Ref = { t: 'it' };
const ME: Ref = { t: 'self' };
const THEY: Ref = { t: 'bound', name: 'player' };
const everyOne: P<'eachPlayer' | 'eachOpponent'> = alt(map(lit('each player'), () => 'eachPlayer' as const), map(lit('each opponent'), () => 'eachOpponent' as const));
type Said = { f: ObjectFilter; plural?: boolean };
/** Permanents with nobody said to control them, or null. */
const loose = (f: Said): ObjectFilter | null => (f.f.controller !== undefined || (f.f.zone !== undefined && f.f.zone !== 'battlefield') ? null : f.f);
/** Cards with nothing said of where they are, or null. */
const card = (f: Said): ObjectFilter | null => { const { zone, ...what } = f.f; return f.plural || what.controller !== undefined || (zone !== undefined && zone !== 'battlefield' && zone !== 'hand') ? null : what; };

/** "Each player reveals the top card of their library, loses life equal to that card's mana value, then puts it into their hand" (CR 101.4). */
const topForLife: P<StepIR[]> = map(seq(everyOne, lit('reveals the top card of their library'), punct(','), lit("loses life equal to that card's mana value"), punct(','), opt(word('then', 'and')), lit('puts it into their hand')), ([who]): StepIR[] =>
  [{ op: 'eachDoes', who, body: { steps: [{ op: 'look', who: 'thatPlayer', zone: 'library', n: 1, reveal: true }, { op: 'loseLife', who: 'thatPlayer', n: { stat: 'manaValue', of: IT } }, { op: 'move', what: IT, to: 'hand' }] } }]);

const lifePaid = map(seq(number, word('life')), ([n]) => ({ parts: [{ k: 'life' as const, n }] }));
const price = alt(lifePaid, cost);
/** "For each player, ~ deals 1 damage to that player unless they pay {B} or {3}" (CR 118.12a). */
const hurtUnless: P<StepIR[]> = map(seq(alt(map(lit('for each player'), () => 'eachPlayer' as const), map(lit('for each opponent'), () => 'eachOpponent' as const)), punct(','), lit('~ deals'), number, lit('damage to that player unless they pay'), price, opt(seq(word('or'), price))), ([who, , , n, , a, b]): StepIR[] => {
  const otherwise = { steps: [{ op: 'damage' as const, n, to: THEY }] };
  return [b ? eitherPay(who, [a, b[1]], { otherwise, each: true }) : { op: 'pay', who, cost: a, otherwise, each: true }];
});
/** "That player may pay {R}{R} or 2 life. If the player does, they gain control of ~". */
const buysIt: P<StepIR[]> = map(seq(lit('that player may pay'), price, word('or'), price, punct('.'), alt(lit('if the player does'), lit('if that player does'), lit('if they do')), punct(','), alt(word('they'), lit('that player')), word('gain', 'gains'), lit('control of ~')), ([, a, , b]): StepIR[] =>
  [eitherPay('thatPlayer', [a, b], { then: { steps: [{ op: 'control', what: ME, dur: 'permanent', who: 'thatPlayer' }] } })]);

/** "Each player chooses a nonland permanent and puts a doom counter on it": each its own, in turn order (CR 101.4). */
const marksOne: P<StepIR[]> = map(seq(everyOne, word('chooses'), word('a', 'an'), filterPhrase, lit('and puts'), word('a', 'an'), counterKind, lit('counter on it')), ([who, , , f, , , kind]): StepIR[] | null => {
  const what = loose(f);
  return f.plural || !what ? null : [{ op: 'eachDoes', who, body: { steps: [{ op: 'chooses', who: 'thatPlayer', filter: what, n: 1, any: true }, { op: 'counters', kind, n: 1, on: IT }] } }];
});

/** "That player sacrifices a creature of their choice that they controlled since the beginning of the turn": in that player's own turn. */
const heldOne: P<StepIR[]> = map(seq(lit('that player sacrifices'), word('a', 'an'), filterPhrase, lit('of their choice that they controlled since the beginning of the turn')), ([, , f]): StepIR[] | null => {
  const what = loose(f);
  return f.plural || !what || what.trait ? null : [{ op: 'playerSacrifices', who: 'thatPlayer', filter: sortFilter({ ...what, trait: { activeHeld: true } }), n: 1 }];
});

/** "Return any number of artifact creature cards with total mana value 6 or less from your graveyard to the battlefield": chosen as it is done (CR 608.2d). */
const fewBack: P<StepIR[]> = map(seq(lit('return any number of'), filterPhrase, lit('with total mana value'), number, lit('or less from your graveyard to the battlefield')), ([, f, , n]): StepIR[] | null => {
  const { zone, ...what } = f.f;
  return !f.plural || what.controller !== undefined || (zone !== undefined && zone !== 'battlefield') ? null
    : [{ op: 'chooses', who: 'you', filter: sortFilter({ ...what, zone: 'graveyard', controller: 'you' }), n: 99, upTo: true, any: true, atMost: { stat: 'manaValue', n } }, { op: 'move', what: IT, to: 'battlefield' }];
});

/** "Move all +1/+1 counters from all creatures onto it", "move any number of +1/+1 counters from other permanents you control onto ~" (CR 122.5). */
const gathers: P<StepIR[]> = map(seq(word('move'), alt(map(word('all'), () => true), map(lit('any number of'), () => false)), counterKind, lit('counters from'), opt(word('all')), filterPhrase, word('onto'), alt(word('it'), lit('~'))), ([, all, kind, , , f]): StepIR[] | null =>
  (!f.plural || (f.f.zone !== undefined && f.f.zone !== 'battlefield') ? null : [{ op: 'moveCounters', from: { t: 'each', filter: sortFilter({ ...f.f, other: true }) }, to: ME, kind, ...(all ? { all: true as const } : { any: true as const }) }]));

/** "Pay {E}{E}. If you can't, ...": it has to be paid when it can be (CR 107.14, 118.12). */
const mustPay: P<StepIR[]> = map(seq(word('pay'), cost, punct('.'), lit("if you can't"), punct(','), lit("return ~ to its owner's hand and you get"), cost), ([, c, , , , , back]): StepIR[] | null => {
  const [one, got] = [c.parts[0], back.parts[0]];
  if (c.mana || back.mana || c.parts.length !== 1 || back.parts.length !== 1 || one?.k !== 'energy' || got?.k !== 'energy' || typeof one.n !== 'number' || typeof got.n !== 'number') return null;
  return [{ op: 'if', cond: { c: 'compare', a: { playerCounters: 'energy', of: 'you' }, cmp: '>=', b: one.n }, then: { steps: [{ op: 'counters', kind: 'energy', n: one.n, on: { t: 'player', p: 'you' }, remove: true }] },
    otherwise: { steps: [{ op: 'returnToHand', what: ME }, { op: 'counters', kind: 'energy', n: got.n, on: { t: 'player', p: 'you' } }] } }];
});

/** "You may have it deal 2 damage to another creature you control": chosen as it is done, no target (CR 608.2d). */
const hurtsOwn: P<StepIR[]> = map(seq(lit('it deal'), number, lit('damage to another'), filterPhrase), ([, n, , f]): StepIR[] | null =>
  (f.plural || f.f.controller !== 'you' || (f.f.zone !== undefined && f.f.zone !== 'battlefield') ? null : [{ op: 'chooses', who: 'you', filter: sortFilter({ ...f.f, other: true }), n: 1 }, { op: 'damage', n, to: IT, from: ME }]));

/** "Put a stun counter on each of those creatures you don't control": of those the instruction before acted on (CR 608.2c). */
const notYours: P<StepIR[]> = map(seq(word('put'), word('a', 'an'), counterKind, lit("counter on each of those creatures you don't control")), ([, , kind]): StepIR[] =>
  [{ op: 'eachOne', what: IT, body: { steps: [{ op: 'if', cond: { c: 'not', cond: { c: 'is', what: IT, filter: { controller: 'you' } } }, then: { steps: [{ op: 'counters', kind, n: 1, on: IT }] } }] } }]);

/** "That player reveals the top two cards of their library. You choose one of those cards and put it into their graveyard": the other stays (CR 701.20). */
const youBuryOne: P<StepIR[]> = map(seq(lit('that player reveals the top'), number, lit('cards of their library'), punct('.'), lit('you choose one of those cards and put it into their graveyard')), ([, n]): StepIR[] =>
  [{ op: 'dig', who: 'you', n, take: 1, must: true, to: 'graveyard', rest: 'top', reveal: true, of: THEY }]);

/** "Discard two cards unless you discard an instant or sorcery card or a creature card with flying". */
const orThat: P<StepIR[]> = map(seq(lit('discard'), number, lit('cards unless you discard'), word('a', 'an'), filterPhrase, word('or'), word('a', 'an'), filterPhrase), ([, n, , , a, , , b]): StepIR[] | null => {
  const [x, y] = [card(a), card(b)];
  return !x || !y ? null : [{ op: 'pay', who: 'you', cost: { parts: [{ k: 'discard', what: { t: 'choose', filter: { zone: 'hand', anyOf: [x, y] } }, n: 1 }] }, otherwise: { steps: [{ op: 'discard', who: 'you', n }] } }];
});

/** "You may sacrifice an artifact, enchantment, or token": a token of any kind (CR 111.1). */
const oneOfThree: P<StepIR[]> = map(lit('sacrifice an artifact , enchantment , or token'), (): StepIR[] => [{ op: 'playerSacrifices', who: 'you', filter: { anyOf: [{ types: ['artifact'] }, { types: ['enchantment'] }, { token: true }] }, n: 1 }]);

/** "The player with the lowest life total gains control of ~. If two or more players are tied for lowest life total, you choose one of them, and that player gains control of ~" (CR 608.2d). */
const toLowest: P<StepIR[]> = map(seq(lit('the player with the lowest life total gains control of ~'), punct('.'), lit('if two or more players are tied for lowest life total , you choose one of them , and that player gains control of ~')), (): StepIR[] =>
  [{ op: 'choosePlayer', from: 'any', most: { minus: [0, { lifeOf: 'thatPlayer' }] } }, { op: 'control', what: ME, dur: 'permanent', who: 'thatPlayer' }]);

/** "Discard any number of land cards". */
const someKind: P<StepIR[]> = map(seq(lit('discard any number of'), filterPhrase), ([, f]): StepIR[] | null => {
  const what = f.plural ? card({ f: f.f }) : null;
  return !what || Object.keys(what).length === 0 ? null : [{ op: 'discard', who: 'you', n: 99, upTo: true, filter: what }];
});
/** "Discard any number of creature cards. For each card discarded this way, put two +1/+1 counters on ~": all of them at once (CR 608.2h). */
const growsBy: P<StepIR[]> = map(seq(lit('discard any number of'), alt(filterPhrase, map(word('cards'), () => ({ f: {} as ObjectFilter, plural: true }))), punct('.'), lit('for each card discarded this way'), punct(','), word('put'), number, counterKind, word('counter', 'counters'), word('on'), alt(word('it'), lit('~'))), ([, f, , , , , n, kind]): StepIR[] | null => {
  const what = f.plural ? card({ f: f.f }) : null;
  return !what ? null : [{ op: 'discard', who: 'you', n: 99, upTo: true, ...(Object.keys(what).length > 0 ? { filter: what } : {}) }, { op: 'counters', kind, n: n === 1 ? { result: 'discarded' } : { times: n, of: { result: 'discarded' } }, on: ME }];
});

export const tailFew: P<StepIR[]>[] = [topForLife, hurtUnless, marksOne, heldOne, fewBack, gathers, hurtsOwn, notYours, orThat, oneOfThree, someKind];
/** Those that run over a full stop (effect.ts acrossSentences). */
export const fewAcross: P<StepIR[]> = alt<P<StepIR[]>[]>(buysIt, mustPay, youBuryOne, toLowest, growsBy);
