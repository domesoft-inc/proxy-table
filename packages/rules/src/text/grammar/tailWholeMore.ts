// More instructions of several sentences one or two cards print, read whole: what is done instead where a condition holds, what "that player
// or that planeswalker's controller" does, a counter on either of two, and sums of what a loop did.
import type { ConditionIR, ObjectFilter, Ref, StepIR } from '../../ir.js';
import { SAME_AIM } from '../../ir.js';
import type { P } from './kit.js';
import { alt, lazy, lit, map, number, opt, punct, seq, word } from './kit.js';
import { filterPhrase, sortFilter } from './filter.js';
import { cardOnly } from './library.js';
import { condition, effectCondition } from './condition.js';
import { counterKind } from './counterWords.js';
import { target } from './target.js';

type Steps = StepIR[];
type Aimed = Extract<Ref, { t: 'target' }>;
const IT: Ref = { t: 'it' };
const dot = seq(punct('.'), opt(word('then')), opt(punct(',')));
/** The same target said again. */
const same = (r: Aimed): Ref => ({ ...r, i: SAME_AIM });
const one: P<Aimed> = map(lazy(() => target), (r) => (r.t === 'target' && r.req.what === 'object' && r.req.max === 1 && r.req.min === 1 ? r : null));
const aimed: P<Aimed> = map(lazy(() => target), (r) => (r.t === 'target' && r.req.what === 'object' ? r : null));
/** "If ...,". */
const when: P<ConditionIR> = map(seq(word('if'), alt(lazy(() => effectCondition), lazy(() => condition)), punct(',')), ([, c]) => c);

// --- instead ---
/** "Exile target creature if it has mana value 3 or less or its controller has three or more poison counters." */
const smallOrPoisoned: P<Steps> = map(seq(word('exile'), one, lit('if it has mana value'), number, lit('or less or its controller has three or more poison counters')), ([, what, , n]): Steps =>
  [{ op: 'aim', what }, { op: 'if', cond: { c: 'any', conds: [{ c: 'is', what: IT, filter: { manaValue: ['<=', n] } }, { c: 'controllerPoisoned', what: IT, n: 3 }] }, then: { steps: [{ op: 'exile', what: same(what) }] } }]);
/** "Gain control of target creature if its toughness is 2 or less. If this spell's madness cost was paid, instead gain control of that creature if its toughness is X or less" (CR 107.3). */
const smallOrX: P<Steps> = map(seq(lit('gain control of'), one, lit('if its toughness is'), number, lit('or less'), dot, when, lit('instead gain control of that creature if its toughness is x or less')), ([, what, , n, , , cond]): Steps => {
  const take = (c: ConditionIR): Steps => [{ op: 'if', cond: c, then: { steps: [{ op: 'control', what: same(what), dur: 'permanent' }] } }];
  return [{ op: 'aim', what }, { op: 'if', cond, then: { steps: take({ c: 'is', what: IT, filter: { powerIs: { cmp: '<=', n: { x: true }, of: 'toughness' } } }) }, otherwise: { steps: take({ c: 'is', what: IT, filter: { toughness: ['<=', n] } }) } }];
});
const order = alt(map(lit('in any order'), () => ({ order: true as const })), map(lit('in a random order'), () => ({ random: true as const })));
/** "Look at the top four cards of your library. If ..., look at the top eight cards of your library instead. Put two of them into your hand and the rest on the bottom of your library in a random order." */
const looksDeeper: P<Steps> = map(seq(lit('look at the top'), number, lit('cards of your library'), dot, when, lit('look at the top'), number, lit('cards of your library instead'), dot, word('put'), number, lit('of them into your hand and the rest on the bottom of your library'), order), ([, few, , , cond, , many, , , , take, , how]): Steps => {
  const dig = (n: number): Steps => [{ op: 'dig', who: 'you', n, take, to: 'hand', rest: 'bottom', ...how }];
  return [{ op: 'if', cond, then: { steps: dig(many) }, otherwise: { steps: dig(few) } }];
});
const goesTo = alt(map(lit('onto the battlefield'), () => 'battlefield' as const), map(lit('into your hand'), () => 'hand' as const));
/** "Reveal the top five cards of your library. You may put a creature card from among them into your hand. Put the rest into your graveyard. If ..., put up to two creature cards from among the revealed cards into your hand instead of one" (CR 608.2c). */
const oneOrTwo: P<Steps> = map(seq(lit('reveal the top'), number, lit('cards of your library'), dot, lit('you may put a'), filterPhrase, lit('from among them'), goesTo, dot, lit('put the rest into your graveyard'), dot, when,
  alt(lit('put up to two'), lit('you may put two')), filterPhrase, opt(lit('from among the revealed cards')), goesTo, lit('instead of one')), ([, n, , , , f, , to, , , , cond, , g, , again]): Steps | null => {
  const filter = f.plural ? null : cardOnly(f.f);
  if (filter === null || to !== again || JSON.stringify(cardOnly(g.f)) !== JSON.stringify(filter)) return null;
  const dig = (take: number): Steps => [{ op: 'dig', who: 'you', n, take, filter, to, rest: 'graveyard', reveal: true }];
  return [{ op: 'if', cond, then: { steps: dig(2) }, otherwise: { steps: dig(1) } }];
});
/** "You may reveal a creature or land card from among them and put it into your hand. If you gained life this turn, you may instead reveal two creature and/or land cards from among them and put them into your hand. Put the rest on the bottom ..." */
const showsTwo: P<Steps> = map(seq(lit('look at the top'), number, lit('cards of your library'), dot, lit('you may reveal a'), filterPhrase, lit('from among them and put it into your hand'), dot, when, lit('you may instead reveal two'), filterPhrase, lit('from among them and put them into your hand'), dot, lit('put the rest on the bottom of your library'), order), ([, n, , , , f, , , cond, , , , , , how]): Steps | null => {
  const filter = f.plural ? null : cardOnly(f.f);
  const dig = (take: number): Steps => [{ op: 'dig', who: 'you', n, take, filter: filter as ObjectFilter, to: 'hand', rest: 'bottom', revealTaken: true, ...how }];
  return filter === null ? null : [{ op: 'if', cond, then: { steps: dig(2) }, otherwise: { steps: dig(1) } }];
});
/** "Target opponent sacrifices a creature that attacked or blocked this turn. If ..., that player sacrifices two of those creatures instead." */
const fighters: P<Steps> = map(seq(lit('target opponent sacrifices a creature that attacked or blocked this turn'), dot, when, lit('that player sacrifices two of those creatures instead')), ([, , cond]): Steps => {
  const lose = (n: number): Steps => [{ op: 'playerSacrifices', who: 'thatPlayer', filter: { types: ['creature'], anyOf: [{ attackedThisTurn: true }, { trait: { fought: { as: 'blocker' } } }] }, n }];
  return [{ op: 'eachDoes', who: 'targetOpponent', body: { steps: [{ op: 'if', cond, then: { steps: lose(2) }, otherwise: { steps: lose(1) } }] } }];
});
/** "Return target card from your graveyard to your hand. Put up to one other target card from your graveyard on top of your library. If ..., instead return those cards to your hand and exile ~": it is exiled either way. */
const topOrHand: P<Steps> = map(seq(word('return'), one, lit('to your hand'), dot, word('put'), aimed, lit('on top of your library'), dot, when, lit('instead return those cards to your hand and exile ~')), ([, a, , , , b, , , cond]): Steps =>
  [{ op: 'returnToHand', what: a }, { op: 'aim', what: b }, { op: 'if', cond, then: { steps: [{ op: 'returnToHand', what: same(b) }] }, otherwise: { steps: [{ op: 'move', what: same(b), to: 'library', pos: 'top' }] } }, { op: 'exile', what: { t: 'self' } }]);
/** "Destroy target black creature or black planeswalker. If that permanent was a Liliana planeswalker, her controller loses 3 life": what it was, destroyed or not. */
const whoseWalker: P<Steps> = map(seq(word('destroy'), one, dot, lit('if that permanent was a'), filterPhrase, punct(','), alt(lit('~ controller loses'), lit('(her|his|its|their) controller loses')), number, word('life')), ([, what, , , f, , , n]): Steps | null =>
  (f.plural || f.f.controller !== undefined ? null : [{ op: 'aim', what }, { op: 'if', cond: { c: 'is', what: IT, filter: f.f }, then: { steps: [{ op: 'destroy', what: same(what) }, { op: 'loseLife', who: 'controllerOfIt', n }] }, otherwise: { steps: [{ op: 'destroy', what: same(what) }] } }]));
/** "Destroy target enchantment. If a permanent you controlled or a token was destroyed this way, draw a card." */
const yoursOrToken: P<Steps> = map(seq(word('destroy'), one, dot, lit('if a permanent you controlled or a token was destroyed this way , draw a card')), ([, what]): Steps =>
  [{ op: 'aim', what }, { op: 'if', cond: { c: 'is', what: IT, filter: { anyOf: [{ controller: 'you' }, { token: true }] } }, then: { steps: [{ op: 'destroy', what: same(what) }, { op: 'if', cond: { c: 'result', of: 'destroyed' }, then: { steps: [{ op: 'draw', who: 'you', n: 1 }] } }] }, otherwise: { steps: [{ op: 'destroy', what: same(what) }] } }]);
/** "Counter target spell. If the amount of mana spent to cast that spell was less than its mana value, you draw a card" (CR 601.2h, 202.3). */
const paidLess: P<Steps> = map(seq(word('counter'), one, dot, lit('if the amount of mana spent to cast that spell was less than its mana value , you draw a card')), ([, what]): Steps =>
  [{ op: 'aim', what }, { op: 'if', cond: { c: 'compare', a: { spent: 'any', of: 'spell' }, cmp: '<', b: { stat: 'manaValue', of: IT } }, then: { steps: [{ op: 'counter', what: same(what) }, { op: 'draw', who: 'you', n: 1 }] }, otherwise: { steps: [{ op: 'counter', what: same(what) }] } }]);
/** "Destroy target nonblack creature. It can't be regenerated. You gain control of all Equipment that were attached to it": those on it before, whether it was destroyed or not (CR 608.2c, 608.2h). */
const armsToo: P<Steps> = map(seq(word('destroy'), one, dot, lit("it can't be regenerated"), dot, lit('you gain control of all equipment that were attached to it')), ([, what]): Steps =>
  [{ op: 'aim', what, note: 'attached' }, { op: 'destroy', what: same(what), noRegenerate: true }, { op: 'control', what: { t: 'wasAttached', filter: { subtypes: ['Equipment'] }, noted: true }, dur: 'permanent' }]);

// --- that player or that planeswalker's controller ---
const walkerOwner = lit("that player or that planeswalker's controller");
/** "Then if that player or that planeswalker's controller has more life than you, return ~ to its owner's hand." */
const pulse: P<Steps> = map(seq(opt(word('then')), word('if'), walkerOwner, lit("has more life than you , return ~ to its owner's hand")), (): Steps =>
  [{ op: 'eachDoes', who: 'thatOrController', cond: { c: 'compare', a: { lifeOf: 'thatPlayer' }, cmp: '>', b: { lifeOf: 'you' } }, body: { steps: [{ op: 'returnToHand', what: { t: 'self' } }] } }]);
/** "If that player or that planeswalker's controller would gain life this turn, that player gains no life instead" (CR 119.7). */
const noLife: P<Steps> = map(seq(word('if'), walkerOwner, lit('would gain life this turn , that player gains no life instead')), (): Steps =>
  [{ op: 'eachDoes', who: 'thatOrController', body: { steps: [{ op: 'playerRule', who: 'thatPlayer', rule: { k: 'playerCant', who: 'thatPlayer', what: 'gainLife' }, dur: 'untilEOT' }] } }]);

// --- either of them ---
const onEither = (kinds: [string, string], outOf: Ref): Steps => kinds.flatMap((kind): Steps => [{ op: 'chooses', who: 'you', filter: {}, n: 1, outOf }, { op: 'counters', on: IT, kind, n: 1 }]);
/** "Tap up to two target creatures. Put a stun counter on either of them. Then put a stun counter on either of them"; of cards returned: on the permanents they are. */
const eitherOne: P<Steps> = map(seq(alt(map(seq(word('tap'), aimed), ([, what]) => ({ first: { op: 'tap', what } as StepIR, them: same(what) as Ref, what })), map(seq(word('return'), aimed, lit('to the battlefield')), ([, what]) => ({ first: { op: 'move', what: same(what), to: 'battlefield' } as StepIR, them: { t: 'result', of: 'entered' } as Ref, what }))),
  dot, lit('put a'), counterKind, lit('counter on either of them'), dot, lit('put a'), counterKind, lit('counter on either of them')), ([{ first, them, what }, , , a, , , , b]): Steps | null =>
  (what.req.max !== 2 ? null : [{ op: 'aim', what }, first.op === 'tap' ? { op: 'tap', what: same(what) } : first, ...onEither([a, b], them)]));

// --- the rest ---
/** "Each creature that is tapped becomes untapped and each that is untapped becomes tapped": all at once (sameWordsWhole.ts). */
const turnsAll: P<Steps> = map(lit('each creature that is tapped becomes untapped and each that is untapped becomes tapped'), (): Steps =>
  [{ op: 'eachOne', what: { t: 'each', filter: { types: ['creature'] } }, body: { steps: [{ op: 'if', cond: { c: 'is', what: IT, filter: { tapped: true } }, then: { steps: [{ op: 'untap', what: IT }] }, otherwise: { steps: [{ op: 'tap', what: IT }] } }] } }]);
/** "~ deals damage to each opponent who controls more lands than you equal to the difference. Then create a number of Treasure tokens equal to the damage dealt this way" is left to token.ts for its end. */
const moreThanYou: P<Steps> = map(seq(lit('~ deals damage to each opponent who controls more'), filterPhrase, lit('than you equal to the difference')), ([, f]): Steps | null => {
  if (!f.plural || f.f.controller !== undefined || (f.f.zone ?? 'battlefield') !== 'battlefield') return null;
  const [theirs, yours] = (['thatPlayer', 'you'] as const).map((controller) => ({ count: sortFilter({ ...f.f, controller }) }));
  return [{ op: 'eachDoes', who: 'eachOpponent', cond: { c: 'compare', a: theirs as never, cmp: '>', b: yours as never }, body: { steps: [{ op: 'damage', n: { minus: [theirs as never, yours as never] }, to: { t: 'player', p: 'thatPlayer' } }] } }];
});
/** "If its controller has more than four cards in hand, they exile cards from their hand equal to the difference." */
const downTo: P<Steps> = map(seq(lit('if its controller has more than'), number, lit('cards in hand , they exile cards from their hand equal to the difference')), ([, n]): Steps =>
  [{ op: 'eachDoes', who: 'controllerOfIt', cond: { c: 'compare', a: { cards: 'hand', of: 'thatPlayer' }, cmp: '>', b: n }, body: { steps: [{ op: 'chooses', who: 'thatPlayer', filter: { zone: 'hand' }, n: { minus: [{ cards: 'hand', of: 'thatPlayer' }, n] } }, { op: 'exile', what: IT }] } }]);
/** "Return a creature card from its owner's graveyard to the battlefield under the control of that creature's owner", as it dies. */
const fromItsYard: P<Steps> = map(seq(lit('return a'), filterPhrase, lit("from its owner's graveyard to the battlefield under the control of that creature's owner")), ([, f]): Steps | null => {
  const filter = f.plural ? null : cardOnly(f.f);
  return filter === null ? null : [{ op: 'eachDoes', who: 'ownerOfIt', body: { steps: [{ op: 'chooses', who: 'you', filter: sortFilter({ ...filter, zone: 'graveyard', controller: 'thatPlayer' }), n: 1, any: true }, { op: 'move', what: IT, to: 'battlefield', under: 'thatPlayer' }] } }];
});
/** "Return all cards in your graveyard destroyed this way to the battlefield." */
const backAll: P<Steps> = map(lit('return all cards in your graveyard destroyed this way to the battlefield'), (): Steps =>
  [{ op: 'move', what: { t: 'result', of: 'destroyed', only: { owner: 'you', token: false } } as Ref, to: 'battlefield', under: 'you' }]);
/** "Target opponent destroys four lands they control." */
const theyDestroy: P<Steps> = map(seq(opt(word('you')), word('destroy'), number, filterPhrase, punct(','), lit('then target opponent destroys'), number, filterPhrase, lit('they control')), ([, , m, mine, , , n, f]): Steps | null =>
  ((n > 1) !== f.plural || f.f.controller !== undefined || mine.f.controller !== 'you' || [f.f, mine.f].some((x) => (x.zone ?? 'battlefield') !== 'battlefield') ? null
    : [{ op: 'chooses', who: 'you', filter: mine.f, n: m }, { op: 'destroy', what: IT }, { op: 'chooses', who: 'targetOpponent', filter: f.f, n }, { op: 'destroy', what: IT }]));
/** "Counter up to four target spells and/or abilities." */
const countersAny: P<Steps> = map(seq(lit('counter up to'), number, lit('target spells and'), punct('/'), lit('or abilities')), ([, n]): Steps =>
  [{ op: 'counter', what: { t: 'target', i: 0, req: { what: 'object', filter: { zone: 'stack', onStack: ['spell', 'activated', 'triggered'] }, min: 0, max: n, text: 'up to ' + n + ' target spells and/or abilities' } } }]);
/** "Draw a card for each creature target player controls, then draw a card for each creature another target player controls" (CR 115.3). */
const twoCounts: P<Steps> = map(seq(lit('draw a card for each'), filterPhrase, lit('target player controls'), punct(','), lit('then draw a card for each'), filterPhrase, lit('another target player controls')), ([, f, , , , g]): Steps | null => {
  const of = (text: string, apart: boolean): Ref => ({ t: 'target', i: 0, req: { what: 'player', players: 'any', min: 1, max: 1, text, ...(apart ? { apart: true as const } : {}) } });
  return f.plural || g.plural || JSON.stringify(f.f) !== JSON.stringify(g.f) || f.f.controller !== undefined ? null : [{ op: 'draw', who: 'you', n: { count: f.f, of: of('target player', false) } }, { op: 'draw', who: 'you', n: { count: f.f, of: of('another target player', true) } }];
});
/** "Return target creature to its owner's hand. You may have Shapeshifters you control become copies of that creature until end of turn": of the creature as it was on the battlefield (CR 608.2h). */
const copiesOfGone: P<Steps> = map(seq(word('return'), one, lit("to its owner's hand"), dot, lit('you may have'), filterPhrase, lit('become copies of that creature until end of turn')), ([, what, , , , f]): Steps | null =>
  (!f.plural || f.f.controller !== 'you' ? null : [{ op: 'aim', what, note: 'copy' }, { op: 'returnToHand', what: same(what) }, { op: 'may', who: 'you', body: { steps: [{ op: 'becomeCopy', what: { t: 'each', filter: f.f }, of: same(what), noted: true, dur: 'untilEOT' }] } }]));
/** "Choose a creature on the battlefield. Any number of target creatures you control each become a copy of that creature until end of turn." */
const allLikeOne: P<Steps> = map(seq(lit('choose a creature on the battlefield'), dot, aimed, lit('each become a copy of that creature until end of turn')), ([, , what]): Steps =>
  [{ op: 'chooses', who: 'you', filter: { types: ['creature'] }, n: 1, any: true }, { op: 'becomeCopy', what, of: IT, dur: 'untilEOT' }]);
/** "You may put up to one land card from among them onto the battlefield tapped and up to one Elf card from among them into your hand. Put the rest on the bottom of your library in a random order." */
const oneOfEach: P<Steps> = map(seq(lit('reveal the top'), number, lit('cards of your library'), dot, lit('you may put up to one'), filterPhrase, lit('from among them onto the battlefield'), opt(word('tapped')), lit('and up to one'), filterPhrase, lit('from among them into your hand'), dot, lit('put the rest on the bottom of your library in a random order')), ([, n, , , , f, , tapped, , g]): Steps | null => {
  const [a, b] = [f, g].map((x) => (x.plural ? null : cardOnly(x.f)));
  const pick = (filter: ObjectFilter): StepIR => ({ op: 'chooses', who: 'you', filter, n: 1, upTo: true, aside: true });
  return !a || !b ? null : [{ op: 'look', who: 'you', zone: 'library', n, reveal: true }, pick(a), { op: 'move', what: IT, to: 'battlefield', under: 'you', ...(tapped ? { tapped: true as const } : {}) }, pick(b), { op: 'move', what: IT, to: 'hand' }, { op: 'putRest', to: 'bottomRandom' }];
});

/** Those that run over a full stop, and single ones (effect.ts acrossSentences). */
export const wholeMore: P<Steps> = alt<P<Steps>[]>(smallOrPoisoned, smallOrX, looksDeeper, oneOrTwo, showsTwo, fighters, topOrHand, whoseWalker, yoursOrToken, paidLess, armsToo, pulse, noLife, eitherOne, turnsAll, moreThanYou, downTo,
  backAll, theyDestroy, countersAny, twoCounts, copiesOfGone, allLikeOne, oneOfEach);

/** Single instructions, also inside others (effect.ts). */
export const wholeClauses: P<Steps>[] = [fromItsYard];
