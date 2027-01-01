// Instructions one or two cards print, mostly of triggered abilities: each player's top card, a payment of either of two
// things, counters gathered onto one permanent, one of two cards turned up, what stays tapped.
import type { EffectIR, ObjectFilter, Ref, StepIR } from '../../ir.js';
import { dataSpan } from '../../ir.js';
import type { P } from './kit.js';
import { alt, lit, map, number, opt, punct, seq, tok, word } from './kit.js';
import { cost } from './cost.js';
import { counterKind } from './counterWords.js';
import { filterPhrase, sortFilter } from './filter.js';
import { eitherPay } from './offers.js';
import { amount, equalTo } from './quantity.js';
import { objectRef, target } from './target.js';
import { PLAIN_KEYWORDS, keywordName } from './vocab.js';

/** "4/1": a power and toughness in plain numbers. */
const SIZE: P<readonly [number, number]> = tok((t) => (t.k === 'pt' && /^\d+$/.test(t.p) && /^\d+$/.test(t.t) ? [Number(t.p), Number(t.t)] as const : null));
const IT: Ref = { t: 'it' };
const ME: Ref = { t: 'self' };
/** "It" that has to be a permanent named before (text/settleThat.ts). */
const THAT: Ref = { t: 'it', noun: 'creature' };
/** What the event was about, whatever was chosen since. */
const EVENTS_OWN: Ref = { t: 'bound', name: 'it' };
const THEY: Ref = { t: 'bound', name: 'player' };
const everyOne: P<'eachPlayer' | 'eachOpponent'> = alt(map(lit('each player'), () => 'eachPlayer' as const), map(lit('each opponent'), () => 'eachOpponent' as const));
type Said = { f: ObjectFilter; plural?: boolean };
const withoutOther = ({ other: _o, ...f }: ObjectFilter): ObjectFilter => f;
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
const fewBack: P<StepIR[]> = map(seq(lit('return any number of'), filterPhrase, lit('with total'), alt(map(lit('mana value'), () => 'manaValue' as const), map(word('power'), () => 'power' as const)), amount, lit('or less from your graveyard to the battlefield')), ([, f, , stat, n]): StepIR[] | null => {
  const { zone, ...what } = f.f;
  return !f.plural || what.controller !== undefined || (zone !== undefined && zone !== 'battlefield') ? null
    : [{ op: 'chooses', who: 'you', filter: sortFilter({ ...what, zone: 'graveyard', controller: 'you' }), n: 99, upTo: true, any: true, atMost: { stat, n } }, { op: 'move', what: IT, to: 'battlefield' }];
});

/** "Move all +1/+1 counters from all creatures onto it", "move any number of +1/+1 counters from other permanents you control onto ~" (CR 122.5). None are moved from the one they go to (effects/counters.ts), which is what "other" says. */
const gathers: P<StepIR[]> = map(seq(word('move'), alt(map(word('all'), () => true), map(lit('any number of'), () => false)), counterKind, lit('counters from'), opt(word('all')), filterPhrase, word('onto'), alt(map(word('it'), () => THAT), map(lit('~'), () => ME))), ([, all, kind, , , f, , to]): StepIR[] | null =>
  (!f.plural || (f.f.zone !== undefined && f.f.zone !== 'battlefield') ? null : [{ op: 'moveCounters', from: { t: 'each', filter: withoutOther(f.f) }, to, kind, ...(all ? { all: true as const } : { any: true as const }) }]));

/** "Pay {E}{E}. If you can't, ...": it has to be paid when it can be (CR 107.14, 118.12). */
const mustPay: P<StepIR[]> = map(seq(word('pay'), cost, punct('.'), lit("if you can't"), punct(','), lit("return ~ to its owner's hand and you get"), cost), ([, c, , , , , back]): StepIR[] | null => {
  const [one, got] = [c.parts[0], back.parts[0]];
  if (c.mana || back.mana || c.parts.length !== 1 || back.parts.length !== 1 || one?.k !== 'energy' || got?.k !== 'energy' || typeof one.n !== 'number' || typeof got.n !== 'number') return null;
  return [{ op: 'if', cond: { c: 'compare', a: { playerCounters: 'energy', of: 'you' }, cmp: '>=', b: one.n }, then: { steps: [{ op: 'counters', kind: 'energy', n: one.n, on: { t: 'player', p: 'you' }, remove: true }] },
    otherwise: { steps: [{ op: 'returnToHand', what: ME }, { op: 'counters', kind: 'energy', n: got.n, on: { t: 'player', p: 'you' } }] } }];
});

/** "You may have it deal 2 damage to another creature you control": chosen as it is done, no target (CR 608.2d). */
const hurtsOwn: P<StepIR[]> = map(seq(lit('it deal'), number, lit('damage to another'), filterPhrase), ([, n, , f]): StepIR[] | null => {
  // (Of those the player controls: that is what "chooses" offers.)
  const { controller, ...what } = withoutOther(f.f);
  return f.plural || controller !== 'you' || (what.zone !== undefined && what.zone !== 'battlefield') ? null : [{ op: 'chooses', who: 'you', filter: sortFilter({ ...what, notRef: IT }), n: 1 }, { op: 'damage', n, to: IT, from: EVENTS_OWN }];
});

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

/** "That player taps an untapped artifact, creature, or land they control for each fade counter on ~" (CR 608.2d): all of them at once. */
const tapsFor: P<StepIR[]> = map(seq(lit('that player taps'), word('a', 'an'), filterPhrase, lit('they control for each'), counterKind, lit('counter on ~')), ([, , f, , kind]): StepIR[] | null => {
  const what = loose(f);
  return f.plural || !what ? null : [{ op: 'chooses', who: 'thatPlayer', filter: what, n: { countersOn: ME, kind } }, { op: 'tap', what: IT }];
});

/** "For each opponent, choose a creature with the greatest power among creatures that player controls": you choose among those tied (CR 608.2d). */
const strongest: P<StepIR[]> = map(seq(alt(map(lit('for each opponent'), () => 'eachOpponent' as const), map(lit('for each player'), () => 'eachPlayer' as const)), punct(','), word('choose'), word('a', 'an'), filterPhrase, lit('with the greatest'), alt(map(word('power'), () => 'power' as const), map(lit('mana value'), () => 'manaValue' as const)), word('among'), filterPhrase),
  ([who, , , , f, , greatest, , g]): StepIR[] | null => {
    const { controller, ...of } = g.f;
    const [one, all] = [loose(f), controller === 'thatPlayer' ? of : null];
    return !one || !all || f.plural || !g.plural || JSON.stringify(one) !== JSON.stringify(all) ? null : [{ op: 'chooses', who, filter: one, n: 1, by: 'you', greatest }];
  });

/** "Any player may pay half their life, rounded up. If a player does, counter ~": the first in turn order who does (CR 101.4, 107.1a). */
const halfToStop: P<StepIR[]> = map(seq(alt(map(lit('any player'), () => 'eachPlayer' as const), map(lit('any opponent'), () => 'eachOpponent' as const)), lit('may pay half their life'), opt(punct(',')), lit('rounded up'), punct('.'), lit('if a player does'), punct(','), lit('counter ~')), ([who]): StepIR[] =>
  [{ op: 'pay', who, cost: { parts: [{ k: 'life', n: { half: { lifeOf: 'thatPlayer' }, up: true } }] }, then: { steps: [{ op: 'counter', what: ME }] } }]);

/** "Counter it if a card with the same name is in a graveyard or a nontoken permanent with the same name is on the battlefield" (CR 201.2). */
const counterTwin: P<StepIR[]> = map(lit('counter it if a card with the same name is in a graveyard or a nontoken permanent with the same name is on the battlefield'), (): StepIR[] =>
  [{ op: 'if', cond: { c: 'sameNamed', among: [{ zone: 'graveyard' }, { token: false }] }, then: { steps: [{ op: 'counter', what: IT }] } }]);

/** "Put the same number of each kind of counter on that creature", after "if ~ has counters on it": as many as ~ has (CR 122.6). */
const likeMine: P<StepIR[]> = map(seq(lit('put the same number of each kind of counter on'), objectRef), ([, on]): StepIR[] | null => (on.t === 'it' ? [{ op: 'counters', kind: '*', n: 0, on, like: ME }] : null));

/** "Choose one of them", of the several things the event was about. */
const oneOfThem: P<StepIR[]> = map(lit('choose one of them'), (): StepIR[] => [{ op: 'chooses', who: 'you', filter: {}, n: 1, among: true }]);

/** "Return the exiled cards to their owner's graveyard": of the cards this ability's source exiled (CR 607.2a). */
const toYards: P<StepIR[]> = map(seq(word('return', 'put'), alt(lit('the exiled cards'), lit('all cards exiled with ~')), word('to', 'into'), word('their'), alt(lit("owner's"), lit("owners'")), word('graveyard', 'graveyards')), (): StepIR[] => [{ op: 'move', what: { t: 'linked', key: 'exiled', all: true }, to: 'graveyard' }]);

/** "Choose flying or indestructible at random. ~ gains that ability until end of turn": one of the two, by the seeded generator. */
const eitherAtRandom: P<StepIR[]> = map(seq(word('choose'), keywordName, word('or'), keywordName, lit('at random'), punct('.'), lit('~ gains that ability until end of turn')), ([, a, , b]): StepIR[] | null =>
  (!PLAIN_KEYWORDS.has(a) || !PLAIN_KEYWORDS.has(b) ? null : [{ op: 'modal', min: 1, max: 1, random: true, modes: [a, b].map((kw) => ({ steps: [{ op: 'grant' as const, what: ME, abilities: [{ kind: 'keyword' as const, kw, conf: 'understood' as const, span: dataSpan(kw) }], dur: 'untilEOT' as const }] })) }]));

/** "~'s base toughness becomes equal to 1 plus the number of creature cards in your graveyard": what it is as this is carried out, from then on (CR 613.4b, 608.2h). */
const sizeBecomes: P<StepIR[]> = map(seq(lit("~ 's base"), word('power', 'toughness'), word('becomes'), equalTo), ([, which, , n]): StepIR[] =>
  [{ op: 'become', what: ME, mods: [{ layer: '7b', modify: { k: 'setPT', power: which === 'power' ? n : null, toughness: which === 'power' ? null : n } }], dur: 'permanent' }]);

/** "~'s base power and toughness become 4/1 or 1/4 until end of turn": one of the two, chosen as it is done. */
const eitherSize: P<StepIR[]> = map(seq(lit("~ 's base power and toughness become"), SIZE, word('or'), SIZE, lit('until end of turn')), ([, a, , b]): StepIR[] => {
  const as = ([p, t]: readonly [number, number]): EffectIR => ({ steps: [{ op: 'become', what: ME, mods: [{ layer: '7b', modify: { k: 'setPT', power: p, toughness: t } }], dur: 'untilEOT' }] });
  return [{ op: 'modal', who: 'you', min: 1, max: 1, modes: [as(a), as(b)] }];
});

/** "Until end of turn, target creature has base power 1 or base toughness 1": one target, and one of the two chosen as it is done (CR 608.2d, 613.4b). */
const eitherBase: P<StepIR[]> = map(seq(lit('until end of turn'), punct(','), target, lit('has base power'), number, lit('or base toughness'), number), ([, , what, , p, , t]): StepIR[] | null => {
  const as = (power: number | null, toughness: number | null): EffectIR => ({ steps: [{ op: 'become', what: IT, mods: [{ layer: '7b', modify: { k: 'setPT', power, toughness } }], dur: 'untilEOT' }] });
  return what.t !== 'target' || what.req.what !== 'object' || what.req.max !== 1 ? null : [{ op: 'aim', what }, { op: 'modal', who: 'you', min: 1, max: 1, modes: [as(p, null), as(null, t)] }];
});

/** "Exile all artifacts, creatures, and lands from the battlefield, all cards from all graveyards, and all cards from all hands": one instruction, so all of them at once (CR 608.2c, 603.2c). */
const everythingGoes: P<StepIR[]> = map(seq(lit('exile all'), filterPhrase, lit('from the battlefield , all cards from all graveyards , and all cards from all hands')), ([, f]): StepIR[] | null => {
  const what = loose(f);
  return !f.plural || !what ? null : [{ op: 'exile', what: { t: 'several', of: [{ t: 'each', filter: what }, { t: 'each', filter: { zone: 'graveyard' } }, { t: 'each', filter: { zone: 'hand' } }] } }];
});

/** "Defending player chooses a nonland card in your graveyard" (CR 608.2d): the card is "it" for what follows. */
const theyPickMine: P<StepIR[]> = map(seq(lit('defending player chooses'), word('a', 'an'), filterPhrase), ([, , f]): StepIR[] | null =>
  (f.plural || f.f.zone !== 'graveyard' || f.f.controller !== 'you' ? null : [{ op: 'chooses', who: 'defendingPlayer', filter: f.f, n: 1, any: true }]));

/** "Target enchantment deals damage equal to its mana value to its controller unless that player sacrifices it" (CR 118.12a). */
const burnsOrGoes: P<StepIR[]> = map(seq(target, lit('deals damage equal to its mana value to its controller unless that player sacrifices it')), ([what]): StepIR[] | null =>
  (what.t !== 'target' || what.req.what !== 'object' || what.req.max !== 1 || what.req.min !== 1 ? null : [{ op: 'aim', what }, { op: 'may', who: 'controllerOfIt', body: { steps: [{ op: 'sacrifice', what: IT, byController: true }] },
    ifYouDont: { steps: [{ op: 'damage', n: { stat: 'manaValue', of: IT }, to: { t: 'player', p: 'controllerOfIt' }, from: IT }] } }]));

/** "Exile those tokens when ~ leaves the battlefield" (CR 603.7): the tokens stay "it", not the source that left. */
const goWithMe: P<StepIR[]> = map(alt(lit('exile that token when ~ leaves the battlefield'), lit('exile those tokens when ~ leaves the battlefield')), (): StepIR[] =>
  [{ op: 'delayed', when: { ev: 'leaves', filter: { nameIsSelf: true }, keepsIt: true }, body: { steps: [{ op: 'exile', what: IT }] }, once: true }]);

/** "Its base power and toughness become equal to ~'s power and toughness until end of turn": what ~ has as this is carried out (CR 613.4b, 608.2h). */
const sizeOfMine: P<StepIR[]> = map(lit("its base power and toughness become equal to ~ 's power and toughness until end of turn"), (): StepIR[] =>
  [{ op: 'become', what: IT, mods: [{ layer: '7b', modify: { k: 'setPT', power: { stat: 'power', of: ME }, toughness: { stat: 'toughness', of: ME } } }], dur: 'untilEOT' }]);

/** "The exiled card's owner may cast that card without paying its mana cost" (CR 608.2g): they cast it, and control the spell. */
const ownerCasts: P<StepIR[]> = map(lit("the exiled card's owner may cast that card without paying its mana cost"), (): StepIR[] => [{ op: 'castNow', what: { t: 'linked', key: 'exiled' }, by: 'ownersOfExiled', optional: true, free: true }]);

/** "Return that card to the battlefield at the beginning of the next end step if ~ is still on the battlefield" (CR 603.7): asked then, not now. */
const backIfHere: P<StepIR[]> = map(seq(lit('return that card to the battlefield at the beginning of the next end step if ~ is still on the battlefield')), (): StepIR[] =>
  [{ op: 'delayed', when: { ev: 'step', step: 'end', whose: 'each' }, body: { steps: [{ op: 'if', cond: { c: 'is', what: ME, filter: { zone: 'battlefield' } }, then: { steps: [{ op: 'move', what: IT, to: 'battlefield' }] } }] } }]);

/** "Discard any number of land cards". */
const someKind: P<StepIR[]> = map(seq(lit('discard any number of'), filterPhrase), ([, f]): StepIR[] | null => {
  const what = f.plural ? card({ f: f.f }) : null;
  return !what || Object.keys(what).length === 0 ? null : [{ op: 'discard', who: 'you', n: 99, upTo: true, filter: what }];
});
/** "Discard any number of creature cards. For each card discarded this way, put two +1/+1 counters on ~": all of them at once (CR 608.2h). "On it" is what was spoken of before the cards. */
const growsBy: P<StepIR[]> = map(seq(lit('discard any number of'), alt(filterPhrase, map(word('cards'), () => ({ f: {} as ObjectFilter, plural: true }))), punct('.'), lit('for each card discarded this way'), punct(','), word('put'), number, counterKind, word('counter', 'counters'), word('on'), alt(map(word('it'), () => IT), map(lit('~'), () => ME))), ([, f, , , , , n, kind, , , on]): StepIR[] | null => {
  const what = f.plural ? card({ f: f.f }) : null;
  return !what ? null : [{ op: 'discard', who: 'you', n: 99, upTo: true, ...(Object.keys(what).length > 0 ? { filter: what } : {}), ...(on === IT ? { keepIt: true as const } : {}) }, { op: 'counters', kind, n: n === 1 ? { result: 'discarded' } : { times: n, of: { result: 'discarded' } }, on }];
});

export const tailFew: P<StepIR[]>[] = [topForLife, hurtUnless, marksOne, heldOne, fewBack, gathers, hurtsOwn, notYours, orThat, oneOfThree, someKind, tapsFor, strongest, counterTwin, likeMine, toYards, oneOfThem, sizeBecomes, eitherSize, eitherBase, everythingGoes, theyPickMine, burnsOrGoes, ownerCasts, backIfHere, goWithMe, sizeOfMine];
/** Those that run over a full stop (effect.ts acrossSentences). */
export const fewAcross: P<StepIR[]> = alt<P<StepIR[]>[]>(buysIt, mustPay, youBuryOne, toLowest, growsBy, halfToStop, eitherAtRandom);
