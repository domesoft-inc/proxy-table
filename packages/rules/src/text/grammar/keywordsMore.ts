// More keywords and keyword actions as cards write them:
//  - keyword abilities with a parameter: "Rampage 2" (CR 702.23), "Renown 1" (CR 702.112),
//    "Vanishing 3" or "Vanishing" (CR 702.63), "Kicker {1}{R}", "Kicker—Sacrifice a creature"
//    (CR 702.33); riot and melee have none and are read with the plain keywords (vocab.ts);
//  - the keyword actions connive (CR 701.50) and detain (CR 701.35), written out as the
//    instructions the rules give them, which the engine already carries out;
//  - "if ~ was kicked" (CR 702.33d).
// keyword.ts, effect.ts and condition.ts list them among their own.
import { keywordAbility } from '../../ir.js';
import type { ConditionIR, CostIR, ObjectFilter, Ref, StepIR } from '../../ir.js';
import { amount, whereX } from './quantity.js';
import type { P } from './kit.js';
import { alt, lit, map, number, opt, punct, seq, word } from './kit.js';
import { cost } from './cost.js';
import type { KeywordRead } from './keyword.js';
import { objectRef, target } from './target.js';

const dash = opt(alt(punct('—'), punct('-'), punct(':')));
const atLeastOne: P<number> = map(number, (n) => (Number.isInteger(n) && n >= 1 ? n : null));

/** Keywords a static ability or an effect can grant with their number: "gains rampage 2 until end of turn". */
export const moreGrantable: P<KeywordRead>[] = [
  map(seq(word('rampage'), atLeastOne), ([, n]) => ({ kw: 'rampage' as const, n })),
  map(seq(word('renown'), atLeastOne), ([, n]) => ({ kw: 'renown' as const, n })),
  map(seq(word('mobilize'), atLeastOne), ([, n]) => ({ kw: 'mobilize' as const, n })),
  map(seq(word('firebending'), atLeastOne), ([, n]) => ({ kw: 'firebending' as const, n })),
  map(seq(word('firebending'), word('x'), whereX), ([, , x]) => ({ kw: 'firebending' as const, x })),
];

/** Keyword lines of a card. Vanishing with no number has no counters of its own (CR 702.63b). */
export const moreKeywordReads: P<KeywordRead>[] = [
  ...moreGrantable,
  map(seq(word('vanishing'), opt(atLeastOne)), ([, n]) => (n === undefined ? { kw: 'vanishing' as const } : { kw: 'vanishing' as const, n })),
  // With no number it is the four cards it was first printed with (CR 702.75a).
  map(seq(word('fabricate'), atLeastOne), ([, n]) => ({ kw: 'fabricate' as const, n })),
  map(seq(word('hideaway'), opt(atLeastOne)), ([, n]) => ({ kw: 'hideaway' as const, n: n ?? 4 })),
  // A cost of mana only, or one with other parts after a dash; "{1} and/or {2}" (CR 702.33b) does not read and stays by hand.
  map(seq(word('kicker'), dash, cost), ([, , c]) => ({ kw: 'kicker' as const, cost: c })),
  map(word('convoke'), () => ({ kw: 'convoke' as const })),
  // Sacrificing any number and copying the spell for each is replicate by another name (CR 702.56a).
  map(seq(lit('as an additional cost to cast'), alt(lit('~'), lit('this spell')), punct(','), lit('you may sacrifice one or more creatures'), punct('.'), lit('when you do'), punct(','), lit('copy'), alt(lit('~'), lit('this spell')), lit('for each creature sacrificed this way')),
    () => ({ kw: 'replicate' as const, cost: { parts: [{ k: 'sacrifice' as const, what: { t: 'choose' as const, filter: { types: ['creature' as const] } }, n: 1 }] } })),
  map(lit('read ahead'), () => ({ kw: 'readAhead' as const })),
  // Only a card can be promised here; other gifts are not read.
  map(seq(word('gift'), lit('a card')), () => ({ kw: 'gift' as const })),
  map(seq(word('squad'), dash, cost), ([, , c]) => ({ kw: 'squad' as const, cost: c })),
  map(seq(word('replicate'), dash, cost), ([, , c]) => ({ kw: 'replicate' as const, cost: c })),
];

type Steps = StepIR[];
const NONLAND: ObjectFilter = { not: { types: ['land'] } };

/**
 * Who connives, where the engine can tell who draws and discards: the permanent's controller does
 * (CR 701.50a), which is "you" for the source of your own ability and for "target creature you
 * control". Anything else ("target creature", "it") is left by hand.
 */
const conniver: P<Ref> = alt<P<Ref>[]>(
  map(lit('~'), () => ({ t: 'self' as const })),
  map(target, (r) => (r.t === 'target' && r.req.what === 'object' && r.req.min === 1 && r.req.max === 1 && r.req.filter?.controller === 'you' ? r : null)),
);

/**
 * "~ connives", "target creature you control connives 2" (CR 701.50a, 701.50d): draw, discard,
 * then a +1/+1 counter for each nonland card discarded this way. The cards are drawn and
 * discarded even when the permanent has gone; the counters then go nowhere (CR 701.50b).
 */
const connive: P<Steps> = map(seq(conniver, word('connives', 'connive'), opt(atLeastOne)), ([what, , n]): Steps => [
  { op: 'draw', who: 'you', n: n ?? 1 },
  { op: 'discard', who: 'you', n: n ?? 1 },
  { op: 'counters', kind: '+1/+1', n: { result: 'discarded', filter: NONLAND }, on: what },
]);

/**
 * "Detain target creature an opponent controls" (CR 701.35a): until the next turn of the
 * controller of the spell or ability, it can't attack or block and its activated abilities can't
 * be activated. The three rules are about the same permanents: the target is named once.
 */
const detain: P<Steps> = map(seq(word('detain'), objectRef), ([, what]): Steps | null => {
  if (what.t === 'target' && what.req.what !== 'object') return null;
  if (what.t !== 'target' && what.t !== 'self' && what.t !== 'each' && what.t !== 'it') return null;
  const again: Ref = what.t === 'target' ? { t: 'it' } : what;
  return [
    { op: 'rule', what, rule: 'cantAttack', dur: 'untilYourNextTurn' },
    { op: 'rule', what: again, rule: 'cantBlock', dur: 'untilYourNextTurn' },
    { op: 'rule', what: again, rule: 'cantActivate', dur: 'untilYourNextTurn' },
  ];
});

/**
 * "Earthbend 2", "earthbend X": target land you control becomes a 0/0 creature with haste that's
 * still a land, gets that many +1/+1 counters, and comes back tapped when it dies or is exiled
 * (a delayed triggered ability, CR 603.7). Written out as the instructions its reminder text gives.
 */
const earthbend: P<Steps> = map(seq(word('earthbend'), amount), ([, n]): Steps => [
  {
    op: 'become', dur: 'permanent', earthbend: true,
    what: { t: 'target', i: 0, req: { what: 'object', filter: { types: ['land'], controller: 'you' }, min: 1, max: 1, text: 'target land you control' } },
    mods: [
      { layer: '4', modify: { k: 'addTypes', supertypes: [], types: ['creature'], subtypes: [] } },
      { layer: '7b', modify: { k: 'setPT', power: 0, toughness: 0 } },
      { layer: '6', modify: { k: 'addAbilities', abilities: [keywordAbility('haste')] } },
    ],
  },
  { op: 'counters', kind: '+1/+1', n, on: { t: 'it' } },
  {
    op: 'delayed', watch: 'object', on: { t: 'it' }, when: { ev: 'dies', or: [{ ev: 'exiled' }] },
    body: { steps: [{ op: 'move', what: { t: 'it' }, to: 'battlefield', tapped: true, under: 'you' }] },
  },
]);

/**
 * "Airbend target nonland permanent" (CR 701.65a): exile it; while it stays exiled, its owner may
 * cast it for {2} rather than its mana cost.
 */
const airbend: P<Steps> = map(seq(word('airbend'), alt<P<Ref>[]>(
  map(lit('that creature'), () => ({ t: 'it' as const })),
  map(lit('all creatures other than up to one target creature'), () => ({ t: 'each' as const, filter: { types: ['creature' as const], notRef: { t: 'target' as const, i: 0, req: { what: 'object' as const, filter: { types: ['creature' as const] }, min: 0, max: 1, text: 'up to one target creature' } } } })),
  map(lit('all other creatures'), () => ({ t: 'each' as const, filter: { types: ['creature' as const], other: true as const } })),
  objectRef,
)), ([, what]): Steps => [{ op: 'exile', what, castFor: [{ kind: 'generic', n: 2 }] }]);

/** Echo (CR 702.30a) and cumulative upkeep (702.24a), as compile.ts writes their keyword lines out. */
const keptCost = alt<P<CostIR>[]>(cost, map(seq(word('pay'), number, word('life')), ([, n]): CostIR => ({ parts: [{ k: 'life', n }] })));
const echo: P<Steps> = map(seq(lit('pay the echo'), keptCost), ([, c]): Steps => [{
  op: 'if', cond: { c: 'newSinceUpkeep' }, then: { steps: [{ op: 'pay', who: 'you', cost: c, otherwise: { steps: [{ op: 'sacrifice', what: { t: 'self' } }] } }] },
}]);
const cumulative: P<Steps> = map(seq(lit('pay the cumulative upkeep'), keptCost), ([, c]): Steps => [
  { op: 'counters', kind: 'age', n: 1, on: { t: 'self' } },
  { op: 'pay', who: 'you', cost: c, per: { countersOn: { t: 'self' }, kind: 'age' }, otherwise: { steps: [{ op: 'sacrifice', what: { t: 'self' } }] } },
]);

export const keywordActions: P<Steps>[] = [connive, detain, earthbend, airbend, echo, cumulative];

/**
 * "~ was kicked", "this spell was kicked", and "wasn't" (CR 702.33d). Only said of the card
 * itself: "it" could be another spell ("whenever you cast a spell, if it was kicked"), which the
 * engine does not judge.
 */
export const kickedCondition: P<ConditionIR> = alt<P<ConditionIR>[]>(
  map(seq(alt(lit('~'), lit('this spell')), alt(lit("wasn't kicked"), lit('was not kicked'))), () => ({ c: 'not' as const, cond: { c: 'kicked' as const } })),
  map(seq(alt(lit('~'), lit('this spell')), lit('was kicked')), () => ({ c: 'kicked' as const })),
  map(seq(alt(lit("~ 's"), lit("this spell's"), lit('~')), lit('additional cost was paid')), () => ({ c: 'paidExtra' as const })),
  map(seq(alt(lit("~ 's"), lit("this spell's"), lit('~')), alt(lit("additional cost wasn't paid"), lit('additional cost was not paid'))), () => ({ c: 'not' as const, cond: { c: 'paidExtra' as const } })),
  map(lit('the gift was promised'), () => ({ c: 'gifted' as const })),
  map(alt(lit("the gift wasn't promised"), lit('the gift was not promised')), () => ({ c: 'not' as const, cond: { c: 'gifted' as const } })),
);
