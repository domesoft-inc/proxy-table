// More keywords and keyword actions as cards write them:
//  - keyword abilities with a parameter: "Rampage 2" (CR 702.23), "Renown 1" (CR 702.112),
//    "Vanishing 3" or "Vanishing" (CR 702.63), "Kicker {1}{R}", "Kicker—Sacrifice a creature"
//    (CR 702.33); riot and melee have none and are read with the plain keywords (vocab.ts);
//  - the keyword actions connive (CR 701.50) and detain (CR 701.35), written out as the
//    instructions the rules give them, which the engine already carries out;
//  - "if ~ was kicked" (CR 702.33d).
// keyword.ts, effect.ts and condition.ts list them among their own.
import type { ConditionIR, ObjectFilter, Quantity, Ref, StepIR } from '../../ir.js';
import { GIFTS, keywordAbility } from '../../ir.js';
import type { CostIR } from '../../ir.js';
import type { P } from './kit.js';
import { alt, end, lit, map, number, opt, punct, seq, word } from './kit.js';
import { cost, manaRun } from './cost.js';
import { costText } from '../explain.js';
import { filterPhrase, sortFilter } from './filter.js';
import type { KeywordRead } from './keyword.js';
import { amount, devourable, whereX } from './quantity.js';
import { objectRef, target } from './target.js';

const dash = opt(alt(punct('—'), punct('-'), punct(':')));
const atLeastOne: P<number> = map(number, (n) => (Number.isInteger(n) && n >= 1 ? n : null));

/** Keywords a static ability or an effect can grant with their number: "gains rampage 2 until end of turn". */
/** "Its" in the number is the permanent that has the ability, whatever the ability's own event names. */
const ofSelf = (x: Quantity): Quantity => JSON.parse(JSON.stringify(x).replace(/"t":"it"/g, '"t":"self"')) as Quantity;
/** "Ward {X}, where X is the number of experience counters you have" (CR 702.21a). */
export const wardX: P<KeywordRead> = map(seq(word('ward'), manaRun, whereX), ([, mana, x]) => (mana.length === 1 && mana[0]?.kind === 'x' ? { kw: 'ward' as const, cost: { mana: [{ kind: 'x' as const }], parts: [] }, x: ofSelf(x) } : null));
export const moreGrantable: P<KeywordRead>[] = [
  // CR 702.14a: of the land type that was chosen.
  map(seq(opt(word('snow')), lit('landwalk of the chosen type')), ([snow]) => ({ kw: 'landwalkOf' as const, filter: { chosenType: true as const, ...(snow ? { supertypes: ['snow' as const] } : {}) } })),
  map(seq(word('rampage'), atLeastOne), ([, n]) => ({ kw: 'rampage' as const, n })),
  map(seq(word('renown'), atLeastOne), ([, n]) => ({ kw: 'renown' as const, n })),
  map(seq(word('toxic'), atLeastOne), ([, n]) => ({ kw: 'toxic' as const, n })),   // CR 702.164b: each counts beside the others.
  map(word('flanking'), () => ({ kw: 'flanking' as const })),
  map(word('dethrone'), () => ({ kw: 'dethrone' as const })),
  map(seq(word('annihilator', 'afflict', 'bushido'), atLeastOne), ([kw, n]) => ({ kw: kw as 'annihilator' | 'afflict' | 'bushido', n })),
  map(seq(word('devour'), atLeastOne), ([, n]) => ({ kw: 'devour' as const, n })),
  map(lit('battle cry'), () => ({ kw: 'battleCry' as const })),
  // (Given to an Equipment that enters, it has it as it does: CR 603.6a, 702.92.)
  map(lit('living weapon'), () => ({ kw: 'livingWeapon' as const })),
  map(word('training', 'decayed', 'ingest', 'provoke'), (kw) => ({ kw: kw as 'training' | 'decayed' | 'ingest' | 'provoke' })),
  map(seq(word('mobilize'), atLeastOne), ([, n]) => ({ kw: 'mobilize' as const, n })),
  map(seq(word('firebending'), atLeastOne), ([, n]) => ({ kw: 'firebending' as const, n })),
  map(seq(word('firebending'), word('x'), whereX), ([, , x]) => ({ kw: 'firebending' as const, x })),
  // "Annihilator X, where X is the number of +1/+1 counters on it", "ward {X}, where X is ...": worked out as the ability resolves (CR 608.2h).
  map(seq(word('annihilator', 'afflict', 'bushido', 'mobilize'), word('x'), whereX), ([kw, , x]) => ({ kw: kw as 'annihilator' | 'afflict' | 'bushido' | 'mobilize', x: ofSelf(x) })),
  map(seq(word('fabricate'), atLeastOne), ([, n]) => ({ kw: 'fabricate' as const, n })),
  map(alt(lit('umbra armor'), lit('totem armor')), () => ({ kw: 'umbraArmor' as const })),   // CR 702.89b: the older name
];

/** "Kicker {X}. X can't be 0." (CR 702.33a, 107.3a) */
export const kickerX: P<KeywordRead> = map(seq(word('kicker'), manaRun, punct('.'), lit("x can't be"), number), ([, mana, , , least]) => (least === 0 && mana.some((s) => s.kind === 'x') ? { kw: 'kicker' as const, cost: { mana, parts: [] }, xMin: 1 } : null));

/** Keyword lines of a card. Vanishing with no number has no counters of its own (CR 702.63b). */
export const moreKeywordReads: P<KeywordRead>[] = [
  ...moreGrantable,
  map(seq(word('vanishing'), opt(atLeastOne)), ([, n]) => (n === undefined ? { kw: 'vanishing' as const } : { kw: 'vanishing' as const, n })),
  // With no number it is the four cards it was first printed with (CR 702.75a).
  map(seq(word('hideaway'), opt(atLeastOne)), ([, n]) => ({ kw: 'hideaway' as const, n: n ?? 4 })),
  // A cost of mana only, or one with other parts after a dash; "{1} and/or {2}" (CR 702.33b) does not read and stays by hand.
  map(seq(word('kicker'), dash, cost), ([, , c]) => ({ kw: 'kicker' as const, cost: c })),
  map(word('convoke', 'improvise', 'delve'), (kw) => ({ kw: kw as 'convoke' | 'improvise' | 'delve' })),
  // Sacrificing any number and copying the spell for each is replicate by another name (CR 702.56a).
  map(seq(lit('as an additional cost to cast'), alt(lit('~'), lit('this spell')), punct(','), lit('you may sacrifice one or more creatures'), punct('.'), lit('when you do'), punct(','), lit('copy'), alt(lit('~'), lit('this spell')), lit('for each creature sacrificed this way')),
    () => ({ kw: 'replicate' as const, cost: { parts: [{ k: 'sacrifice' as const, what: { t: 'choose' as const, filter: { types: ['creature' as const] } }, n: 1 }] } })),
  map(seq(word('encore', 'embalm', 'eternalize', 'echo'), dash, cost), ([kw, , c]) => ({ kw: kw as 'encore' | 'embalm' | 'eternalize' | 'echo', cost: c })),
  map(word('gravestorm', 'demonstrate'), (kw) => ({ kw: kw as 'gravestorm' | 'demonstrate' })),
  map(lit('job select'), () => ({ kw: 'jobSelect' as const })),
  map(seq(lit('beam me up'), opt(dash), cost), ([, , c]) => ({ kw: 'beamMeUp' as const, cost: c })),
  map(seq(word('harmonize', 'escalate'), dash, cost), ([kw, , c]) => ({ kw: kw as 'harmonize' | 'escalate', cost: c })),
  map(seq(word('impending'), atLeastOne, dash, cost), ([, n, , c]) => ({ kw: 'impending' as const, n, cost: c })),
  // "Devour land 3" (CR 702.82c): a kind of permanent by its type or subtype, and nothing more said of it.
  map(seq(word('devour'), filterPhrase, atLeastOne), ([, f, n]) => (devourable(f.f) ? { kw: 'devour' as const, n, filter: f.f } : null)),
  // "Devour X, where X is the number of creatures devoured this way" (CR 702.82a).
  map(seq(lit('devour x'), punct(','), lit('where x is the number of creatures devoured this way')), () => ({ kw: 'devour' as const, x: { devoured: { types: ['creature' as const] } } })),
  map(seq(word('dredge', 'tribute'), atLeastOne), ([kw, n]) => ({ kw: kw as 'dredge' | 'tribute', n })),
  map(word('haunt'), () => ({ kw: 'haunt' as const })),
  map(word('rebound'), () => ({ kw: 'rebound' as const })),
  map(word('paradigm'), () => ({ kw: 'paradigm' as const })),
  map(word('retrace'), () => ({ kw: 'retrace' as const })),
  map(word('aftermath'), () => ({ kw: 'aftermath' as const })),
  map(word('jump-start'), () => ({ kw: 'jumpStart' as const })),
  map(word('conspire'), () => ({ kw: 'conspire' as const })),
  map(seq(lit('casualty x'), punct('.'), lit("the copy isn't legendary and has starting loyalty x")), () => ({ kw: 'casualty' as const, arg: 'x' })),
  map(seq(word('casualty', 'ripple'), number), ([kw, n]) => ({ kw: kw as 'casualty' | 'ripple', n })),
  map(lit('split second'), () => ({ kw: 'splitSecond' as const })),
  map(seq(word('if'), alt(lit('~'), lit('this spell')), lit('was kicked'), punct(','), lit('it has split second')), () => ({ kw: 'splitSecond' as const, arg: 'kicked' })),
  map(word('sunburst'), () => ({ kw: 'sunburst' as const })),
  map(word('compleated'), () => ({ kw: 'compleated' as const })),
  map(seq(lit('for mirrodin'), opt(punct('!'))), () => ({ kw: 'forMirrodin' as const })),
  map(seq(lit('start your engines'), opt(punct('!'))), () => ({ kw: 'startEngines' as const })),
  // Mayhem with no cost (CR 702.187c) is for lands: compile.ts mayhemOfLands leaves it unread elsewhere.
  map(seq(word('mayhem'), end), () => ({ kw: 'mayhem' as const })),
  map(seq(word('mayhem'), dash, cost), ([, , c]) => ({ kw: 'mayhem' as const, cost: c })),
  // CR 702.49d: also from the command zone.
  map(seq(lit('commander ninjutsu'), opt(dash), cost), ([, , c]) => ({ kw: 'ninjutsu' as const, cost: c, arg: 'commander' })),
  map(seq(word('ninjutsu'), opt(dash), cost), ([, , c]) => ({ kw: 'ninjutsu' as const, cost: c })),
  map(seq(word('unearth'), dash, cost), ([, , c]) => ({ kw: 'unearth' as const, cost: c })),
  map(seq(word('backup'), atLeastOne), ([, n]) => ({ kw: 'backup' as const, n })),
  map(word('station'), () => ({ kw: 'station' as const })),
  map(lit('read ahead'), () => ({ kw: 'readAhead' as const })),
  // What is promised (CR 702.174d-i); any other gift is not read.
  map(seq(word('gift'), lit('a card')), () => ({ kw: 'gift' as const })),
  map(seq(word('gift'), alt(...Object.keys(GIFTS).map((g) => lit(g)))), ([, g]) => ({ kw: 'gift' as const, arg: g as string })),
  map(seq(word('multikicker'), dash, cost), ([, , c]) => ({ kw: 'multikicker' as const, cost: c })),
  map(seq(word('squad'), dash, cost), ([, , c]) => ({ kw: 'squad' as const, cost: c })),
  map(seq(word('replicate'), dash, cost), ([, , c]) => ({ kw: 'replicate' as const, cost: c })),
];

type Steps = StepIR[];
const NONLAND: ObjectFilter = { not: { types: ['land'] } };

/**
 * Who connives, where the engine can tell who draws and discards: the permanent's controller does
 * (CR 701.50a), which is "you" for the source of your own ability, for "target creature you
 * control" and for "it" when the event was about a creature you control (settleMore.ts looks).
 */
/** What the triggering event was about, unless the effect has spoken of another creature since (text/settleSubject.ts). */
const EVENT_IT: Ref = { t: 'bound', name: 'it' };
const conniver: P<Ref> = alt<P<Ref>[]>(
  map(lit('~'), () => ({ t: 'self' as const })),
  map(target, (r) => (r.t === 'target' && r.req.what === 'object' && r.req.min === 1 && r.req.max === 1 && r.req.filter?.controller === 'you' ? r : null)),
  map(alt(word('it'), lit('that creature')), () => EVENT_IT),
);

/**
 * "~ connives", "target creature you control connives 2" (CR 701.50a, 701.50d): draw, discard,
 * then a +1/+1 counter for each nonland card discarded this way. The cards are drawn and
 * discarded even when the permanent has gone; the counters then go nowhere (CR 701.50b).
 */
const connives = (what: Ref, n: number | Quantity | undefined): Steps => [
  { op: 'draw', who: 'you', n: n ?? 1 },
  { op: 'discard', who: 'you', n: n ?? 1 },
  { op: 'counters', kind: '+1/+1', n: { result: 'discarded', filter: NONLAND }, on: what },
  { op: 'acted', what: what.t === 'target' ? { t: 'it' } : what, act: 'connives' },
];
/** "Connives 2", "connives X" (effect.ts says what X is, or it is the one announced). */
const connivesHow: P<Quantity> = alt<P<Quantity>[]>(atLeastOne, map(word('x'), () => ({ x: true as const })));
const connive: P<Steps> = alt<P<Steps>[]>(
  map(seq(conniver, word('connives', 'connive'), opt(connivesHow)), ([what, , n]): Steps => connives(what, n)),
  // "Up to one target creature you control connives", "target creature connives": whoever controls it draws and discards (CR 701.50a, effects/inTurn.ts eachOne); with no target, or with one that is not legal any more, nobody does (CR 608.2b).
  map(seq(target, word('connives'), opt(connivesHow)), ([what, , n]): Steps | null =>
    (what.t === 'target' && what.req.what === 'object' && what.req.max === 1 && what.req.filter && (what.req.filter.zone ?? 'battlefield') === 'battlefield' ? [{ op: 'eachOne', what, body: { steps: connives(EVENT_IT, n) } }] : null)),
  // "Each creature that convoked this spell connives", "each creature you control connives": one after the other (CR 701.50a).
  map(seq(objectRef, word('connives', 'connive'), opt(atLeastOne)), ([what, , n]): Steps | null =>
    (what.t === 'convoked' || (what.t === 'each' && what.filter.controller === 'you' && what.of === undefined && (what.filter.zone ?? 'battlefield') === 'battlefield') ? [{ op: 'eachOne', what, body: { steps: connives(EVENT_IT, n) } }] : null)),
);

/** "It explores", "target creature you control explores" (CR 701.44a): its controller does everything there is to do. */
const explore: P<Steps> = alt<P<Steps>[]>(
  // "It explores, then it explores again", "it explores X times": each time the whole of it.
  map(seq(alt(conniver, target), word('explores', 'explore'), opt(alt(map(seq(punct(','), lit('then it explores again')), () => 2), map(seq(alt(atLeastOne, map(word('x'), (): Quantity => ({ x: true }))), word('times')), ([n]) => n)))), ([what, , n]): Steps | null =>
    (what.t === 'target' && what.req.what !== 'object' ? null : [{ op: 'explore', what, ...(n === undefined || n === 1 ? {} : { times: n }) }])),
  // "Each Merfolk creature you control explores": one after the other, in the order the engine has them (CR 701.44a, 608.2c).
  map(seq(objectRef, word('explores', 'explore')), ([what]): Steps | null =>
    (what.t === 'each' && what.filter.controller === 'you' && what.of === undefined && (what.filter.zone ?? 'battlefield') === 'battlefield' ? [{ op: 'eachOne', what, body: { steps: [{ op: 'explore', what: EVENT_IT }] } }] : null)),
);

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

/** Cumulative upkeep (CR 702.24a), as compile.ts writes the keyword line out. */
const keptCost = alt<P<CostIR>[]>(cost, map(seq(word('pay'), number, word('life')), ([, n]): CostIR => ({ parts: [{ k: 'life', n }] })));
const cumulative: P<Steps> = map(seq(lit('pay the cumulative upkeep'), keptCost), ([, c]): Steps => [
  { op: 'counters', kind: 'age', n: 1, on: { t: 'self' } },
  { op: 'pay', who: 'you', cost: c, per: { countersOn: { t: 'self' }, kind: 'age' }, otherwise: { steps: [{ op: 'sacrifice', what: { t: 'self' } }] } },
]);

const ME: Ref = { t: 'self' };

/**
 * "Monstrosity 3" (CR 701.37a) and "adapt 2" (CR 701.46a): counters on the permanent whose
 * ability says so, if it is not monstrous yet, or if it has no +1/+1 counter.
 */
const growSteps = (w: 'monstrosity' | 'adapt', n: Quantity): StepIR => {
  const counters: StepIR = { op: 'counters', kind: '+1/+1', n, on: ME };
  return w === 'adapt'
    ? { op: 'if', cond: { c: 'compare', a: { countersOn: ME, kind: '+1/+1' }, cmp: '=', b: 0 }, then: { steps: [counters] }, adapt: true }
    : { op: 'if', cond: { c: 'not', cond: { c: 'is', what: ME, filter: { designation: 'monstrous' } } }, then: { steps: [counters, { op: 'designate', what: ME, as: 'monstrous' }] } };
};
const grows: P<Steps> = map(seq(word('monstrosity', 'adapt'), amount), ([w, n]): Steps => [growSteps(w as 'monstrosity' | 'adapt', n)]);

/** "Champion an Elf" (CR 702.72a), as sameWords.ts writes the keyword out: with none to exile, or none exiled, it is sacrificed. */
const champion: P<Steps> = map(seq(word('champion'), word('a', 'an'), filterPhrase), ([, , f]): Steps | null => (f.plural || f.f.zone !== undefined || f.f.controller !== undefined || f.f.other !== undefined ? null : [{
  op: 'may', who: 'you',
  body: { steps: [{ op: 'chooses', who: 'you', filter: sortFilter({ ...f.f, other: true }), n: 1 }, { op: 'exile', what: { t: 'it' }, linked: true }] },
  ifYouDo: { steps: [{ op: 'acted', what: { t: 'self' }, act: 'champions', given: { t: 'it' } }] },
  ifYouDont: { steps: [{ op: 'sacrifice', what: { t: 'self' } }] },
}]));

/** "Populate" (CR 701.36a): a copy of a creature token you control, chosen as it is done; with none, nothing. */
const POPULATE: StepIR = {
  op: 'token', n: 1, spec: { colors: [], supertypes: [], types: [], subtypes: [], abilities: [], copyOf: { t: 'oneOf', of: { t: 'each', filter: { types: ['creature'], controller: 'you', token: true } } } },
};
const populate: P<Steps> = alt<P<Steps>[]>(
  // "Populate. The token enters tapped and attacking" (CR 508.4), as sameWords.ts joins it.
  map(lit('populate tapped and attacking'), (): Steps => [{ ...POPULATE, tapped: true, attacking: true } as StepIR]),
  map(seq(word('populate'), amount, word('times')), ([, times]): Steps => [{ op: 'process', body: { steps: [POPULATE] }, times }]),
  map(word('populate'), (): Steps => [POPULATE]),
);

/** "Discover 4" (CR 701.57a). */
const discover: P<Steps> = map(seq(word('discover'), alt(amount, map(lit('again for the same value'), (): Quantity => ({ bound: 'amount' })))), ([, n]): Steps => [{ op: 'discover', n }]);

/** "A creature card exiled with ~" (CR 607.2a): one of them, chosen as it is done (CR 608.2d). */
const exiledWithIt: P<Ref> = map(seq(word('a', 'an'), filterPhrase), ([, f]): Ref | null => {
  const { zone: _z, linkedTo, ...only } = f.f;
  return f.plural || linkedTo !== 'exiled' ? null : { t: 'linked', key: 'exiled', ...(Object.keys(only).length > 0 ? { only } : {}) };
});

const IT_IS: Ref = { t: 'it' };
/** What an assimilated permanent becomes, and that it is remembered as assimilated. */
const BORG: Steps = [
  { op: 'become', what: IT_IS, dur: 'permanent', mods: [
    { layer: '4', modify: { k: 'setTypes', supertypes: null, types: null, subtypes: ['Borg'], creatureTypes: true } },
    { layer: '4', modify: { k: 'addTypes', supertypes: [], types: ['artifact', 'creature'], subtypes: [] } }] },
  { op: 'link', what: IT_IS, as: 'chosen' },
];
/** "Assimilate that card", of a card just found (grammar/aside.ts). */
export const assimilated = (what: Ref): Steps => [{ op: 'move', what, to: 'battlefield', under: 'you', counters: { kind: '+1/+1', n: 1 }, ...(what.t === 'linked' ? { pick: { n: 1 } } : {}) }, ...BORG];

/**
 * "Assimilate target creature an opponent controls" (CR 701.72a): gain control of it, a +1/+1 counter
 * on it, and it is a Borg artifact creature, with no other creature type. A card in another zone is put
 * onto the battlefield under your control so (CR 701.72b). What was assimilated is remembered for
 * "assimilated with ~" (CR 701.72c, 607.2).
 */
const assimilate: P<Steps> = map(seq(word('assimilate'), alt(objectRef, exiledWithIt)), ([, what]): Steps | null => {
  const card = what.t === 'linked' || (what.t === 'it' && what.noun === 'card');
  const zone = card ? 'graveyard' : what.t === 'target' && what.req.what === 'object' ? what.req.filter?.zone ?? 'battlefield' : null;
  if (zone !== 'battlefield' && zone !== 'graveyard') return null;
  return zone === 'graveyard' ? assimilated(what) : [{ op: 'control', what, dur: 'permanent' }, { op: 'counters', kind: '+1/+1', n: 1, on: IT_IS }, ...BORG];
});

export const keywordActions: P<Steps>[] = [assimilate, champion, connive, explore, detain, grows, populate, discover, earthbend, airbend, cumulative];

/** The instruction one of these actions stands for, in its own words, or null when it is no such action. */
export function keywordActionWords(s: StepIR, amountWords: (q: Quantity) => string): string | null {
  const same = (as: StepIR): boolean => JSON.stringify(as) === JSON.stringify(s);
  if (s.op === 'if') {
    const put = s.then.steps[0];
    if (put?.op !== 'counters' || put.on.t !== 'self') return null;
    for (const w of ['monstrosity', 'adapt'] as const) if (same(growSteps(w, put.n))) return w + ' ' + amountWords(put.n);
    return null;
  }
  return s.op !== 'token' ? null : same(POPULATE) ? 'populate' : same({ ...POPULATE, tapped: true, attacking: true } as StepIR) ? 'populate. The token enters tapped and attacking' : null;
}

/**
 * "~ was kicked", "this spell was kicked", and "wasn't" (CR 702.33d). Only said of the card
 * itself: "it" could be another spell ("whenever you cast a spell, if it was kicked"), which the
 * engine does not judge.
 */
export const kickedCondition: P<ConditionIR> = alt<P<ConditionIR>[]>(
  map(lit("tribute wasn't paid"), () => ({ c: 'not' as const, cond: { c: 'is' as const, what: { t: 'self' as const }, filter: { designation: 'tributePaid' as const } } })),   // CR 702.104b
  map(seq(alt(lit('~'), lit('this spell')), alt(lit("wasn't kicked"), lit('was not kicked'))), () => ({ c: 'not' as const, cond: { c: 'kicked' as const } })),
  // CR 702.33f: one of its kicker costs.
  map(seq(alt(lit('~'), lit('this spell')), lit('was kicked with its'), cost, word('kicker')), ([, , c]) => ({ c: 'kicked' as const, by: costText(c) })),
  map(seq(alt(lit('~'), lit('this spell')), lit('was kicked')), () => ({ c: 'kicked' as const })),
  map(lit('~ devoured a creature'), () => ({ c: 'compare' as const, a: { devoured: { types: ['creature' as const] } }, cmp: '>=' as const, b: 1 })),   // CR 702.82b
  map(seq(alt(lit("~ 's"), lit("this spell's"), lit('~')), lit('additional cost was paid')), () => ({ c: 'extraPaid' as const })),
  map(seq(alt(lit("~ 's"), lit("this spell's"), lit('~')), alt(lit("additional cost wasn't paid"), lit('additional cost was not paid'))), () => ({ c: 'not' as const, cond: { c: 'extraPaid' as const } })),
  map(lit('the gift was promised'), () => ({ c: 'gifted' as const })),
  map(alt(lit("the gift wasn't promised"), lit('the gift was not promised')), () => ({ c: 'not' as const, cond: { c: 'gifted' as const } })),
);
